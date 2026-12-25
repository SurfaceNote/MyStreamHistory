using MassTransit;
using Microsoft.EntityFrameworkCore;
using MyStreamHistory.Shared.Base.Contracts.Viewers;
using MyStreamHistory.ViewerService.Application.Interfaces;
using MyStreamHistory.ViewerService.Application.Services;
using MyStreamHistory.ViewerService.Infrastructure.Persistence;

namespace MyStreamHistory.ViewerService.Api.Consumers;

public class GetPlaythroughAudienceConsumer(
    ViewerServiceDbContext db,
    IRankingExclusionRepository exclusions) : IConsumer<GetPlaythroughAudienceRequest>
{
    public async Task Consume(ConsumeContext<GetPlaythroughAudienceRequest> context) =>
        await context.RespondAsync(await LoadAsync(context.Message, context.CancellationToken));

    public async Task<GetPlaythroughAudienceResponse> LoadAsync(
        GetPlaythroughAudienceRequest request,
        CancellationToken cancellationToken = default)
    {
        var segmentIds = request.Playthroughs.SelectMany(p => p.Segments).Select(s => s.SegmentId).Distinct().ToList();
        if (segmentIds.Count == 0)
        {
            return new GetPlaythroughAudienceResponse
            {
                Playthroughs = request.Playthroughs
                    .Select(p => new PlaythroughAudienceResult { PlaythroughId = p.PlaythroughId })
                    .ToList()
            };
        }

        var watches = await db.ViewerCategoryWatches.AsNoTracking()
            .Where(w => segmentIds.Contains(w.StreamCategoryId))
            .Select(w => new SegmentWatch(w.ViewerId, w.StreamCategoryId, w.MinutesWatched))
            .ToListAsync(cancellationToken);
        var viewerIds = watches.Select(w => w.ViewerId).Distinct().ToList();
        var bots = await exclusions.GetLoginsAsync(cancellationToken);
        var excluded = (await db.Viewers.AsNoTracking()
                .Where(v => viewerIds.Contains(v.Id))
                .Select(v => new { v.Id, v.TwitchUserId, v.Login })
                .ToListAsync(cancellationToken))
            .Where(v => bots.Contains(v.Login) || RankingExclusions.IsBroadcaster(v.TwitchUserId, request.StreamerTwitchUserId))
            .Select(v => v.Id)
            .ToHashSet();

        var audiences = request.Playthroughs
            .Select(p => (p.PlaythroughId, Audience: PlaythroughAudienceCalculator.Build(p, watches, excluded, request.Offset, request.Limit)))
            .ToList();

        // Names, avatars and levels are needed only for the people shown.
        var shownIds = audiences
            .SelectMany(a => a.Audience.Viewers)
            .Select(v => v.ViewerId)
            .Distinct()
            .ToList();
        var profiles = await db.Viewers.AsNoTracking()
            .Where(v => shownIds.Contains(v.Id))
            .ToDictionaryAsync(v => v.Id, cancellationToken);
        var experience = await db.ViewerStats.AsNoTracking()
            .Where(s => s.StreamerTwitchUserId == request.StreamerTwitchUserId && shownIds.Contains(s.ViewerId))
            .ToDictionaryAsync(s => s.ViewerId, s => s.Experience, cancellationToken);

        List<PlaythroughViewerDto> Map(IEnumerable<PlaythroughViewer> viewers) => viewers
            .Where(v => profiles.ContainsKey(v.ViewerId))
            .Select(v => new PlaythroughViewerDto
            {
                TwitchUserId = profiles[v.ViewerId].TwitchUserId,
                DisplayName = profiles[v.ViewerId].DisplayName,
                ProfileImageUrl = profiles[v.ViewerId].ProfileImageUrl,
                Minutes = v.Minutes,
                StreamsCount = v.StreamsCount,
                Level = experience.TryGetValue(v.ViewerId, out var value) ? ViewerLevels.ForExperience(value) : null
            })
            .ToList();

        return new GetPlaythroughAudienceResponse
        {
            Playthroughs = audiences.Select(a => new PlaythroughAudienceResult
            {
                PlaythroughId = a.PlaythroughId,
                Audience = new PlaythroughAudienceDto
                {
                    RecordedStreamsCount = a.Audience.RecordedStreamsCount,
                    ViewersCount = a.Audience.ViewersCount,
                    Viewers = Map(a.Audience.Viewers)
                }
            }).ToList()
        };
    }
}
