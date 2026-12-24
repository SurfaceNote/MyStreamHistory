using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using MyStreamHistory.Shared.Api.Extensions;
using Xunit;

namespace MyStreamHistory.Shared.Api.Tests.Extensions;

public class ServiceMetricsTests
{
    private const string Token = "metrics-test-token";

    [Fact]
    public async Task ServiceWithoutHttpRoutesStillReportsMemoryAndCpu()
    {
        await using var app = await Start(app => { app.UseGlobalExceptionHandler(); app.UseAppExceptionHandler(); });
        using var client = app.GetTestClient();
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/internal/metrics")).StatusCode);
        var text = await Scrape(client);
        Assert.Contains("msh_process_resident_memory_bytes{service=\"test\"} ", text);
        Assert.Contains("msh_process_cpu_seconds_total{service=\"test\"} ", text);
        Assert.Contains("msh_http_server_errors_total{service=\"test\",route=\"unmatched\"} 0", text);
    }

    [Fact]
    public async Task ErrorsStartFromZeroAndInternalRoutesAreNotReported()
    {
        await using var app = await Start(app =>
        {
            app.UseGlobalExceptionHandler();
            app.MapGet("/items/{id}", (string id) => id == "bad" ? throw new InvalidOperationException() : "ok");
            app.MapGet("/health/ready", () => "ok");
        });
        using var client = app.GetTestClient();
        Assert.Contains("msh_http_server_errors_total{service=\"test\",route=\"/items/{id}\"} 0", await Scrape(client));
        await client.GetAsync("/health/ready");
        await client.GetAsync("/items/1");
        Assert.Equal(HttpStatusCode.InternalServerError, (await client.GetAsync("/items/bad")).StatusCode);
        var text = await Scrape(client);
        Assert.Contains("msh_http_server_errors_total{service=\"test\",route=\"/items/{id}\"} 1", text);
        Assert.Contains("msh_http_request_duration_seconds_count{service=\"test\",route=\"/items/{id}\",status_class=\"2xx\"} 1", text);
        Assert.DoesNotContain("/health", text);
        Assert.DoesNotContain("/internal", text);
    }

    [Fact]
    public async Task RequestAbortedByTheClientIsNotAServerError()
    {
        await using var app = await Start(app =>
        {
            app.UseGlobalExceptionHandler();
            app.MapGet("/slow", (HttpContext context) => { context.Abort(); throw new OperationCanceledException(); });
        });
        using var client = app.GetTestClient();
        await Assert.ThrowsAnyAsync<Exception>(() => client.GetAsync("/slow"));
        var text = await Scrape(client);
        Assert.Contains("route=\"/slow\",status_class=\"aborted\"} 1", text);
        Assert.Contains("msh_http_server_errors_total{service=\"test\",route=\"/slow\"} 0", text);
    }

    private static async Task<string> Scrape(HttpClient client)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "/internal/metrics");
        request.Headers.Authorization = new("Bearer", Token);
        using var response = await client.SendAsync(request);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadAsStringAsync();
    }

    private static async Task<WebApplication> Start(Action<WebApplication> configure)
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer(); builder.Logging.ClearProviders();
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?> { ["Metrics:Token"] = Token });
        var app = builder.Build();
        app.UseServiceMetrics("test");
        configure(app);
        await app.StartAsync();
        return app;
    }
}
