using System.Text.Json;
using MatPixel.Services;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace MatPixel.Pages;

/// <summary>
/// The editor. It needs no account: the pictures are opened, edited and kept on the device, the server only delivers the page and its scripts.
/// </summary>
public sealed class EditorModel(CurrentUser me, AccountService accounts) : PageModel
{
    // the default encoder writes "<" as \u003C, so the block cannot close itself
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>What the scripts need to know: who is signed in (or nobody), whether somebody may register, the version.</summary>
    public string ConfigJson { get; private set; } = "{}";

    public async Task OnGetAsync()
    {
        var user = me.Snapshot;
        ConfigJson = JsonSerializer.Serialize(
            new
            {
                version = AppInfo.Version,
                user = user is null ? null : new { name = user.DisplayName, email = user.Email, theme = user.Theme, admin = me.IsAdmin },
                canRegister = user is null && (!await accounts.AnyUserAsync() || (await accounts.SettingsAsync()).RegistrationOpen),
            },
            Json);
    }
}
