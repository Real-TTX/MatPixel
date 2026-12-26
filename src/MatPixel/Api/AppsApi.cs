using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using MatPixel.Data;
using MatPixel.Localization;
using MatPixel.Services;
using MatPixel.Services.Editing;
using MatPixel.Services.Mail;
using MatPixel.Services.Pictures;
using MatPlatform;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.EntityFrameworkCore;

namespace MatPixel.Api;

/// <summary>
/// <c>/api/apps/v1</c> (docs/SERVER.md): the pictures of a person for the editor in the browser (its cookie and the header <c>X-MatPixel</c>) and for programs (the key of a
/// device). The requests and their words are those of docs/HOST.md; a path, a field or a word is only ever added. Every answer that is not 2xx is <c>{ "error": "code" }</c>.
/// </summary>
public static class AppsApi
{
    public const string Root = "/api/apps/v1";

    /// <summary>The one place this server has.</summary>
    private const string Mine = "mine";

    /// <summary>A page of another site cannot send this header without asking first, and nobody answers that question here.</summary>
    private const string Header = "X-MatPixel";

    private const string MailLimit = "apps-mail";

    private const int MaxSettings = 64 * 1024;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private sealed record KeysBody(IReadOnlyList<string>? Keys);

    private sealed record SaveAsBody(string? Name, string? Folder);

    private sealed record LinkBody(bool? Download, int? Days);

    private sealed record MailBody(string? To, string? Text);

    private sealed record SettingsBody(JsonElement Value);

    /// <summary>A file as docs/HOST.md writes it. <c>Edit</c> is only there for a picture of another app.</summary>
    private sealed record FileShape(string Id, string Name, string Folder, string Stamp, long Size)
    {
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public object? Place { get; init; }

        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public object? Edit { get; init; }
    }

    public static IServiceCollection AddAppsApi(this IServiceCollection services) => services.AddRateLimiter(o => o.AddPolicy(MailLimit, http => RateLimitPartition.GetFixedWindowLimiter(
        http.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? http.Request.Headers.Authorization.ToString(),
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromHours(1), QueueLimit = 0 })));

    public static void MapAppsApi(this IEndpointRouteBuilder app)
    {
        // the sign-in is checked by Person below: a program gets a status and a code, never the page of the sign-in
        var api = app.MapGroup(Root).AllowAnonymous().DisableAntiforgery().AddEndpointFilter(NoStore);
        MapEdits(api.MapGroup("/edits/{id}").AddEndpointFilter(OwnPage));
        MapPictures(api.MapGroup(string.Empty).AddEndpointFilter(Person));
    }

    // ---- who asks -----------------------------------------------------------------------------------------------------------------------------------------------

    private static async ValueTask<object?> NoStore(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        context.HttpContext.Response.Headers.CacheControl = "no-store";
        return await next(context);
    }

    /// <summary>The device of the key, or the person of the cookie on a page of this server.</summary>
    private static async ValueTask<object?> Person(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var http = context.HttpContext;
        if (http.Request.Headers.Authorization.Count > 0)
        {
            var device = await http.AuthenticateAsync(MatDeviceSignIn.Scheme);
            if (!device.Succeeded)
            {
                return Problem("signin");
            }

            http.User = device.Principal;
        }
        else if (http.User.Identity?.IsAuthenticated != true)
        {
            return Problem("signin");
        }
        else if (http.Request.Headers[Header] != "1" && http.GetEndpoint()?.Metadata.GetMetadata<WithoutHeader>() is null)
        {
            return Problem("denied");
        }

        var id = long.Parse(http.User.FindFirstValue(ClaimTypes.NameIdentifier)!, CultureInfo.InvariantCulture);
        http.RequestServices.GetRequiredService<CurrentUser>().ActingUserId = id;
        return await next(context);
    }

    private static async ValueTask<object?> OwnPage(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
        => context.HttpContext.Request.Headers[Header] == "1" ? await next(context) : Problem("denied");

    /// <summary>Marks a request an <c>&lt;img&gt;</c> makes.</summary>
    private sealed class WithoutHeader;

    /// <summary>The program that asks, for the list of the versions; null for the browser.</summary>
    private static string? DeviceName(HttpContext http) => http.MatDevice()?.DeviceName;

    private static IResult Problem(string code, string? message = null, object? file = null)
    {
        var status = code switch
        {
            "signin" => StatusCodes.Status401Unauthorized,
            "denied" => StatusCodes.Status403Forbidden,
            "gone" => StatusCodes.Status404NotFound,
            "changed" => StatusCodes.Status409Conflict,
            "unreadable" or "address" => StatusCodes.Status422UnprocessableEntity,
            "mail" => StatusCodes.Status502BadGateway,
            "away" => StatusCodes.Status503ServiceUnavailable,
            "full" => StatusCodes.Status507InsufficientStorage,
            _ => StatusCodes.Status500InternalServerError,
        };
        var body = new Dictionary<string, object?> { ["error"] = code };
        if (message is not null)
        {
            body["message"] = message;
        }

        if (file is not null)
        {
            body["file"] = file;
        }

        return Results.Json(body, Json, statusCode: status);
    }

    // ---- the pictures -------------------------------------------------------------------------------------------------------------------------------------------

    private static string NameOf(string address) => new Uri(address).Host;

    private static FileShape Shape(PictureRow p, string address)
        => new(p.Key, p.FileName, string.Empty, p.Version == 0 ? string.Empty : p.Version.ToString(CultureInfo.InvariantCulture), p.Size)
        {
            Place = new { id = Mine, kind = "server", name = NameOf(address), page = p.Version == 0 ? null : $"{address}/Pictures/Edit/{p.Key}" },
        };

    private static void MapPictures(RouteGroupBuilder api)
    {
        api.MapGet("/capabilities", async (HttpContext http, CurrentUser me, PictureService pictures, AppDbContext db) =>
        {
            var (used, of) = await pictures.SpaceAsync(me.Id!.Value, http.RequestAborted);
            var person = await db.Users.AsNoTracking().Where(u => u.Id == me.Id).Select(u => new { name = u.DisplayName, email = u.Email }).FirstAsync(http.RequestAborted);
            return Results.Json(new { product = Ui.AppName, version = AppInfo.Version, can = new[] { "pictures", "links", "settings", "edits" }, account = person, space = new { used, of } }, Json);
        });

        api.MapGet("/places", async (HttpContext http, PublicAddress address) =>
        {
            var name = NameOf(await address.OfAsync(http));
            return Results.Json(new { places = new[] { new { id = Mine, kind = "server", name, state = "ok", saves = true, folders = false, search = true, links = true } } }, Json);
        });

        api.MapGet("/places/mine/items", async (HttpContext http, CurrentUser me, PictureService pictures, string? q, int? offset, int? limit) =>
        {
            var list = await pictures.ListAsync(me.Id!.Value, new PictureCriteria(q, Offset: Math.Max(0, offset ?? 0), Limit: Math.Clamp(limit ?? 60, 1, 200)), http.RequestAborted);
            var items = list.Items.Select(p => new { kind = "file", key = p.Key, name = p.FileName, changed = DateTime.SpecifyKind(p.Saved, DateTimeKind.Utc), size = p.Size, picture = p.Small });
            return Results.Json(new { way = Array.Empty<object>(), items, total = list.Matching }, Json);
        });

        api.MapGet("/places/mine/pictures/{key}", async (string key, string? v, HttpContext http, CurrentUser me, PictureService pictures) =>
        {
            if (await pictures.OpenSmallAsync(me.Id!.Value, key, ct: http.RequestAborted) is not var (stream, type))
            {
                return Problem("gone");
            }

            // the address changes with the picture
            http.Response.Headers.CacheControl = string.IsNullOrEmpty(v) ? "no-store" : "private,max-age=604800,immutable";
            return Results.Stream(stream, type);
        }).WithMetadata(new WithoutHeader());

        api.MapPost("/places/mine/open", async (KeysBody body, HttpContext http, CurrentUser me, PictureService pictures, PublicAddress address) =>
        {
            var found = await pictures.GetAsync(me.Id!.Value, [.. (body.Keys ?? []).Take(100)], http.RequestAborted);
            var here = await address.OfAsync(http);
            return found.Count == 0 && body.Keys is { Count: > 0 } ? Problem("gone") : Results.Json(new { files = found.Select(p => Shape(p, here)) }, Json);
        });

        api.MapPost("/places/mine/save-as", async (SaveAsBody body, HttpContext http, CurrentUser me, PictureService pictures, PublicAddress address)
            => Results.Json(Shape(await pictures.AnnounceAsync(me.Id!.Value, body.Name, http.RequestAborted), await address.OfAsync(http)), Json));

        api.MapGet("/files/{id}", async (string id, HttpContext http, CurrentUser me, PictureService pictures) =>
        {
            if (await pictures.GetAsync(me.Id!.Value, id, http.RequestAborted) is not { Trashed: null } picture
                || await pictures.OpenAsync(me.Id.Value, id, picture.Version, http.RequestAborted) is not { } stream)
            {
                return Problem("gone");
            }

            http.Response.Headers["X-Stamp"] = picture.Version.ToString(CultureInfo.InvariantCulture);
            http.Response.Headers["X-Name"] = Uri.EscapeDataString(picture.FileName);
            return Results.Stream(stream, "application/x-matpixel");
        });

        api.MapPut("/files/{id}", async (string id, HttpContext http, CurrentUser me, PictureService pictures, PictureFiles files, PublicAddress address) =>
        {
            var (valid, known) = Known(http.Request.Headers["X-Stamp"].ToString());
            if (!valid)
            {
                return Problem("changed");
            }

            Large(http, PictureFiles.MaxFile);
            var (file, problem) = await files.ReceiveAsync(http.Request.Body, http.RequestAborted);
            if (file is null)
            {
                return Problem(problem == IncomingProblem.TooLarge ? "full" : "unreadable");
            }

            var saved = await pictures.SaveAsync(me.Id!.Value, id, known, file, DeviceName(http), http.RequestAborted);
            var here = await address.OfAsync(http);
            return saved.Status switch
            {
                SaveStatus.Saved => Results.Json(Shape(saved.Picture!, here), Json),
                SaveStatus.Changed => Problem("changed", file: saved.Picture is { } now ? Shape(now, here) : null),
                SaveStatus.Full => Problem("full"),
                _ => Problem("gone"),
            };
        });

        api.MapPut("/files/{id}/preview", (string id, HttpContext http, CurrentUser me, PictureService pictures) => BesideAsync(id, true, http, me, pictures));
        api.MapPut("/files/{id}/view", (string id, HttpContext http, CurrentUser me, PictureService pictures) => BesideAsync(id, false, http, me, pictures));

        MapLinks(api.MapGroup("/files/{id}/link"));

        api.MapGet("/settings", async (HttpContext http, CurrentUser me, AppDbContext db) =>
        {
            var row = await db.Users.AsNoTracking().Where(u => u.Id == me.Id).Select(u => new { u.EditorSettings, u.EditorSettingsDate }).FirstAsync(http.RequestAborted);
            return Results.Json(new { value = row.EditorSettings is { } text ? JsonSerializer.Deserialize<JsonElement>(text) : (JsonElement?)null, stamp = Stamp(row.EditorSettingsDate) }, Json);
        });

        api.MapPut("/settings", async (HttpContext http, CurrentUser me, AppDbContext db, TimeProvider clock) =>
        {
            if (await BytesAsync(http, MaxSettings) is not { } bytes || Parse(bytes) is not { ValueKind: JsonValueKind.Object } value)
            {
                return Problem("unreadable");
            }

            var text = value.GetRawText();
            // PostgreSQL keeps microseconds: the stamp has to be the same after reading it again
            var now = clock.GetUtcNow().UtcDateTime;
            now = now.AddTicks(-(now.Ticks % 10));
            DateTime? date = now;
            await db.Users.Where(u => u.Id == me.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.EditorSettings, text).SetProperty(u => u.EditorSettingsDate, date), http.RequestAborted);
            return Results.Json(new { stamp = Stamp(date) }, Json);
        });
    }

    private static JsonElement? Parse(byte[] bytes)
    {
        try
        {
            return JsonSerializer.Deserialize<SettingsBody>(bytes, Json)?.Value;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static string Stamp(DateTime? date) => date is { } d ? d.Ticks.ToString(CultureInfo.InvariantCulture) : string.Empty;

    /// <summary>The version a caller knows: "" = none is written yet, * = whatever is there.</summary>
    private static (bool Valid, int? Version) Known(string stamp) => stamp switch
    {
        "*" => (true, null),
        "" => (true, 0),
        _ => int.TryParse(stamp, NumberStyles.None, CultureInfo.InvariantCulture, out var version) ? (true, version) : (false, null),
    };

    private static void Large(HttpContext http, long max)
    {
        if (http.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } size)
        {
            // one more than allowed: what is too large gets our answer, not a broken connection
            size.MaxRequestBodySize = max + 1024 * 1024;
        }
    }

    /// <summary>The body, null when it is larger than <paramref name="max"/>.</summary>
    private static async Task<byte[]?> BytesAsync(HttpContext http, int max)
    {
        if (http.Request.ContentLength > max)
        {
            return null;
        }

        using var bytes = new MemoryStream((int)(http.Request.ContentLength ?? 0));
        var buffer = new byte[64 * 1024];
        int read;
        while ((read = await http.Request.Body.ReadAsync(buffer, http.RequestAborted)) > 0)
        {
            if (bytes.Length + read > max)
            {
                return null;
            }

            bytes.Write(buffer, 0, read);
        }

        return bytes.ToArray();
    }

    private static async Task<IResult> BesideAsync(string id, bool small, HttpContext http, CurrentUser me, PictureService pictures)
        => await BytesAsync(http, small ? PictureFiles.MaxSmall : PictureFiles.MaxView) is not { } picture
            ? Problem("unreadable")
            : await pictures.PutBesideAsync(me.Id!.Value, id, small, picture, http.RequestAborted) switch
            {
                true => Results.NoContent(),
                false => Problem("unreadable"),
                _ => Problem("gone"),
            };

    // ---- links --------------------------------------------------------------------------------------------------------------------------------------------------

    private static void MapLinks(RouteGroupBuilder link)
    {
        static object Shape(LinkInfo link, string address, bool mail)
            => new { url = $"{address}/v/{link.Token}", download = link.Download, until = link.Until is { } until ? DateTime.SpecifyKind(until, DateTimeKind.Utc) : (DateTime?)null, mail };

        link.MapGet("", async (string id, HttpContext http, CurrentUser me, PictureService pictures, PublicAddress address, MailService mail)
            => await pictures.GetAsync(me.Id!.Value, id, http.RequestAborted) is not { Trashed: null } ? Problem("gone")
                : await pictures.LinkAsync(me.Id.Value, id, http.RequestAborted) is { } there
                    ? Results.Json(Shape(there, await address.OfAsync(http), await mail.IsUsableAsync()), Json)
                    : Results.Text("null", "application/json"));

        link.MapPut("", async (string id, LinkBody body, HttpContext http, CurrentUser me, PictureService pictures, PublicAddress address, MailService mail, TimeProvider clock) =>
        {
            DateTime? until = body.Days is { } days ? clock.GetUtcNow().UtcDateTime.AddDays(Math.Clamp(days, 1, 3650)) : null;
            return await pictures.SetLinkAsync(me.Id!.Value, id, body.Download ?? true, until, http.RequestAborted) is { } made
                ? Results.Json(Shape(made, await address.OfAsync(http), await mail.IsUsableAsync()), Json)
                : Problem("gone");
        });

        link.MapDelete("", async (string id, HttpContext http, CurrentUser me, PictureService pictures) =>
        {
            await pictures.RemoveLinkAsync(me.Id!.Value, id, http.RequestAborted);
            return Results.NoContent();
        });

        link.MapPost("/mail", async (string id, MailBody body, HttpContext http, CurrentUser me, LinkMail mail, PublicAddress address) =>
            await mail.SendAsync(me.Id!.Value, id, body.To, body.Text, await address.OfAsync(http), http.RequestAborted) switch
            {
                LinkMailStatus.Sent => Results.NoContent(),
                LinkMailStatus.Address => Problem("address"),
                LinkMailStatus.Gone => Problem("gone"),
                _ => Problem("mail"),
            }).RequireRateLimiting(MailLimit);
    }

    // ---- pictures of another app --------------------------------------------------------------------------------------------------------------------------------

    /// <summary>No account is needed: the id of the session is the right.</summary>
    private static void MapEdits(RouteGroupBuilder edit)
    {
        edit.MapGet("", async (string id, HttpContext http, EditSessionService sessions) =>
        {
            if (await sessions.GetAsync(id, http.RequestAborted) is not { } s)
            {
                return Problem("gone");
            }

            var file = new FileShape(id, s.FileName, s.Place, string.Empty, 0) { Edit = new { id, app = s.App, title = s.Title, place = s.Place, saves = s.Saves, url = s.ReturnUrl } };
            return Results.Json(new { file }, Json);
        });

        edit.MapGet("/content", async (string id, HttpContext http, EditSessionService sessions) =>
        {
            try
            {
                var (answer, content, type) = await sessions.OpenAsync(id, http.RequestAborted);
                http.Response.RegisterForDispose(answer);
                http.Response.ContentLength = answer.Content.Headers.ContentLength;
                return Results.Stream(content, type);
            }
            catch (EditProblemException ex)
            {
                return Problem(ex.Code, ex.Sentence);
            }
        });

        edit.MapPut("", async (string id, HttpContext http, EditSessionService sessions) =>
        {
            Large(http, EditSessionService.MaxPicture);
            if (http.Request.ContentLength is not > 0 or > EditSessionService.MaxPicture)
            {
                return Problem(http.Request.ContentLength > 0 ? "full" : "unreadable");
            }

            try
            {
                return Results.Json(await sessions.SaveAsync(id, http.Request.Body, http.Request.ContentLength, http.Request.ContentType, http.RequestAborted), Json);
            }
            catch (EditProblemException ex)
            {
                return Problem(ex.Code, ex.Sentence);
            }
        });
    }
}
