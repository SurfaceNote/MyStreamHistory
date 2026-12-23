using MassTransit;
using MyStreamHistory.Shared.Base.Contracts.Games;
using MyStreamHistory.TwitchTrackingService.Application.DTOs;
using MyStreamHistory.TwitchTrackingService.Application.Services;

namespace MyStreamHistory.TwitchTrackingService.Api.Consumers;

public class SearchTwitchGamesConsumer(IGameImportService games, ILogger<SearchTwitchGamesConsumer> logger)
    : IConsumer<SearchTwitchGamesRequest>
{
    public async Task Consume(ConsumeContext<SearchTwitchGamesRequest> context)
    {
        var response = new SearchTwitchGamesResponse();
        try
        {
            var found = await games.SearchAsync(context.Message.Query, context.CancellationToken);
            response.Available = true;
            response.Games = found.Select(item => GameImportMapper.ToDto(item.Game, item.OnSite)).ToList();
        }
        catch (Exception exception) when (!context.CancellationToken.IsCancellationRequested)
        {
            logger.LogError(exception, "Twitch game search failed");
        }

        await context.RespondAsync(response);
    }
}

public class AddGameConsumer(IGameImportService games) : IConsumer<AddGameRequest>
{
    public async Task Consume(ConsumeContext<AddGameRequest> context)
    {
        var (result, game) = await games.AddAsync(context.Message.TwitchId, context.CancellationToken);
        await context.RespondAsync(new AddGameResponse
        {
            Result = result switch
            {
                GameImportResult.Added => AddGameResult.Added,
                GameImportResult.AlreadyOnSite => AddGameResult.AlreadyOnSite,
                GameImportResult.NotAGame => AddGameResult.NotAGame,
                _ => AddGameResult.NotFound
            },
            Game = game == null
                ? null
                : GameImportMapper.ToDto(game, onSite: result is GameImportResult.Added or GameImportResult.AlreadyOnSite)
        });
    }
}

internal static class GameImportMapper
{
    public static TwitchGameDto ToDto(TwitchGameDataDto game, bool onSite) => new()
    {
        TwitchId = game.Id,
        Name = game.Name,
        BoxArtUrl = game.BoxArtUrl,
        IsGame = !string.IsNullOrEmpty(game.IgdbId),
        OnSite = onSite
    };
}
