using System.Net;
using System.Text;
using System.Threading.Channels;
using MailKit.Net.Smtp;
using MailKit.Security;
using MatPixel.Data;
using MatPixel.Localization;
using MatPlatform;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using MimeKit;

namespace MatPixel.Services.Mail;

/// <summary>The server the mails go through, complete.</summary>
public sealed record MailServer(string Host, int Port, string Security, string? UserName, string? Password, string FromAddress, string FromName);

/// <summary>The form of Administration → Mail. <see cref="Password"/> empty = keep the one that is there.</summary>
public sealed record MailInput(string Host, int Port, string Security, string UserName, string Password, string FromAddress, string FromName, string PublicUrl);

/// <summary>A finished mail: one headline in the subject, paragraphs and one link.</summary>
public sealed record MailContent(string To, string Subject, IReadOnlyList<string> Paragraphs, string? Link = null, string? LinkText = null);

/// <summary>
/// Mail (docs/SERVER.md): through MatSMTP when its variables are set, else through the server of Administration → Mail, else not at all (<see cref="ServerAsync"/> is null and
/// nothing offers one). What a person wrote is encoded in the body and flattened in the headers.
/// </summary>
public sealed class MailService(AccountService accounts, AppDbContext db, MatSmtpSettings matSmtp, IDataProtectionProvider protection, ILogger<MailService> logger)
{
    public static readonly IReadOnlyList<string> Securities = ["starttls", "tls", "none"];

    private readonly IDataProtector _secrets = protection.CreateProtector("MatPixel.Mail.Password");

    /// <summary>MatSMTP sets the server: the own settings are only shown.</summary>
    public bool IsFixed => matSmtp.IsConfigured;

    public async Task<MailServer?> ServerAsync()
    {
        if (matSmtp.IsConfigured)
        {
            return new MailServer(matSmtp.Host!, matSmtp.Port, matSmtp.TlsName, matSmtp.Username, matSmtp.Password, matSmtp.FromAddress ?? "matpixel@localhost", Ui.AppName);
        }

        var s = await accounts.SettingsAsync();
        return string.IsNullOrWhiteSpace(s.MailHost) || string.IsNullOrWhiteSpace(s.MailFromAddress)
            ? null
            : new MailServer(s.MailHost, s.MailPort, s.MailSecurity, s.MailUserName, Unprotect(s.MailPasswordProtected), s.MailFromAddress, string.IsNullOrWhiteSpace(s.MailFromName) ? Ui.AppName : s.MailFromName);
    }

    public async Task<bool> IsUsableAsync() => await ServerAsync() is not null;

    /// <summary>Checks and saves the form; the errors name its fields.</summary>
    public async Task<List<FieldError>> SaveAsync(MailInput input, CancellationToken ct = default)
    {
        var errors = new List<FieldError>();
        if (input.PublicUrl.Length > 0 && PublicAddress.Clean(input.PublicUrl) is null)
        {
            errors.Add(new FieldError(nameof(MailInput.PublicUrl), Text.T("Mail.PublicUrl.Invalid")));
        }

        var on = !IsFixed && input.Host.Trim().Length > 0;
        if (on && (Uri.CheckHostName(input.Host.Trim()) == UriHostNameType.Unknown || input.Host.Length > 200))
        {
            errors.Add(new FieldError(nameof(MailInput.Host), Text.T("Mail.Host.Invalid")));
        }

        if (on && input.Port is < 1 or > 65535)
        {
            errors.Add(new FieldError(nameof(MailInput.Port), Text.T("Mail.Port.Invalid")));
        }

        if (on && !AccountService.IsEmail(input.FromAddress))
        {
            errors.Add(new FieldError(nameof(MailInput.FromAddress), Text.T("Mail.From.Invalid")));
        }

        if (errors.Count > 0)
        {
            return errors;
        }

        var s = await accounts.SettingsAsync();
        s.PublicUrl = PublicAddress.Clean(input.PublicUrl);
        if (!IsFixed)
        {
            // a new server never gets the password of the old one
            var other = !string.Equals(s.MailHost, input.Host.Trim(), StringComparison.OrdinalIgnoreCase);
            s.MailHost = Trim(input.Host, 200);
            s.MailPort = input.Port is < 1 or > 65535 ? 587 : input.Port;
            s.MailSecurity = Securities.Contains(input.Security) ? input.Security : "starttls";
            s.MailUserName = Trim(input.UserName, 200);
            s.MailFromAddress = Trim(input.FromAddress, 254);
            s.MailFromName = Trim(input.FromName, 120);
            s.MailPasswordProtected = input.Password.Length > 0 ? _secrets.Protect(input.Password) : other || s.MailUserName is null ? null : s.MailPasswordProtected;
        }

        await db.SaveChangesAsync(ct);
        return errors;
    }

    /// <summary>Sends a mail now. False when there is no server or it did not take the mail (the reason is in the log and in <paramref name="problem"/>).</summary>
    public async Task<bool> SendAsync(MailContent mail, Action<string>? problem = null, CancellationToken ct = default)
    {
        if (await ServerAsync() is not { } server)
        {
            problem?.Invoke(Text.T("Mail.NotSet"));
            return false;
        }

        try
        {
            using var client = new SmtpClient { Timeout = 30_000 };
            await client.ConnectAsync(server.Host, server.Port, server.Security switch { "tls" => SecureSocketOptions.SslOnConnect, "none" => SecureSocketOptions.None, _ => SecureSocketOptions.StartTls }, ct);
            if (!string.IsNullOrEmpty(server.UserName))
            {
                await client.AuthenticateAsync(server.UserName, server.Password ?? string.Empty, ct);
            }

            await client.SendAsync(Compose(server, mail), ct);
            await client.DisconnectAsync(true, ct);
            return true;
        }
        catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            logger.LogWarning(ex, "A mail could not be sent through {Host}:{Port}", server.Host, server.Port);
            problem?.Invoke(ex.Message);
            return false;
        }
    }

    public static MimeMessage Compose(MailServer server, MailContent mail)
    {
        var message = new MimeMessage();
        message.From.Add(new MailboxAddress(Line(server.FromName), server.FromAddress));
        message.To.Add(new MailboxAddress(string.Empty, mail.To));
        message.Subject = Line(mail.Subject);
        var text = new StringBuilder();
        var html = new StringBuilder("<div style=\"font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.5;color:#1c1718\">");
        foreach (var paragraph in mail.Paragraphs.Select(p => p.ReplaceLineEndings("\n").Trim()).Where(p => p.Length > 0))
        {
            text.Append(paragraph).Append("\n\n");
            html.Append("<p>").Append(WebUtility.HtmlEncode(paragraph).Replace("\n", "<br>", StringComparison.Ordinal)).Append("</p>");
        }

        if (mail.Link is { } link)
        {
            text.Append(link).Append("\n\n");
            html.Append("<p><a href=\"").Append(WebUtility.HtmlEncode(link)).Append("\" style=\"display:inline-block;padding:10px 18px;border-radius:8px;background:#ff5470;color:#2b0710;text-decoration:none;font-weight:600\">")
                .Append(WebUtility.HtmlEncode(mail.LinkText ?? link)).Append("</a></p>");
        }

        text.Append(Ui.AppName);
        html.Append("<p style=\"font-size:13px;color:#7a6c6f\">").Append(Ui.AppName).Append("</p></div>");
        message.Body = new BodyBuilder { TextBody = text.ToString(), HtmlBody = html.ToString() }.ToMessageBody();
        return message;
    }

    /// <summary>A value for a header: one line, at most 150 letters.</summary>
    private static string Line(string value)
    {
        var flat = new string([.. value.Select(c => char.IsControl(c) || c is '\u2028' or '\u2029' ? ' ' : c)]).Trim();
        return flat.Length > 150 ? flat[..150] : flat;
    }

    private string? Unprotect(string? value)
    {
        try
        {
            return string.IsNullOrEmpty(value) ? null : _secrets.Unprotect(value);
        }
        catch (System.Security.Cryptography.CryptographicException)
        {
            // the keys of the volume are others than those it was written with: the password has to be typed again
            return null;
        }
    }

    private static string? Trim(string text, int max)
    {
        var clean = text.Trim();
        return clean.Length == 0 ? null : clean.Length > max ? clean[..max] : clean;
    }
}

/// <summary>Mails nobody waits for: the answer of a page must not tell by its duration whether an account exists.</summary>
public sealed class MailQueue(IServiceScopeFactory scopes, ILogger<MailQueue> logger) : BackgroundService
{
    private readonly Channel<Func<IServiceProvider, CancellationToken, Task>> _jobs = Channel.CreateBounded<Func<IServiceProvider, CancellationToken, Task>>(new BoundedChannelOptions(200) { FullMode = BoundedChannelFullMode.DropWrite });

    public void Add(Func<IServiceProvider, CancellationToken, Task> job) => _jobs.Writer.TryWrite(job);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var job in _jobs.Reader.ReadAllAsync(stoppingToken))
        {
            try
            {
                using var scope = scopes.CreateScope();
                await job(scope.ServiceProvider, stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogWarning(ex, "A mail in the background failed.");
            }
        }
    }
}
