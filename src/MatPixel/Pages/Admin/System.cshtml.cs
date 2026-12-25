using MatPixel.Localization;
using MatPixel.Services;
using Microsoft.AspNetCore.Mvc;

namespace MatPixel.Pages.Admin;

/// <summary>The setting of the installation (registration) and what is in it; the same values as the platform API (<see cref="InstanceService"/>).</summary>
public sealed class SystemModel(InstanceService instance) : AppPageModel
{
    [BindProperty] public bool RegistrationOpen { get; set; }

    public InstanceSnapshot Counts { get; private set; } = null!;

    public string Database { get; private set; } = string.Empty;

    public async Task OnGetAsync()
    {
        RegistrationOpen = await instance.RegistrationOpenAsync();
        Counts = await instance.SnapshotAsync();
        Database = instance.DatabaseName();
    }

    public async Task<IActionResult> OnPostAsync()
    {
        await instance.SaveRegistrationOpenAsync(RegistrationOpen);
        Flash(Text.T("Common.Saved"));
        return LocalRedirect("/Admin/System");
    }
}
