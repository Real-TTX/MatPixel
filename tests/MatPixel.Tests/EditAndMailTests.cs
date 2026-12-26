using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using MatPixel.Data;
using MatPixel.Services.Editing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace MatPixel.Tests;

/// <summary>Pictures of other apps (docs/EDIT.md) with a MatPhoto that only pretends, and the mails with a mail server that does.</summary>
public sealed partial class EditAndMailTests
{
    /// <summary>The other app: what it was asked, and what it answers.</summary>
    private sealed class Consumer : HttpMessageHandler
    {
        public List<(string Method, string Url, string? Authorization, string? Type, byte[] Body)> Requests { get; } = [];

        public Func<HttpRequestMessage, HttpResponseMessage> Answer { get; set; } = _ => new HttpResponseMessage(HttpStatusCode.NotFound);

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests.Add((request.Method.Method, request.RequestUri!.AbsoluteUri, request.Headers.Authorization?.ToString(), request.Content?.Headers.ContentType?.MediaType,
                request.Content is null ? [] : await request.Content.ReadAsByteArrayAsync(cancellationToken)));
            return Answer(request);
        }
    }

    private static readonly object Order = new
    {
        app = "MatPhoto", fileName = "IMG_2041.CR3", title = "IMG_2041 (bearbeitet)", place = "Sommer 2026",
        contentUrl = "http://matphoto:14830/api/v1/edit/content", saveUrl = "http://matphoto:14830/api/v1/edit/copy", accessToken = "secret-token",
        saves = new[] { "jpg", "png" }, user = new { id = "7", name = "Lena" }, returnUrl = "https://photo.example.com/p/1", language = "de",
    };

    private static async Task<HttpClient> BoundAsync(TestApp app)
    {
        using var api = app.Api();
        var bound = await api.PutAsJsonAsync("/api/bindings/image.edit/matphoto", new { managedBy = "mattiverse", consumer = new { id = "matphoto", name = "MatPhoto" }, provider = new { url = "https://pixel.example.com" } });
        Assert.True(bound.IsSuccessStatusCode, await bound.Content.ReadAsStringAsync());
        var key = KeyRegex().Match(await bound.Content.ReadAsStringAsync()).Groups["key"].Value;
        Assert.NotEmpty(key);
        var consumer = app.Client();
        consumer.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", key);
        return consumer;
    }

    [GeneratedRegex("\"MAT_IMAGE_EDIT_KEY\"\\s*:\\s*\"(?<key>[^\"]+)\"")]
    private static partial Regex KeyRegex();

    [DbFact]
    public async Task A_photo_of_another_app_comes_in_and_its_copy_goes_back()
    {
        var photo = new Consumer();
        await using var app = await TestApp.StartAsync(s => s.AddHttpClient(EditSessionService.Client).ConfigurePrimaryHttpMessageHandler(() => photo));
        using var visitor = app.Client();
        visitor.DefaultRequestHeaders.Add("X-MatPixel", "1");
        Assert.Equal(HttpStatusCode.Unauthorized, (await visitor.GetAsync("/api/provides/image.edit/formats")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await visitor.PostAsJsonAsync("/api/provides/image.edit/sessions", Order)).StatusCode);

        using var consumer = await BoundAsync(app);
        var formats = await consumer.GetFromJsonAsync<JsonElement>("/api/provides/image.edit/formats");
        Assert.Equal("matpixel", formats.GetProperty("app").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, (await consumer.PostAsJsonAsync("/api/provides/image.edit/sessions", new { contentUrl = "file:///etc/passwd", saveUrl = "http://a/b", accessToken = "x" })).StatusCode);
        var session = await (await consumer.PostAsJsonAsync("/api/provides/image.edit/sessions", Order)).Content.ReadFromJsonAsync<JsonElement>();
        var path = session.GetProperty("path").GetString()!;
        Assert.StartsWith("/Editor#edit=", path, StringComparison.Ordinal);
        var id = path[(path.IndexOf('=', StringComparison.Ordinal) + 1)..];

        // neither the id nor the token of the other app can be read in the database
        var row = await app.Database.Db.EditSessions.AsNoTracking().SingleAsync();
        Assert.NotEqual(id, row.TokenHash);
        Assert.DoesNotContain("secret-token", row.AccessTokenProtected, StringComparison.Ordinal);

        // the page asks for it without an account
        var file = (await visitor.GetFromJsonAsync<JsonElement>("/api/apps/v1/edits/" + id)).GetProperty("file");
        Assert.Equal(("IMG_2041.CR3", "Sommer 2026"), (file.GetProperty("name").GetString(), file.GetProperty("folder").GetString()));
        Assert.Equal("https://photo.example.com/p/1", file.GetProperty("edit").GetProperty("url").GetString());

        photo.Answer = _ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(Samples.Jpeg("photo")) { Headers = { ContentType = new("image/jpeg") } } };
        var content = await visitor.GetAsync($"/api/apps/v1/edits/{id}/content");
        Assert.Equal(Samples.Jpeg("photo"), await content.Content.ReadAsByteArrayAsync());
        Assert.Equal(("GET", "http://matphoto:14830/api/v1/edit/content", "Bearer secret-token"), (photo.Requests[0].Method, photo.Requests[0].Url, photo.Requests[0].Authorization));

        async Task<HttpResponseMessage> SaveAsync(byte[] picture, string type)
        {
            using var body = new ByteArrayContent(picture) { Headers = { ContentType = new(type) } };
            return await visitor.PutAsync("/api/apps/v1/edits/" + id, body);
        }

        photo.Answer = _ => new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(new { name = "IMG_2041 (bearbeitet).jpg", place = "Sommer 2026", url = "javascript:alert(1)" }) };
        var copy = await (await SaveAsync(Samples.Jpeg("copy"), "image/jpeg")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("IMG_2041 (bearbeitet).jpg", copy.GetProperty("name").GetString());
        Assert.Equal(JsonValueKind.Null, copy.GetProperty("url").ValueKind);
        Assert.Equal(("PUT", "image/jpeg"), (photo.Requests[1].Method, photo.Requests[1].Type));
        Assert.Equal(Samples.Jpeg("copy"), photo.Requests[1].Body);

        // what goes wrong there becomes a code here, with its sentence
        foreach (var (status, code) in new[] { (HttpStatusCode.Forbidden, "denied"), (HttpStatusCode.NotFound, "gone"), (HttpStatusCode.InsufficientStorage, "full"), (HttpStatusCode.InternalServerError, "failed"), (HttpStatusCode.Redirect, "failed") })
        {
            photo.Answer = _ => new HttpResponseMessage(status) { Content = JsonContent.Create(new { error = "Das Album ist weg." }) };
            var problem = await (await SaveAsync(Samples.Jpeg(), "image/jpeg")).Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal((code, "Das Album ist weg."), (problem.GetProperty("error").GetString(), problem.GetProperty("message").GetString()));
        }

        photo.Answer = _ => throw new HttpRequestException("no route");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await SaveAsync(Samples.Jpeg(), "image/jpeg")).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await SaveAsync(Samples.Jpeg(), "image/gif")).StatusCode);
        photo.Answer = _ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("<html>", Encoding.UTF8, "text/html") };
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await visitor.GetAsync($"/api/apps/v1/edits/{id}/content")).StatusCode);

        // a wrong id, a page of another site, a session after its time
        Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync("/api/apps/v1/edits/" + new string('a', 43))).StatusCode);
        using var foreign = app.Client();
        Assert.Equal(HttpStatusCode.Forbidden, (await foreign.GetAsync("/api/apps/v1/edits/" + id)).StatusCode);
        await app.Database.Db.EditSessions.ExecuteUpdateAsync(s => s.SetProperty(e => e.ExpiresDate, DateTime.UtcNow.AddMinutes(-1)));
        Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync("/api/apps/v1/edits/" + id)).StatusCode);
    }

    [DbFact]
    public async Task Mails_go_through_MatSMTP_and_a_forgotten_password_is_set_again()
    {
        await using var smtp = new MailSink();
        await using var app = await TestApp.StartAsync(("MATSMTP_HOST", "127.0.0.1"), ("MATSMTP_PORT", smtp.Port.ToString(System.Globalization.CultureInfo.InvariantCulture)), ("MATSMTP_FROM", "matpixel@example.com"), ("MAT_PUBLIC_URL", "https://pixel.example.com"));
        await app.AddUserAsync("lena@example.com", UserRole.User);
        using var editor = await app.EditorAsync("lena@example.com");

        // the link of a picture by mail
        var api = "/api/apps/v1/";
        var id = (await (await editor.PostAsJsonAsync(api + "places/mine/save-as", new { name = "Sommer" })).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        using (var body = new ByteArrayContent(Samples.MatPixel()))
        {
            body.Headers.TryAddWithoutValidation("X-Stamp", string.Empty);
            Assert.Equal(HttpStatusCode.OK, (await editor.PutAsync($"{api}files/{id}", body)).StatusCode);
        }

        var link = await (await editor.PutAsJsonAsync($"{api}files/{id}/link", new { download = true })).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(link.GetProperty("mail").GetBoolean());
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await editor.PostAsJsonAsync($"{api}files/{id}/link/mail", new { to = "nobody" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await editor.PostAsJsonAsync($"{api}files/{id}/link/mail", new { to = "bob@example.com", text = "Look!" })).StatusCode);
        var mail = await smtp.NextAsync();
        Assert.Contains("RCPT TO:<bob@example.com>", mail, StringComparison.Ordinal);
        Assert.Contains("https://pixel.example.com/v/", mail.Replace("=\r\n", string.Empty, StringComparison.Ordinal), StringComparison.Ordinal);

        // the forgotten password: the same answer for an address nobody has, the link begins with the address of the installation
        using var visitor = app.Client();
        Assert.Contains("/Account/Forgot", await visitor.GetStringAsync("/Account/Login?local=1"), StringComparison.Ordinal);
        async Task<string> AskAsync(string email)
        {
            var token = TestApp.TokenOf(await visitor.GetStringAsync("/Account/Forgot"));
            return await (await visitor.PostAsync("/Account/Forgot", new FormUrlEncodedContent(new Dictionary<string, string> { ["Email"] = email, ["__RequestVerificationToken"] = token }))).Content.ReadAsStringAsync();
        }

        Assert.Contains("on its way", await AskAsync("nobody@example.com"), StringComparison.Ordinal);
        Assert.Contains("on its way", await AskAsync("lena@example.com"), StringComparison.Ordinal);
        var reset = (await smtp.NextAsync()).Replace("=\r\n", string.Empty, StringComparison.Ordinal).Replace("=3D", "=", StringComparison.Ordinal);
        Assert.Contains("RCPT TO:<lena@example.com>", reset, StringComparison.Ordinal);
        var path = ResetRegex().Match(reset).Value;
        Assert.NotEmpty(path);
        async Task<HttpResponseMessage> ResetAsync(string password, string repeat)
        {
            var page = await visitor.GetStringAsync(path);
            return await visitor.PostAsync("/Account/Reset", new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["Token"] = path[(path.IndexOf('=', StringComparison.Ordinal) + 1)..], ["New"] = password, ["Repeat"] = repeat, ["__RequestVerificationToken"] = TestApp.TokenOf(page),
            }));
        }

        Assert.Equal(HttpStatusCode.OK, (await ResetAsync("short", "short")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ResetAsync("NewPassword1", "Other")).StatusCode);
        Assert.Equal(HttpStatusCode.Redirect, (await ResetAsync("NewPassword1", "NewPassword1")).StatusCode);

        // every session has ended, the old password is wrong, the link is used up
        Assert.Equal(HttpStatusCode.Unauthorized, (await editor.GetAsync(api + "places")).StatusCode);
        Assert.Contains("not valid any more", await visitor.GetStringAsync(path), StringComparison.Ordinal);
        await Assert.ThrowsAnyAsync<Xunit.Sdk.XunitException>(() => app.SignInAsync("lena@example.com"));
    }

    [GeneratedRegex("/Account/Reset\\?token=[A-Za-z0-9_-]{43}")]
    private static partial Regex ResetRegex();

    [DbFact]
    public async Task Without_a_mail_server_nothing_offers_a_mail()
    {
        await using var app = await TestApp.StartAsync();
        await app.AddUserAsync("admin@example.com", UserRole.Admin);
        using var admin = await app.SignInAsync("admin@example.com");
        using var visitor = app.Client();
        Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync("/Account/Forgot")).StatusCode);
        Assert.DoesNotContain("/Account/Forgot", await visitor.GetStringAsync("/Account/Login?local=1"), StringComparison.Ordinal);

        // the server of the administration; its password comes out nowhere
        async Task SaveAsync(params (string Key, string Value)[] more)
        {
            var token = TestApp.TokenOf(await admin.GetStringAsync("/Admin/Mail"));
            var fields = new Dictionary<string, string>
            {
                ["PublicUrl"] = "https://pixel.example.com/", ["Host"] = "smtp.example.com", ["Port"] = "587", ["Security"] = "starttls", ["UserName"] = "matpixel", ["FromAddress"] = "matpixel@example.com",
                ["__RequestVerificationToken"] = token,
            };
            foreach (var (key, value) in more)
            {
                fields[key] = value;
            }

            await admin.PostAsync("/Admin/Mail", new FormUrlEncodedContent(fields));
        }

        await SaveAsync(("Password", "mail-secret"));
        Assert.DoesNotContain("mail-secret", await admin.GetStringAsync("/Admin/Mail"), StringComparison.Ordinal);
        var row = await app.Database.Db.SystemSettings.AsNoTracking().SingleAsync();
        Assert.Equal("https://pixel.example.com", row.PublicUrl);
        Assert.DoesNotContain("mail-secret", row.MailPasswordProtected, StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.OK, (await visitor.GetAsync("/Account/Forgot")).StatusCode);

        // empty keeps it, another server does not get it
        await SaveAsync();
        Assert.Equal(row.MailPasswordProtected, (await app.Database.Db.SystemSettings.AsNoTracking().SingleAsync()).MailPasswordProtected);
        await SaveAsync(("Host", "other.example.com"));
        Assert.Null((await app.Database.Db.SystemSettings.AsNoTracking().SingleAsync()).MailPasswordProtected);
    }

    /// <summary>A mail server that takes everything and keeps what was said.</summary>
    private sealed class MailSink : IAsyncDisposable
    {
        private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
        private readonly System.Threading.Channels.Channel<string> _mails = System.Threading.Channels.Channel.CreateUnbounded<string>();

        public MailSink()
        {
            _listener.Start();
            _ = ServeAsync();
        }

        public int Port => ((IPEndPoint)_listener.LocalEndpoint).Port;

        public async Task<string> NextAsync()
        {
            using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            return await _mails.Reader.ReadAsync(limit.Token);
        }

        private async Task ServeAsync()
        {
            try
            {
                while (true)
                {
                    using var client = await _listener.AcceptTcpClientAsync();
                    await using var stream = client.GetStream();
                    using var reader = new StreamReader(stream, Encoding.UTF8);
                    await using var writer = new StreamWriter(stream, new UTF8Encoding(false)) { NewLine = "\r\n", AutoFlush = true };
                    await writer.WriteLineAsync("220 sink");
                    var said = new StringBuilder();
                    while (await reader.ReadLineAsync() is { } line)
                    {
                        said.Append(line).Append("\r\n");
                        if (line == "DATA")
                        {
                            await writer.WriteLineAsync("354 go on");
                            while (await reader.ReadLineAsync() is { } text && text != ".")
                            {
                                said.Append(text).Append("\r\n");
                            }

                            _mails.Writer.TryWrite(said.ToString());
                        }

                        await writer.WriteLineAsync(line == "QUIT" ? "221 bye" : "250 ok");
                        if (line == "QUIT")
                        {
                            break;
                        }
                    }
                }
            }
            catch (Exception ex) when (ex is SocketException or ObjectDisposedException or IOException)
            {
                // the test is over
            }
        }

        public ValueTask DisposeAsync()
        {
            _listener.Stop();
            return ValueTask.CompletedTask;
        }
    }
}
