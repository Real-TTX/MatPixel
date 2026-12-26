using MatPixel.Data;
using MatPixel.Localization;
using MatPixel.Services.Pictures;
using Microsoft.EntityFrameworkCore;

namespace MatPixel.Services.Mail;

public enum LinkMailStatus
{
    Sent,
    Address,
    Gone,
    Failed,
}

/// <summary>The link of a picture by mail, from the person who has it: their name and address are in it, so nobody writes under a foreign one.</summary>
public sealed class LinkMail(AppDbContext db, PictureService pictures, MailService mail)
{
    public const int MaxText = 1000;

    public async Task<LinkMailStatus> SendAsync(long userId, string key, string? to, string? text, string address, CancellationToken ct = default)
    {
        if (!AccountService.IsEmail(to))
        {
            return LinkMailStatus.Address;
        }

        if (await pictures.GetAsync(userId, key, ct) is not { Trashed: null } picture || await pictures.LinkAsync(userId, key, ct) is not { } link)
        {
            return LinkMailStatus.Gone;
        }

        var person = await db.Users.AsNoTracking().Where(u => u.Id == userId).Select(u => new { u.DisplayName, u.Email }).FirstAsync(ct);
        var words = (text ?? string.Empty).Trim();
        var content = new MailContent(
            to!.Trim(),
            Text.T("Share.Mail.Subject", person.DisplayName, picture.Name),
            [Text.T("Share.Mail.Text", person.DisplayName, person.Email, picture.Name), words.Length > MaxText ? words[..MaxText] : words],
            $"{address}/v/{link.Token}",
            Text.T("Share.Mail.Button"));
        return await mail.SendAsync(content, ct: ct) ? LinkMailStatus.Sent : LinkMailStatus.Failed;
    }
}
