using System.Text.Json;
using MatPixel.Api;
using MatPixel.Services;
using MatPlatform;

namespace MatPixel.Platform;

/// <summary>
/// MatPixel as an app of the platform contract (MatDesign docs/PLATFORM.md, contract 2) on the shared package MatPlatform (the folder <c>MatPlatform/</c>, a copy):
/// how a consumer such as Mattiverse shows MatPixel (<see cref="Describe"/>: tiles, the setting, buttons), what it consumes (the sign-in), what it adds to a shell (the
/// launcher MatPixel with a new picture, the widget Active users for administrators), its values and what its buttons do.
/// The values come from the services (no DbContext here: this is the web layer).
/// </summary>
public sealed class MatPixelPlatform(InstanceService instance, ILogger<MatPixelPlatform> log)
    : IMatPlatformState, IMatPlatformConfiguration, IMatPlatformActions, IMatPlatformHealth
{
    /// <summary>The id of MatPixel in the platform (and the default client id at MatIdentity).</summary>
    public const string AppId = "matpixel";

    /// <summary>The accent of MatPixel (coral, see <c>wwwroot/css/app.css</c>).</summary>
    public const string Accent = Ui.Accent;

    /// <summary>The picture of MatPixel (the mark of its logo), for the app and its launcher.</summary>
    public const string Mark = "/img/logo/matpixel-mark.svg";

    /// <summary>The MatApiDefinition of MatPixel (<c>GET /api</c>); <c>auth</c> and <c>endpoints</c> are set by MatPlatform.</summary>
    public static void Describe(MatPlatformBuilder o)
    {
        var T = o.T;

        o.App(AppId, "MatPixel", T("Bildeditor im Browser – Ebenen, Pinsel, Mischmodi; mit eigenen Bildern auf deinem Server", "Image editor in the browser – layers, brushes, blend modes; with your own pictures on your server"), AppInfo.Version, Mark, Accent, "/Editor");

        // What MatPixel does for other apps (docs/EDIT.md): MatPhoto opens a photo here and gets a finished copy back.
        o.Provides(ImageEditApi.Capability, label: T("Bearbeitet Bilder für", "Edits pictures for"));

        // What MatPixel uses from other apps: the sign-in and the mails, both optional and set by their variables.
        o.Consumes(MatCapabilities.IdentityOidc, optional: true);
        o.Consumes(MatCapabilities.MailSmtp, optional: true);

        // What MatPixel adds to the home screen of a shell (Mattiverse): the editor, and a widget for administrators.
        o.Launcher("editor", "MatPixel", Mark, "/Editor");
        o.QuickAction("editor", T("Neues Bild", "New picture"), "plus", url: "/Editor?new=1");
        o.QuickAction("editor", T("Meine Bilder", "My pictures"), "image", url: "/Pictures");
        o.Widget(new MatWidget("users", T("Aktive Benutzer", "Active users"), MatWidgetKinds.Stat)
        {
            Items = ["users"],
            Icon = "users",
            Url = "/Admin/Users",
            Audience = MatAudience.Admin,
        });

        o.Page("overview", T("Übersicht", "Overview"), "dashboard",
            MatSection.Tiles("users", "activeLast7Days", "pictures", "space", "registration", "lastSignIn"),
            MatSection.Actions("openApp", "openUsers", "openConnections", "openSystem", "cleanUp"));
        o.Page("settings", T("Einstellungen", "Settings"), "settings",
            MatSection.Form(T("Allgemein", "General"), "registrationOpen", "spacePerUser"));

        o.Tile("users", T("Aktive Benutzer", "Active users"), icon: "users");
        o.Tile("activeLast7Days", T("Angemeldet in 7 Tagen", "Signed in within 7 days"), icon: "activity");
        o.Tile("pictures", T("Bilder", "Pictures"), icon: "image");
        o.Tile("space", T("Belegt", "Used space"), "text", icon: "hard-drive");
        o.Tile("registration", T("Registrierung", "Sign-up"), "status", icon: "user");
        o.Tile("lastSignIn", T("Letzte Anmeldung", "Last sign-in"), "time", icon: "clock");

        o.Field(new MatField("registrationOpen", T("Registrierung offen", "Open sign-up"), "bool")
        {
            Hint = T("Aus: nur Administratoren legen Konten an.", "Off: only administrators create accounts."),
        });

        o.Field(new MatField("spacePerUser", T("Speicherplatz je Konto (MB)", "Space per account (MB)"), "number")
        {
            Min = 0,
            Max = InstanceService.MaxSpaceMb,
            Hint = T("0 = ohne Grenze.", "0 = no limit."),
        });

        o.LinkAction("openApp", T("Öffnen", "Open"), "external", "/Editor");
        o.LinkAction("openUsers", T("Benutzer", "Users"), "users", "/Admin/Users");
        o.LinkAction("openConnections", T("Verbindungen", "Connections"), "plug", "/Admin/Connections");
        o.LinkAction("openSystem", T("System", "System"), "settings", "/Admin/System");
        o.PostAction(
            "cleanUp",
            T("Aufräumen", "Clean up"),
            "broom",
            T("Abgelaufene Sitzungen und alte Bilder im Papierkorb jetzt entfernen?", "Remove expired sessions and old pictures in the trash now?"));

        o.Role("admin", T("Administrator", "Administrator"));
        o.Role("user", T("Benutzer", "User"));
    }

    public async Task<IReadOnlyList<MatHealthCheck>> CheckHealthAsync(MatPlatformCall call, CancellationToken ct)
    {
        if (!await instance.CanConnectAsync(ct))
        {
            return [new MatHealthCheck("database", "down", call.T("Die Datenbank ist nicht erreichbar.", "The database cannot be reached."))];
        }

        var checks = new List<MatHealthCheck> { new("database", "ok") };
        if (await instance.AnyUserAsync() && (await instance.SnapshotAsync(ct)).Admins == 0)
        {
            checks.Add(new MatHealthCheck("administrators", "degraded", call.T("Kein aktiver Administrator.", "No active administrator.")));
        }

        return checks;
    }

    public async Task<IReadOnlyDictionary<string, MatStateValue>> GetStateAsync(MatPlatformCall call, CancellationToken ct)
    {
        var s = await instance.SnapshotAsync(ct);
        return new Dictionary<string, MatStateValue>
        {
            ["users"] = new(s.Users),
            ["activeLast7Days"] = new(s.ActiveLast7Days),
            ["pictures"] = new(s.Pictures),
            ["space"] = new(Ui.Bytes(s.PictureBytes)),
            ["registration"] = (await instance.SettingsAsync()).RegistrationOpen
                ? new MatStateValue("info", Text: call.T("Offen", "Open"))
                : new MatStateValue("ok", Text: call.T("Geschlossen", "Closed")),
            ["lastSignIn"] = new(s.LastSignInUtc is { } last ? new DateTimeOffset(DateTime.SpecifyKind(last, DateTimeKind.Utc)) : null),
        };
    }

    public async Task<IReadOnlyDictionary<string, object?>> GetConfigurationAsync(MatPlatformCall call, CancellationToken ct)
    {
        var settings = await instance.SettingsAsync();
        return new Dictionary<string, object?> { ["registrationOpen"] = settings.RegistrationOpen, ["spacePerUser"] = settings.SpacePerUserMb };
    }

    /// <summary>The values are checked against the definition already (MatPlatform, <c>CheckValues</c>).</summary>
    public async Task<IReadOnlyDictionary<string, string>> ConfigureAsync(IReadOnlyDictionary<string, JsonElement> values, MatPlatformCall call, CancellationToken ct)
    {
        var errors = new Dictionary<string, string>();
        var settings = await instance.SettingsAsync();
        foreach (var (key, value) in values)
        {
            if (key == "registrationOpen" && value.ValueKind is (JsonValueKind.True or JsonValueKind.False))
            {
                settings = settings with { RegistrationOpen = value.GetBoolean() };
            }
            else if (key == "spacePerUser" && value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out var space) && space is >= 0 and <= InstanceService.MaxSpaceMb)
            {
                settings = settings with { SpacePerUserMb = space };
            }
            else
            {
                errors[key] = call.T("Dieser Wert passt nicht.", "This value does not fit.");
            }
        }

        if (errors.Count == 0 && values.Count > 0)
        {
            await instance.SaveSettingsAsync(settings);

            // MatPixel has no activity log of its own: the change (the keys, no values) goes to the log of the app.
            log.LogInformation("Settings changed through the platform API by {Caller}: {Keys}", call.Caller, string.Join(", ", values.Keys));
        }

        return errors;
    }

    public async Task<MatActionResult?> RunActionAsync(string id, MatPlatformCall call, CancellationToken ct)
    {
        if (id != "cleanUp")
        {
            return null;
        }

        var result = await instance.CleanUpAsync(ct);
        log.LogInformation("Clean-up through the platform API by {Caller}: {Sessions} sessions, {Pictures} pictures", call.Caller, result.Sessions, result.Pictures);
        return new MatActionResult(true, call.T($"Aufgeräumt: {result.Sessions} Sitzungen, {result.Pictures} Bilder aus dem Papierkorb.", $"Cleaned up: {result.Sessions} sessions, {result.Pictures} pictures of the trash."));
    }
}
