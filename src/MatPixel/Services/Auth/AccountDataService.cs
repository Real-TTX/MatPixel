using System.Text.Json;
using System.Text.Json.Serialization;
using MatPixel.Data;
using MatPixel.Services.Pictures;
using Microsoft.EntityFrameworkCore;

namespace MatPixel.Services.Auth;

/// <summary>
/// The data of a person under the GDPR: the export of everything that is about them (Art. 15 and 20, a JSON file), and the erasure of the account (Art. 17).
/// The export holds the account, its settings, its sessions and devices and the list of its pictures (the files themselves are downloaded in My pictures), and no secret: no
/// password hash, no token of a session or a link, no ID token.
/// </summary>
public sealed class AccountDataService(AppDbContext db, PictureService pictures)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
        Converters = { new JsonStringEnumConverter() },
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        MaxDepth = 1024,
    };

    /// <summary>The export as JSON (UTF-8).</summary>
    public async Task<byte[]> ExportAsync(long userId, CancellationToken ct = default)
    {
        var user = await db.Users.AsNoTracking().FirstAsync(u => u.Id == userId, ct);
        var export = new
        {
            Format = "MatPixel export 1",
            ExportedAt = DateTime.UtcNow,
            Account = new
            {
                user.Email,
                user.DisplayName,
                user.Role,
                user.TimeZone,
                user.Language,
                user.Theme,
                user.Scheme,
                user.CreateDate,
                user.LastLoginDate,
                LinkedWithMatIdentity = user.ExternalSubject != null,
            },
            Sessions = await db.Sessions.AsNoTracking().Where(s => s.UserId == userId)
                .Select(s => new { s.CreateDate, s.LastSeenDate, s.ExpiresDate, s.IsRevoked, s.UserAgent, s.IpAddress }).ToListAsync(ct),
            Devices = await db.Devices.AsNoTracking().Where(d => d.UserId == userId)
                .Select(d => new { d.DeviceName, d.Client, d.CreateDate, d.LastUsedDate, d.LastIpAddress }).ToListAsync(ct),
            Pictures = await db.Pictures.AsNoTracking().Where(p => p.UserId == userId && p.Version > 0).OrderBy(p => p.Id)
                .Select(p => new { p.Name, p.Width, p.Height, p.Size, p.Version, p.CreateDate, p.SavedDate, p.TrashDate, HasLink = p.Link != null }).ToListAsync(ct),
            EditorSettings = user.EditorSettings is { } settings ? JsonSerializer.Deserialize<JsonElement>(settings) : (JsonElement?)null,
        };

        return JsonSerializer.SerializeToUtf8Bytes(export, Json);
    }

    /// <summary>Erases the account for good, with its pictures, sessions and devices. The caller checks the password and that it is not the last administrator.</summary>
    public async Task EraseAsync(long userId, CancellationToken ct = default)
    {
        await pictures.EraseAllAsync(userId, ct);
        await db.Users.IgnoreQueryFilters().Where(u => u.Id == userId).ExecuteDeleteAsync(ct);
    }

    /// <summary>Is the person the last active administrator (who must not go, or nobody can run the installation)?</summary>
    public async Task<bool> IsLastAdminAsync(long userId)
        => await db.Users.AnyAsync(u => u.Id == userId && u.Role == UserRole.Admin && u.IsActive)
           && !await db.Users.AnyAsync(u => u.Id != userId && u.Role == UserRole.Admin && u.IsActive);
}
