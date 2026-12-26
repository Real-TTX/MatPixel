using System.Globalization;
using System.Security.Claims;
using MatPixel.Data;
using MatPlatform;
using Microsoft.EntityFrameworkCore;

namespace MatPixel.Services.Auth;

/// <summary>The programs people connected (<see cref="UserDevice"/>), for the sign-in of devices from MatPlatform. A key acts as its person, as they are at that request.</summary>
public sealed class DeviceStore(AppDbContext db) : IMatDeviceStore
{
    public async Task<MatDeviceAccount?> AccountAsync(string userId, CancellationToken ct)
    {
        if (!TryId(userId, out var id) || await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == id && u.IsActive, ct) is not { } user)
        {
            return null;
        }

        var identity = new ClaimsIdentity(
            [new Claim(ClaimTypes.NameIdentifier, userId), new Claim(ClaimTypes.Name, user.Email), new Claim(ClaimTypes.GivenName, user.DisplayName), new Claim(ClaimTypes.Role, user.Role.ToString())],
            MatDeviceSignIn.Scheme);
        return new MatDeviceAccount(userId, user.DisplayName, user.Email, new ClaimsPrincipal(identity));
    }

    public async Task AddAsync(MatDevice device, string keyHash, CancellationToken ct)
    {
        var userId = long.Parse(device.UserId, CultureInfo.InvariantCulture);
        db.Devices.Add(new UserDevice
        {
            UserId = userId, CreateUserId = userId, KeyHash = keyHash, Client = device.Client, DeviceName = device.DeviceName, LastUsedDate = device.LastUsed?.UtcDateTime, LastIpAddress = device.LastAddress,
        });
        await db.SaveChangesAsync(ct);
    }

    public async Task<MatDevice?> FindAsync(string keyHash, CancellationToken ct)
        => await db.Devices.AsNoTracking().FirstOrDefaultAsync(d => d.KeyHash == keyHash, ct) is { } device ? Shape(device) : null;

    public async Task<IReadOnlyList<MatDevice>> ListAsync(string userId, CancellationToken ct)
        => TryId(userId, out var id) ? [.. (await db.Devices.AsNoTracking().Where(d => d.UserId == id).OrderByDescending(d => d.CreateDate).ToListAsync(ct)).Select(Shape)] : [];

    public async Task<bool> RemoveAsync(string userId, string id, CancellationToken ct)
        => TryId(userId, out var owner) && TryId(id, out var device) && await db.Devices.Where(d => d.Id == device && d.UserId == owner).ExecuteDeleteAsync(ct) > 0;

    public async Task TouchAsync(string id, DateTimeOffset now, string? address, CancellationToken ct)
    {
        if (TryId(id, out var device))
        {
            DateTime? used = now.UtcDateTime;
            await db.Devices.Where(d => d.Id == device).ExecuteUpdateAsync(set => set.SetProperty(d => d.LastUsedDate, used).SetProperty(d => d.LastIpAddress, address), ct);
        }
    }

    private static MatDevice Shape(UserDevice d) => new(
        d.Id.ToString(CultureInfo.InvariantCulture), d.UserId.ToString(CultureInfo.InvariantCulture), d.Client, d.DeviceName,
        new DateTimeOffset(d.CreateDate, TimeSpan.Zero), d.LastUsedDate is { } used ? new DateTimeOffset(used, TimeSpan.Zero) : null, d.LastIpAddress);

    private static bool TryId(string text, out long id) => long.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out id);
}
