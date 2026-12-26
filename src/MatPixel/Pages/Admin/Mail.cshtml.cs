using MatPixel.Controls;
using MatPixel.Localization;
using MatPixel.Services;
using MatPixel.Services.Mail;
using MatPlatform;
using Microsoft.AspNetCore.Mvc;

namespace MatPixel.Pages.Admin;

/// <summary>The server the mails go through (links of pictures, a forgotten password) and the address the links in them begin with.</summary>
public sealed class MailModel(MailService mail, AccountService accounts, MatSmtpSettings matSmtp) : AppPageModel
{
    [BindProperty] public string PublicUrl { get; set; } = string.Empty;

    [BindProperty] public string Host { get; set; } = string.Empty;

    [BindProperty] public int Port { get; set; } = 587;

    [BindProperty] public string Security { get; set; } = "starttls";

    [BindProperty] public string UserName { get; set; } = string.Empty;

    [BindProperty] public string Password { get; set; } = string.Empty;

    [BindProperty] public string FromAddress { get; set; } = string.Empty;

    [BindProperty] public string FromName { get; set; } = string.Empty;

    /// <summary>MatSMTP sets the server: the sentence that says so.</summary>
    public string? Fixed { get; private set; }

    public bool HasPassword { get; private set; }

    public bool Usable { get; private set; }

    public List<Choice> Securities { get; } = [new("starttls", "STARTTLS (587)"), new("tls", "TLS (465)"), new("none", Text.T("Mail.Security.None"))];

    private async Task PrepareAsync()
    {
        Fixed = matSmtp.Describe(Languages.Current);
        HasPassword = (await accounts.SettingsAsync()).MailPasswordProtected is not null;
        Usable = await mail.IsUsableAsync();
    }

    public async Task OnGetAsync()
    {
        var s = await accounts.SettingsAsync();
        PublicUrl = s.PublicUrl ?? $"{Request.Scheme}://{Request.Host}";
        (Host, Port, Security, UserName) = (s.MailHost ?? string.Empty, s.MailPort, s.MailSecurity, s.MailUserName ?? string.Empty);
        (FromAddress, FromName) = (s.MailFromAddress ?? string.Empty, s.MailFromName ?? string.Empty);
        await PrepareAsync();
    }

    public async Task<IActionResult> OnPostAsync()
    {
        var errors = await mail.SaveAsync(new MailInput(Host, Port, Security, UserName, Password, FromAddress, FromName, PublicUrl), HttpContext.RequestAborted);
        if (errors.Count > 0)
        {
            errors.ForEach(e => ModelState.AddModelError(e.Field, e.Message));
            await PrepareAsync();
            return Page();
        }

        Flash(Text.T("Common.Saved"));
        return LocalRedirect("/Admin/Mail");
    }

    /// <summary>A mail to the administrator with the settings as they are saved.</summary>
    public async Task<IActionResult> OnPostTestAsync()
    {
        var to = Me.Snapshot!.Email;
        string? problem = null;
        if (await mail.SendAsync(new MailContent(to, Text.T("Mail.Test.Subject"), [Text.T("Mail.Test.Text")]), p => problem = p, HttpContext.RequestAborted))
        {
            Flash(Text.T("Share.Sent", to));
        }
        else
        {
            FlashError(Text.T("Mail.Test.Failed", problem ?? string.Empty));
        }

        return LocalRedirect("/Admin/Mail");
    }
}
