using System.Globalization;
using System.Security.Cryptography;
using MatPixel.Data;
using MatPixel.Localization;
using Microsoft.EntityFrameworkCore;

namespace MatPixel.Services.Pictures;

/// <summary>A picture as the lists show it. <see cref="Small"/> changes with the small picture and is null when there is none.</summary>
public sealed record PictureRow(string Key, string Name, int Version, long Size, int Width, int Height, DateTime Saved, DateTime? Trashed, string? Small, bool HasLink)
{
    /// <summary>The name with its ending, as a file is called.</summary>
    public string FileName => Name + PictureService.Extension;
}

public sealed record PictureList(IReadOnlyList<PictureRow> Items, int Total, int Matching);

/// <summary>What a list shows: with <see cref="Trash"/> only what was deleted.</summary>
public sealed record PictureCriteria(string? Search = null, string Sort = "saved", bool Descending = true, int Offset = 0, int Limit = 60, bool Trash = false);

public sealed record VersionRow(int Number, DateTime Saved, long Size, int Width, int Height, string? Device, string? Small, bool Current);

public sealed record LinkInfo(string Token, bool Download, DateTime? Until, int Views);

/// <summary>What somebody with a link sees.</summary>
public sealed record SharedPicture(string Name, string By, int Width, int Height, bool Download, string File, int Version);

public enum SaveStatus
{
    Saved,

    /// <summary>Somebody else saved it in between.</summary>
    Changed,
    Gone,

    /// <summary>The space of the account is used up.</summary>
    Full,
}

public sealed record SaveResult(SaveStatus Status, PictureRow? Picture = null);

/// <summary>
/// My pictures: every function takes the id of the person and reaches only their own pictures; the one exception is the link, which is a right of its own. A save makes a
/// version, the newest <see cref="KeepVersions"/> stay; a deleted picture lies in the trash for <see cref="TrashDays"/> days.
/// </summary>
public sealed class PictureService(AppDbContext db, PictureFiles files, AccountService accounts, TimeProvider clock)
{
    public const string Extension = ".matpixel";
    public const int KeepVersions = 30;
    public const int TrashDays = 30;
    public const int MaxName = 120;

    private DateTime Now => clock.GetUtcNow().UtcDateTime;

    // ---- lists ---------------------------------------------------------------------------------------------------------------------------------------------------

    /// <summary>The pictures of a person that were saved at least once.</summary>
    private IQueryable<Picture> Mine(long userId, bool trash = false) => db.Pictures.Where(p => p.UserId == userId && p.Version > 0 && (p.TrashDate != null) == trash);

    private static IQueryable<PictureRow> Rows(IQueryable<Picture> pictures) => pictures.Select(p => new PictureRow(
        p.Key, p.Name, p.Version, p.Size, p.Width, p.Height, p.SavedDate, p.TrashDate,
        p.Versions.Where(v => v.Number == p.Version && v.Small > 0).Select(v => v.Number + "-" + v.Small).FirstOrDefault(),
        p.Link != null));

    public async Task<PictureList> ListAsync(long userId, PictureCriteria criteria, CancellationToken ct = default)
    {
        var all = Mine(userId, criteria.Trash).AsNoTracking();
        var query = all;
        if (!string.IsNullOrWhiteSpace(criteria.Search))
        {
            var search = criteria.Search.Trim().ToLower();
            query = query.Where(p => p.Name.ToLower().Contains(search));
        }

        query = (criteria.Sort, criteria.Descending) switch
        {
            ("name", false) => query.OrderBy(p => p.Name).ThenBy(p => p.Id),
            ("name", true) => query.OrderByDescending(p => p.Name).ThenBy(p => p.Id),
            ("size", false) => query.OrderBy(p => p.Size).ThenBy(p => p.Id),
            ("size", true) => query.OrderByDescending(p => p.Size).ThenBy(p => p.Id),
            (_, false) => query.OrderBy(p => p.SavedDate).ThenBy(p => p.Id),
            _ => query.OrderByDescending(p => p.SavedDate).ThenBy(p => p.Id),
        };
        var total = await all.CountAsync(ct);
        var matching = ReferenceEquals(all, query) ? total : await query.CountAsync(ct);
        return new PictureList(await Rows(query.Skip(criteria.Offset).Take(criteria.Limit)).ToListAsync(ct), total, matching);
    }

    /// <summary>A picture that was saved at least once, also one in the trash; null when it is not theirs.</summary>
    public Task<PictureRow?> GetAsync(long userId, string key, CancellationToken ct = default)
        => Rows(db.Pictures.AsNoTracking().Where(p => p.UserId == userId && p.Key == key && p.Version > 0)).FirstOrDefaultAsync(ct);

    public async Task<IReadOnlyList<PictureRow>> GetAsync(long userId, IReadOnlyCollection<string> keys, CancellationToken ct = default)
    {
        var found = await Rows(Mine(userId).AsNoTracking().Where(p => keys.Contains(p.Key))).ToListAsync(ct);
        return [.. keys.Distinct().Select(k => found.Find(p => p.Key == k)).OfType<PictureRow>()];
    }

    /// <summary>What the pictures of an account take, with their versions and the trash, and how much they may (null = no limit).</summary>
    public async Task<(long Used, long? Of)> SpaceAsync(long userId, CancellationToken ct = default)
    {
        var used = await db.PictureVersions.Where(v => v.Picture!.UserId == userId).SumAsync(v => v.Size, ct);
        var limit = (await accounts.SettingsAsync()).SpacePerUserMb;
        return (used, limit > 0 ? limit * 1024L * 1024 : null);
    }

    // ---- the files ----------------------------------------------------------------------------------------------------------------------------------------------

    private async Task<string?> FileAsync(long userId, string key, int? version, CancellationToken ct)
        => await db.PictureVersions.Where(v => v.Picture!.UserId == userId && v.Picture.Key == key && v.Number == (version ?? v.Picture.Version)).Select(v => v.File).FirstOrDefaultAsync(ct);

    public async Task<Stream?> OpenAsync(long userId, string key, int? version = null, CancellationToken ct = default)
        => await FileAsync(userId, key, version, ct) is { } file ? files.Open(file) : null;

    public async Task<(Stream Stream, string Type)?> OpenSmallAsync(long userId, string key, int? version = null, CancellationToken ct = default)
        => await FileAsync(userId, key, version, ct) is { } file ? files.OpenSmall(file) : null;

    public async Task<(Stream Stream, string Type)?> OpenViewAsync(long userId, string key, CancellationToken ct = default)
        => await FileAsync(userId, key, null, ct) is { } file ? files.OpenView(file) : null;

    /// <summary>The whole picture in full size as a PNG.</summary>
    public async Task<Stream?> OpenMixedAsync(long userId, string key, CancellationToken ct = default)
        => await FileAsync(userId, key, null, ct) is { } file ? files.OpenMixed(file)?.Stream : null;

    // ---- saving -------------------------------------------------------------------------------------------------------------------------------------------------

    /// <summary>A name as it can be kept: without an ending of ours, without what no file name may have.</summary>
    public static string CleanName(string? name)
    {
        var clean = new string([.. (name ?? string.Empty).Select(c => char.IsControl(c) || "/\\:*?\"<>|".Contains(c, StringComparison.Ordinal) ? ' ' : c)]).Trim();
        if (clean.EndsWith(Extension, StringComparison.OrdinalIgnoreCase))
        {
            clean = clean[..^Extension.Length].TrimEnd();
        }

        clean = clean.Trim('.', ' ');
        clean = clean.Length > MaxName ? clean[..MaxName].TrimEnd() : clean;
        return clean.Length == 0 ? Text.T("Pictures.Untitled") : clean;
    }

    /// <summary>Somebody chose a name: the picture gets its key, but it is in no list before it is saved the first time.</summary>
    public async Task<PictureRow> AnnounceAsync(long userId, string? name, CancellationToken ct = default)
    {
        var picture = new Picture { UserId = userId, Key = NewKey(16), Name = CleanName(name), SavedDate = Now };
        db.Pictures.Add(picture);
        await db.SaveChangesAsync(ct);
        return new PictureRow(picture.Key, picture.Name, 0, 0, 0, 0, picture.SavedDate, null, null, false);
    }

    /// <summary>
    /// Makes a version of a file that came in (<see cref="PictureFiles.ReceiveAsync"/>); the file is kept or thrown away here. <paramref name="known"/> is the version the
    /// caller knows (0: announced, nothing written yet; null: whatever is there).
    /// </summary>
    public async Task<SaveResult> SaveAsync(long userId, string key, int? known, IncomingFile file, string? device, CancellationToken ct = default)
    {
        string? kept = null;
        try
        {
            await using var transaction = await LockAsync(userId, ct);
            var picture = await db.Pictures.FirstOrDefaultAsync(p => p.UserId == userId && p.Key == key && p.TrashDate == null, ct);
            if (picture is null)
            {
                return new SaveResult(SaveStatus.Gone);
            }

            if (known is { } version && version != picture.Version)
            {
                return new SaveResult(SaveStatus.Changed, await GetAsync(userId, key, ct));
            }

            var (used, of) = await SpaceAsync(userId, ct);
            if (of is { } limit && used + file.Size > limit)
            {
                return new SaveResult(SaveStatus.Full);
            }

            if (picture.Version == 0)
            {
                picture.Name = await FreeNameAsync(userId, picture.Name, picture.Id, ct);
            }

            kept = files.Keep(file);
            Add(picture, new PictureVersion { File = kept, Size = file.Size, Width = file.Width, Height = file.Height, Device = device, Small = file.HasSmall ? 1 : 0 });
            var old = await OldVersionsAsync(picture, ct);
            await db.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
            kept = null;
            files.Delete(old);
            return new SaveResult(SaveStatus.Saved, await GetAsync(userId, key, ct));
        }
        finally
        {
            PictureFiles.Drop(file);
            if (kept is not null)
            {
                files.Delete([kept]);
            }
        }
    }

    /// <summary>One save of a person at a time: the space, the names and the numbers of the versions belong together.</summary>
    private async Task<Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction> LockAsync(long userId, CancellationToken ct)
    {
        var transaction = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(7101, {(int)(userId % int.MaxValue)})", ct);
        return transaction;
    }

    private void Add(Picture picture, PictureVersion version)
    {
        picture.Version++;
        version.Number = picture.Version;
        version.PictureId = picture.Id;
        (picture.Size, picture.Width, picture.Height, picture.SavedDate) = (version.Size, version.Width, version.Height, Now);
        db.PictureVersions.Add(version);
    }

    /// <summary>Marks the versions that are too many for deletion and answers their files.</summary>
    private async Task<List<string>> OldVersionsAsync(Picture picture, CancellationToken ct)
    {
        var old = await db.PictureVersions.Where(v => v.PictureId == picture.Id && v.Number <= picture.Version - KeepVersions).ToListAsync(ct);
        db.PictureVersions.RemoveRange(old);
        return [.. old.Select(v => v.File)];
    }

    /// <summary>"Sommer", "Sommer (2)", …: a name that no other picture of this person has.</summary>
    private async Task<string> FreeNameAsync(long userId, string name, long exceptId, CancellationToken ct)
    {
        var taken = (await Mine(userId).Where(p => p.Id != exceptId && p.Name.StartsWith(name)).Select(p => p.Name).ToListAsync(ct)).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var free = name;
        for (var n = 2; taken.Contains(free); n++)
        {
            free = string.Create(CultureInfo.InvariantCulture, $"{name} ({n})");
        }

        return free;
    }

    /// <summary>The small picture or the larger one for a link, as the editor made it, for the version that counts.</summary>
    public async Task<bool?> PutBesideAsync(long userId, string key, bool small, byte[] picture, CancellationToken ct = default)
    {
        var version = await db.PictureVersions.FirstOrDefaultAsync(v => v.Picture!.UserId == userId && v.Picture.Key == key && v.Number == v.Picture.Version, ct);
        if (version is null)
        {
            return null;
        }

        if (!await files.PutBesideAsync(version.File, small, picture, ct))
        {
            return false;
        }

        if (small)
        {
            version.Small++;
            await db.SaveChangesAsync(ct);
        }

        return true;
    }

    // ---- one picture --------------------------------------------------------------------------------------------------------------------------------------------

    private Task<Picture?> FindAsync(long userId, string key, CancellationToken ct) => db.Pictures.FirstOrDefaultAsync(p => p.UserId == userId && p.Key == key && p.Version > 0, ct);

    public async Task<bool> RenameAsync(long userId, string key, string name, CancellationToken ct = default)
    {
        if (await FindAsync(userId, key, ct) is not { } picture)
        {
            return false;
        }

        var clean = CleanName(name);
        if (clean != picture.Name)
        {
            picture.Name = await FreeNameAsync(userId, clean, picture.Id, ct);
            await db.SaveChangesAsync(ct);
        }

        return true;
    }

    public async Task<IReadOnlyList<VersionRow>> VersionsAsync(long userId, string key, CancellationToken ct = default)
        => await db.PictureVersions.AsNoTracking().Where(v => v.Picture!.UserId == userId && v.Picture.Key == key).OrderByDescending(v => v.Number)
            .Select(v => new VersionRow(v.Number, v.CreateDate, v.Size, v.Width, v.Height, v.Device, v.Small > 0 ? v.Number + "-" + v.Small : null, v.Number == v.Picture!.Version))
            .ToListAsync(ct);

    /// <summary>An older version counts again: as a new one, so nothing is lost.</summary>
    public async Task<SaveStatus> RestoreVersionAsync(long userId, string key, int number, CancellationToken ct = default)
    {
        await using var transaction = await LockAsync(userId, ct);
        if (await FindAsync(userId, key, ct) is not { TrashDate: null } picture
            || await db.PictureVersions.AsNoTracking().FirstOrDefaultAsync(v => v.PictureId == picture.Id && v.Number == number, ct) is not { } version)
        {
            return SaveStatus.Gone;
        }

        var (used, of) = await SpaceAsync(userId, ct);
        if (of is { } limit && used + version.Size > limit)
        {
            return SaveStatus.Full;
        }

        var copy = files.Copy(version.File);
        try
        {
            Add(picture, new PictureVersion { File = copy, Size = version.Size, Width = version.Width, Height = version.Height, Device = version.Device, Small = version.Small });
            var old = await OldVersionsAsync(picture, ct);
            await db.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
            files.Delete(old);
            return SaveStatus.Saved;
        }
        catch
        {
            files.Delete([copy]);
            throw;
        }
    }

    /// <summary>Into the trash (its link ends with it) or out of it again.</summary>
    public async Task<bool> TrashAsync(long userId, string key, bool trash, CancellationToken ct = default)
    {
        if (await db.Pictures.Include(p => p.Link).FirstOrDefaultAsync(p => p.UserId == userId && p.Key == key && p.Version > 0, ct) is not { } picture)
        {
            return false;
        }

        if (trash)
        {
            picture.TrashDate ??= Now;
            if (picture.Link is { } link)
            {
                db.PictureLinks.Remove(link);
            }
        }
        else if (picture.TrashDate is not null)
        {
            picture.TrashDate = null;
            picture.Name = await FreeNameAsync(userId, picture.Name, picture.Id, ct);
        }

        await db.SaveChangesAsync(ct);
        return true;
    }

    /// <summary>For good: one picture of the trash, or all of them.</summary>
    public Task<int> EraseAsync(long userId, string? key, CancellationToken ct = default)
        => EraseAsync(db.Pictures.Where(p => p.UserId == userId && p.TrashDate != null && (key == null || p.Key == key)), ct);

    /// <summary>Everything of an account, before the account itself goes.</summary>
    public Task<int> EraseAllAsync(long userId, CancellationToken ct = default) => EraseAsync(db.Pictures.Where(p => p.UserId == userId), ct);

    private async Task<int> EraseAsync(IQueryable<Picture> pictures, CancellationToken ct)
    {
        var ids = await pictures.Select(p => p.Id).ToListAsync(ct);
        var names = await db.PictureVersions.Where(v => ids.Contains(v.PictureId)).Select(v => v.File).ToListAsync(ct);
        var erased = await db.Pictures.Where(p => ids.Contains(p.Id)).ExecuteDeleteAsync(ct);
        files.Delete(names);
        return erased;
    }

    // ---- the link -----------------------------------------------------------------------------------------------------------------------------------------------

    public Task<LinkInfo?> LinkAsync(long userId, string key, CancellationToken ct = default)
        => db.PictureLinks.AsNoTracking().Where(l => l.Picture!.UserId == userId && l.Picture.Key == key)
            .Select(l => new LinkInfo(l.Token, l.Download, l.UntilDate, l.Views)).FirstOrDefaultAsync(ct);

    /// <summary>Makes the link of a picture or changes it: its address stays. <paramref name="until"/> null = without an end. Null: there is no such picture.</summary>
    public async Task<LinkInfo?> SetLinkAsync(long userId, string key, bool download, DateTime? until, CancellationToken ct = default)
    {
        if (await db.Pictures.Include(p => p.Link).FirstOrDefaultAsync(p => p.UserId == userId && p.Key == key && p.Version > 0 && p.TrashDate == null, ct) is not { } picture)
        {
            return null;
        }

        picture.Link ??= new PictureLink { Token = NewKey(24) };
        picture.Link.Download = download;
        picture.Link.UntilDate = until;
        await db.SaveChangesAsync(ct);
        return new LinkInfo(picture.Link.Token, download, until, picture.Link.Views);
    }

    public async Task<bool> RemoveLinkAsync(long userId, string key, CancellationToken ct = default)
        => await db.PictureLinks.Where(l => l.Picture!.UserId == userId && l.Picture.Key == key).ExecuteDeleteAsync(ct) > 0;

    /// <summary>What the link shows; null when it never was, has ended, or its person may not sign in any more.</summary>
    public async Task<SharedPicture?> SharedAsync(string token, bool count = false, CancellationToken ct = default)
    {
        var now = Now;
        var shared = await db.PictureLinks.AsNoTracking()
            .Where(l => l.Token == token && (l.UntilDate == null || l.UntilDate > now) && l.Picture!.TrashDate == null && l.Picture.User!.IsActive)
            .Select(l => new SharedPicture(
                l.Picture!.Name, l.Picture.User!.DisplayName, l.Picture.Width, l.Picture.Height, l.Download,
                l.Picture.Versions.Where(v => v.Number == l.Picture.Version).Select(v => v.File).First(), l.Picture.Version))
            .FirstOrDefaultAsync(ct);
        if (shared is not null && count)
        {
            await db.PictureLinks.Where(l => l.Token == token).ExecuteUpdateAsync(s => s.SetProperty(l => l.Views, l => l.Views + 1), ct);
        }

        return shared;
    }

    // ---- housekeeping -------------------------------------------------------------------------------------------------------------------------------------------

    /// <summary>Names that were chosen and never used, the trash after its time, and what was left of requests that ended in the middle.</summary>
    public async Task<int> CleanUpAsync(CancellationToken ct = default)
    {
        var (yesterday, trash) = (Now.AddDays(-1), Now.AddDays(-TrashDays));
        files.CleanUp(yesterday);
        await db.Pictures.Where(p => p.Version == 0 && p.CreateDate < yesterday).ExecuteDeleteAsync(ct);
        return await EraseAsync(db.Pictures.Where(p => p.TrashDate < trash), ct);
    }

    /// <summary>Letters nobody can guess (22 for 16 bytes, 32 for 24).</summary>
    public static string NewKey(int bytes) => Convert.ToBase64String(RandomNumberGenerator.GetBytes(bytes)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
