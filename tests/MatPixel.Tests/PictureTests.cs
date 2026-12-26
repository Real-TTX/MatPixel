using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using MatPixel.Data;
using MatPixel.Services;
using MatPixel.Services.Pictures;
using Microsoft.EntityFrameworkCore;

namespace MatPixel.Tests;

/// <summary>Small files as the editor makes them.</summary>
public static class Samples
{
    /// <summary>The head of a PNG with this size; nobody here looks further.</summary>
    public static byte[] Png(int width = 40, int height = 30, string more = "")
        => [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, .. "IHDR"u8, .. Int(width), .. Int(height), 8, 6, 0, 0, 0, .. Encoding.ASCII.GetBytes(more)];

    public static byte[] Jpeg(string more = "") => [0xFF, 0xD8, 0xFF, 0xE0, .. Encoding.ASCII.GetBytes("jpeg" + more)];

    private static byte[] Int(int n) => [(byte)(n >> 24), (byte)(n >> 16), (byte)(n >> 8), (byte)n];

    public static byte[] MatPixel(int width = 40, int height = 30, string more = "", bool thumbnail = true, string? without = null)
    {
        using var bytes = new MemoryStream();
        using (var zip = new ZipArchive(bytes, ZipArchiveMode.Create))
        {
            void Add(string name, byte[] content)
            {
                if (name != without)
                {
                    using var entry = zip.CreateEntry(name, CompressionLevel.NoCompression).Open();
                    entry.Write(content);
                }
            }

            Add("mimetype", "image/openraster"u8.ToArray());
            Add("stack.xml", "<image/>"u8.ToArray());
            Add("matpixel.json", "{}"u8.ToArray());
            Add("mergedimage.png", Png(width, height, more));
            if (thumbnail)
            {
                Add("Thumbnails/thumbnail.png", Png(20, 15));
            }
        }

        return bytes.ToArray();
    }
}

/// <summary>My pictures (docs/SERVER.md, docs/HOST.md): the interface for the editor and for programs, and what the server keeps.</summary>
public sealed class PictureTests
{
    private const string Api = "/api/apps/v1/";

    private static async Task<JsonElement> JsonOf(HttpResponseMessage answer, HttpStatusCode status = HttpStatusCode.OK)
    {
        Assert.Equal(status, answer.StatusCode);
        return await answer.Content.ReadFromJsonAsync<JsonElement>();
    }

    private static async Task<string> CodeOf(HttpResponseMessage answer, HttpStatusCode status) => (await JsonOf(answer, status)).GetProperty("error").GetString()!;

    private static Task<HttpResponseMessage> PutAsync(HttpClient client, string address, byte[] body, string? stamp = null, string type = "application/octet-stream")
    {
        var request = new HttpRequestMessage(HttpMethod.Put, Api + address) { Content = new ByteArrayContent(body) };
        request.Content.Headers.ContentType = new MediaTypeHeaderValue(type);
        if (stamp is not null)
        {
            request.Headers.TryAddWithoutValidation("X-Stamp", stamp);
        }

        return client.SendAsync(request);
    }

    /// <summary>Announces a name and writes the first version.</summary>
    private static async Task<JsonElement> SaveNewAsync(HttpClient client, string name, byte[]? file = null)
    {
        var announced = await JsonOf(await client.PostAsJsonAsync(Api + "places/mine/save-as", new { name, folder = (string?)null }));
        Assert.Equal(string.Empty, announced.GetProperty("stamp").GetString());
        return await JsonOf(await PutAsync(client, $"files/{announced.GetProperty("id").GetString()}", file ?? Samples.MatPixel(), string.Empty));
    }

    private static string Id(JsonElement file) => file.GetProperty("id").GetString()!;

    [DbFact]
    public async Task A_picture_is_saved_listed_and_read_by_the_editor_and_by_a_program()
    {
        await using var app = await TestApp.StartAsync();
        await app.AddUserAsync("lena@example.com", UserRole.User);
        using var editor = await app.EditorAsync("lena@example.com");
        using var program = await app.DeviceAsync(editor);

        var places = await JsonOf(await program.GetAsync(Api + "places"));
        var place = Assert.Single(places.GetProperty("places").EnumerateArray());
        Assert.Equal(("mine", "server", true), (place.GetProperty("id").GetString(), place.GetProperty("kind").GetString(), place.GetProperty("links").GetBoolean()));

        var bytes = Samples.MatPixel(400, 300, "first");
        var file = await SaveNewAsync(editor, "Sommer.matpixel", bytes);
        Assert.Equal(("Sommer.matpixel", "1"), (file.GetProperty("name").GetString(), file.GetProperty("stamp").GetString()));
        Assert.Equal(22, Id(file).Length);
        Assert.EndsWith("/Pictures/Edit/" + Id(file), file.GetProperty("place").GetProperty("page").GetString(), StringComparison.Ordinal);

        // the program sees it, with its small picture, and reads the same bytes
        var items = await JsonOf(await program.GetAsync(Api + "places/mine/items?q=somm"));
        var item = Assert.Single(items.GetProperty("items").EnumerateArray());
        Assert.Equal(1, items.GetProperty("total").GetInt32());
        Assert.Equal(Id(file), item.GetProperty("key").GetString());
        var small = await program.GetAsync($"{Api}places/mine/pictures/{Id(file)}?v={item.GetProperty("picture").GetString()}");
        Assert.Equal("image/png", small.Content.Headers.ContentType!.MediaType);
        var read = await program.GetAsync($"{Api}files/{Id(file)}");
        Assert.Equal("1", read.Headers.GetValues("X-Stamp").Single());
        Assert.Equal(bytes, await read.Content.ReadAsByteArrayAsync());

        // it saves the next version; the editor that knows the first one is told
        Assert.Equal("2", (await JsonOf(await PutAsync(program, $"files/{Id(file)}", Samples.MatPixel(500, 300), "1"))).GetProperty("stamp").GetString());
        var changed = await JsonOf(await PutAsync(editor, $"files/{Id(file)}", Samples.MatPixel(), "1"), HttpStatusCode.Conflict);
        Assert.Equal(("changed", "2"), (changed.GetProperty("error").GetString(), changed.GetProperty("file").GetProperty("stamp").GetString()));
        Assert.Equal("3", (await JsonOf(await PutAsync(editor, $"files/{Id(file)}", Samples.MatPixel(), "*"))).GetProperty("stamp").GetString());

        // a name that is taken gets a number, only when it is written
        Assert.Equal("Sommer (2).matpixel", (await SaveNewAsync(program, "Sommer")).GetProperty("name").GetString());
        await JsonOf(await program.PostAsJsonAsync(Api + "places/mine/save-as", new { name = "Never written" }));
        Assert.Equal(2, (await JsonOf(await program.GetAsync(Api + "places/mine/items"))).GetProperty("total").GetInt32());
        var opened = await JsonOf(await program.PostAsJsonAsync(Api + "places/mine/open", new { keys = new[] { Id(file) } }));
        Assert.Equal("3", opened.GetProperty("files")[0].GetProperty("stamp").GetString());
    }

    [DbFact]
    public async Task Nobody_reaches_the_pictures_of_somebody_else()
    {
        await using var app = await TestApp.StartAsync();
        await app.AddUserAsync("lena@example.com", UserRole.User);
        await app.AddUserAsync("bob@example.com", UserRole.Admin);
        using var lena = await app.EditorAsync("lena@example.com");
        using var bob = await app.EditorAsync("bob@example.com");
        var id = Id(await SaveNewAsync(lena, "Mine"));

        Assert.Equal("gone", await CodeOf(await bob.GetAsync($"{Api}files/{id}"), HttpStatusCode.NotFound));
        Assert.Equal("gone", await CodeOf(await PutAsync(bob, $"files/{id}", Samples.MatPixel(), "*"), HttpStatusCode.NotFound));
        Assert.Equal("gone", await CodeOf(await PutAsync(bob, $"files/{id}/preview", Samples.Png()), HttpStatusCode.NotFound));
        Assert.Equal("gone", await CodeOf(await bob.PutAsJsonAsync($"{Api}files/{id}/link", new { download = true }), HttpStatusCode.NotFound));
        Assert.Equal("gone", await CodeOf(await bob.PostAsJsonAsync(Api + "places/mine/open", new { keys = new[] { id } }), HttpStatusCode.NotFound));
        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync($"{Api}places/mine/pictures/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync("/Pictures/Edit/" + id)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync($"/Pictures/Edit/{id}?handler=File")).StatusCode);

        // nobody at all, a page of another site (no header), a key that is not good any more
        using var visitor = app.Client();
        Assert.Equal("signin", await CodeOf(await visitor.GetAsync(Api + "places"), HttpStatusCode.Unauthorized));
        lena.DefaultRequestHeaders.Remove("X-MatPixel");
        Assert.Equal("denied", await CodeOf(await PutAsync(lena, $"files/{id}", Samples.MatPixel(), "*"), HttpStatusCode.Forbidden));
        Assert.Equal(HttpStatusCode.OK, (await lena.GetAsync($"{Api}places/mine/pictures/{id}")).StatusCode);
        using var program = await app.DeviceAsync(lena);
        Assert.Equal(HttpStatusCode.OK, (await program.GetAsync(Api + "capabilities")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await program.PostAsync(Api + "device/logout", null)).StatusCode);
        Assert.Equal("signin", await CodeOf(await program.GetAsync(Api + "capabilities"), HttpStatusCode.Unauthorized));
    }

    [DbFact]
    public async Task Only_real_files_are_kept_and_only_as_much_as_the_account_may()
    {
        await using var app = await TestApp.StartAsync();
        await app.AddUserAsync("lena@example.com", UserRole.User);
        using var editor = await app.EditorAsync("lena@example.com");
        var id = Id(await JsonOf(await editor.PostAsJsonAsync(Api + "places/mine/save-as", new { name = "x" })));
        foreach (var wrong in new[] { Samples.Png(), [], "PK"u8.ToArray(), Samples.MatPixel(without: "matpixel.json"), Samples.MatPixel(without: "mergedimage.png"), Samples.MatPixel(without: "mimetype"), Samples.MatPixel(0, 5) })
        {
            Assert.Equal("unreadable", await CodeOf(await PutAsync(editor, $"files/{id}", wrong, string.Empty), HttpStatusCode.UnprocessableEntity));
        }

        Assert.Empty(Directory.EnumerateFiles(Path.Combine(app.DataFolder, "pictures"), "*", SearchOption.AllDirectories));
        var file = await JsonOf(await PutAsync(editor, $"files/{id}", Samples.MatPixel(thumbnail: false), string.Empty));
        Assert.Equal("unreadable", await CodeOf(await PutAsync(editor, $"files/{id}/preview", "<svg/>"u8.ToArray()), HttpStatusCode.UnprocessableEntity));
        Assert.Equal(HttpStatusCode.NoContent, (await PutAsync(editor, $"files/{id}/preview", Samples.Png(20, 20))).StatusCode);

        // one MB per account: the second large file does not fit
        await app.Database.Db.SystemSettings.ExecuteUpdateAsync(s => s.SetProperty(x => x.SpacePerUserMb, 1));
        if (!await app.Database.Db.SystemSettings.AnyAsync())
        {
            app.Database.Db.SystemSettings.Add(new SystemSetting { Id = 1, SpacePerUserMb = 1 });
            await app.Database.Db.SaveChangesAsync();
        }

        var large = Samples.MatPixel(more: new string('x', 700_000));
        await JsonOf(await PutAsync(editor, $"files/{Id(file)}", large, "1"));
        Assert.Equal("full", await CodeOf(await PutAsync(editor, $"files/{Id(file)}", large, "2"), HttpStatusCode.InsufficientStorage));
        var space = (await JsonOf(await editor.GetAsync(Api + "capabilities"))).GetProperty("space");
        Assert.Equal(1024 * 1024, space.GetProperty("of").GetInt64());
        Assert.True(space.GetProperty("used").GetInt64() > 700_000);
        Assert.Empty(Directory.EnumerateFiles(Path.Combine(app.DataFolder, "pictures", "incoming")));
    }

    [DbFact]
    public async Task A_link_shows_the_picture_until_it_ends()
    {
        await using var app = await TestApp.StartAsync();
        await app.AddUserAsync("lena@example.com", UserRole.User);
        using var editor = await app.EditorAsync("lena@example.com");
        var id = Id(await SaveNewAsync(editor, "Sommer & <b>", Samples.MatPixel(more: "whole")));
        Assert.Equal(JsonValueKind.Null, (await JsonOf(await editor.GetAsync($"{Api}files/{id}/link"))).ValueKind);
        var link = await JsonOf(await editor.PutAsJsonAsync($"{Api}files/{id}/link", new { download = true, days = (int?)null }));
        Assert.False(link.GetProperty("mail").GetBoolean());
        var address = new Uri(link.GetProperty("url").GetString()!).AbsolutePath;

        using var visitor = app.Client();
        var page = await visitor.GetStringAsync(address);
        Assert.Contains("Sommer &amp;", page, StringComparison.Ordinal);
        Assert.DoesNotContain("lena@example.com", page, StringComparison.Ordinal);

        // without the larger picture of the editor the whole one, with it that one
        Assert.Equal(Samples.Png(more: "whole"), await visitor.GetByteArrayAsync(address + "?handler=Picture"));
        Assert.Equal(HttpStatusCode.NoContent, (await PutAsync(editor, $"files/{id}/view", Samples.Jpeg("view"))).StatusCode);
        var view = await visitor.GetAsync(address + "?handler=Picture");
        Assert.Equal("image/jpeg", view.Content.Headers.ContentType!.MediaType);
        Assert.Equal(Samples.Png(more: "whole"), await visitor.GetByteArrayAsync(address + "?handler=Download"));

        // without downloading; with an end that has passed; ended; in the trash
        var same = await JsonOf(await editor.PutAsJsonAsync($"{Api}files/{id}/link", new { download = false, days = 7 }));
        Assert.Equal(link.GetProperty("url").GetString(), same.GetProperty("url").GetString());
        Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync(address + "?handler=Download")).StatusCode);
        await app.Database.Db.PictureLinks.ExecuteUpdateAsync(s => s.SetProperty(l => l.UntilDate, DateTime.UtcNow.AddMinutes(-1)));
        Assert.Equal(HttpStatusCode.Gone, (await visitor.GetAsync(address)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync(address + "?handler=Picture")).StatusCode);
        await editor.PutAsJsonAsync($"{Api}files/{id}/link", new { download = false });
        Assert.Equal(HttpStatusCode.OK, (await visitor.GetAsync(address)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await editor.DeleteAsync($"{Api}files/{id}/link")).StatusCode);
        Assert.Equal(HttpStatusCode.Gone, (await visitor.GetAsync(address)).StatusCode);
    }

    [DbFact]
    public async Task The_settings_of_the_editor_are_kept_with_the_account()
    {
        await using var app = await TestApp.StartAsync();
        await app.AddUserAsync("lena@example.com", UserRole.User);
        using var editor = await app.EditorAsync("lena@example.com");
        var none = await JsonOf(await editor.GetAsync(Api + "settings"));
        Assert.Equal((JsonValueKind.Null, string.Empty), (none.GetProperty("value").ValueKind, none.GetProperty("stamp").GetString()));

        var saved = await JsonOf(await editor.PutAsJsonAsync(Api + "settings", new { value = new { tools = new { brush = new { size = 12 } } } }));
        using var program = await app.DeviceAsync(editor);
        var read = await JsonOf(await program.GetAsync(Api + "settings"));
        Assert.Equal(12, read.GetProperty("value").GetProperty("tools").GetProperty("brush").GetProperty("size").GetInt32());
        Assert.Equal(saved.GetProperty("stamp").GetString(), read.GetProperty("stamp").GetString());
        Assert.Equal("unreadable", await CodeOf(await editor.PutAsJsonAsync(Api + "settings", new { value = "text" }), HttpStatusCode.UnprocessableEntity));
        Assert.Equal("unreadable", await CodeOf(await editor.PutAsJsonAsync(Api + "settings", new { value = new { a = new string('x', 70_000) } }), HttpStatusCode.UnprocessableEntity));
    }

    [DbFact]
    public async Task The_pages_rename_restore_and_delete()
    {
        await using var app = await TestApp.StartAsync();
        await app.AddUserAsync("lena@example.com", UserRole.User);
        using var editor = await app.EditorAsync("lena@example.com");
        var id = Id(await SaveNewAsync(editor, "Sommer", Samples.MatPixel(more: "one")));
        await PutAsync(editor, $"files/{id}", Samples.MatPixel(more: "two"), "1");
        await editor.PutAsJsonAsync($"{Api}files/{id}/link", new { download = true });
        Assert.Contains("Sommer", await editor.GetStringAsync("/Pictures"), StringComparison.Ordinal);

        async Task<HttpResponseMessage> PostAsync(string address, params (string Key, string Value)[] fields)
        {
            var token = TestApp.TokenOf(await editor.GetStringAsync("/Pictures/Edit/" + id));
            return await editor.PostAsync(address, new FormUrlEncodedContent(fields.Append(("__RequestVerificationToken", token)).ToDictionary(f => f.Item1, f => f.Item2)));
        }

        Assert.Equal(HttpStatusCode.Redirect, (await PostAsync("/Pictures/Edit/" + id, ("Name", "Winter/2027.matpixel"))).StatusCode);
        Assert.Contains("Winter 2027", await editor.GetStringAsync("/Pictures?q=winter"), StringComparison.Ordinal);

        // the first version counts again, as the third one
        Assert.Equal(HttpStatusCode.Redirect, (await PostAsync($"/Pictures/Edit/{id}?handler=Version", ("number", "1"))).StatusCode);
        Assert.Equal(Samples.MatPixel(more: "one").Length, (await editor.GetByteArrayAsync($"{Api}files/{id}")).Length);
        Assert.Equal(Samples.Png(more: "one"), await editor.GetByteArrayAsync($"/Pictures/Edit/{id}?handler=Png"));

        // into the trash: not in the lists, no link, no saving; back again
        Assert.Equal(HttpStatusCode.Redirect, (await PostAsync($"/Pictures/Edit/{id}?handler=Delete")).StatusCode);
        Assert.Equal(0, (await JsonOf(await editor.GetAsync(Api + "places/mine/items"))).GetProperty("total").GetInt32());
        Assert.Equal("gone", await CodeOf(await editor.GetAsync($"{Api}files/{id}"), HttpStatusCode.NotFound));
        Assert.Equal("gone", await CodeOf(await PutAsync(editor, $"files/{id}", Samples.MatPixel(), "*"), HttpStatusCode.NotFound));
        Assert.Empty(await app.Database.Db.PictureLinks.ToListAsync());
        Assert.Contains("Winter 2027", await editor.GetStringAsync("/Pictures/Trash"), StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.Redirect, (await PostAsync($"/Pictures/Edit/{id}?handler=Restore")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await editor.GetAsync($"{Api}files/{id}")).StatusCode);

        // for good only from the trash, and then nothing is left of it
        await PostAsync($"/Pictures/Edit/{id}?handler=Erase");
        Assert.Equal(HttpStatusCode.OK, (await editor.GetAsync($"{Api}files/{id}")).StatusCode);
        await PostAsync($"/Pictures/Edit/{id}?handler=Delete");
        await PostAsync($"/Pictures/Edit/{id}?handler=Erase");
        Assert.Empty(await app.Database.Db.Pictures.ToListAsync());
        Assert.Empty(Directory.EnumerateFiles(Path.Combine(app.DataFolder, "pictures"), "*", SearchOption.AllDirectories));
    }

    [DbFact]
    public async Task Old_versions_the_trash_and_the_account_go_with_their_files()
    {
        await using var t = await TestDatabase.CreateAsync();
        var folder = Path.Combine(Path.GetTempPath(), "matpixel-tests", Guid.NewGuid().ToString("N")[..12]);
        try
        {
            var files = new PictureFiles(folder);
            var clock = new Clock();
            var pictures = new PictureService(t.Db, files, new AccountService(t.Db, new PasswordService()), clock);
            var lena = await t.AddUserAsync("Lena");
            int Count() => Directory.EnumerateFiles(Path.Combine(folder, "pictures"), "*", SearchOption.AllDirectories).Count(f => Path.GetExtension(f).Length == 0);

            async Task<SaveResult> SaveAsync(string key, int? known)
                => await pictures.SaveAsync(lena.Id, key, known, (await files.ReceiveAsync(new MemoryStream(Samples.MatPixel()), default)).File!, "PC");

            var key = (await pictures.AnnounceAsync(lena.Id, "Sommer")).Key;
            for (var i = 0; i < PictureService.KeepVersions + 3; i++)
            {
                Assert.Equal(SaveStatus.Saved, (await SaveAsync(key, i)).Status);
            }

            Assert.Equal(PictureService.KeepVersions, Count());
            Assert.Equal(PictureService.KeepVersions, (await pictures.VersionsAsync(lena.Id, key)).Count);

            await pictures.AnnounceAsync(lena.Id, "Never written");
            await pictures.TrashAsync(lena.Id, key, true);
            clock.Now += TimeSpan.FromDays(PictureService.TrashDays - 1);
            Assert.Equal(0, await pictures.CleanUpAsync());
            Assert.Equal(1, await t.Db.Pictures.CountAsync());
            clock.Now += TimeSpan.FromDays(2);
            Assert.Equal(1, await pictures.CleanUpAsync());
            Assert.Equal(0, Count());

            var second = (await pictures.AnnounceAsync(lena.Id, "Winter")).Key;
            await SaveAsync(second, 0);
            var data = new Services.Auth.AccountDataService(t.Db, pictures);
            Assert.Contains("Winter", Encoding.UTF8.GetString(await data.ExportAsync(lena.Id)), StringComparison.Ordinal);
            await data.EraseAsync(lena.Id);
            Assert.Equal(0, Count());
            Assert.Equal(0, await t.Db.Pictures.CountAsync());
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Theory]
    [InlineData("  Sommer.matpixel ", "Sommer")]
    [InlineData("a/b\\c:d", "a b c d")]
    [InlineData("..", null)]
    [InlineData("\u0000\n", null)]
    public void A_name_is_cleaned(string name, string? clean) => Assert.Equal(clean ?? Localization.Text.T("Pictures.Untitled"), PictureService.CleanName(name));

    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = DateTimeOffset.UtcNow;

        public override DateTimeOffset GetUtcNow() => Now;
    }
}
