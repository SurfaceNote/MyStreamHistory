using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using MyStreamHistory.Shared.Api.Extensions;
using MyStreamHistory.Shared.Api.Wrappers;
using MyStreamHistory.Shared.Application.Transport;
using MyStreamHistory.Shared.Base.Contracts.Games;

namespace MyStreamHistory.Gateway.Api.Controllers;

/// <summary>Adds games to the site before anyone streams them: search on Twitch, then add by the Twitch id.</summary>
[ApiController]
[Authorize(Policy = "AdminGamesManage")]
[Route("admin/games")]
public partial class AdminGamesController(ITransportBus bus) : ApiControllerBase
{
    public sealed record GameRequest(string TwitchId);

    /// <param name="Result">Name of an <see cref="AddGameResult"/> value.</param>
    public sealed record GameResult(string Result, TwitchGameDto? Game);

    [HttpGet]
    public async Task<ActionResult<ApiResultContainer<List<TwitchGameDto>>>> Search([FromQuery] string? search, CancellationToken ct = default)
    {
        search = search?.Trim() ?? "";
        if (search.Length is < 2 or > 100) return BadRequest();
        Response.Headers.CacheControl = "no-store";
        var response = await bus.SendRequestAsync<SearchTwitchGamesRequest, SearchTwitchGamesResponse>(new() { Query = search }, ct);
        if (response.Success is not { Available: true } result) return StatusCode(503);
        return this.Success(result.Games);
    }

    [HttpPost]
    public async Task<ActionResult<ApiResultContainer<GameResult>>> Add([FromBody] GameRequest request, CancellationToken ct = default)
    {
        if (request.TwitchId is null || !TwitchIdPattern().IsMatch(request.TwitchId)) return BadRequest();
        var response = await bus.SendRequestAsync<AddGameRequest, AddGameResponse>(new() { TwitchId = request.TwitchId }, ct);
        return response.Success is { } result ? this.Success(new GameResult(result.Result.ToString(), result.Game)) : StatusCode(503);
    }

    [GeneratedRegex(@"^[0-9]{1,20}\z")]
    private static partial Regex TwitchIdPattern();
}
