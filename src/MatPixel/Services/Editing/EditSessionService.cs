using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using MatPixel.Data;
using MatPixel.Localization;
using MatPixel.Services.Pictures;
using MatPlatform;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;

namespace MatPixel.Services.Editing;

public sealed record EditPerson(string? Id, string? Name, string? Email);

/// <summary>What another app sends to have a picture edited (docs/EDIT.md, <c>POST …/sessions</c>).</summary>
public sealed record EditRequest(string? App, string? FileName, string? Title, string? Place, string? ContentUrl, string? SaveUrl, string? AccessToken, IReadOnlyList<string>? Saves, EditPerson? User, string? ReturnUrl, string? Language);

/// <summary>The copy as the other app made it.</summary>
public sealed record EditCopy(string Name, string Place, string? Url);

/// <summary>What the page needs to know of a session.</summary>
public sealed record EditInfo(string App, string FileName, string Title, string Place, IReadOnlyList<string> Saves, string? ReturnUrl);

/// <summary>Why the other app did not do it: one of the codes of docs/HOST.md, and its own sentence when it sent one.</summary>
public sealed class EditProblemException(string code, string? sentence = null) : Exception(sentence ?? code)
{
    public string Code { get; } = code;

    public string? Sentence { get; } = sentence;
}

/// <summary>
/// The pictures of other apps that are edited here (the capability <c>image.edit</c>, docs/EDIT.md). A session is good for seven days; its id is a right and is kept as a
/// hash only, the token for the other app is protected. The page asks this server, this server asks the other app: the browser never talks to it.
/// </summary>
public sealed class EditSessionService(AppDbContext db, IHttpClientFactory clients, IDataProtectionProvider protection, TimeProvider clock, ILogger<EditSessionService> logger)
{
    /// <summary>The name of the HTTP client for the other apps (Program.cs): no redirects, no cookies.</summary>
    public const string Client = "edit";

    /// <summary>The largest picture that goes one way or the other.</summary>
    public const long MaxPicture = 512L * 1024 * 1024;

    public static readonly TimeSpan Lifetime = TimeSpan.FromDays(7);

    public static readonly IReadOnlyList<string> Opens = ["jpg", "png", "webp"];

    public static readonly IReadOnlyList<string> Writes = ["jpg", "png"];

    private static readonly string[] ContentTypes = ["image/jpeg", "image/png", "image/webp"];

    private readonly IDataProtector _secrets = protection.CreateProtector("MatPixel.EditSession.AccessToken");

    private DateTime Now => clock.GetUtcNow().UtcDateTime;

    /// <summary>Starts a session. The error is a sentence for the developers of the other app.</summary>
    public async Task<(string? Id, DateTime Expires, string? Error)> StartAsync(string consumer, EditRequest request, CancellationToken ct = default)
    {
        if (Address(request.ContentUrl) is not { } content || Address(request.SaveUrl) is not { } save)
        {
            return (null, default, "contentUrl and saveUrl have to be addresses with http or https.");
        }

        if (string.IsNullOrWhiteSpace(request.AccessToken) || request.AccessToken.Length > 4000 || request.AccessToken.Any(c => c is <= ' ' or > '~'))
        {
            return (null, default, "accessToken is missing or not a token.");
        }

        var saves = (request.Saves ?? Writes).Select(s => s.ToLowerInvariant()).Where(Writes.Contains).Distinct().ToList();
        if (saves.Count == 0)
        {
            return (null, default, "saves has to name jpg or png.");
        }

        var name = Clean(request.FileName, 200) ?? "photo.jpg";
        var id = PictureService.NewKey(32);
        var session = new EditSession
        {
            TokenHash = MatDeviceSignIn.Hash(id),
            Consumer = Clean(consumer, 100) ?? "app",
            App = Clean(request.App, 60) ?? "MatPhoto",
            FileName = name,
            Title = Clean(request.Title, 200) ?? Path.GetFileNameWithoutExtension(name),
            Place = Clean(request.Place, 200) ?? string.Empty,
            ContentUrl = content,
            SaveUrl = save,
            AccessTokenProtected = _secrets.Protect(request.AccessToken),
            Saves = string.Join(',', saves),
            ReturnUrl = Address(request.ReturnUrl),
            PersonName = Clean(request.User?.Name, 120),
            ExpiresDate = Now + Lifetime,
        };
        db.EditSessions.Add(session);
        await db.SaveChangesAsync(ct);
        logger.LogInformation("{Consumer} started an edit session ({Session})", session.Consumer, session.Id);
        return (id, session.ExpiresDate, null);
    }

    private Task<EditSession?> FindAsync(string id, CancellationToken ct)
    {
        var (hash, now) = (MatDeviceSignIn.Hash(id), Now);
        return db.EditSessions.AsNoTracking().FirstOrDefaultAsync(s => s.TokenHash == hash && s.ExpiresDate > now, ct);
    }

    public async Task<EditInfo?> GetAsync(string id, CancellationToken ct = default)
        => await FindAsync(id, ct) is { } s ? new EditInfo(s.App, s.FileName, s.Title, s.Place, s.Saves.Split(','), s.ReturnUrl) : null;

    /// <summary>The picture from the other app. The caller disposes the answer after it has read the stream.</summary>
    public async Task<(HttpResponseMessage Answer, Stream Content, string Type)> OpenAsync(string id, CancellationToken ct = default)
    {
        var session = await FindAsync(id, ct) ?? throw new EditProblemException("gone");
        var answer = await SendAsync(session, HttpMethod.Get, session.ContentUrl, null, ct);
        try
        {
            var type = answer.Content.Headers.ContentType?.MediaType?.ToLowerInvariant();
            if (type is null || !ContentTypes.Contains(type) || answer.Content.Headers.ContentLength > MaxPicture)
            {
                throw new EditProblemException("unreadable");
            }

            return (answer, await answer.Content.ReadAsStreamAsync(ct), type);
        }
        catch
        {
            answer.Dispose();
            throw;
        }
    }

    /// <summary>Gives the finished copy back.</summary>
    public async Task<EditCopy> SaveAsync(string id, Stream picture, long? length, string? type, CancellationToken ct = default)
    {
        var session = await FindAsync(id, ct) ?? throw new EditProblemException("gone");
        var format = type switch { "image/jpeg" => "jpg", "image/png" => "png", _ => null };
        if (format is null || !session.Saves.Split(',').Contains(format))
        {
            throw new EditProblemException("unreadable");
        }

        using var content = new StreamContent(picture);
        content.Headers.ContentType = new MediaTypeHeaderValue(type!);
        content.Headers.ContentLength = length;
        using var answer = await SendAsync(session, HttpMethod.Put, session.SaveUrl, content, ct);
        var copy = await JsonAsync(answer, ct);
        return new EditCopy(
            Clean(Word(copy, "name"), 200) ?? $"{session.Title}.{format}",
            Clean(Word(copy, "place"), 200) ?? session.Place,
            Address(Word(copy, "url")));
    }

    /// <summary>One request to the other app; every answer that is not 2xx becomes a code of docs/HOST.md.</summary>
    private async Task<HttpResponseMessage> SendAsync(EditSession session, HttpMethod method, string url, HttpContent? content, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(method, url) { Content = content };
        try
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _secrets.Unprotect(session.AccessTokenProtected));
        }
        catch (System.Security.Cryptography.CryptographicException)
        {
            throw new EditProblemException("gone");
        }

        HttpResponseMessage answer;
        try
        {
            answer = await clients.CreateClient(Client).SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested)
        {
            logger.LogWarning("{Consumer} cannot be reached for an edit session: {Problem}", session.Consumer, ex.Message);
            throw new EditProblemException("away");
        }

        if (answer.IsSuccessStatusCode)
        {
            return answer;
        }

        using (answer)
        {
            logger.LogWarning("{Consumer} answered {Status} for an edit session ({Method})", session.Consumer, (int)answer.StatusCode, method);
            var code = answer.StatusCode switch
            {
                HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden => "denied",
                HttpStatusCode.NotFound or HttpStatusCode.Gone => "gone",
                HttpStatusCode.RequestEntityTooLarge or HttpStatusCode.InsufficientStorage => "full",
                HttpStatusCode.UnsupportedMediaType or HttpStatusCode.UnprocessableEntity => "unreadable",
                HttpStatusCode.BadGateway or HttpStatusCode.ServiceUnavailable or HttpStatusCode.GatewayTimeout => "away",
                _ => "failed",
            };
            throw new EditProblemException(code, Clean(Word(await JsonAsync(answer, ct), "error"), 300));
        }
    }

    /// <summary>The JSON of a short answer; an empty object for anything else.</summary>
    private static async Task<JsonElement> JsonAsync(HttpResponseMessage answer, CancellationToken ct)
    {
        try
        {
            var buffer = new byte[16 * 1024];
            await using var stream = await answer.Content.ReadAsStreamAsync(ct);
            var length = await stream.ReadAtLeastAsync(buffer, buffer.Length, throwOnEndOfStream: false, ct);
            using var json = JsonDocument.Parse(buffer.AsMemory(0, length));
            return json.RootElement.Clone();
        }
        catch (Exception ex) when (ex is JsonException or HttpRequestException or IOException)
        {
            return default;
        }
    }

    private static string? Word(JsonElement json, string name)
        => json.ValueKind == JsonValueKind.Object && json.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    /// <summary>A short text of another app: one line, no control characters.</summary>
    private static string? Clean(string? text, int max)
    {
        var clean = new string([.. (text ?? string.Empty).Where(c => !char.IsControl(c))]).Trim();
        return clean.Length == 0 ? null : clean.Length > max ? clean[..max] : clean;
    }

    private static string? Address(string? url)
        => url is { Length: <= 2000 } && Uri.TryCreate(url, UriKind.Absolute, out var uri) && uri.Scheme is "http" or "https" && uri.UserInfo.Length == 0 ? uri.AbsoluteUri : null;

    public Task<int> CleanUpAsync(CancellationToken ct = default)
    {
        var now = Now;
        return db.EditSessions.Where(s => s.ExpiresDate < now).ExecuteDeleteAsync(ct);
    }
}
