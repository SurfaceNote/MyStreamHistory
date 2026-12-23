using System.Reflection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using MyStreamHistory.TwitchTrackingService.Application.DTOs;
using MyStreamHistory.TwitchTrackingService.Application.Interfaces;
using MyStreamHistory.TwitchTrackingService.Application.Services;
using MyStreamHistory.TwitchTrackingService.Domain.Entities;
using MyStreamHistory.TwitchTrackingService.Infrastructure.Persistence;
using MyStreamHistory.TwitchTrackingService.Infrastructure.Persistence.Repositories;
using Xunit;

namespace MyStreamHistory.TwitchTrackingService.Api.Tests;

public class GameImportServiceTests
{
    private static readonly TwitchGameDataDto Hades = new() { Id = "11", Name = "Hades II", BoxArtUrl = "art-{width}x{height}", IgdbId = "500" };
    private static readonly TwitchGameDataDto Music = new() { Id = "26936", Name = "Music", BoxArtUrl = "art", IgdbId = "" };

    [Fact]
    public async Task SearchKeepsTwitchOrderAndMarksGamesOnTheSite()
    {
        await using var db = CreateDb();
        db.TwitchCategories.Add(new TwitchCategory { TwitchId = "11", Name = "Hades II", BoxArtUrl = "", IgdbId = "500" });
        await db.SaveChangesAsync();

        var found = await Service(db, ["26936", "11"], Hades, Music).SearchAsync("a");

        Assert.Equal([("Music", false), ("Hades II", true)], found.Select(item => (item.Game.Name, item.OnSite)));
    }

    [Fact]
    public async Task SearchFailsInsteadOfLookingEmptyWhenTwitchGivesNoDetails()
    {
        await using var db = CreateDb();
        await Assert.ThrowsAsync<InvalidOperationException>(() => Service(db, ["11"]).SearchAsync("hades"));
        Assert.Empty(await Service(db, []).SearchAsync("nothing"));
    }

    [Fact]
    public async Task AddsAGameOnceWithTheDataFromTwitch()
    {
        await using var db = CreateDb();
        var service = Service(db, [], Hades);

        Assert.Equal(GameImportResult.Added, (await service.AddAsync("11")).Result);
        Assert.Equal(GameImportResult.AlreadyOnSite, (await service.AddAsync("11")).Result);

        var saved = Assert.Single(await db.TwitchCategories.AsNoTracking().ToListAsync());
        Assert.Equal(("11", "Hades II", "art-{width}x{height}", "500"), (saved.TwitchId, saved.Name, saved.BoxArtUrl, saved.IgdbId));
    }

    [Fact]
    public async Task RejectsUnknownIdsAndCategoriesThatAreNotGames()
    {
        await using var db = CreateDb();
        var service = Service(db, [], Hades, Music);

        Assert.Equal(GameImportResult.NotFound, (await service.AddAsync("404")).Result);
        Assert.Equal(GameImportResult.NotAGame, (await service.AddAsync("26936")).Result);
        Assert.Empty(await db.TwitchCategories.ToListAsync());
    }

    [Fact]
    public async Task CompletesACategorySavedWithoutDetails()
    {
        await using var db = CreateDb();
        db.TwitchCategories.Add(new TwitchCategory { TwitchId = "11", Name = "hades", BoxArtUrl = "" });
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        Assert.Equal(GameImportResult.Added, (await Service(db, [], Hades).AddAsync("11")).Result);

        var saved = Assert.Single(await db.TwitchCategories.AsNoTracking().ToListAsync());
        Assert.Equal(("Hades II", "500"), (saved.Name, saved.IgdbId));
    }

    private static GameImportService Service(TwitchTrackingDbContext db, List<string> found, params TwitchGameDataDto[] games)
    {
        var twitch = DispatchProxy.Create<ITwitchApiClient, TwitchProxy>();
        ((TwitchProxy)(object)twitch).Handle = (method, args) => method switch
        {
            nameof(ITwitchApiClient.SearchCategoryIdsAsync) => Task.FromResult(found),
            nameof(ITwitchApiClient.GetGamesAsync) => Task.FromResult(games.Where(g => ((List<string>)args[0]!).Contains(g.Id)).ToList()),
            _ => throw new NotSupportedException(method)
        };
        return new GameImportService(twitch, new TwitchCategoryRepository(db), NullLogger<GameImportService>.Instance);
    }

    private static TwitchTrackingDbContext CreateDb() => new(new DbContextOptionsBuilder<TwitchTrackingDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    public class TwitchProxy : DispatchProxy
    {
        public Func<string, object?[], object?> Handle { get; set; } = null!;
        protected override object? Invoke(MethodInfo? method, object?[]? args) => Handle(method!.Name, args!);
    }
}
