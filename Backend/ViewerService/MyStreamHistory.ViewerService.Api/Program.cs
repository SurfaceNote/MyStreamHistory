using MyStreamHistory.Shared.Api.Features;
using System.Text;
using MyStreamHistory.Shared.Api.Extensions;
using MyStreamHistory.Shared.Infrastructure;
using MyStreamHistory.Shared.Infrastructure.Logging;
using MyStreamHistory.Shared.Infrastructure.Persistence;
using MyStreamHistory.Shared.Infrastructure.Persistence.UnitOfWork;
using MyStreamHistory.Shared.Infrastructure.Transport;
using MyStreamHistory.ViewerService.Api.BackgroundServices;
using MyStreamHistory.ViewerService.Api.Consumers;
using MyStreamHistory.ViewerService.Api.Extensions;
using MyStreamHistory.ViewerService.Infrastructure.Persistence;

Console.OutputEncoding = Encoding.UTF8;

var builder = WebApplication.CreateBuilder(args);
builder.AddSentryObservability();
var twitchDataCollection = builder.AddTwitchDataCollectionFeature();

builder.Services.AddInfrastructure(builder.Configuration)
    .AddSerilog()
    .AddDbContext<ViewerServiceDbContext>()
    .AddUnitOfWork<ViewerServiceDbContext>()
    .AddMassTransit(configureConsumers: configurator =>
    {
        configurator.AddConsumer<StreamCreatedConsumer>();
        configurator.AddConsumer<StreamEndedConsumer>();
        configurator.AddConsumer<StreamLiveConfirmationLostConsumer>();
        configurator.AddConsumer<StreamLiveConfirmationRestoredConsumer>();
        configurator.AddConsumer<ChatMessageConsumer>();
        configurator.AddConsumer<CommunityConsumer>();
        configurator.AddConsumer<OverlayConsumer>();
        configurator.AddConsumer<StreamCategoryChangedConsumer>();
        configurator.AddConsumer<GetStreamViewersConsumer>();
        configurator.AddConsumer<GetAdminStreamViewerCountsConsumer>();
        configurator.AddConsumer<GetUniqueViewerCountsConsumer>();
        configurator.AddConsumer<GetViewerAppearancesConsumer>();
        configurator.AddConsumer<GetPlaythroughAudienceConsumer>();
        configurator.AddConsumer<GetTopViewersConsumer>();
        configurator.AddConsumer<GetRankingExclusionsConsumer>();
        configurator.AddConsumer<ChangeRankingExclusionConsumer>();
        configurator.AddConsumer<GetStreamerViewerStatsConsumer>();
        configurator.AddConsumer<GetChatSubscriptionsConsumer>();
        configurator.AddConsumer<CleanupChatSubscriptionsConsumer>();
    })
    .AddTransportBus();

builder.Services
    .AddApplicationServices()
    .AddAppOptions(builder.Configuration);

if (twitchDataCollection.Enabled)
{
    builder.Services.AddHostedService<ViewerDataProcessingBackgroundService>();
}

// Retention maintenance must continue even when collection or community analytics is disabled.
builder.Services.AddHostedService<EventSubHistoryCleanupBackgroundService>();

if (builder.Configuration.GetValue<bool>("Features:CommunityAnalytics:Enabled"))
    builder.Services.AddHostedService<CommunityCalculationBackgroundService>();

var app = builder.Build();
app.Logger.LogInformation("Twitch data collection enabled: {Enabled}", twitchDataCollection.Enabled);

app.UseServiceMetrics("viewer");
app.UseGlobalExceptionHandler();
app.UseAppExceptionHandler();

app.ApplyDatabaseMigrations<ViewerServiceDbContext>();

app.Run();

