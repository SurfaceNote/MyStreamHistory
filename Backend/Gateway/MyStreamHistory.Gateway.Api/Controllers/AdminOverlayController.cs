using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using MyStreamHistory.Shared.Api.Extensions;
using MyStreamHistory.Shared.Api.Wrappers;
using MyStreamHistory.Shared.Application.Transport;
using MyStreamHistory.Shared.Base.Contracts.Overlay;

namespace MyStreamHistory.Gateway.Api.Controllers;

/// <summary>
/// A read-only look at any channel's overlay. It returns no token and does not count as the channel using its overlay.
/// </summary>
[ApiController]
[Authorize(Policy = "AdminProductRead")]
[Route("admin/product/channels/{channelId:int:min(1)}/overlay")]
public class AdminOverlayController(ITransportBus bus, ILogger<AdminOverlayController> logger) : ApiControllerBase
{
    [HttpGet]
    public Task<ActionResult<ApiResultContainer<GetChannelOverlayResponse>>> Get([FromRoute] int channelId, CancellationToken ct) =>
        Send<GetChannelOverlayRequest, GetChannelOverlayResponse>(new() { StreamerTwitchUserId = channelId.ToString() }, channelId, "settings", ct);

    [HttpGet("top/{period:regex(^(stream|month|all)$)}")]
    public Task<ActionResult<ApiResultContainer<GetChannelOverlayTopResponse>>> GetTop([FromRoute] int channelId, [FromRoute] string period, CancellationToken ct) =>
        Send<GetChannelOverlayTopRequest, GetChannelOverlayTopResponse>(
            new() { StreamerTwitchUserId = channelId.ToString(), Period = period }, channelId, period, ct);

    private async Task<ActionResult<ApiResultContainer<TResponse>>> Send<TRequest, TResponse>(TRequest request, int channelId, string part, CancellationToken ct)
        where TRequest : class where TResponse : class
    {
        Response.Headers.CacheControl = "no-store";
        var response = await bus.SendRequestAsync<TRequest, TResponse>(request, ct);
        if (response.Success == null) return StatusCode(503, new ApiResultContainer { Success = false, Errors = ["overlayUnavailable"] });
        logger.LogInformation("AUDIT Admin {Actor} viewed the overlay ({Part}) of channel {Channel}; RequestId {RequestId}",
            User.Identity?.Name, part, channelId, HttpContext.TraceIdentifier);
        return this.Success(response.Success);
    }
}
