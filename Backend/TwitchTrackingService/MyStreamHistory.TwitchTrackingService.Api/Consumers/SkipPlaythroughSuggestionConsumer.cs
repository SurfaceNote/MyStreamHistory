using MassTransit;
using MyStreamHistory.Shared.Base.Contracts;
using MyStreamHistory.Shared.Base.Contracts.Playthroughs.Requests;
using MyStreamHistory.Shared.Base.Contracts.Playthroughs.Responses;
using MyStreamHistory.TwitchTrackingService.Application.Interfaces;

namespace MyStreamHistory.TwitchTrackingService.Api.Consumers;

public class SkipPlaythroughSuggestionConsumer(
    IPlaythroughService playthroughService,
    ILogger<SkipPlaythroughSuggestionConsumer> logger) : IConsumer<SkipPlaythroughSuggestionRequestContract>
{
    public async Task Consume(ConsumeContext<SkipPlaythroughSuggestionRequestContract> context)
    {
        var message = context.Message;
        try
        {
            await playthroughService.SetSuggestionSkippedAsync(message.TwitchUserId, message.TwitchCategoryId, message.Skipped, context.CancellationToken);
            await context.RespondAsync(new SkipPlaythroughSuggestionResponseContract { Success = true });
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Error while skipping the suggestion of game {TwitchCategoryId}", message.TwitchCategoryId);
            await context.RespondAsync(new BaseFailedResponseContract { Reason = ex.Message });
        }
    }
}
