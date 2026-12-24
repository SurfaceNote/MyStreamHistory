namespace MyStreamHistory.ViewerService.Domain.Entities;

/// <summary>A channel's OBS overlay: the secret part of its link and its settings.</summary>
public class OverlaySettings
{
    public string StreamerTwitchUserId { get; set; } = null!;
    /// <summary>Grants read-only access to the overlay and nothing else, so it is stored as is: the owner can copy the link again.</summary>
    public string Token { get; set; } = null!;
    public string SettingsJson { get; set; } = "{}";
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}
