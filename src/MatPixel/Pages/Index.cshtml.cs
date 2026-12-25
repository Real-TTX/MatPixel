using MatPixel.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace MatPixel.Pages;

/// <summary>The start page: for a visitor what MatPixel is, for a signed-in person straight to the editor.</summary>
public sealed class IndexModel(CurrentUser me) : PageModel
{
    public IActionResult OnGet() => me.IsAuthenticated ? LocalRedirect("/Editor") : Page();
}
