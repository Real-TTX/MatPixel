using MatPixel.Localization;
using MatPixel.Services;
using Microsoft.AspNetCore.Mvc;

namespace MatPixel.Pages.Admin;

/// <summary>The settings of the installation (registration, space per account) and what is in it; the same values as the platform API (<see cref="InstanceService"/>).</summary>
public sealed class SystemModel(InstanceService instance) : AppPageModel
{
    [BindProperty] public bool RegistrationOpen { get; set; }

    [BindProperty] public int SpacePerUserMb { get; set; }

    public InstanceSnapshot Counts { get; private set; } = null!;

    public string Database { get; private set; } = string.Empty;

    public async Task OnGetAsync()
    {
        (RegistrationOpen, SpacePerUserMb) = await instance.SettingsAsync();
        Counts = await instance.SnapshotAsync();
        Database = instance.DatabaseName();
    }

    public async Task<IActionResult> OnPostAsync()
    {
        await instance.SaveSettingsAsync(new InstanceSettings(RegistrationOpen, SpacePerUserMb));
        Flash(Text.T("Common.Saved"));
        return LocalRedirect("/Admin/System");
    }
}
