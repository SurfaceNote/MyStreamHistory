using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using MyStreamHistory.Shared.Application.Transport;
using MyStreamHistory.Shared.Base.Contracts.Community;
using MyStreamHistory.Shared.Base.Contracts.Overlay;
using MyStreamHistory.ViewerService.Application.Interfaces;
using MyStreamHistory.ViewerService.Domain.Entities;
using MyStreamHistory.ViewerService.Infrastructure.Persistence;

namespace MyStreamHistory.ViewerService.Infrastructure.Services;

public class OverlayService(ViewerServiceDbContext db, IViewerStatsRepository stats, ITransportBus bus, TimeProvider time) : IOverlayService
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private const int TokenBytes = 24;
    /// <summary>More than is shown, so that a viewer who climbs into the top still has a known gain.</summary>
    private const int TopLimit = 100;
    /// <summary>Covers the current month and the month in which a stream that is still live began.</summary>
    private static readonly TimeSpan SessionLookback = TimeSpan.FromDays(62);

    public async Task<OverlaySettingsResponse> GetSettingsAsync(string channel, string? language, CancellationToken cancellationToken = default) =>
        ToResponse(await GetOrCreateAsync(channel, language, cancellationToken));

    public async Task<OverlaySettingsResponse> UpdateSettingsAsync(string channel, OverlaySettingsDto settings, CancellationToken cancellationToken = default)
    {
        if (!settings.IsValid()) return new() { Error = "invalidOverlaySettings" };
        var overlay = await GetOrCreateAsync(channel, settings.Language, cancellationToken);
        overlay.SettingsJson = JsonSerializer.Serialize(settings, Json);
        overlay.UpdatedAt = time.GetUtcNow().UtcDateTime;
        await db.SaveChangesAsync(cancellationToken);
        return ToResponse(overlay);
    }

    public async Task<OverlaySettingsResponse> RotateTokenAsync(string channel, CancellationToken cancellationToken = default)
    {
        var overlay = await GetOrCreateAsync(channel, null, cancellationToken);
        overlay.Token = NewToken();
        overlay.UpdatedAt = time.GetUtcNow().UtcDateTime;
        await db.SaveChangesAsync(cancellationToken);
        return ToResponse(overlay);
    }

    public async Task<GetOverlayResponse> GetByTokenAsync(string token, CancellationToken cancellationToken = default)
    {
        var overlay = await FindAsync(token, cancellationToken);
        if (overlay == null) return new();
        var sessions = await GetSessionsAsync(overlay.StreamerTwitchUserId, time.GetUtcNow().UtcDateTime, cancellationToken);
        return new()
        {
            Found = true,
            StreamerTwitchUserId = overlay.StreamerTwitchUserId,
            IsLive = sessions.Any(s => s.IsLive),
            Settings = Settings(overlay)
        };
    }

    public async Task<GetOverlayTopResponse> GetTopAsync(string token, string period, CancellationToken cancellationToken = default)
    {
        var overlay = await FindAsync(token, cancellationToken);
        if (overlay == null || !OverlayPeriods.IsValid(period)) return new();
        var channel = overlay.StreamerTwitchUserId;
        if (period == OverlayPeriods.All)
            return new() { Found = true, PeriodKey = OverlayPeriods.All, Viewers = await GetAllTimeTopAsync(channel, cancellationToken) };

        var sessions = await GetRecentSessionsAsync(channel, cancellationToken);
        if (period == OverlayPeriods.Month)
        {
            var (month, viewers) = await GetMonthTopAsync(channel, sessions, cancellationToken);
            return new() { Found = true, PeriodKey = month, Viewers = viewers };
        }

        var live = Live(sessions);
        return live == null
            ? new() { Found = true }
            : new() { Found = true, PeriodKey = live.Id.ToString(), Viewers = await GetTopAsync(channel, live.CategoryIds, cancellationToken) };
    }

    public async Task<GetChannelOverlayResponse> GetChannelOverlayAsync(string channel, CancellationToken cancellationToken = default)
    {
        var overlay = await db.OverlaySettings.AsNoTracking().FirstOrDefaultAsync(o => o.StreamerTwitchUserId == channel, cancellationToken);
        var sessions = await GetSessionsAsync(channel, time.GetUtcNow().UtcDateTime, cancellationToken);
        return new()
        {
            Exists = overlay != null,
            IsLive = sessions.Any(s => s.IsLive),
            Settings = overlay == null ? new() : Settings(overlay)
        };
    }

    public async Task<GetChannelOverlayTopResponse> GetChannelTopAsync(string channel, string period, CancellationToken cancellationToken = default)
    {
        if (period == OverlayPeriods.All) return new() { PeriodKey = OverlayPeriods.All, Viewers = await GetAllTimeTopAsync(channel, cancellationToken) };
        if (period == OverlayPeriods.Month)
        {
            var (month, viewers) = await GetMonthTopAsync(channel, await GetRecentSessionsAsync(channel, cancellationToken), cancellationToken);
            return new() { PeriodKey = month, Viewers = viewers };
        }

        var sessions = await GetSessionsAsync(channel, null, cancellationToken);
        var stream = Live(sessions) ?? sessions.MaxBy(s => s.StartedAt);
        return stream == null
            ? new()
            : new()
            {
                PeriodKey = stream.Id.ToString(),
                StreamStartedAt = stream.StartedAt,
                IsLive = stream.IsLive,
                Viewers = await GetTopAsync(channel, stream.CategoryIds, cancellationToken)
            };
    }

    private async Task<List<OverlayViewerDto>> GetAllTimeTopAsync(string channel, CancellationToken cancellationToken) =>
        (await stats.GetTopViewersByStreamerAsync(channel, TopLimit, cancellationToken)).Select(s => ToViewer(s.Viewer, s.Experience)).ToList();

    private async Task<(string Month, List<OverlayViewerDto> Viewers)> GetMonthTopAsync(string channel, List<CommunitySession> sessions, CancellationToken cancellationToken)
    {
        // A stream belongs to the month it began in, so a broadcast that runs past midnight keeps its month.
        var zone = await GetTimeZoneAsync(channel, cancellationToken);
        var month = MonthOf(Live(sessions)?.StartedAt ?? time.GetUtcNow().UtcDateTime, zone);
        var categories = sessions.Where(s => MonthOf(s.StartedAt, zone) == month).SelectMany(s => s.CategoryIds).ToList();
        return (month, await GetTopAsync(channel, categories, cancellationToken));
    }

    private async Task<List<OverlayViewerDto>> GetTopAsync(string channel, List<Guid> categoryIds, CancellationToken cancellationToken)
    {
        if (categoryIds.Count == 0) return [];
        // The same audience as in the all-time ranking: without the broadcaster and the listed bots.
        var excludedLogins = db.RankingExcludedAccounts.Select(a => a.Login);
        var top = await db.ViewerCategoryWatches.AsNoTracking()
            .Where(w => categoryIds.Contains(w.StreamCategoryId))
            .Where(w => w.Viewer.TwitchUserId != channel)
            .Where(w => !excludedLogins.Contains(w.Viewer.Login.ToLower()))
            .GroupBy(w => w.ViewerId)
            .Select(g => new { ViewerId = g.Key, Experience = g.Sum(w => w.Experience) })
            .OrderByDescending(v => v.Experience).ThenBy(v => v.ViewerId)
            .Take(TopLimit)
            .ToListAsync(cancellationToken);

        var ids = top.Select(v => v.ViewerId).ToList();
        var viewers = await db.Viewers.AsNoTracking().Where(v => ids.Contains(v.Id)).ToDictionaryAsync(v => v.Id, cancellationToken);
        return top.Select(v => ToViewer(viewers[v.ViewerId], v.Experience)).ToList();
    }

    private static CommunitySession? Live(List<CommunitySession> sessions) => sessions.Where(s => s.IsLive).MaxBy(s => s.StartedAt);

    private Task<List<CommunitySession>> GetRecentSessionsAsync(string channel, CancellationToken cancellationToken) =>
        GetSessionsAsync(channel, time.GetUtcNow().UtcDateTime - SessionLookback, cancellationToken);

    private async Task<List<CommunitySession>> GetSessionsAsync(string channel, DateTime? since, CancellationToken cancellationToken)
    {
        var response = await bus.SendRequestAsync<GetCommunitySessionsRequest, GetCommunitySessionsResponse>(
            new() { TwitchUserId = int.Parse(channel), StartedSince = since }, cancellationToken);
        return response.Success?.Sessions ?? throw new InvalidOperationException("Stream sessions are unavailable");
    }

    private async Task<TimeZoneInfo> GetTimeZoneAsync(string channel, CancellationToken cancellationToken)
    {
        var id = await db.CommunitySettings.AsNoTracking().Where(s => s.StreamerTwitchUserId == channel)
            .Select(s => s.TimeZoneId).FirstOrDefaultAsync(cancellationToken);
        return id != null && TimeZoneInfo.TryFindSystemTimeZoneById(id, out var zone) ? zone : TimeZoneInfo.Utc;
    }

    private static string MonthOf(DateTime utc, TimeZoneInfo zone) =>
        TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), zone).ToString("yyyy-MM", System.Globalization.CultureInfo.InvariantCulture);

    private Task<OverlaySettings?> FindAsync(string token, CancellationToken cancellationToken) =>
        db.OverlaySettings.AsNoTracking().FirstOrDefaultAsync(o => o.Token == token, cancellationToken);

    private async Task<OverlaySettings> GetOrCreateAsync(string channel, string? language, CancellationToken cancellationToken)
    {
        var existing = await db.OverlaySettings.FirstOrDefaultAsync(o => o.StreamerTwitchUserId == channel, cancellationToken);
        if (existing != null) return existing;

        var now = time.GetUtcNow().UtcDateTime;
        var settings = new OverlaySettingsDto();
        if (OverlaySettingsDto.IsLanguage(language)) settings.Language = language!;
        var created = new OverlaySettings
        {
            StreamerTwitchUserId = channel,
            Token = NewToken(),
            SettingsJson = JsonSerializer.Serialize(settings, Json),
            CreatedAt = now,
            UpdatedAt = now
        };
        db.OverlaySettings.Add(created);
        try
        {
            await db.SaveChangesAsync(cancellationToken);
            return created;
        }
        catch (DbUpdateException)
        {
            // Two tabs can open the settings for the first time together: keep the row that won.
            db.Entry(created).State = EntityState.Detached;
            var winner = await db.OverlaySettings.FirstOrDefaultAsync(o => o.StreamerTwitchUserId == channel, cancellationToken);
            if (winner == null) throw;
            return winner;
        }
    }

    private static string NewToken() => Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(TokenBytes));

    private static OverlaySettingsDto Settings(OverlaySettings overlay) =>
        JsonSerializer.Deserialize<OverlaySettingsDto>(overlay.SettingsJson, Json) ?? new();

    private static OverlaySettingsResponse ToResponse(OverlaySettings overlay) => new() { Token = overlay.Token, Settings = Settings(overlay) };

    private static OverlayViewerDto ToViewer(Viewer viewer, decimal experience) => new()
    {
        TwitchUserId = viewer.TwitchUserId,
        DisplayName = string.IsNullOrWhiteSpace(viewer.DisplayName) ? viewer.Login : viewer.DisplayName,
        ProfileImageUrl = viewer.ProfileImageUrl,
        Experience = experience
    };
}
