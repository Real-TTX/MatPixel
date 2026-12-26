using MatPixel.Localization;
using MatPixel.Services;
using MatPixel.Services.Pictures;

namespace MatPixel.Pages.Pictures;

/// <summary>My pictures: what the person keeps on this server, the newest first.</summary>
public sealed class IndexModel(PictureService pictures) : AppPageModel
{
    private const int PageSize = 48;

    public ToolbarModel Toolbar { get; private set; } = null!;

    public PagerModel Pager { get; private set; } = null!;

    public IReadOnlyList<PictureRow> Items { get; private set; } = [];

    /// <summary>"128 MB" or "128 MB of 2 GB".</summary>
    public string Space { get; private set; } = string.Empty;

    public async Task OnGetAsync()
    {
        var search = ListQuery.Text(Request, "q");
        var sort = ListQuery.Text(Request, "sort") ?? "saved";
        var descending = ListQuery.Descending(Request, byDefault: true);
        var page = ListQuery.Page(Request);
        var list = await pictures.ListAsync(UserId, new PictureCriteria(search, sort, descending, (page - 1) * PageSize, PageSize), HttpContext.RequestAborted);
        Items = list.Items;
        Toolbar = new ToolbarModel
        {
            Id = "pictures",
            Action = "/Pictures",
            Label = Text.T("Pictures.Title"),
            Search = search,
            SearchField = true,
            SearchPlaceholder = Text.T("Common.Name"),
            SortOptions = [new("saved", Text.T("Pictures.Saved")), new("name", Text.T("Common.Name")), new("size", Text.T("Pictures.Size"))],
            Sort = sort,
            Descending = descending,
            DefaultSort = "saved",
            DefaultDescending = true,
            Total = list.Total,
            Matching = list.Matching,
            Noun = Text.T("Pictures.Many"),
            NounOne = Text.T("Pictures.One"),
        };
        Pager = new PagerModel { Page = page, PageSize = PageSize, Total = list.Matching, Url = Toolbar.UrlWithPage };

        var (used, of) = await pictures.SpaceAsync(UserId, HttpContext.RequestAborted);
        Space = of is { } limit ? Text.T("Pictures.SpaceOf", Ui.Bytes(used), Ui.Bytes(limit)) : used > 0 ? Text.T("Pictures.Space", Ui.Bytes(used)) : string.Empty;
    }
}
