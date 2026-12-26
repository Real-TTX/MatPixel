using MatPixel.Localization;
using MatPixel.Services;
using MatPixel.Services.Pictures;
using Microsoft.AspNetCore.Mvc;

namespace MatPixel.Pages.Pictures;

/// <summary>The trash: deleted pictures stay thirty days; the page of a picture brings it back.</summary>
public sealed class TrashModel(PictureService pictures) : AppPageModel
{
    private const int PageSize = 48;

    public PagerModel Pager { get; private set; } = null!;

    public IReadOnlyList<PictureRow> Items { get; private set; } = [];

    public async Task OnGetAsync()
    {
        var page = ListQuery.Page(Request);
        var list = await pictures.ListAsync(UserId, new PictureCriteria(Offset: (page - 1) * PageSize, Limit: PageSize, Trash: true), HttpContext.RequestAborted);
        Items = list.Items;
        Pager = new PagerModel { Page = page, PageSize = PageSize, Total = list.Total, Url = p => p <= 1 ? "/Pictures/Trash" : $"/Pictures/Trash?page={p}" };
    }

    public async Task<IActionResult> OnPostEmptyAsync()
    {
        await pictures.EraseAsync(UserId, null, HttpContext.RequestAborted);
        Flash(Text.T("Trash.Emptied"));
        return LocalRedirect("/Pictures/Trash");
    }
}
