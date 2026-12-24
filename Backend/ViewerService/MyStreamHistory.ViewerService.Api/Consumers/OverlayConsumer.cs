using MassTransit;
using MyStreamHistory.Shared.Base.Contracts.Overlay;
using MyStreamHistory.ViewerService.Application.Interfaces;

namespace MyStreamHistory.ViewerService.Api.Consumers;

public class OverlayConsumer(IOverlayService service) :
    IConsumer<GetOverlaySettingsRequest>,
    IConsumer<UpdateOverlaySettingsRequest>,
    IConsumer<RotateOverlayTokenRequest>,
    IConsumer<GetOverlayRequest>,
    IConsumer<GetOverlayTopRequest>,
    IConsumer<GetChannelOverlayRequest>,
    IConsumer<GetChannelOverlayTopRequest>
{
    public async Task Consume(ConsumeContext<GetOverlaySettingsRequest> context) => await context.RespondAsync(
        await service.GetSettingsAsync(context.Message.StreamerTwitchUserId, context.Message.Language, context.CancellationToken));

    public async Task Consume(ConsumeContext<UpdateOverlaySettingsRequest> context) => await context.RespondAsync(
        await service.UpdateSettingsAsync(context.Message.StreamerTwitchUserId, context.Message.Settings, context.CancellationToken));

    public async Task Consume(ConsumeContext<RotateOverlayTokenRequest> context) => await context.RespondAsync(
        await service.RotateTokenAsync(context.Message.StreamerTwitchUserId, context.CancellationToken));

    public async Task Consume(ConsumeContext<GetOverlayRequest> context) => await context.RespondAsync(
        await service.GetByTokenAsync(context.Message.Token, context.CancellationToken));

    public async Task Consume(ConsumeContext<GetOverlayTopRequest> context) => await context.RespondAsync(
        await service.GetTopAsync(context.Message.Token, context.Message.Period, context.CancellationToken));

    public async Task Consume(ConsumeContext<GetChannelOverlayRequest> context) => await context.RespondAsync(
        await service.GetChannelOverlayAsync(context.Message.StreamerTwitchUserId, context.CancellationToken));

    public async Task Consume(ConsumeContext<GetChannelOverlayTopRequest> context) => await context.RespondAsync(
        await service.GetChannelTopAsync(context.Message.StreamerTwitchUserId, context.Message.Period, context.CancellationToken));
}
