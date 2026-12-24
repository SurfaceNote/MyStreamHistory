using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using MyStreamHistory.Gateway.Api.ProductActivity;
using MyStreamHistory.Shared.Api.Extensions;
using MyStreamHistory.Shared.Api.Wrappers;
using MyStreamHistory.Shared.Application.Transport;
using MyStreamHistory.Shared.Base.Contracts.Overlay;
using MyStreamHistory.Shared.Base.Contracts.ProductActivity;

namespace MyStreamHistory.Gateway.Api.Controllers;

/// <summary>The owner's overlay settings. The channel always comes from the session.</summary>
[ApiController]
[Authorize]
[Route("settings/overlay")]
public class OverlaySettingsController(ITransportBus bus) : ApiControllerBase
{
    [HttpGet]
    public Task<ActionResult<ApiResultContainer<OverlaySettingsResponse>>> Get([FromQuery] string? language, CancellationToken ct) =>
        Send(new GetOverlaySettingsRequest { StreamerTwitchUserId = TwitchUserId.ToString(), Language = language }, ct);

    [HttpPut]
    public Task<ActionResult<ApiResultContainer<OverlaySettingsResponse>>> Update([FromBody] OverlaySettingsDto settings, CancellationToken ct) =>
        Send(new UpdateOverlaySettingsRequest { StreamerTwitchUserId = TwitchUserId.ToString(), Settings = settings }, ct);

    [HttpPost("token")]
    public Task<ActionResult<ApiResultContainer<OverlaySettingsResponse>>> RotateToken(CancellationToken ct) =>
        Send(new RotateOverlayTokenRequest { StreamerTwitchUserId = TwitchUserId.ToString() }, ct);

    private async Task<ActionResult<ApiResultContainer<OverlaySettingsResponse>>> Send<TRequest>(TRequest request, CancellationToken ct)
        where TRequest : class
    {
        Response.Headers.CacheControl = "no-store";
        var response = await bus.SendRequestAsync<TRequest, OverlaySettingsResponse>(request, ct);
        if (response.Success == null) return StatusCode(503, new ApiResultContainer { Success = false, Errors = ["overlayUnavailable"] });
        if (response.Success.Error != null) return BadRequest(new ApiResultContainer { Success = false, Errors = [response.Success.Error] });
        return this.Success(response.Success);
    }
}

/// <summary>Read by the OBS page. Whoever has the link can see the overlay, so there is no session.</summary>
[ApiController]
[AllowAnonymous]
[Route("overlay/{token:regex(^[[A-Za-z0-9_-]]{{32}}$)}")]
public class OverlayController(ITransportBus bus, ChannelActivityRecorder activity) : ApiControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ApiResultContainer<OverlayDto>>> Get([FromRoute] string token, CancellationToken ct)
    {
        Response.Headers.CacheControl = "no-store";
        var response = await bus.SendRequestAsync<GetOverlayRequest, GetOverlayResponse>(new() { Token = token }, ct);
        if (response.Success == null) return Unavailable();
        if (!response.Success.Found) return Missing();
        if (int.TryParse(response.Success.StreamerTwitchUserId, out var channel))
            await activity.RecordAsync(channel, ChannelActivityKinds.Overlay, ct);
        return this.Success(new OverlayDto(response.Success.IsLive, response.Success.Settings));
    }

    [HttpGet("top/{period:regex(^(stream|month|all)$)}")]
    public async Task<ActionResult<ApiResultContainer<OverlayTopDto>>> GetTop([FromRoute] string token, [FromRoute] string period, CancellationToken ct)
    {
        Response.Headers.CacheControl = "no-store";
        var response = await bus.SendRequestAsync<GetOverlayTopRequest, GetOverlayTopResponse>(new() { Token = token, Period = period }, ct);
        if (response.Success == null) return Unavailable();
        if (!response.Success.Found) return Missing();
        return this.Success(new OverlayTopDto(response.Success.PeriodKey, response.Success.Viewers));
    }

    private ObjectResult Unavailable() => StatusCode(503, new ApiResultContainer { Success = false, Errors = ["overlayUnavailable"] });
    private ObjectResult Missing() => NotFound(new ApiResultContainer { Success = false, Errors = ["overlayNotFound"] });
}

public sealed record OverlayDto(bool IsLive, OverlaySettingsDto Settings);
public sealed record OverlayTopDto(string PeriodKey, List<OverlayViewerDto> Viewers);
