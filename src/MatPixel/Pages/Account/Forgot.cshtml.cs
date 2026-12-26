using MatPixel.Localization;
using MatPixel.Services;
using MatPixel.Services.Auth;
using MatPixel.Services.Mail;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.AspNetCore.RateLimiting;

namespace MatPixel.Pages.Account;

/// <summary>"Forgot password": the answer is the same whether there is an account or not, and the mail goes out in the background.</summary>
[EnableRateLimiting("signin")]
public sealed class ForgotModel(PasswordResetService resets, MailQueue queue) : PageModel
{
    [BindProperty] public string Email { get; set; } = string.Empty;

    public bool Sent { get; private set; }

    public async Task<IActionResult> OnGetAsync() => await resets.IsAvailableAsync() ? Page() : NotFound();

    public async Task<IActionResult> OnPostAsync()
    {
        if (!await resets.IsAvailableAsync())
        {
            return NotFound();
        }

        if (!AccountService.IsEmail(Email))
        {
            ModelState.AddModelError(nameof(Email), Text.T("Account.Email.Invalid"));
            return Page();
        }

        var (email, language) = (Email, Languages.Current);
        queue.Add((services, ct) => services.GetRequiredService<PasswordResetService>().SendAsync(email, language, ct));
        Sent = true;
        return Page();
    }
}
