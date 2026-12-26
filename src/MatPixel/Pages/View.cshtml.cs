using MatPixel.Services;
using MatPixel.Services.Pictures;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace MatPixel.Pages;

/// <summary>The link of a picture (<c>/v/{token}</c>): whoever has the address sees the picture as it was saved last. No account, no other way from here to anything else.</summary>
public sealed class ViewModel(PictureService pictures, PictureFiles files) : PageModel
{
    [BindProperty(SupportsGet = true)] public string Token { get; set; } = string.Empty;

    public SharedPicture? Picture { get; private set; }

    private CancellationToken Ct => HttpContext.RequestAborted;

    public async Task OnGetAsync()
    {
        Response.Headers.CacheControl = "no-store";
        Picture = await pictures.SharedAsync(Token, count: true, Ct);
        if (Picture is null)
        {
            Response.StatusCode = StatusCodes.Status410Gone;
        }
    }

    public async Task<IActionResult> OnGetPictureAsync()
    {
        // never kept: the link may end at any time
        Response.Headers.CacheControl = "no-store";
        return await pictures.SharedAsync(Token, ct: Ct) is { } picture && files.OpenView(picture.File) is var (stream, type) ? File(stream, type) : NotFound();
    }

    public async Task<IActionResult> OnGetDownloadAsync()
    {
        Response.Headers.CacheControl = "no-store";
        return await pictures.SharedAsync(Token, ct: Ct) is { Download: true } picture && files.OpenMixed(picture.File) is var (stream, _) ? File(stream, "image/png", picture.Name + ".png") : NotFound();
    }
}
