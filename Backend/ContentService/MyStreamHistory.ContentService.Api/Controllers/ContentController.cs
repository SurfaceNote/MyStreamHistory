using System.Text.Json;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using Amazon.S3;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MyStreamHistory.ContentService.Api.Controllers;

[ApiController]
[Route("content")]
public sealed class ContentController(ContentDbContext db, MediaStorage storage, MediaDelivery delivery,
    MediaDeletion deletion, ILogger<ContentController> logger) : ControllerBase
{
    public sealed record ArticleInput(string Type, string Slug, string Title, string? Summary,
        string SeoTitle, string SeoDescription, JsonElement Body, Guid? CoverId, int Revision, string Language = "en");
    public sealed record TranslationInput(string Language);
    public sealed record GameInput(string TwitchId, string Name);
    private const int MaxGames = 20;

    [HttpGet]
    public Task<IActionResult> ListPublished([FromQuery] string? type, [FromQuery] int page = 1, [FromQuery] string language = "en") =>
        List(type, page, language, null);

    /// <summary>News and reviews linked to a game (Twitch category id), latest first.</summary>
    [HttpGet("games/{game}")]
    public Task<IActionResult> ListByGame(string game, [FromQuery] int page = 1, [FromQuery] string language = "en") =>
        List(null, page, language, game);

    private async Task<IActionResult> List(string? type, int page, string language, string? game)
    {
        if (!ContentLanguages.IsSupported(language)) return BadRequest("Invalid language.");
        if (type is not null && type is not ("news" or "review")) return BadRequest("Invalid type.");
        page = Math.Clamp(page, 1, 10000);
        var query = db.Articles.AsNoTracking().Where(x => x.PublishedAt != null && x.Language == language);
        if (type is not null) query = query.Where(x => x.Type == type);
        if (!string.IsNullOrEmpty(game))
            query = query.Where(x => db.ArticleGames.Any(g => g.TwitchId == game && g.TranslationGroupId == x.TranslationGroupId));
        var total = await query.CountAsync();
        var items = await query.OrderByDescending(x => x.PublishedAt).Skip((page - 1) * 12).Take(12)
            .Select(x => new { x.Id, x.Language, x.Type, x.Slug, Title = x.PublishedTitle, Summary = x.PublishedSummary,
                CoverId = x.PublishedCoverId, x.PublishedAt }).ToListAsync();
        var coverIds = items.Where(x => x.CoverId.HasValue).Select(x => x.CoverId!.Value).ToList();
        var covers = await db.Media.AsNoTracking().Where(x => coverIds.Contains(x.Id)).ToListAsync();
        var urls = covers.ToDictionary(x => x.Id, delivery.Url);
        return Ok(new { items = items.Select(x => new { x.Id, x.Language, x.Type, x.Slug, x.Title, x.Summary,
            x.CoverId, CoverUrl = x.CoverId is Guid id ? urls.GetValueOrDefault(id) : null, x.PublishedAt }), total, page, pageSize = 12 });
    }

    [HttpGet("sitemap.xml")]
    public async Task<IActionResult> Sitemap()
    {
        XNamespace ns = "http://www.sitemaps.org/schemas/sitemap/0.9";
        var articles = await db.Articles.AsNoTracking().Where(x => x.PublishedAt != null)
            .Select(x => new { x.Language, x.Type, x.Slug }).ToListAsync();
        var urls = ContentLanguages.All.SelectMany(language => new[] { ContentLanguages.Prefix(language) + "/", ContentLanguages.Prefix(language) + "/news", ContentLanguages.Prefix(language) + "/reviews", ContentLanguages.Prefix(language) + "/games" })
            .Select(path => new XElement(ns + "url", new XElement(ns + "loc", "https://mystreamhistory.com" + path)))
            .Concat(articles.Select(article => new XElement(ns + "url",
                new XElement(ns + "loc", "https://mystreamhistory.com" + ContentLanguages.ArticlePath(article.Language, article.Type, article.Slug)))));
        var xml = new XDocument(new XDeclaration("1.0", "utf-8", null), new XElement(ns + "urlset", urls));
        return Content(xml.ToString(), "application/xml");
    }

    [HttpGet("{type}/{slug}")]
    public async Task<IActionResult> GetPublished(string type, string slug, [FromQuery] string language = "en")
    {
        if (!ContentLanguages.IsSupported(language)) return BadRequest("Invalid language.");
        if (type is not ("news" or "review")) return NotFound();
        var article = await db.Articles.AsNoTracking().FirstOrDefaultAsync(x => x.Language == language && x.Type == type && x.Slug == slug && x.PublishedAt != null);
        if (article is null) return NotFound();
        var mediaIds = ContentDocument.Validate(JsonSerializer.Deserialize<JsonElement>(article.PublishedBody!));
        if (article.PublishedCoverId is Guid coverId) mediaIds.Add(coverId);
        var assets = await db.Media.AsNoTracking().Where(x => mediaIds.Contains(x.Id)).ToListAsync();
        return Ok(PublicResponse(article, assets.ToDictionary(x => x.Id, delivery.Url), await Translations(article, true), await Games(article)));
    }

    [HttpGet("admin/articles")]
    [Authorize(Policy = "ContentAuthor")]
    public async Task<IActionResult> ListAdmin([FromQuery] string? type, [FromQuery] string? status, [FromQuery] string? search, [FromQuery] int page = 1, [FromQuery] string? language = null,
        [FromQuery] bool grouped = false)
    {
        if (language is not null && !ContentLanguages.IsSupported(language)) return BadRequest("Invalid language.");
        page = Math.Clamp(page, 1, 10000);
        var query = db.Articles.AsNoTracking().AsQueryable();
        if (language is not null) query = query.Where(x => x.Language == language);
        if (type is "news" or "review") query = query.Where(x => x.Type == type);
        if (status == "published") query = query.Where(x => x.PublishedAt != null);
        if (status == "draft") query = query.Where(x => x.PublishedAt == null);
        if (!string.IsNullOrWhiteSpace(search)) query = query.Where(x => x.Title.ToLower().Contains(search.Trim().ToLower()));
        if (grouped) return Ok(await PublicationGroups(query, page));
        var total = await query.CountAsync();
        var items = await query.OrderByDescending(x => x.UpdatedAt).Skip((page - 1) * 20).Take(20)
            .Select(x => new { x.Id, x.Language, x.Type, x.Slug, x.Title, x.Summary, x.CoverId, x.PublishedAt, x.UpdatedAt, x.Revision }).ToListAsync();
        return Ok(new { items, total, page, pageSize = 20 });
    }

    /// <summary>A page of publications that have a matching version, each with all its language versions, latest change first.</summary>
    private async Task<object> PublicationGroups(IQueryable<Article> matching, int page)
    {
        var groups = db.Articles.AsNoTracking()
            .Where(x => matching.Any(match => match.TranslationGroupId == x.TranslationGroupId))
            .GroupBy(x => x.TranslationGroupId).Select(x => new { Id = x.Key, UpdatedAt = x.Max(version => version.UpdatedAt) });
        var total = await groups.CountAsync();
        var shown = await groups.OrderByDescending(x => x.UpdatedAt).ThenBy(x => x.Id).Skip((page - 1) * 20).Take(20).ToListAsync();
        var ids = shown.Select(x => x.Id).ToList();
        var versions = await db.Articles.AsNoTracking().Where(x => ids.Contains(x.TranslationGroupId))
            .Select(x => new { x.TranslationGroupId, x.Id, x.Language, x.Type, x.Title, x.CoverId, x.PublishedAt,
                Matches = matching.Any(match => match.Id == x.Id) }).ToListAsync();
        var items = shown.Select(group =>
        {
            var own = versions.Where(x => x.TranslationGroupId == group.Id)
                .OrderBy(x => Array.IndexOf(ContentLanguages.All, x.Language)).ToList();
            return new { group.Id, own[0].Type, group.UpdatedAt,
                Versions = own.Select(x => new { x.Id, x.Language, x.Title, x.CoverId, x.PublishedAt, x.Matches }) };
        });
        return new { items, total, page, pageSize = 20 };
    }

    [HttpPost("admin/articles")]
    [Authorize(Policy = "ContentAuthor")]
    public async Task<IActionResult> Create([FromBody] ArticleInput input)
    {
        await using var transaction = await db.BeginMediaMutationAsync();
        if (input.Type is not ("news" or "review")) return BadRequest("Invalid article type.");
        var error = await ValidateInput(input);
        if (error is not null) return BadRequest(error);
        var article = new Article { Type = input.Type, Language = input.Language };
        CopyDraft(article, input);
        db.Articles.Add(article);
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateException) { return Conflict("Article URL is already in use."); }
        await transaction.CommitAsync();
        logger.LogInformation("Content author created article {ArticleId}", article.Id);
        return Created($"/content/admin/articles/{article.Id}", await AdminResponse(article));
    }

    [HttpGet("admin/articles/{id:guid}")]
    [Authorize(Policy = "ContentAuthor")]
    public async Task<IActionResult> GetAdmin(Guid id)
    {
        var article = await db.Articles.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id);
        return article is null ? NotFound() : Ok(await AdminResponse(article));
    }

    [HttpPut("admin/articles/{id:guid}")]
    [Authorize(Policy = "ContentAuthor")]
    public async Task<IActionResult> Save(Guid id, [FromBody] ArticleInput input)
    {
        await using var transaction = await db.BeginMediaMutationAsync();
        var article = await db.Articles.FirstOrDefaultAsync(x => x.Id == id);
        if (article is null) return NotFound();
        if (article.Revision != input.Revision) return Conflict("This article was changed in another tab. Reload before saving.");
        if (input.Language != article.Language) return BadRequest("Article language cannot be changed.");
        if (input.Type != article.Type && await db.Articles.AnyAsync(x => x.TranslationGroupId == article.TranslationGroupId && x.Id != article.Id))
            return BadRequest("The type of a translated publication cannot be changed.");
        if (article.SlugLocked && input.Type != article.Type)
            return BadRequest("Published article type cannot be changed.");
        var error = await ValidateInput(input);
        if (error is not null) return BadRequest(error);
        CopyDraft(article, input);
        article.Revision++;
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateConcurrencyException) { return Conflict("This article was changed in another tab."); }
        catch (DbUpdateException) { return Conflict("Article URL is already in use."); }
        await transaction.CommitAsync();
        return Ok(await AdminResponse(article));
    }

    [HttpDelete("admin/articles/{id:guid}")]
    [Authorize(Policy = "ContentAuthor")]
    public async Task<IActionResult> Delete(Guid id, [FromQuery] int revision)
    {
        await using var transaction = await db.BeginMediaMutationAsync();
        var article = await db.Articles.Include(x => x.PublishedMedia).FirstOrDefaultAsync(x => x.Id == id);
        if (article is null) return NotFound();
        if (article.Revision != revision) return Conflict("This article was changed in another tab.");
        db.Articles.Remove(article);
        if (!await db.Articles.AnyAsync(x => x.TranslationGroupId == article.TranslationGroupId && x.Id != id))
            db.ArticleGames.RemoveRange(await db.ArticleGames.Where(x => x.TranslationGroupId == article.TranslationGroupId).ToListAsync());
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateConcurrencyException) { return Conflict("This article was changed in another tab."); }
        await transaction.CommitAsync();
        logger.LogInformation("Content author deleted article {ArticleId}", id);
        return NoContent();
    }

    [HttpGet("admin/articles/{id:guid}/preview")]
    [Authorize(Policy = "ContentAuthor")]
    public async Task<IActionResult> Preview(Guid id)
    {
        var article = await db.Articles.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id);
        return article is null ? NotFound() : Ok(await AdminResponse(article));
    }

    [HttpPost("admin/articles/{id:guid}/publish")]
    [Authorize(Policy = "ContentAuthor")]
    public async Task<IActionResult> Publish(Guid id, [FromBody] int revision)
    {
        await using var transaction = await db.BeginMediaMutationAsync();
        var article = await db.Articles.Include(x => x.PublishedMedia).FirstOrDefaultAsync(x => x.Id == id);
        if (article is null) return NotFound();
        if (revision != article.Revision) return Conflict("Save the current draft before publishing.");
        if (string.IsNullOrWhiteSpace(article.Title) || article.CoverId is null)
            return BadRequest("Title and cover image are required.");
        var body = JsonDocument.Parse(article.Body).RootElement;
        if (!body.TryGetProperty("content", out var blocks) || blocks.GetArrayLength() == 0)
            return BadRequest("Article body is required.");
        var mediaIds = ContentDocument.Validate(body);
        mediaIds.Add(article.CoverId.Value);
        if (await db.Media.CountAsync(x => mediaIds.Contains(x.Id)) != mediaIds.Count)
            return BadRequest("An image is missing from the media library.");
        article.Publish();
        var existingIds = article.PublishedMedia.Select(x => x.MediaId).ToHashSet();
        db.PublishedMedia.RemoveRange(article.PublishedMedia.Where(x => !mediaIds.Contains(x.MediaId)));
        foreach (var mediaId in mediaIds.Except(existingIds))
            db.PublishedMedia.Add(new PublishedMedia { ArticleId = id, MediaId = mediaId });
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateConcurrencyException) { return Conflict("This article was changed in another tab."); }
        await transaction.CommitAsync();
        logger.LogInformation("Content author published article {ArticleId}", id);
        return Ok(await AdminResponse(article));
    }

    [HttpPost("admin/articles/{id:guid}/restore")]
    [Authorize(Policy = "ContentAuthor")]
    public async Task<IActionResult> RestoreDraft(Guid id, [FromBody] int revision)
    {
        await using var transaction = await db.BeginMediaMutationAsync();
        var article = await db.Articles.FirstOrDefaultAsync(x => x.Id == id);
        if (article is null) return NotFound();
        if (article.Revision != revision) return Conflict("This article was changed in another tab.");
        if (article.PublishedAt is null || article.PublishedBody is null)
            return BadRequest("This article has no published version to restore.");
        article.Title = article.PublishedTitle ?? "";
        article.Summary = article.PublishedSummary ?? "";
        article.SeoTitle = article.PublishedSeoTitle ?? "";
        article.SeoDescription = article.PublishedSeoDescription ?? "";
        article.Body = article.PublishedBody;
        article.CoverId = article.PublishedCoverId;
        article.UpdatedAt = DateTime.UtcNow;
        article.Revision++;
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateConcurrencyException) { return Conflict("This article was changed in another tab."); }
        await transaction.CommitAsync();
        logger.LogInformation("Content author restored draft of article {ArticleId} from publication", id);
        return Ok(await AdminResponse(article));
    }

    [HttpPost("admin/articles/{id:guid}/unpublish")]
    [Authorize(Policy = "ContentAuthor")]
    public async Task<IActionResult> Unpublish(Guid id, [FromBody] int revision)
    {
        await using var transaction = await db.BeginMediaMutationAsync();
        var article = await db.Articles.Include(x => x.PublishedMedia).FirstOrDefaultAsync(x => x.Id == id);
        if (article is null) return NotFound();
        if (article.Revision != revision) return Conflict("This article was changed in another tab.");
        article.Unpublish();
        db.PublishedMedia.RemoveRange(article.PublishedMedia);
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateConcurrencyException) { return Conflict("This article was changed in another tab."); }
        await transaction.CommitAsync();
        logger.LogInformation("Content author unpublished article {ArticleId}", id);
        return Ok(await AdminResponse(article));
    }

    [HttpPost("admin/articles/{id:guid}/translations")]
    [Authorize(Policy = "ContentAuthor")]
    public async Task<IActionResult> CreateTranslation(Guid id, [FromBody] TranslationInput input)
    {
        if (!ContentLanguages.IsSupported(input.Language)) return BadRequest("Invalid language.");
        await using var transaction = await db.BeginMediaMutationAsync();
        var source = await db.Articles.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id);
        if (source is null) return NotFound();
        if (await db.Articles.AnyAsync(x => x.TranslationGroupId == source.TranslationGroupId && x.Language == input.Language))
            return Conflict("A translation in this language already exists.");
        var article = new Article
        {
            Language = input.Language, TranslationGroupId = source.TranslationGroupId, Type = source.Type,
            Slug = "untitled-" + Guid.NewGuid().ToString("N"), Title = source.Title, Summary = source.Summary,
            SeoTitle = source.SeoTitle, SeoDescription = source.SeoDescription, Body = source.Body, CoverId = source.CoverId
        };
        db.Articles.Add(article);
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateException) { return Conflict("A translation in this language already exists."); }
        await transaction.CommitAsync();
        return Created($"/content/admin/articles/{article.Id}", await AdminResponse(article));
    }

    /// <summary>Replaces the games of every language version; the draft and its revision stay as they are.</summary>
    [HttpPut("admin/articles/{id:guid}/games")]
    [Authorize(Policy = "ContentAuthor")]
    public async Task<IActionResult> SaveGames(Guid id, [FromBody] List<GameInput> input)
    {
        if (input.Count > MaxGames) return BadRequest($"A publication can have up to {MaxGames} games.");
        if (input.Any(x => x?.TwitchId is null || !Regex.IsMatch(x.TwitchId, "^[0-9]{1,20}\\z")
            || string.IsNullOrWhiteSpace(x.Name) || x.Name.Trim().Length > 200))
            return BadRequest("Invalid game.");
        await using var transaction = await db.BeginMediaMutationAsync();
        var article = await db.Articles.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id);
        if (article is null) return NotFound();
        var saved = await db.ArticleGames.Where(x => x.TranslationGroupId == article.TranslationGroupId).ToListAsync();
        var games = input.DistinctBy(x => x.TwitchId).ToList();
        db.ArticleGames.RemoveRange(saved.Where(x => games.All(game => game.TwitchId != x.TwitchId)));
        for (var position = 0; position < games.Count; position++)
        {
            var link = saved.FirstOrDefault(x => x.TwitchId == games[position].TwitchId);
            if (link is null)
                db.ArticleGames.Add(link = new ArticleGame { TranslationGroupId = article.TranslationGroupId, TwitchId = games[position].TwitchId });
            link.Name = games[position].Name.Trim();
            link.Position = position;
        }
        await db.SaveChangesAsync();
        await transaction.CommitAsync();
        logger.LogInformation("Content author linked article {ArticleId} to {Count} games", id, games.Count);
        return Ok(await Games(article));
    }

    private async Task<object> Games(Article article) => await db.ArticleGames.AsNoTracking()
        .Where(x => x.TranslationGroupId == article.TranslationGroupId).OrderBy(x => x.Position)
        .Select(x => new { x.TwitchId, x.Name }).ToListAsync();

    private async Task<object> Translations(Article article, bool publishedOnly)
    {
        var versions = await db.Articles.AsNoTracking()
            .Where(x => x.TranslationGroupId == article.TranslationGroupId && (!publishedOnly || x.PublishedAt != null))
            .Select(x => new { x.Id, x.Language, x.Type, x.Slug, x.PublishedAt }).ToListAsync();
        return versions.Select(x => new { x.Id, x.Language, x.Type, x.Slug, x.PublishedAt,
            Path = ContentLanguages.ArticlePath(x.Language, x.Type, x.Slug) }).ToArray();
    }

    [HttpGet("admin/media")]
    [Authorize(Policy = "ContentAuthor")]
    public async Task<IActionResult> ListMedia() => Ok(await db.Media.AsNoTracking().OrderByDescending(x => x.CreatedAt)
        .Take(100).Select(x => new { x.Id, x.FileName, x.ContentType, x.Size, x.CreatedAt }).ToListAsync());

    [HttpPost("admin/media")]
    [Authorize(Policy = "ContentAuthor")]
    [RequestSizeLimit(21 * 1024 * 1024)]
    public async Task<IActionResult> Upload(IFormFile file, CancellationToken cancellationToken)
    {
        if (file is null || file.Length == 0) return BadRequest("Choose an image.");
        await using var input = new MemoryStream();
        await file.CopyToAsync(input, cancellationToken);
        input.Position = 0;
        var kind = ImageInspector.Inspect(input.GetBuffer().AsSpan(0, (int)input.Length));
        if (kind is null) return BadRequest("Only JPEG, PNG, WebP and GIF images are supported.");
        var max = kind == "image/gif" ? 20L * 1024 * 1024 : 10L * 1024 * 1024;
        if (file.Length > max) return BadRequest("Image exceeds the size limit.");
        var extension = kind switch { "image/jpeg" => "jpg", "image/png" => "png", "image/webp" => "webp", _ => "gif" };
        var asset = new MediaAsset
        {
            ContentType = kind,
            FileName = Path.GetFileName(file.FileName)[..Math.Min(Path.GetFileName(file.FileName).Length, 200)],
            Size = file.Length,
            ObjectKey = $"content/{DateTime.UtcNow:yyyy/MM}/{Guid.NewGuid():N}.{extension}"
        };
        await storage.PutAsync(asset, input, cancellationToken);
        db.Media.Add(asset);
        await db.SaveChangesAsync(cancellationToken);
        logger.LogInformation("Content author uploaded media {MediaId} ({ContentType}, {Size} bytes)", asset.Id, asset.ContentType, asset.Size);
        return Created($"/content/media/{asset.Id}", new { asset.Id, asset.FileName, asset.ContentType, asset.Size, asset.CreatedAt });
    }

    [HttpDelete("admin/media/{id:guid}")]
    [Authorize(Policy = "ContentAuthor")]
    public async Task<IActionResult> DeleteMedia(Guid id, CancellationToken cancellationToken)
    {
        MediaDeleteResult result;
        try { result = await deletion.DeleteAsync(id, cancellationToken); }
        catch (AmazonS3Exception exception)
        {
            logger.LogError(exception, "Could not delete content media {MediaId} from S3", id);
            return StatusCode(StatusCodes.Status502BadGateway, "Could not delete the file from storage. Try again.");
        }
        if (result == MediaDeleteResult.NotFound) return NotFound();
        if (result == MediaDeleteResult.InUse) return Conflict("This image is used in a draft or published article. Remove it from all articles and update any published versions before deleting.");
        logger.LogInformation("Content author deleted media {MediaId}", id);
        return NoContent();
    }

    [HttpGet("media/{id:guid}")]
    public async Task<IActionResult> GetMedia(Guid id, CancellationToken cancellationToken)
    {
        var asset = await db.Media.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id);
        if (asset is null) return NotFound();
        var published = await db.PublishedMedia.AnyAsync(x => x.MediaId == id && x.Article.PublishedAt != null);
        var administrator = false;
        if (Request.Headers.Authorization.ToString().StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
        {
            var authentication = await Microsoft.AspNetCore.Authentication.AuthenticationHttpContextExtensions.AuthenticateAsync(
                HttpContext, MyStreamHistory.Shared.Api.Authorization.AdminServiceAuthentication.Scheme);
            administrator = authentication.Succeeded && MyStreamHistory.Shared.Api.Authorization.AdminServiceAuthentication.HasPermission(
                authentication.Principal!, MyStreamHistory.Shared.Api.Authorization.AdminServiceAuthentication.Content);
        }
        if (!published && !administrator)
            return NotFound();
        Response.Headers.CacheControl = published ? "public, max-age=300" : "private, no-store";
        // Authenticated editor requests stay on the API to avoid requiring CDN CORS for Blob previews.
        if (published && delivery.Enabled && !administrator)
            return Redirect(delivery.Url(asset));
        Response.ContentType = asset.ContentType;
        using var objectResponse = await storage.OpenAsync(asset, cancellationToken);
        await objectResponse.ResponseStream.CopyToAsync(Response.Body, cancellationToken);
        return new EmptyResult();
    }

    private async Task<string?> ValidateInput(ArticleInput input)
    {
        if (!ContentLanguages.IsSupported(input.Language)) return "Invalid language.";
        if (input.Type is not ("news" or "review") || string.IsNullOrWhiteSpace(input.Slug)
            || !Regex.IsMatch(input.Slug, "^[a-z0-9]+(?:-[a-z0-9]+)*$") || input.Slug.Length > 100)
            return "Use a lowercase URL slug with letters, numbers and hyphens.";
        if (input.Title is null || input.SeoTitle is null || input.SeoDescription is null)
            return "Article metadata is required.";
        if (input.Title.Length > 180 || input.Summary?.Length > 500 || input.SeoTitle.Length > 180 || input.SeoDescription.Length > 300)
            return "Article metadata is too long.";
        HashSet<Guid> images;
        try { images = ContentDocument.Validate(input.Body); }
        catch (Exception exception) when (exception is ArgumentException or InvalidOperationException or FormatException or JsonException) { return exception.Message; }
        if (input.CoverId is Guid cover) images.Add(cover);
        return await db.Media.CountAsync(x => images.Contains(x.Id)) == images.Count ? null : "An image is missing from the media library.";
    }

    private static void CopyDraft(Article article, ArticleInput input)
    {
        article.Type = input.Type;
        article.Slug = input.Slug;
        article.Title = input.Title.Trim();
        article.Summary = input.Summary?.Trim() ?? "";
        article.SeoTitle = input.SeoTitle.Trim();
        article.SeoDescription = input.SeoDescription.Trim();
        article.Body = input.Body.GetRawText();
        article.CoverId = input.CoverId;
        article.UpdatedAt = DateTime.UtcNow;
    }

    private async Task<object> AdminResponse(Article a) => new
    {
        a.Id, a.Language, a.TranslationGroupId, a.Type, a.Slug, a.SlugLocked, a.Title, a.Summary, a.SeoTitle, a.SeoDescription,
        Body = JsonSerializer.Deserialize<JsonElement>(a.Body), a.CoverId, a.PublishedAt, a.UpdatedAt, a.Revision, Translations = await Translations(a, false), Games = await Games(a)
    };

    private object PublicResponse(Article a, IReadOnlyDictionary<Guid, string> urls, object translations, object games) => new
    {
        a.Id, a.Language, a.TranslationGroupId, a.Type, a.Slug, Title = a.PublishedTitle, Summary = a.PublishedSummary,
        SeoTitle = a.PublishedSeoTitle, SeoDescription = a.PublishedSeoDescription,
        Body = delivery.Body(a.PublishedBody!, urls), CoverId = a.PublishedCoverId,
        CoverUrl = a.PublishedCoverId is Guid id ? urls.GetValueOrDefault(id) : null, a.PublishedAt, Translations = translations, Games = games
    };

}
