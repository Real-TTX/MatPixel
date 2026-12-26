using MatPixel.Data;
using MatPixel.Localization;
using MatPixel.Services.Mail;
using MatPixel.Services.Pictures;
using MatPlatform;
using Microsoft.EntityFrameworkCore;

namespace MatPixel.Services.Auth;

/// <summary>
/// "Forgot password": a link by mail, good once and for one hour. Whoever asks learns nothing about whether there is an account. The link starts with the address an
/// administrator chose, never with the one of the request (somebody could send a foreign one along).
/// </summary>
public sealed class PasswordResetService(AppDbContext db, AccountService accounts, PasswordService passwords, SessionService sessions, MailService mail, IConfiguration configuration, TimeProvider clock)
{
    private static readonly TimeSpan Lifetime = TimeSpan.FromHours(1);

    private async Task<string?> AddressAsync()
        => PublicAddress.Clean((await accounts.SettingsAsync()).PublicUrl) ?? PublicAddress.Clean(configuration[MatPlatformSettings.PublicUrlVariable]);

    /// <summary>Is there a server for mails and an address for the link?</summary>
    public async Task<bool> IsAvailableAsync() => await AddressAsync() is not null && await mail.IsUsableAsync();

    /// <summary>Sends the link when the account exists (called in the background).</summary>
    public async Task SendAsync(string email, string language, CancellationToken ct)
    {
        email = AccountService.Normalize(email);
        var user = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Email == email && u.IsActive, ct);
        if (user is null || await AddressAsync() is not { } address)
        {
            return;
        }

        var now = clock.GetUtcNow().UtcDateTime;
        await db.PasswordResets.Where(r => r.UserId == user.Id || r.ExpiresDate < now).ExecuteDeleteAsync(ct);
        var token = PictureService.NewKey(32);
        db.PasswordResets.Add(new PasswordReset { UserId = user.Id, CreateUserId = user.Id, TokenHash = MatDeviceSignIn.Hash(token), ExpiresDate = now + Lifetime });
        await db.SaveChangesAsync(ct);

        var content = Languages.In(user.Language.Length > 0 ? user.Language : language, () => new MailContent(
            user.Email, Text.T("Forgot.Mail.Subject"), [Text.T("Forgot.Mail.Text", user.DisplayName)], $"{address}/Account/Reset?token={token}", Text.T("Forgot.Mail.Button")));
        await mail.SendAsync(content, ct: ct);
    }

    private Task<PasswordReset?> FindAsync(string? token, CancellationToken ct)
    {
        var (hash, now) = (MatDeviceSignIn.Hash(token ?? string.Empty), clock.GetUtcNow().UtcDateTime);
        return db.PasswordResets.Include(r => r.User).FirstOrDefaultAsync(r => r.TokenHash == hash && r.ExpiresDate > now && r.User!.IsActive, ct);
    }

    public async Task<bool> IsValidAsync(string? token, CancellationToken ct = default) => await FindAsync(token, ct) is not null;

    /// <summary>Sets the new password and ends every session of the person. The error names a field; an empty field name: the link is not good any more.</summary>
    public async Task<FieldError?> ResetAsync(string? token, string password, string repeat, CancellationToken ct = default)
    {
        if (await FindAsync(token, ct) is not { User: { } user } reset)
        {
            return new FieldError(string.Empty, Text.T("Forgot.Expired"));
        }

        if (PasswordService.Check(password, user.Email) is { } problem)
        {
            return new FieldError("New", problem);
        }

        if (password != repeat)
        {
            return new FieldError("Repeat", Text.T("Password.Mismatch"));
        }

        user.PasswordHash = passwords.Hash(password);
        user.FailedLogins = 0;
        user.LockoutUntil = null;
        db.PasswordResets.Remove(reset);
        await db.SaveChangesAsync(ct);
        await sessions.RevokeAllAsync(user.Id);
        return null;
    }
}
