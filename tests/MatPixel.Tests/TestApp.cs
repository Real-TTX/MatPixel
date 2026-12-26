using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using MatPixel.Data;
using MatPixel.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace MatPixel.Tests;

/// <summary>MatPixel in memory on a database and a data folder of its own, with <c>MAT_API_KEY</c> and the variables a test names.</summary>
public sealed partial class TestApp : IAsyncDisposable
{
    public const string ApiKey = "test-api-key-0123456789";
    public const string Password = "Start12345";

    private readonly string _data = Path.Combine(Path.GetTempPath(), "matpixel-tests", Guid.NewGuid().ToString("N")[..12]);
    private WebApplicationFactory<Program> _factory = null!;

    public TestDatabase Database { get; private set; } = null!;

    public string DataFolder => _data;

    /// <summary>What a test puts in the place of a service of the app.</summary>
    public static Task<TestApp> StartAsync(params (string Key, string Value)[] settings) => StartAsync(_ => { }, settings);

    public static async Task<TestApp> StartAsync(Action<IServiceCollection> services, params (string Key, string Value)[] settings)
    {
        var app = new TestApp { Database = await TestDatabase.CreateAsync() };
        Directory.CreateDirectory(app._data);
        app._factory = new WebApplicationFactory<Program>().WithWebHostBuilder(web =>
        {
            web.UseEnvironment("Testing");
            web.UseSetting("ConnectionStrings:Default", app.Database.Db.Database.GetConnectionString());
            web.UseSetting("DataDirectory", app._data);
            web.UseSetting("Logging:LogLevel:Default", "Warning");
            web.UseSetting("MAT_API_KEY", ApiKey);
            foreach (var (key, value) in settings)
            {
                web.UseSetting(key, value);
            }

            web.ConfigureTestServices(services);
        });
        return app;
    }

    /// <summary>A browser without a sign-in (cookies kept, no redirects followed), in English.</summary>
    public HttpClient Client()
    {
        var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        client.DefaultRequestHeaders.AcceptLanguage.ParseAdd("en");
        return client;
    }

    /// <summary>A caller of the platform API with the key.</summary>
    public HttpClient Api()
    {
        var client = Client();
        client.DefaultRequestHeaders.Add("X-Api-Key", ApiKey);
        return client;
    }

    /// <summary>An account with the test password.</summary>
    public async Task AddUserAsync(string email, UserRole role)
    {
        Database.Db.Users.Add(new User { Email = email, DisplayName = email.Split('@')[0], PasswordHash = new PasswordService().Hash(Password), Role = role });
        await Database.Db.SaveChangesAsync();
    }

    /// <summary>A program with the key of a device, connected the way a person does it.</summary>
    public async Task<HttpClient> DeviceAsync(HttpClient browser, string name = "PC of Lena")
    {
        var program = Client();
        var start = await (await program.PostAsJsonAsync("/api/apps/v1/device/start", new { client = "matpixel-desktop", deviceName = name })).Content.ReadFromJsonAsync<JsonElement>();
        var page = await browser.GetStringAsync(new Uri(start.GetProperty("verificationUrl").GetString()!).PathAndQuery);
        Assert.Contains(name, page, StringComparison.Ordinal);
        var answer = await browser.PostAsync("/api/apps/v1/device/form", new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["code"] = start.GetProperty("userCode").GetString()!, ["do"] = "allow", ["__RequestVerificationToken"] = TokenOf(page),
        }));
        Assert.Contains("result=allowed", answer.Headers.Location!.OriginalString, StringComparison.Ordinal);
        var poll = await (await program.PostAsJsonAsync("/api/apps/v1/device/poll", new { deviceCode = start.GetProperty("deviceCode").GetString() })).Content.ReadFromJsonAsync<JsonElement>();
        program.DefaultRequestHeaders.Authorization = new("Bearer", poll.GetProperty("token").GetString());
        return program;
    }

    /// <summary>The scripts of the editor on a page of this server.</summary>
    public async Task<HttpClient> EditorAsync(string email)
    {
        var client = await SignInAsync(email);
        client.DefaultRequestHeaders.Add("X-MatPixel", "1");
        return client;
    }

    /// <summary>A browser signed in through the local sign-in form.</summary>
    public async Task<HttpClient> SignInAsync(string email)
    {
        var client = Client();
        var form = await client.GetStringAsync("/Account/Login?local=1");
        var answer = await client.PostAsync("/Account/Login?local=1", new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["Email"] = email,
            ["Password"] = Password,
            ["__RequestVerificationToken"] = TokenOf(form),
        }));
        Assert.Equal(HttpStatusCode.Redirect, answer.StatusCode);
        return client;
    }

    public static string TokenOf(string html)
    {
        var match = TokenRegex().Match(html);
        Assert.True(match.Success, "no anti-forgery token on the page");
        return WebUtility.HtmlDecode(match.Groups["token"].Value);
    }

    public async ValueTask DisposeAsync()
    {
        await _factory.DisposeAsync();
        await Database.DisposeAsync();
        if (Directory.Exists(_data))
        {
            Directory.Delete(_data, recursive: true);
        }
    }

    [GeneratedRegex("""name="__RequestVerificationToken" type="hidden" value="(?<token>[^"]+)""")]
    private static partial Regex TokenRegex();
}
