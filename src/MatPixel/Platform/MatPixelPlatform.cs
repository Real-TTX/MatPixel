using System.Text.Json;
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

        o.App(AppId, "MatPixel", T("Bildeditor im Browser – Ebenen, Pinsel, Mischmodi; die Bilder bleiben auf deinem Gerät", "Image editor in the browser – layers, brushes, blend modes; your pictures stay on your device"), AppInfo.Version, Mark, Accent, "/Editor");

        // What MatPixel uses from other apps: the sign-in, optional and set by its variables.
        o.Consumes(MatCapabilities.IdentityOidc, optional: true);

        // What MatPixel adds to the home screen of a shell (Mattiverse): the editor, and a widget for administrators.
        o.Launcher("editor", "MatPixel", Mark, "/Editor");
        o.QuickAction("editor", T("Neues Bild", "New picture"), "plus", url: "/Editor?new=1");
        o.Widget(new MatWidget("users", T("Aktive Benutzer", "Active users"), MatWidgetKinds.Stat)
        {
            Items = ["users"],
            Icon = "users",
            Url = "/Admin/Users",
            Audience = MatAudience.Admin,
        });

        o.Page("overview", T("Übersicht", "Overview"), "dashboard",
            MatSection.Tiles("users", "activeLast7Days", "registration", "lastSignIn"),
            MatSection.Actions("openApp", "openUsers", "openConnections", "openSystem", "cleanUp"));
        o.Page("settings", T("Einstellungen", "Settings"), "settings",
            MatSection.Form(T("Allgemein", "General"), "registrationOpen"));

        o.Tile("users", T("Aktive Benutzer", "Active users"), icon: "users");
        o.Tile("activeLast7Days", T("Angemeldet in 7 Tagen", "Signed in within 7 days"), icon: "activity");
        o.Tile("registration", T("Registrierung", "Sign-up"), "status", icon: "user");
        o.Tile("lastSignIn", T("Letzte Anmeldung", "Last sign-in"), "time", icon: "clock");

        o.Field(new MatField("registrationOpen", T("Registrierung offen", "Open sign-up"), "bool")
        {
            Hint = T("Aus: nur Administratoren legen Konten an.", "Off: only administrators create accounts."),
        });

        o.LinkAction("openApp", T("Öffnen", "Open"), "external", "/Editor");
        o.LinkAction("openUsers", T("Benutzer", "Users"), "users", "/Admin/Users");
        o.LinkAction("openConnections", T("Verbindungen", "Connections"), "plug", "/Admin/Connections");
        o.LinkAction("openSystem", T("System", "System"), "settings", "/Admin/System");
        o.PostAction(
            "cleanUp",
            T("Aufräumen", "Clean up"),
            "broom",
            T("Beendete und abgelaufene Sitzungen jetzt entfernen?", "Remove ended and expired sessions now?"));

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
            ["registration"] = await instance.RegistrationOpenAsync()
                ? new MatStateValue("info", Text: call.T("Offen", "Open"))
                : new MatStateValue("ok", Text: call.T("Geschlossen", "Closed")),
            ["lastSignIn"] = new(s.LastSignInUtc is { } last ? new DateTimeOffset(DateTime.SpecifyKind(last, DateTimeKind.Utc)) : null),
        };
    }

    public async Task<IReadOnlyDictionary<string, object?>> GetConfigurationAsync(MatPlatformCall call, CancellationToken ct)
        => new Dictionary<string, object?> { ["registrationOpen"] = await instance.RegistrationOpenAsync() };

    /// <summary>The values are checked against the definition already (MatPlatform, <c>CheckValues</c>).</summary>
    public async Task<IReadOnlyDictionary<string, string>> ConfigureAsync(IReadOnlyDictionary<string, JsonElement> values, MatPlatformCall call, CancellationToken ct)
    {
        var errors = new Dictionary<string, string>();
        foreach (var (key, value) in values)
        {
            if (key != "registrationOpen" || value.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
            {
                errors[key] = call.T("Dieser Wert passt nicht.", "This value does not fit.");
            }
        }

        if (errors.Count == 0 && values.TryGetValue("registrationOpen", out var open))
        {
            await instance.SaveRegistrationOpenAsync(open.GetBoolean());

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
        log.LogInformation("Clean-up through the platform API by {Caller}: {Sessions} sessions", call.Caller, result.Sessions);
        return new MatActionResult(true, call.T($"Aufgeräumt: {result.Sessions} Sitzungen.", $"Cleaned up: {result.Sessions} sessions."));
    }
}
