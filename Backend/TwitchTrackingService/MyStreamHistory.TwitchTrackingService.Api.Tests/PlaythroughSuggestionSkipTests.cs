using Microsoft.EntityFrameworkCore;
using MyStreamHistory.Shared.Base.Exceptions;
using MyStreamHistory.Shared.Infrastructure.Persistence.UnitOfWork;
using MyStreamHistory.TwitchTrackingService.Application.Services;
using MyStreamHistory.TwitchTrackingService.Domain.Entities;
using MyStreamHistory.TwitchTrackingService.Infrastructure.Persistence;
using MyStreamHistory.TwitchTrackingService.Infrastructure.Persistence.Repositories;
using Xunit;

namespace MyStreamHistory.TwitchTrackingService.Api.Tests;

public class PlaythroughSuggestionSkipTests
{
    private const int Owner = 1;
    private const int Neighbour = 2;

    [Fact]
    public async Task SkippedGameIsHiddenOnlyForItsChannelUntilTheSkipIsTakenBack()
    {
        await using var db = CreateDb();
        var game = await AddGameWithTwoStreams(db, Owner, Neighbour);
        var service = CreateService(db);
        Assert.True(await IsSuggested(service, Owner));

        await service.SetSuggestionSkippedAsync(Owner, game.Id, skipped: true);
        // The second click must not fail on the existing row.
        await service.SetSuggestionSkippedAsync(Owner, game.Id, skipped: true);

        Assert.Single(db.PlaythroughSuggestionSkips);
        Assert.False(await IsSuggested(service, Owner));
        Assert.True(await IsSuggested(service, Neighbour));

        await service.SetSuggestionSkippedAsync(Owner, game.Id, skipped: false);
        await service.SetSuggestionSkippedAsync(Owner, game.Id, skipped: false);

        Assert.Empty(db.PlaythroughSuggestionSkips);
        Assert.True(await IsSuggested(service, Owner));
    }

    [Fact]
    public async Task OldSkipNoLongerHidesAGameThatWasStreamedAgain()
    {
        await using var db = CreateDb();
        var game = await AddGameWithTwoStreams(db, Owner);
        db.PlaythroughSuggestionSkips.Add(new PlaythroughSuggestionSkip
        {
            TwitchUserId = Owner, TwitchCategoryId = game.Id, SkippedAt = DateTime.UtcNow.AddDays(-40)
        });
        await db.SaveChangesAsync();

        Assert.True(await IsSuggested(CreateService(db), Owner));
    }

    [Fact]
    public async Task UnknownGameCannotBeSkipped()
    {
        await using var db = CreateDb();
        await Assert.ThrowsAsync<AppException>(() => CreateService(db).SetSuggestionSkippedAsync(Owner, Guid.NewGuid(), skipped: true));
        Assert.Empty(db.PlaythroughSuggestionSkips);
    }

    private static async Task<bool> IsSuggested(PlaythroughService service, int twitchUserId) =>
        Assert.Single((await service.GetSettingsAsync(twitchUserId)).AvailableGames).Suggested;

    private static async Task<TwitchCategory> AddGameWithTwoStreams(TwitchTrackingDbContext db, params int[] channels)
    {
        var game = new TwitchCategory { Id = Guid.NewGuid(), TwitchId = "1234", Name = "Mortal Shell II", BoxArtUrl = "" };
        db.TwitchCategories.Add(game);
        foreach (var channel in channels)
        {
            foreach (var daysAgo in new[] { 5, 2 })
            {
                var startedAt = DateTime.UtcNow.AddDays(-daysAgo);
                db.StreamCategories.Add(new StreamCategory
                {
                    Id = Guid.NewGuid(),
                    TwitchCategoryId = game.Id,
                    StartedAt = startedAt,
                    StreamSession = new StreamSession
                    {
                        Id = Guid.NewGuid(), TwitchUserId = channel, StreamerLogin = "s", StreamerDisplayName = "S", StartedAt = startedAt
                    }
                });
            }
        }
        await db.SaveChangesAsync();
        return game;
    }

    private static PlaythroughService CreateService(TwitchTrackingDbContext db) => new(
        new PlaythroughRepository(db),
        new PlaythroughStreamCategoryRepository(db),
        new StreamCategoryRepository(db),
        new TwitchCategoryRepository(db),
        new PlaythroughSuggestionSkipRepository(db),
        new UnitOfWork<TwitchTrackingDbContext>(db));

    private static TwitchTrackingDbContext CreateDb() => new(new DbContextOptionsBuilder<TwitchTrackingDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
}
