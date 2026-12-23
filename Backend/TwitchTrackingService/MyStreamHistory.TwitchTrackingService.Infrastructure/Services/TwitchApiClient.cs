using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using MyStreamHistory.TwitchTrackingService.Application.DTOs;
using MyStreamHistory.TwitchTrackingService.Application.Interfaces;
using MyStreamHistory.TwitchTrackingService.Infrastructure.Options;

namespace MyStreamHistory.TwitchTrackingService.Infrastructure.Services;

public class TwitchApiClient : ITwitchApiClient
{
    private readonly HttpClient _httpClient;
    private readonly TwitchApiOptions _options;
    private readonly ILogger<TwitchApiClient> _logger;
    private readonly SemaphoreSlim _tokenLock = new(1, 1);
    
    private string? _appAccessToken;
    private DateTime _tokenExpiresAt = DateTime.MinValue;

    public TwitchApiClient(HttpClient httpClient, IOptions<TwitchApiOptions> options, ILogger<TwitchApiClient> logger)
    {
        _httpClient = httpClient;
        _options = options.Value;
        _logger = logger;
    }

    public async Task<string?> CreateEventSubSubscriptionAsync(int broadcasterUserId, string eventType, CancellationToken cancellationToken = default)
    {
        var payload = new
        {
            type = eventType,
            version = "1",
            condition = new
            {
                broadcaster_user_id = broadcasterUserId.ToString()
            },
            transport = new
            {
                method = "webhook",
                callback = _options.CallbackUrl,
                secret = _options.WebhookSecret
            }
        };

        try
        {
            using var response = await SendWithTokenRetryAsync(token =>
            {
                var request = CreateHelixRequest(HttpMethod.Post, _options.EventSubEndpoint, token);
                request.Content = JsonContent.Create(payload);
                return request;
            }, cancellationToken);
            
            if (!response.IsSuccessStatusCode)
            {
                var errorContent = await response.Content.ReadAsStringAsync(cancellationToken);
                _logger.LogError("Failed to create EventSub subscription. Status: {StatusCode}, Error: {Error}", 
                    response.StatusCode, errorContent);
                return null;
            }

            var responseContent = await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken: cancellationToken);
            var subscriptionId = responseContent.GetProperty("data")[0].GetProperty("id").GetString();

            _logger.LogInformation("Created EventSub subscription {SubscriptionId} for broadcaster {BroadcasterId}, type {EventType}", 
                subscriptionId, broadcasterUserId, eventType);

            return subscriptionId;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error creating EventSub subscription for broadcaster {BroadcasterId}, type {EventType}", 
                broadcasterUserId, eventType);
            return null;
        }
    }

    public async Task<List<int>> GetExistingSubscriptionsAsync(CancellationToken cancellationToken = default)
    {
        try
        {
            using var response = await SendWithTokenRetryAsync(
                token => CreateHelixRequest(HttpMethod.Get, _options.EventSubEndpoint, token),
                cancellationToken);
            
            if (!response.IsSuccessStatusCode)
            {
                _logger.LogError("Failed to get existing EventSub subscriptions. Status: {StatusCode}", response.StatusCode);
                return new List<int>();
            }

            var responseContent = await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken: cancellationToken);
            var userIds = new HashSet<int>();

            if (responseContent.TryGetProperty("data", out var data))
            {
                foreach (var subscription in data.EnumerateArray())
                {
                    if (subscription.TryGetProperty("condition", out var condition) &&
                        condition.TryGetProperty("broadcaster_user_id", out var userIdElement))
                    {
                        if (int.TryParse(userIdElement.GetString(), out var userId))
                        {
                            userIds.Add(userId);
                        }
                    }
                }
            }

            _logger.LogInformation("Found {Count} existing EventSub subscriptions", userIds.Count);
            return userIds.ToList();
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting existing EventSub subscriptions");
            return new List<int>();
        }
    }

    public async Task<EventSubSubscriptionsDto> GetEventSubSubscriptionsAsync(CancellationToken cancellationToken = default)
    {
        try
        {
            using var response = await SendWithTokenRetryAsync(
                token => CreateHelixRequest(HttpMethod.Get, _options.EventSubEndpoint, token),
                cancellationToken);
            
            if (!response.IsSuccessStatusCode)
            {
                var errorContent = await response.Content.ReadAsStringAsync(cancellationToken);
                _logger.LogError("Failed to get EventSub subscriptions. Status: {StatusCode}, Error: {Error}", 
                    response.StatusCode, errorContent);
                return new EventSubSubscriptionsDto();
            }

            var subscriptionsDto = await response.Content.ReadFromJsonAsync<EventSubSubscriptionsDto>(cancellationToken: cancellationToken);
            
            _logger.LogInformation("Retrieved {Count} EventSub subscriptions. Total cost: {TotalCost}/{MaxTotalCost}", 
                subscriptionsDto?.Total ?? 0, subscriptionsDto?.TotalCost ?? 0, subscriptionsDto?.MaxTotalCost ?? 0);

            return subscriptionsDto ?? new EventSubSubscriptionsDto();
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting EventSub subscriptions");
            return new EventSubSubscriptionsDto();
        }
    }

    public async Task<List<EventSubSubscriptionDto>?> GetAllEventSubSubscriptionsAsync(CancellationToken cancellationToken = default)
    {
        var subscriptions = new List<EventSubSubscriptionDto>();
        string? cursor = null;
        try
        {
            // Twitch returns up to 100 subscriptions per page; stop after a generous safety limit.
            for (var page = 0; page < 50; page++)
            {
                var url = cursor == null ? _options.EventSubEndpoint : $"{_options.EventSubEndpoint}?after={Uri.EscapeDataString(cursor)}";
                using var response = await SendWithTokenRetryAsync(
                    token => CreateHelixRequest(HttpMethod.Get, url, token),
                    cancellationToken);
                if (!response.IsSuccessStatusCode)
                {
                    _logger.LogError("Failed to list EventSub subscriptions. Status: {StatusCode}", response.StatusCode);
                    return null;
                }

                var result = await response.Content.ReadFromJsonAsync<EventSubSubscriptionsDto>(cancellationToken: cancellationToken);
                if (result == null) return null;
                subscriptions.AddRange(result.Data);
                cursor = result.Pagination?.Cursor;
                if (string.IsNullOrEmpty(cursor)) return subscriptions;
            }

            _logger.LogWarning("EventSub subscription listing stopped after 50 pages");
            return subscriptions;
        }
        catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
        {
            _logger.LogError(ex, "Error listing EventSub subscriptions");
            return null;
        }
    }

    public async Task DeleteSubscriptionAsync(string subscriptionId, CancellationToken cancellationToken = default)
    {
        try
        {
            using var response = await SendWithTokenRetryAsync(
                token => CreateHelixRequest(HttpMethod.Delete, $"{_options.EventSubEndpoint}?id={subscriptionId}", token),
                cancellationToken);
            
            if (response.IsSuccessStatusCode)
            {
                _logger.LogInformation("Deleted EventSub subscription {SubscriptionId}", subscriptionId);
            }
            else
            {
                _logger.LogError("Failed to delete EventSub subscription {SubscriptionId}. Status: {StatusCode}", 
                    subscriptionId, response.StatusCode);
            }
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error deleting EventSub subscription {SubscriptionId}", subscriptionId);
        }
    }

    public async Task<List<TwitchStreamDto>> GetStreamsAsync(List<int> userIds, CancellationToken cancellationToken = default)
    {
        if (userIds == null || userIds.Count == 0)
        {
            return new List<TwitchStreamDto>();
        }

        var allStreams = new List<TwitchStreamDto>();

        // Split userIds into batches of 100 (Twitch API limit)
        var batches = userIds
            .Select((id, index) => new { id, index })
            .GroupBy(x => x.index / 100)
            .Select(g => g.Select(x => x.id).ToList())
            .ToList();

        _logger.LogInformation("Fetching streams for {TotalUsers} users in {BatchCount} batches", userIds.Count, batches.Count);

        foreach (var batch in batches)
        {
            var userIdsParam = string.Join("&", batch.Select(id => $"user_id={id}"));
            var url = $"https://api.twitch.tv/helix/streams?{userIdsParam}";

            using var response = await SendWithTokenRetryAsync(
                token => CreateHelixRequest(HttpMethod.Get, url, token),
                cancellationToken);

            if (!response.IsSuccessStatusCode)
            {
                var errorContent = await response.Content.ReadAsStringAsync(cancellationToken);
                throw new HttpRequestException(
                    $"Failed to get streams from Twitch. Status: {response.StatusCode}, Error: {errorContent}");
            }

            var streamsResponse = await response.Content.ReadFromJsonAsync<TwitchStreamsResponse>(
                cancellationToken: cancellationToken)
                ?? throw new InvalidDataException("Twitch returned an empty streams response body.");

            allStreams.AddRange(streamsResponse.Data);
            _logger.LogInformation("Fetched {StreamCount} active streams from batch of {BatchSize} users",
                streamsResponse.Data.Count, batch.Count);
        }

        _logger.LogInformation("Total active streams fetched: {TotalStreams}", allStreams.Count);
        return allStreams;
    }

    public async Task<List<string>> SearchCategoryIdsAsync(string query, CancellationToken cancellationToken = default)
    {
        var url = $"https://api.twitch.tv/helix/search/categories?first=20&query={Uri.EscapeDataString(query)}";
        using var response = await SendWithTokenRetryAsync(
            token => CreateHelixRequest(HttpMethod.Get, url, token),
            cancellationToken);

        if (!response.IsSuccessStatusCode)
        {
            var errorContent = await response.Content.ReadAsStringAsync(cancellationToken);
            throw new HttpRequestException(
                $"Failed to search Twitch categories. Status: {response.StatusCode}, Error: {errorContent}");
        }

        // Only ids are taken: the search returns resized covers and no IGDB id, unlike Get Games.
        var found = await response.Content.ReadFromJsonAsync<TwitchGameResponseDto>(cancellationToken: cancellationToken);
        return found?.Data?.Select(category => category.Id).ToList() ?? [];
    }

    public async Task<List<TwitchGameDataDto>> GetGamesAsync(List<string> gameIds, CancellationToken cancellationToken = default)
    {
        if (gameIds == null || gameIds.Count == 0)
        {
            return new List<TwitchGameDataDto>();
        }

        var allGames = new List<TwitchGameDataDto>();

        // Split gameIds into batches of 100 (Twitch API limit)
        var batches = gameIds
            .Select((id, index) => new { id, index })
            .GroupBy(x => x.index / 100)
            .Select(g => g.Select(x => x.id).ToList())
            .ToList();

        _logger.LogInformation("Fetching games info for {TotalGames} games in {BatchCount} batches", gameIds.Count, batches.Count);

        foreach (var batch in batches)
        {
            try
            {
                var gameIdsParam = string.Join("&", batch.Select(id => $"id={id}"));
                var url = $"https://api.twitch.tv/helix/games?{gameIdsParam}";

                using var response = await SendWithTokenRetryAsync(
                    token => CreateHelixRequest(HttpMethod.Get, url, token),
                    cancellationToken);

                if (!response.IsSuccessStatusCode)
                {
                    var errorContent = await response.Content.ReadAsStringAsync(cancellationToken);
                    _logger.LogError("Failed to get games. Status: {StatusCode}, Error: {Error}", 
                        response.StatusCode, errorContent);
                    continue;
                }

                var gamesResponse = await response.Content.ReadFromJsonAsync<TwitchGameResponseDto>(cancellationToken: cancellationToken);
                
                if (gamesResponse?.Data != null)
                {
                    allGames.AddRange(gamesResponse.Data);
                    _logger.LogDebug("Fetched {GameCount} games from batch of {BatchSize} ids", 
                        gamesResponse.Data.Count, batch.Count);
                }
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error fetching games for batch");
            }
        }

        _logger.LogInformation("Total games fetched: {TotalGames}", allGames.Count);
        return allGames;
    }

    public async Task<IReadOnlyDictionary<int, string>> GetChannelLanguagesAsync(
        IReadOnlyCollection<int> broadcasterIds,
        CancellationToken cancellationToken = default)
    {
        var languages = new Dictionary<int, string>();
        foreach (var batch in broadcasterIds.Distinct().Chunk(100))
        {
            var idsParam = string.Join("&", batch.Select(id => $"broadcaster_id={id}"));
            var url = $"https://api.twitch.tv/helix/channels?{idsParam}";

            using var response = await SendWithTokenRetryAsync(
                token => CreateHelixRequest(HttpMethod.Get, url, token),
                cancellationToken);

            if (!response.IsSuccessStatusCode)
            {
                var errorContent = await response.Content.ReadAsStringAsync(cancellationToken);
                throw new HttpRequestException(
                    $"Failed to get channel information from Twitch. Status: {response.StatusCode}, Error: {errorContent}");
            }

            var channels = await response.Content.ReadFromJsonAsync<TwitchChannelResponseDto>(cancellationToken: cancellationToken);
            foreach (var channel in channels?.Data ?? [])
            {
                if (int.TryParse(channel.BroadcasterId, out var id) && !string.IsNullOrWhiteSpace(channel.BroadcasterLanguage))
                {
                    languages[id] = channel.BroadcasterLanguage;
                }
            }
        }

        return languages;
    }

    public async Task<int> DeleteAllSubscriptionsAsync(CancellationToken cancellationToken = default)
    {
        await EnsureAppAccessTokenAsync(cancellationToken);

        _logger.LogInformation("Starting to delete all EventSub subscriptions");

        try
        {
            var subscriptions = await GetEventSubSubscriptionsAsync(cancellationToken);
            
            if (subscriptions.Data == null || subscriptions.Data.Count == 0)
            {
                _logger.LogInformation("No subscriptions to delete");
                return 0;
            }

            int deletedCount = 0;
            
            foreach (var subscription in subscriptions.Data)
            {
                try
                {
                    await DeleteSubscriptionAsync(subscription.Id, cancellationToken);
                    deletedCount++;
                    _logger.LogInformation("Deleted subscription {SubscriptionId} ({DeletedCount}/{Total})", 
                        subscription.Id, deletedCount, subscriptions.Data.Count);
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "Failed to delete subscription {SubscriptionId}", subscription.Id);
                }
            }

            _logger.LogInformation("Deleted {DeletedCount} of {TotalCount} subscriptions", 
                deletedCount, subscriptions.Data.Count);
            
            return deletedCount;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error deleting all EventSub subscriptions");
            return 0;
        }
    }

    public async Task<(int successCount, int failCount)> SubscribeToAllUsersAsync(List<int> userIds, CancellationToken cancellationToken = default)
    {
        if (userIds == null || userIds.Count == 0)
        {
            _logger.LogWarning("No user IDs provided for subscription");
            return (0, 0);
        }

        await EnsureAppAccessTokenAsync(cancellationToken);

        _logger.LogInformation("Starting to subscribe to {UserCount} users", userIds.Count);

        int successCount = 0;
        int failCount = 0;

        foreach (var userId in userIds)
        {
            try
            {
                // Subscribe to stream.online
                var onlineSubId = await CreateEventSubSubscriptionAsync(userId, "stream.online", cancellationToken);
                if (!string.IsNullOrEmpty(onlineSubId))
                {
                    successCount++;
                    _logger.LogInformation("Created stream.online subscription for user {UserId}", userId);
                }
                else
                {
                    failCount++;
                    _logger.LogWarning("Failed to create stream.online subscription for user {UserId}", userId);
                }

                // Subscribe to stream.offline
                var offlineSubId = await CreateEventSubSubscriptionAsync(userId, "stream.offline", cancellationToken);
                if (!string.IsNullOrEmpty(offlineSubId))
                {
                    successCount++;
                    _logger.LogInformation("Created stream.offline subscription for user {UserId}", userId);
                }
                else
                {
                    failCount++;
                    _logger.LogWarning("Failed to create stream.offline subscription for user {UserId}", userId);
                }
            }
            catch (Exception ex)
            {
                failCount += 2; // Both subscriptions failed
                _logger.LogError(ex, "Error creating subscriptions for user {UserId}", userId);
            }
        }

        _logger.LogInformation("Subscription complete. Success: {SuccessCount}, Failed: {FailCount}", 
            successCount, failCount);

        return (successCount, failCount);
    }

    private async Task EnsureAppAccessTokenAsync(CancellationToken cancellationToken)
    {
        // Check if token is still valid (with 5-minute safety buffer)
        if (!string.IsNullOrEmpty(_appAccessToken) && DateTime.UtcNow < _tokenExpiresAt.AddMinutes(-5))
        {
            return;
        }

        // Use semaphore to prevent multiple concurrent token requests
        await _tokenLock.WaitAsync(cancellationToken);
        try
        {
            // Double-check after acquiring lock
            if (!string.IsNullOrEmpty(_appAccessToken) && DateTime.UtcNow < _tokenExpiresAt.AddMinutes(-5))
            {
                return;
            }

            await RefreshAppAccessTokenAsync(cancellationToken);
        }
        finally
        {
            _tokenLock.Release();
        }
    }

    private async Task RefreshAppAccessTokenAsync(CancellationToken cancellationToken)
    {
        _logger.LogInformation("Requesting new Twitch app access token");

        var requestContent = new FormUrlEncodedContent(new[]
        {
            new KeyValuePair<string, string>("client_id", _options.ClientId),
            new KeyValuePair<string, string>("client_secret", _options.ClientSecret),
            new KeyValuePair<string, string>("grant_type", "client_credentials")
        });

        using var response = await _httpClient.PostAsync(_options.TokenEndpoint, requestContent, cancellationToken);
        
        if (!response.IsSuccessStatusCode)
        {
            var errorContent = await response.Content.ReadAsStringAsync(cancellationToken);
            _logger.LogError("Failed to obtain app access token. Status: {StatusCode}, Error: {Error}", 
                response.StatusCode, errorContent);
            throw new InvalidOperationException("Failed to obtain app access token");
        }

        var tokenResponse = await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken: cancellationToken);
        _appAccessToken = tokenResponse.GetProperty("access_token").GetString();
        
        // Get expiration time (Twitch returns expires_in in seconds)
        var expiresIn = tokenResponse.GetProperty("expires_in").GetInt32();
        _tokenExpiresAt = DateTime.UtcNow.AddSeconds(expiresIn);

        _logger.LogInformation("Obtained Twitch app access token. Expires at: {ExpiresAt} UTC (in {ExpiresIn} seconds)", 
            _tokenExpiresAt, expiresIn);
    }

    private HttpRequestMessage CreateHelixRequest(HttpMethod method, string url, string accessToken)
    {
        var request = new HttpRequestMessage(method, url);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        request.Headers.Add("Client-Id", _options.ClientId);
        return request;
    }

    private async Task<HttpResponseMessage> SendWithTokenRetryAsync(
        Func<string, HttpRequestMessage> requestFactory,
        CancellationToken cancellationToken)
    {
        await EnsureAppAccessTokenAsync(cancellationToken);

        var rejectedToken = _appAccessToken
            ?? throw new InvalidOperationException("Twitch app access token is not available");

        using (var request = requestFactory(rejectedToken))
        {
            var response = await _httpClient.SendAsync(request, cancellationToken);
            if (response.StatusCode != System.Net.HttpStatusCode.Unauthorized)
            {
                return response;
            }

            response.Dispose();
        }

        _logger.LogWarning("Received 401 Unauthorized from Twitch. Refreshing app access token and retrying request once");

        await RefreshRejectedTokenAsync(rejectedToken, cancellationToken);

        var refreshedToken = _appAccessToken
            ?? throw new InvalidOperationException("Twitch app access token is not available after refresh");

        using var retryRequest = requestFactory(refreshedToken);
        return await _httpClient.SendAsync(retryRequest, cancellationToken);
    }

    private async Task RefreshRejectedTokenAsync(string rejectedToken, CancellationToken cancellationToken)
    {
        await _tokenLock.WaitAsync(cancellationToken);
        try
        {
            // Another concurrent request may already have refreshed this token.
            if (!string.Equals(_appAccessToken, rejectedToken, StringComparison.Ordinal))
            {
                return;
            }

            _appAccessToken = null;
            _tokenExpiresAt = DateTime.MinValue;
            await RefreshAppAccessTokenAsync(cancellationToken);
        }
        finally
        {
            _tokenLock.Release();
        }
    }
}

