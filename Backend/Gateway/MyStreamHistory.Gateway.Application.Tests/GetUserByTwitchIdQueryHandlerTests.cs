using MyStreamHistory.Gateway.Application.Queries;
using MyStreamHistory.Shared.Application.Transport;
using MyStreamHistory.Shared.Base.Contracts.Users;
using MyStreamHistory.Shared.Base.Contracts.Users.Response;
using Xunit;

namespace MyStreamHistory.Gateway.Application.Tests;

public class GetUserByTwitchIdQueryHandlerTests
{
    [Fact]
    public async Task PassesTheRecordingStartToTheProfile()
    {
        var since = new DateTime(2026, 9, 10, 12, 0, 0, DateTimeKind.Utc);
        var bus = new UserBus(new UserDto { TwitchId = 1, DisplayName = "A", Avatar = "a", StatisticsSince = since });

        var user = await new GetUserByTwitchIdQueryHandler(bus).Handle(new GetUserByTwitchIdQuery(1), default);

        Assert.Equal(since, user.StatisticsSince);
    }

    private sealed class UserBus(UserDto user) : ITransportBus
    {
        public Task<TransportResponse<TSuccess, TFailure>> SendRequestAsync<TRequest, TSuccess, TFailure>(
            TRequest request, CancellationToken cancellationToken = default)
            where TRequest : class where TSuccess : class where TFailure : class
            => Task.FromResult(new TransportResponse<TSuccess, TFailure>
            {
                Success = new GetUserByTwitchIdResponseContract { User = user } as TSuccess
            });

        public Task PublishAsync<T>(T message, CancellationToken cancellationToken = default) where T : class
            => throw new NotSupportedException();

        public Task<EmptyResponse> SendRequestAsync<TRequest>(TRequest request, CancellationToken cancellationToken = default)
            where TRequest : class => throw new NotSupportedException();

        public Task<TransportResponse<TResponse>> SendRequestAsync<TRequest, TResponse>(
            TRequest request, CancellationToken cancellationToken = default)
            where TRequest : class where TResponse : class => throw new NotSupportedException();
    }
}
