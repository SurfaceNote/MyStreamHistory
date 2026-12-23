using MassTransit;
using Microsoft.EntityFrameworkCore;
using MyStreamHistory.Shared.Base.Contracts;
using MyStreamHistory.Shared.Base.Contracts.StreamSessions.Requests;
using MyStreamHistory.Shared.Base.Contracts.StreamSessions.Responses;
using MyStreamHistory.TwitchTrackingService.Infrastructure.Persistence;

namespace MyStreamHistory.TwitchTrackingService.Api.Consumers;

public class GetLiveStreamersConsumer(
    TwitchTrackingDbContext dbContext,
    ILogger<GetLiveStreamersConsumer> logger) : IConsumer<GetLiveStreamersRequestContract>
{
    /// <summary>One row per channel: its latest stream and the category that was streamed last.</summary>
    public static IQueryable<LatestStreamDto> LatestStreams(TwitchTrackingDbContext dbContext)
    {
        var sessions = dbContext.StreamSessions.AsNoTracking();
        return sessions
            .Select(s => s.TwitchUserId)
            .Distinct()
            .SelectMany(id => sessions
                .Where(s => s.TwitchUserId == id)
                .OrderByDescending(s => s.StartedAt)
                .Take(1))
            .Select(s => new LatestStreamDto
            {
                TwitchUserId = s.TwitchUserId,
                StartedAt = s.StartedAt,
                CategoryName = s.StreamCategories
                    .OrderByDescending(c => c.StartedAt)
                    .Select(c => c.TwitchCategory.Name)
                    .FirstOrDefault() ?? s.GameName,
                Language = s.Language
            });
    }

    public async Task Consume(ConsumeContext<GetLiveStreamersRequestContract> context)
    {
        try
        {
            var twitchUserIds = await dbContext.StreamSessions
                .AsNoTracking()
                .Where(s => s.IsLive)
                .Select(s => s.TwitchUserId)
                .Distinct()
                .ToListAsync(context.CancellationToken);

            var latestStreams = await LatestStreams(dbContext).ToListAsync(context.CancellationToken);

            await context.RespondAsync(new GetLiveStreamersResponseContract
            {
                TwitchUserIds = twitchUserIds,
                LatestStreams = latestStreams
            });
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Error getting live streamers");
            await context.RespondAsync(new BaseFailedResponseContract
            {
                Reason = $"Error getting live streamers: {ex.Message}"
            });
        }
    }
}
