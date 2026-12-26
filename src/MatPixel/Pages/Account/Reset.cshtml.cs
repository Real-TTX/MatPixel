using MatPixel.Localization;
using MatPixel.Services.Auth;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.AspNetCore.RateLimiting;

namespace MatPixel.Pages.Account;

/// <summary>The page behind the link of the mail: a new password, once.</summary>
[EnableRateLimiting("signin")]
public sealed class ResetModel(PasswordResetService resets) : PageModel
{
    [BindProperty(SupportsGet = true)] public string Token { get; set; } = string.Empty;

    [BindProperty] public string New { get; set; } = string.Empty;

    [BindProperty] public string Repeat { get; set; } = string.Empty;

    public bool Valid { get; private set; }

    public async Task OnGetAsync()
    {
        // the address with the token goes nowhere else
        Response.Headers["Referrer-Policy"] = "no-referrer";
        Response.Headers.CacheControl = "no-store";
        Valid = await resets.IsValidAsync(Token, HttpContext.RequestAborted);
    }

    public async Task<IActionResult> OnPostAsync()
    {
        if (await resets.ResetAsync(Token, New, Repeat, HttpContext.RequestAborted) is { } error)
        {
            Valid = error.Field.Length > 0;
            if (Valid)
            {
                ModelState.AddModelError(error.Field, error.Message);
            }

            return Page();
        }

        TempData["Flash"] = Text.T("Password.Changed");
        return LocalRedirect("/Account/Login?local=1");
    }
}
