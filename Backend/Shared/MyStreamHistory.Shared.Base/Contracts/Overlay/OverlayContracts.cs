using System.Text.RegularExpressions;

namespace MyStreamHistory.Shared.Base.Contracts.Overlay;

/// <summary>Which viewers a ranking covers. Values are part of the public API.</summary>
public static class OverlayPeriods
{
    public const string Stream = "stream";
    public const string Month = "month";
    public const string All = "all";

    public static bool IsValid(string? period) => period is Stream or Month or All;
}

public class OverlayTopSettingsDto
{
    public const int MinIntervalMinutes = 1;
    public const int MaxIntervalMinutes = 60;

    public bool Enabled { get; set; } = true;
    public int IntervalMinutes { get; set; } = 10;
}

/// <summary>What the OBS overlay shows and how it looks. The defaults are a new channel's settings.</summary>
public partial class OverlaySettingsDto
{
    public const int MinDurationSeconds = 10;
    public const int MaxDurationSeconds = 30;

    public OverlayTopSettingsDto Stream { get; set; } = new() { IntervalMinutes = 10 };
    public OverlayTopSettingsDto Month { get; set; } = new() { IntervalMinutes = 20 };
    public OverlayTopSettingsDto All { get; set; } = new() { IntervalMinutes = 30 };
    public int DurationSeconds { get; set; } = 15;
    public string Style { get; set; } = "card";
    public string Accent { get; set; } = "#a3baff";
    public string Size { get; set; } = "medium";
    public int Rows { get; set; } = 10;
    public bool ShowAvatars { get; set; } = true;
    public bool ShowGains { get; set; } = true;
    public string Language { get; set; } = "en";

    public static bool IsLanguage(string? language) => language is "en" or "ru" or "cs" or "de" or "es";

    public bool IsValid() =>
        new[] { Stream, Month, All }.All(top => top is { IntervalMinutes: >= OverlayTopSettingsDto.MinIntervalMinutes and <= OverlayTopSettingsDto.MaxIntervalMinutes })
        && DurationSeconds is >= MinDurationSeconds and <= MaxDurationSeconds
        && Style is "card" or "compact" or "plain"
        && Size is "small" or "medium" or "large"
        && Rows is 3 or 5 or 10
        && Accent != null && AccentPattern().IsMatch(Accent)
        && IsLanguage(Language);

    [GeneratedRegex(@"\A#[0-9a-fA-F]{6}\z")]
    private static partial Regex AccentPattern();
}

public class OverlayViewerDto
{
    public string TwitchUserId { get; init; } = string.Empty;
    public string DisplayName { get; init; } = string.Empty;
    public string? ProfileImageUrl { get; init; }
    public decimal Experience { get; init; }
}

/// <summary>The owner's settings; created with a new token on the first request.</summary>
public class GetOverlaySettingsRequest
{
    public string StreamerTwitchUserId { get; init; } = string.Empty;
    /// <summary>Language of a newly created overlay.</summary>
    public string? Language { get; init; }
}

public class UpdateOverlaySettingsRequest
{
    public string StreamerTwitchUserId { get; init; } = string.Empty;
    public OverlaySettingsDto Settings { get; init; } = new();
}

/// <summary>Replaces the token; the previous overlay link stops working at once.</summary>
public class RotateOverlayTokenRequest
{
    public string StreamerTwitchUserId { get; init; } = string.Empty;
}

public class OverlaySettingsResponse
{
    public string? Error { get; init; }
    public string Token { get; init; } = string.Empty;
    public OverlaySettingsDto Settings { get; init; } = new();
}

/// <summary>What the OBS page needs before it can show anything.</summary>
public class GetOverlayRequest
{
    public string Token { get; init; } = string.Empty;
}

public class GetOverlayResponse
{
    public bool Found { get; init; }
    public string StreamerTwitchUserId { get; init; } = string.Empty;
    public bool IsLive { get; init; }
    public OverlaySettingsDto Settings { get; init; } = new();
}

public class GetOverlayTopRequest
{
    public string Token { get; init; } = string.Empty;
    public string Period { get; init; } = OverlayPeriods.All;
}

public class GetOverlayTopResponse
{
    public bool Found { get; init; }
    /// <summary>Identifies the stream or month: gains are only comparable while it stays the same.</summary>
    public string PeriodKey { get; init; } = string.Empty;
    public List<OverlayViewerDto> Viewers { get; init; } = [];
}

/// <summary>An admin's look at a channel's overlay. Never carries the token and never creates an overlay.</summary>
public class GetChannelOverlayRequest
{
    public string StreamerTwitchUserId { get; init; } = string.Empty;
}

public class GetChannelOverlayResponse
{
    /// <summary>False when the owner has never opened the overlay settings: the defaults are returned.</summary>
    public bool Exists { get; init; }
    public bool IsLive { get; init; }
    public OverlaySettingsDto Settings { get; init; } = new();
}

/// <summary>The same ranking the overlay shows; while the channel is offline "stream" means its latest stream.</summary>
public class GetChannelOverlayTopRequest
{
    public string StreamerTwitchUserId { get; init; } = string.Empty;
    public string Period { get; init; } = OverlayPeriods.All;
}

public class GetChannelOverlayTopResponse
{
    /// <summary>The same meaning as in <see cref="GetOverlayTopResponse"/>.</summary>
    public string PeriodKey { get; init; } = string.Empty;
    /// <summary>Start of the stream behind the "stream" ranking.</summary>
    public DateTime? StreamStartedAt { get; init; }
    public bool IsLive { get; init; }
    public List<OverlayViewerDto> Viewers { get; init; } = [];
}
