using MatPlatform;

namespace MatPixel.Services;

/// <summary>
/// The address people reach MatPixel under, for links that leave the page (a mail, a shared picture): the one of Administration → Mail, else <c>MAT_PUBLIC_URL</c>, else that of
/// the request.
/// </summary>
public sealed class PublicAddress(AccountService accounts, IConfiguration configuration)
{
    private readonly string? _set = Clean(configuration[MatPlatformSettings.PublicUrlVariable]);

    public async Task<string> OfAsync(HttpContext http) => Clean((await accounts.SettingsAsync()).PublicUrl) ?? _set ?? $"{http.Request.Scheme}://{http.Request.Host}";

    /// <summary>An address with http or https and without a slash at the end; null for anything else.</summary>
    public static string? Clean(string? url)
        => Uri.TryCreate(url?.Trim(), UriKind.Absolute, out var uri) && uri.Scheme is "http" or "https" ? uri.GetLeftPart(UriPartial.Path).TrimEnd('/') : null;
}
