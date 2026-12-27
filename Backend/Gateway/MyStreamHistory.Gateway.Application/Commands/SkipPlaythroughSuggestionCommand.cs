using MediatR;

namespace MyStreamHistory.Gateway.Application.Commands;

/// <summary>Skips the suggestion to put a game on the shelf, or takes the skip back.</summary>
public record SkipPlaythroughSuggestionCommand(int TwitchUserId, Guid TwitchCategoryId, bool Skipped) : IRequest;
