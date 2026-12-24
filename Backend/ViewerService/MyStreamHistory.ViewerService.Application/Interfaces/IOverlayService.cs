using MyStreamHistory.Shared.Base.Contracts.Overlay;

namespace MyStreamHistory.ViewerService.Application.Interfaces;

public interface IOverlayService
{
    Task<OverlaySettingsResponse> GetSettingsAsync(string channel, string? language, CancellationToken cancellationToken = default);
    Task<OverlaySettingsResponse> UpdateSettingsAsync(string channel, OverlaySettingsDto settings, CancellationToken cancellationToken = default);
    Task<OverlaySettingsResponse> RotateTokenAsync(string channel, CancellationToken cancellationToken = default);
    Task<GetOverlayResponse> GetByTokenAsync(string token, CancellationToken cancellationToken = default);
    Task<GetOverlayTopResponse> GetTopAsync(string token, string period, CancellationToken cancellationToken = default);
    Task<GetChannelOverlayResponse> GetChannelOverlayAsync(string channel, CancellationToken cancellationToken = default);
    Task<GetChannelOverlayTopResponse> GetChannelTopAsync(string channel, string period, CancellationToken cancellationToken = default);
}
