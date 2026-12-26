using System.Text.Json;
using MatPixel.Localization;
using MatPixel.Services;
using MatPixel.Services.Editing;
using MatPlatform;

namespace MatPixel.Api;

/// <summary>The capability <c>image.edit</c> (docs/EDIT.md): what other apps ask with the key of their binding. MatPlatform makes and keeps the keys.</summary>
public static class ImageEditApi
{
    public const string Capability = "image.edit";

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static void MapImageEditApi(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup($"/api/provides/{Capability}").AllowAnonymous().DisableAntiforgery().AddEndpointFilter(MatBindingAccess.Require(Capability));

        api.MapGet("/formats", () => Results.Json(new { app = Ui.AppId, version = AppInfo.Version, opens = EditSessionService.Opens, writes = EditSessionService.Writes }, Json));

        api.MapPost("/sessions", async (EditRequest body, HttpContext http, EditSessionService sessions, PublicAddress address) =>
        {
            var (id, expires, error) = await sessions.StartAsync(MatBindingAccess.ConsumerOf(http) ?? "app", body, http.RequestAborted);
            if (id is null)
            {
                return Results.Json(new { error }, Json, statusCode: StatusCodes.Status400BadRequest);
            }

            // what follows # never reaches a log of a server
            var path = $"/Editor#edit={id}";
            return Results.Json(new { path, url = await address.OfAsync(http) + path, expires = DateTime.SpecifyKind(expires, DateTimeKind.Utc) }, Json);
        });
    }
}
