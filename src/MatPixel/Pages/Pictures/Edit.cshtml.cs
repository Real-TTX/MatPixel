using System.Globalization;
using MatPixel.Controls;
using MatPixel.Localization;
using MatPixel.Services;
using MatPixel.Services.Mail;
using MatPixel.Services.Pictures;
using Microsoft.AspNetCore.Mvc;

namespace MatPixel.Pages.Pictures;

/// <summary>One picture: its name, its versions and its link. Open, download, into the trash and out of it again.</summary>
public sealed class EditModel(PictureService pictures, PublicAddress address, MailService mail, LinkMail linkMail, TimeProvider clock) : AppPageModel
{
    [BindProperty(SupportsGet = true)] public string Key { get; set; } = string.Empty;

    [BindProperty] public string Name { get; set; } = string.Empty;

    [BindProperty] public bool Download { get; set; } = true;

    /// <summary>How long the link is good: a number of days, "" = without an end, "keep" = as it is.</summary>
    [BindProperty] public string Days { get; set; } = string.Empty;

    [BindProperty] public string To { get; set; } = string.Empty;

    public PictureRow Picture { get; private set; } = null!;

    public IReadOnlyList<VersionRow> Versions { get; private set; } = [];

    public LinkInfo? Link { get; private set; }

    public string? LinkUrl { get; private set; }

    public bool CanMail { get; private set; }

    public string Zone => Me.TimeZone;

    public List<Choice> DayChoices { get; } = [];

    private CancellationToken Ct => HttpContext.RequestAborted;

    private async Task<bool> LoadAsync()
    {
        if (await pictures.GetAsync(UserId, Key, Ct) is not { } picture)
        {
            return false;
        }

        Picture = picture;
        Versions = await pictures.VersionsAsync(UserId, Key, Ct);
        Link = await pictures.LinkAsync(UserId, Key, Ct);
        LinkUrl = Link is null ? null : $"{await address.OfAsync(HttpContext)}/v/{Link.Token}";
        CanMail = await mail.IsUsableAsync();
        if (Link?.Until is { } until)
        {
            DayChoices.Add(new Choice("keep", Text.T(until > clock.GetUtcNow().UtcDateTime ? "Share.Until.Date" : "Share.Until.Ended", Dates.Stamp(until, Zone))));
        }

        DayChoices.Add(new Choice(string.Empty, Text.T("Share.Until.Never")));
        DayChoices.AddRange(new[] { 7, 30, 90, 365 }.Select(d => new Choice(d.ToString(CultureInfo.InvariantCulture), Text.T("Share.Until.Days", d))));
        return true;
    }

    public async Task<IActionResult> OnGetAsync()
    {
        if (!await LoadAsync())
        {
            return NotFound();
        }

        Name = Picture.Name;
        Download = Link?.Download ?? true;
        Days = Link?.Until is null ? string.Empty : "keep";
        return Page();
    }

    // ---- the pictures and the files (their addresses change with the picture) -------------------------------------------------------------------------------------

    private IActionResult Kept((Stream Stream, string Type)? picture)
    {
        if (picture is not var (stream, type))
        {
            return NotFound();
        }

        Response.Headers.CacheControl = "private,max-age=604800,immutable";
        return File(stream, type);
    }

    public async Task<IActionResult> OnGetSmallAsync(int? number) => Kept(await pictures.OpenSmallAsync(UserId, Key, number, Ct));

    public async Task<IActionResult> OnGetViewAsync()
    {
        Response.Headers.CacheControl = "no-store";
        return await pictures.OpenViewAsync(UserId, Key, Ct) is var (stream, type) ? File(stream, type) : NotFound();
    }

    public async Task<IActionResult> OnGetFileAsync(int? number)
        => await pictures.GetAsync(UserId, Key, Ct) is { } picture && await pictures.OpenAsync(UserId, Key, number, Ct) is { } stream
            ? File(stream, "application/x-matpixel", picture.FileName)
            : NotFound();

    public async Task<IActionResult> OnGetPngAsync()
        => await pictures.GetAsync(UserId, Key, Ct) is { } picture && await pictures.OpenMixedAsync(UserId, Key, Ct) is { } stream ? File(stream, "image/png", picture.Name + ".png") : NotFound();

    // ---- changes --------------------------------------------------------------------------------------------------------------------------------------------------

    private LocalRedirectResult Again(string anchor = "") => LocalRedirect($"/Pictures/Edit/{Uri.EscapeDataString(Key)}{anchor}");

    public async Task<IActionResult> OnPostAsync()
    {
        if (string.IsNullOrWhiteSpace(Name))
        {
            ModelState.AddModelError(nameof(Name), Text.T("Pictures.Name.Required"));
            return await LoadAsync() ? Page() : NotFound();
        }

        if (!await pictures.RenameAsync(UserId, Key, Name, Ct))
        {
            return NotFound();
        }

        Flash(Text.T("Common.Saved"));
        return Again();
    }

    public async Task<IActionResult> OnPostDeleteAsync()
    {
        if (!await pictures.TrashAsync(UserId, Key, true, Ct))
        {
            return NotFound();
        }

        Flash(Text.T("Pictures.Deleted"));
        return LocalRedirect("/Pictures");
    }

    public async Task<IActionResult> OnPostRestoreAsync()
    {
        if (!await pictures.TrashAsync(UserId, Key, false, Ct))
        {
            return NotFound();
        }

        Flash(Text.T("Trash.Restored"));
        return Again();
    }

    public async Task<IActionResult> OnPostEraseAsync()
    {
        await pictures.EraseAsync(UserId, Key, Ct);
        Flash(Text.T("Trash.Erased"));
        return LocalRedirect("/Pictures/Trash");
    }

    public async Task<IActionResult> OnPostVersionAsync(int number)
    {
        switch (await pictures.RestoreVersionAsync(UserId, Key, number, Ct))
        {
            case SaveStatus.Saved:
                Flash(Text.T("Versions.Restored"));
                break;
            case SaveStatus.Full:
                FlashError(Text.T("Pictures.Full"));
                break;
            default:
                return NotFound();
        }

        return Again();
    }

    public async Task<IActionResult> OnPostLinkAsync()
    {
        var until = Days == "keep"
            ? (await pictures.LinkAsync(UserId, Key, Ct))?.Until
            : int.TryParse(Days, NumberStyles.None, CultureInfo.InvariantCulture, out var days) ? clock.GetUtcNow().UtcDateTime.AddDays(Math.Clamp(days, 1, 3650)) : (DateTime?)null;
        if (await pictures.SetLinkAsync(UserId, Key, Download, until, Ct) is null)
        {
            return NotFound();
        }

        Flash(Text.T("Common.Saved"));
        return Again("#link");
    }

    public async Task<IActionResult> OnPostUnlinkAsync()
    {
        await pictures.RemoveLinkAsync(UserId, Key, Ct);
        Flash(Text.T("Share.Ended"));
        return Again("#link");
    }

    public async Task<IActionResult> OnPostMailAsync()
    {
        switch (await linkMail.SendAsync(UserId, Key, To, null, await address.OfAsync(HttpContext), Ct))
        {
            case LinkMailStatus.Sent:
                Flash(Text.T("Share.Sent", To));
                break;
            case LinkMailStatus.Address:
                FlashError(Text.T("Account.Email.Invalid"));
                break;
            case LinkMailStatus.Gone:
                return NotFound();
            default:
                FlashError(Text.T("Mail.Failed"));
                break;
        }

        return Again("#link");
    }
}
