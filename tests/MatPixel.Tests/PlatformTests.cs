using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using MatPixel.Data;
using MatPixel.Platform;
using MatPixel.Services;
using MatPlatform;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;

namespace MatPixel.Tests;

/// <summary>
/// The description of MatPixel for the platform (contract 2): valid against the MatUi sprite, what it consumes, its launcher, quick
/// action and widget.
/// </summary>
public sealed partial class PlatformTests
{
    private static readonly string Web = Path.Combine(Root(), "src", "MatPixel");

    [Theory]
    [InlineData("de")]
    [InlineData("en")]
    public void The_definition_is_valid_with_the_icons_of_the_MatUi_sprite(string language)
    {
        var sprite = MatPlatformValidator.ReadSprite(Path.Combine(Web, "wwwroot", "matui", "matui-icons.svg"));
        Assert.Empty(MatPlatformValidator.Validate(MatPlatformBuilder.Build(MatPixelPlatform.Describe, language), sprite));
    }

    [Fact]
    public void MatPixel_consumes_the_sign_in_and_contributes_a_launcher_and_a_widget_for_administrators()
    {
        var definition = MatPlatformBuilder.Build(MatPixelPlatform.Describe, "en");
        Assert.Equal(2, MatApiDefinition.ContractVersion);
        Assert.Equal(MatApiDefinition.ContractVersion, definition.Contract);
        Assert.Equal(["image.edit"], definition.Provides.Select(c => c.Capability));
        Assert.Equal([MatCapabilities.IdentityOidc, MatCapabilities.MailSmtp], definition.Consumes.Select(c => c.Capability));
        Assert.All(definition.Consumes, c => Assert.True(c.Optional));

        var contributes = definition.Contributes!;
        var launcher = Assert.Single(contributes.Launchers);
        Assert.Equal(("editor", "MatPixel", "/Editor"), (launcher.Id, launcher.Label, launcher.Url));
        Assert.True(File.Exists(Path.Combine(Web, "wwwroot", launcher.Icon.TrimStart('/'))), launcher.Icon);

        // the quick actions: a new picture, My pictures
        Assert.Equal(["/Editor?new=1", "/Pictures"], contributes.QuickActions.Select(q => q.Url));
        Assert.All(contributes.QuickActions, q => Assert.Equal("editor", q.Launcher));

        // every address leads to a real page of the app
        var routes = Routes();
        var addresses = contributes.QuickActions.Select(q => q.Url!).Append(launcher.Url).Concat(contributes.Widgets.Select(w => w.Url!));
        Assert.All(addresses, url => Assert.Contains(url.Split('?')[0], routes));

        // widgets only from the tiles that exist, only for administrators (the numbers of the whole installation)
        Assert.Equal(["users"], contributes.Widgets.Select(w => w.Id));
        Assert.All(contributes.Widgets, w => Assert.Equal(MatAudience.Admin, w.Audience));
        Assert.Equal(["users"], contributes.Widgets[0].Items);
        var tiles = definition.Pages.Single(p => p.Id == "overview").Sections.Where(s => s.Kind == "tiles").SelectMany(s => s.Items).ToHashSet();
        Assert.All(contributes.Widgets.SelectMany(w => w.Items), key => Assert.Contains(key, tiles));

        Assert.Contains(definition.Actions, a => a.Id == "openConnections" && a.Url == "/Admin/Connections");
        Assert.Contains("openConnections", definition.Pages.Single(p => p.Id == "overview").Sections.Single(s => s.Kind == "actions").Items);
    }

    /// <summary>The addresses of the pages (<c>@page "/Editor"</c>), without the parameters of a route.</summary>
    private static HashSet<string> Routes()
        => Directory.EnumerateFiles(Path.Combine(Web, "Pages"), "*.cshtml", SearchOption.AllDirectories)
            .Select(f => PageRegex().Match(File.ReadAllText(f)))
            .Where(m => m.Success)
            .Select(m => m.Groups["route"].Value)
            .ToHashSet(StringComparer.Ordinal);

    [GeneratedRegex("""^@page "(?<route>/[^"{]*?)/?"\s*$""", RegexOptions.Multiline)]
    private static partial Regex PageRegex();

    /// <summary>The folder of the repository: found from this source file (the build output may lie anywhere, e.g. with <c>--artifacts-path</c>), else from the output.</summary>
    internal static string Root([System.Runtime.CompilerServices.CallerFilePath] string source = "")
    {
        var dir = File.Exists(source) ? new DirectoryInfo(Path.GetDirectoryName(source)!) : new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "MatPixel.slnx")))
        {
            dir = dir.Parent;
        }

        return dir?.FullName ?? throw new InvalidOperationException("MatPixel.slnx not found.");
    }
}

/// <summary>
/// MatPixel in memory (a database of its own per test): the platform endpoints of contract 2, the editor without an account, the
/// Connections page for administrators only.
/// </summary>
public sealed partial class PlatformAppTests
{
    [DbFact]
    public async Task The_api_says_contract_2_and_what_MatPixel_contributes()
    {
        await using var app = await TestApp.StartAsync();
        using var api = app.Api();
        var definition = await api.GetFromJsonAsync<JsonElement>("/api");
        Assert.Equal(2, definition.GetProperty("contract").GetInt32());
        Assert.Equal(["identity.oidc", "mail.smtp"], definition.GetProperty("consumes").EnumerateArray().Select(c => c.GetProperty("capability").GetString()));
        var contributes = definition.GetProperty("contributes");
        Assert.Equal("editor", contributes.GetProperty("launchers")[0].GetProperty("id").GetString());
        Assert.Equal(2, contributes.GetProperty("quickActions").GetArrayLength());
        Assert.Equal(1, contributes.GetProperty("widgets").GetArrayLength());

        // the widgets show values that /api/state answers
        var state = (await api.GetFromJsonAsync<JsonElement>("/api/state")).GetProperty("values");
        foreach (var widget in contributes.GetProperty("widgets").EnumerateArray())
        {
            Assert.All(widget.GetProperty("items").EnumerateArray(), key => Assert.True(state.TryGetProperty(key.GetString()!, out _), key.GetString()));
        }
    }

    [DbFact]
    public async Task The_connections_answer_only_to_the_key()
    {
        await using var app = await TestApp.StartAsync();
        using var anonymous = app.Client();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync("/api/connections")).StatusCode);

        using var api = app.Api();
        var answer = await api.GetAsync("/api/connections");
        Assert.Equal(HttpStatusCode.OK, answer.StatusCode);
        var connections = await answer.Content.ReadFromJsonAsync<JsonElement>();
        var uses = connections.GetProperty("uses").EnumerateArray().ToList();
        Assert.Equal(["identity.oidc", "mail.smtp"], uses.Select(u => u.GetProperty("capability").GetString()));
        Assert.All(uses, u => Assert.Equal("none", u.GetProperty("source").GetString()));
        Assert.Equal(["image.edit"], connections.GetProperty("offers").EnumerateArray().Select(o => o.GetProperty("capability").GetString()));
        Assert.Equal("editor", connections.GetProperty("contributes").GetProperty("launchers")[0].GetProperty("id").GetString());
    }

    [DbFact]
    public async Task The_Connections_page_opens_for_an_administrator_and_not_for_a_user()
    {
        await using var app = await TestApp.StartAsync();
        await app.AddUserAsync("admin@example.com", UserRole.Admin);
        await app.AddUserAsync("user@example.com", UserRole.User);

        using var admin = await app.SignInAsync("admin@example.com");
        var page = await admin.GetAsync("/Admin/Connections");
        Assert.Equal(HttpStatusCode.OK, page.StatusCode);
        var html = await page.Content.ReadAsStringAsync();
        Assert.Contains("data-connections", html, StringComparison.Ordinal);
        Assert.Contains("New picture", html, StringComparison.Ordinal);
        Assert.Contains("href=\"/Admin/Connections\"", html, StringComparison.Ordinal);

        using var user = await app.SignInAsync("user@example.com");
        var denied = await user.GetAsync("/Admin/Connections");
        Assert.Equal(HttpStatusCode.Redirect, denied.StatusCode);
        Assert.Equal("/Account/Login", new Uri(new Uri("http://localhost"), denied.Headers.Location!).AbsolutePath);
        Assert.DoesNotContain("href=\"/Admin/Connections\"", await user.GetStringAsync("/About"), StringComparison.Ordinal);
    }

    [DbFact]
    public async Task The_editor_opens_without_an_account_and_the_pages_of_the_account_do_not()
    {
        await using var app = await TestApp.StartAsync();
        using var visitor = app.Client();
        var editor = await visitor.GetAsync("/Editor");
        Assert.Equal(HttpStatusCode.OK, editor.StatusCode);
        var html = await editor.Content.ReadAsStringAsync();
        Assert.Contains("id=\"mp-editor\"", html, StringComparison.Ordinal);
        Assert.Contains("\"user\":null", html, StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.Redirect, (await visitor.GetAsync("/Account/Profile")).StatusCode);
        Assert.Equal(HttpStatusCode.Redirect, (await visitor.GetAsync("/Admin/System")).StatusCode);

        // a signed-in person: the editor knows the name, the start page leads to it
        await app.AddUserAsync("user@example.com", UserRole.User);
        using var user = await app.SignInAsync("user@example.com");
        Assert.Contains("\"name\":\"user\"", await user.GetStringAsync("/Editor"), StringComparison.Ordinal);
        var start = await user.GetAsync("/");
        Assert.Equal(HttpStatusCode.Redirect, start.StatusCode);
        Assert.Equal("/Editor", start.Headers.Location!.OriginalString);
    }

    [DbFact]
    public async Task The_registration_is_set_through_the_platform()
    {
        await using var app = await TestApp.StartAsync();
        using var api = app.Api();
        var saved = await api.PutAsync("/api/configure", Json("""{"values":{"registrationOpen":false}}"""));
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        app.Database.Db.ChangeTracker.Clear();
        Assert.False((await app.Database.Db.SystemSettings.SingleAsync()).RegistrationOpen);
    }

    private static StringContent Json(string body) => new(body, Encoding.UTF8, "application/json");
}
