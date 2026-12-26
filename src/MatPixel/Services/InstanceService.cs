using MatPixel.Data;
using MatPixel.Services.Editing;
using MatPixel.Services.Pictures;
using Microsoft.EntityFrameworkCore;

namespace MatPixel.Services;

/// <summary>The numbers of the installation (the platform tiles, the admin page System).</summary>
public sealed record InstanceSnapshot(int Users, int Admins, int ActiveLast7Days, DateTime? LastSignInUtc, int Pictures, long PictureBytes);

/// <summary>The settings of the page System.</summary>
public sealed record InstanceSettings(bool RegistrationOpen, int SpacePerUserMb);

/// <summary>What the housekeeping removed.</summary>
public sealed record CleanUpResult(int Sessions, int Pictures);

/// <summary>
/// The installation as a whole: its numbers, the settings of the system (registration, space), the state of the database and the housekeeping. The admin page System, the
/// platform contract (<c>Platform/MatPixelPlatform</c>) and the background housekeeping go through it, so none of them needs the database itself.
/// </summary>
public sealed class InstanceService(AppDbContext db, AccountService accounts, PictureService pictures, EditSessionService edits)
{
    /// <summary>Can the database be reached (the health check)?</summary>
    public async Task<bool> CanConnectAsync(CancellationToken ct = default)
    {
        try
        {
            return await db.Database.CanConnectAsync(ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            return false;
        }
    }

    /// <summary>The numbers of the installation.</summary>
    public async Task<InstanceSnapshot> SnapshotAsync(CancellationToken ct = default)
    {
        var weekAgo = DateTime.UtcNow.AddDays(-7);
        return new InstanceSnapshot(
            Users: await db.Users.CountAsync(u => u.IsActive, ct),
            Admins: await db.Users.CountAsync(u => u.IsActive && u.Role == UserRole.Admin, ct),
            ActiveLast7Days: await db.Sessions.Where(s => s.LastSeenDate >= weekAgo).Select(s => s.UserId).Distinct().CountAsync(ct),
            LastSignInUtc: await db.Users.MaxAsync(u => u.LastLoginDate, ct),
            Pictures: await db.Pictures.CountAsync(p => p.Version > 0 && p.TrashDate == null, ct),
            PictureBytes: await db.PictureVersions.SumAsync(v => v.Size, ct));
    }

    /// <summary>Has anybody registered yet?</summary>
    public Task<bool> AnyUserAsync() => accounts.AnyUserAsync();

    /// <summary>Where the data is: <c>PostgreSQL host:port/database</c> (for the admin page; never in the platform API).</summary>
    public string DatabaseName()
    {
        var cs = new Npgsql.NpgsqlConnectionStringBuilder(db.Database.GetConnectionString());
        return $"PostgreSQL {cs.Host}:{cs.Port}/{cs.Database}";
    }

    /// <summary>The largest space an administrator can set for an account (100 TB).</summary>
    public const int MaxSpaceMb = 100 * 1024 * 1024;

    public async Task<InstanceSettings> SettingsAsync()
    {
        var s = await accounts.SettingsAsync();
        return new InstanceSettings(s.RegistrationOpen, s.SpacePerUserMb);
    }

    public async Task SaveSettingsAsync(InstanceSettings settings)
    {
        var s = await accounts.SettingsAsync();
        s.RegistrationOpen = settings.RegistrationOpen;
        s.SpacePerUserMb = Math.Clamp(settings.SpacePerUserMb, 0, MaxSpaceMb);
        await db.SaveChangesAsync();
    }

    /// <summary>The housekeeping: ended and old sessions go, the trash after its time, names that were never used, edit sessions and links for a password that ended.</summary>
    public async Task<CleanUpResult> CleanUpAsync(CancellationToken ct = default)
    {
        var limit = DateTime.UtcNow.AddDays(-1);
        await edits.CleanUpAsync(ct);
        await db.PasswordResets.Where(r => r.ExpiresDate < limit).ExecuteDeleteAsync(ct);
        return new CleanUpResult(
            await db.Sessions.Where(s => s.IsRevoked || s.ExpiresDate < limit).ExecuteDeleteAsync(ct),
            await pictures.CleanUpAsync(ct));
    }
}
