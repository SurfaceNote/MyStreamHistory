using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MyStreamHistory.TwitchTrackingService.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddPlaythroughSuggestionSkips : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "PlaythroughSuggestionSkips",
                columns: table => new
                {
                    TwitchUserId = table.Column<int>(type: "integer", nullable: false),
                    TwitchCategoryId = table.Column<Guid>(type: "uuid", nullable: false),
                    SkippedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PlaythroughSuggestionSkips", x => new { x.TwitchUserId, x.TwitchCategoryId });
                    table.ForeignKey(
                        name: "FK_PlaythroughSuggestionSkips_TwitchCategories_TwitchCategoryId",
                        column: x => x.TwitchCategoryId,
                        principalTable: "TwitchCategories",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_PlaythroughSuggestionSkips_TwitchCategoryId",
                table: "PlaythroughSuggestionSkips",
                column: "TwitchCategoryId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "PlaythroughSuggestionSkips");
        }
    }
}
