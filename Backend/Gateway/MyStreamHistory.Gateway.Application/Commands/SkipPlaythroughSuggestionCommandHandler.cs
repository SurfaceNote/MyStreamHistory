using MediatR;
using MyStreamHistory.Shared.Application.Transport;
using MyStreamHistory.Shared.Base.Contracts;
using MyStreamHistory.Shared.Base.Contracts.Playthroughs.Requests;
using MyStreamHistory.Shared.Base.Contracts.Playthroughs.Responses;
using MyStreamHistory.Shared.Base.Exceptions;

namespace MyStreamHistory.Gateway.Application.Commands;

public class SkipPlaythroughSuggestionCommandHandler(ITransportBus bus) : IRequestHandler<SkipPlaythroughSuggestionCommand>
{
    public async Task Handle(SkipPlaythroughSuggestionCommand request, CancellationToken cancellationToken)
    {
        var response = await bus.SendRequestAsync<
            SkipPlaythroughSuggestionRequestContract,
            SkipPlaythroughSuggestionResponseContract,
            BaseFailedResponseContract>(
            new SkipPlaythroughSuggestionRequestContract
            {
                TwitchUserId = request.TwitchUserId,
                TwitchCategoryId = request.TwitchCategoryId,
                Skipped = request.Skipped
            },
            cancellationToken);

        if (response.IsSuccess)
        {
            return;
        }

        if (response.IsFailure)
        {
            throw new AppException(response.Failure!.Reason);
        }

        throw new InvalidOperationException();
    }
}
