using Microsoft.AspNetCore.Mvc;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using MyStreamHistory.Gateway.Application.Commands;
using MyStreamHistory.Gateway.Application.DTOs;
using MyStreamHistory.Gateway.Application.Queries;
using MyStreamHistory.Shared.Api.Extensions;
using MyStreamHistory.Shared.Api.Wrappers;
using MyStreamHistory.Shared.Base.Contracts.ProductActivity;

namespace MyStreamHistory.Gateway.Api.Controllers;

[ApiController]
[Route("settings")]
[Authorize]
public class SettingsController(IMediator mediator) : ApiControllerBase
{
    [HttpGet("social-links")]
    [ProducesResponseType(typeof(ApiResultContainer<GetSocialLinksResponseDto>), 200)]
    [ProducesResponseType(typeof(ApiResultContainer), 401)]
    [ProducesResponseType(typeof(ApiResultContainer), 500)]
    public async Task<ActionResult<ApiResultContainer<GetSocialLinksResponseDto>>> GetSocialLinks()
    {
        var query = new GetSocialLinksQuery(UserId);
        var result = await mediator.Send(query);
        return this.Success(result);
    }

    [HttpPatch("social-links")]
    [ProducesResponseType(typeof(ApiResultContainer<UpdateSocialLinksResponseDto>), 200)]
    [ProducesResponseType(typeof(ApiResultContainer), 400)]
    [ProducesResponseType(typeof(ApiResultContainer), 401)]
    [ProducesResponseType(typeof(ApiResultContainer), 500)]
    public async Task<ActionResult<ApiResultContainer<UpdateSocialLinksResponseDto>>> UpdateSocialLinks(
        [FromBody] UpdateSocialLinksRequestDto request)
    {
        var command = new UpdateSocialLinksCommand(UserId, request.SocialLink);
        var result = await mediator.Send(command);
        
        if (!result.Success)
        {
            // Return 400 with error message in the response body
            return StatusCode(400, new ApiResultContainer<UpdateSocialLinksResponseDto>
            {
                Success = false,
                Data = result,
                Errors = null
            });
        }
        
        return this.Success(result);
    }

    [HttpGet("collection-status")]
    [ProducesResponseType(typeof(ApiResultContainer<GetCollectionStatusResponseContract>), 200)]
    [ProducesResponseType(typeof(ApiResultContainer), 401)]
    public async Task<ActionResult<ApiResultContainer<GetCollectionStatusResponseContract>>> GetCollectionStatus(CancellationToken cancellationToken)
    {
        var result = await mediator.Send(new GetCollectionStatusQuery(TwitchUserId), cancellationToken);
        return this.Success(result);
    }

    [HttpGet("playthroughs")]
    [ProducesResponseType(typeof(ApiResultContainer<PlaythroughSettingsDto>), 200)]
    [ProducesResponseType(typeof(ApiResultContainer), 401)]
    [ProducesResponseType(typeof(ApiResultContainer), 500)]
    public async Task<ActionResult<ApiResultContainer<PlaythroughSettingsDto>>> GetPlaythroughs()
    {
        var query = new GetPlaythroughSettingsQuery(TwitchUserId);
        var result = await mediator.Send(query);
        return this.Success(result);
    }

    [HttpPost("playthroughs")]
    [ProducesResponseType(typeof(ApiResultContainer<PlaythroughDto>), 200)]
    [ProducesResponseType(typeof(ApiResultContainer), 400)]
    [ProducesResponseType(typeof(ApiResultContainer), 401)]
    [ProducesResponseType(typeof(ApiResultContainer), 500)]
    public async Task<ActionResult<ApiResultContainer<PlaythroughDto>>> UpsertPlaythrough(
        [FromBody] UpsertPlaythroughRequestDto request)
    {
        var command = new UpsertPlaythroughCommand(TwitchUserId, request);
        var result = await mediator.Send(command);
        return this.Success(result);
    }

    [HttpDelete("playthroughs/{playthroughId:guid}")]
    [ProducesResponseType(typeof(ApiResultContainer), 200)]
    [ProducesResponseType(typeof(ApiResultContainer), 401)]
    [ProducesResponseType(typeof(ApiResultContainer), 500)]
    public async Task<ActionResult<ApiResultContainer>> DeletePlaythrough([FromRoute] Guid playthroughId)
    {
        await mediator.Send(new DeletePlaythroughCommand(TwitchUserId, playthroughId));
        return this.Success();
    }

    /// <summary>The game is not suggested for the shelf again until 30 days have passed and it was streamed anew.</summary>
    [HttpPut("playthroughs/suggestions/{twitchCategoryId:guid}/skip")]
    [ProducesResponseType(typeof(ApiResultContainer), 200)]
    [ProducesResponseType(typeof(ApiResultContainer), 401)]
    [ProducesResponseType(typeof(ApiResultContainer), 500)]
    public async Task<ActionResult<ApiResultContainer>> SkipPlaythroughSuggestion([FromRoute] Guid twitchCategoryId)
    {
        await mediator.Send(new SkipPlaythroughSuggestionCommand(TwitchUserId, twitchCategoryId, Skipped: true));
        return this.Success();
    }

    [HttpDelete("playthroughs/suggestions/{twitchCategoryId:guid}/skip")]
    [ProducesResponseType(typeof(ApiResultContainer), 200)]
    [ProducesResponseType(typeof(ApiResultContainer), 401)]
    [ProducesResponseType(typeof(ApiResultContainer), 500)]
    public async Task<ActionResult<ApiResultContainer>> RestorePlaythroughSuggestion([FromRoute] Guid twitchCategoryId)
    {
        await mediator.Send(new SkipPlaythroughSuggestionCommand(TwitchUserId, twitchCategoryId, Skipped: false));
        return this.Success();
    }
}

