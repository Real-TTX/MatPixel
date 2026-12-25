using MatPixel.Data;
using Microsoft.EntityFrameworkCore;

namespace MatPixel.Services;

/// <summary>The numbers of the installation (the platform tiles, the admin page System).</summary>
public sealed record InstanceSnapshot(int Users, int Admins, int ActiveLast7Days, DateTime? LastSignInUtc);

/// <summary>What the housekeeping removed.</summary>
public sealed record CleanUpResult(int Sessions);

/// <summary>
/// The installation as a whole: its numbers, the setting of the system (registration), the state of the database and the housekeeping. The admin page System, the
/// platform contract (<c>Platform/MatPixelPlatform</c>) and the background housekeeping go through it, so none of them needs the database itself.
/// </summary>
public sealed class InstanceService(AppDbContext db, AccountService accounts)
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
            LastSignInUtc: await db.Users.MaxAsync(u => u.LastLoginDate, ct));
    }

    /// <summary>Has anybody registered yet?</summary>
    public Task<bool> AnyUserAsync() => accounts.AnyUserAsync();

    /// <summary>Where the data is: <c>PostgreSQL host:port/database</c> (for the admin page; never in the platform API).</summary>
    public string DatabaseName()
    {
        var cs = new Npgsql.NpgsqlConnectionStringBuilder(db.Database.GetConnectionString());
        return $"PostgreSQL {cs.Host}:{cs.Port}/{cs.Database}";
    }

    /// <summary>Whether sign-up is open.</summary>
    public async Task<bool> RegistrationOpenAsync() => (await accounts.SettingsAsync()).RegistrationOpen;

    /// <summary>Opens or closes sign-up.</summary>
    public async Task SaveRegistrationOpenAsync(bool open)
    {
        (await accounts.SettingsAsync()).RegistrationOpen = open;
        await db.SaveChangesAsync();
    }

    /// <summary>The housekeeping: ended and old sessions go.</summary>
    public async Task<CleanUpResult> CleanUpAsync(CancellationToken ct = default)
    {
        var limit = DateTime.UtcNow.AddDays(-1);
        return new CleanUpResult(await db.Sessions.Where(s => s.IsRevoked || s.ExpiresDate < limit).ExecuteDeleteAsync(ct));
    }
}
