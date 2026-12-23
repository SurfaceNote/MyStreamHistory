using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MyStreamHistory.ContentService.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddArticleGames : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "ArticleGames",
                columns: table => new
                {
                    TranslationGroupId = table.Column<Guid>(type: "uuid", nullable: false),
                    TwitchId = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    Name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    Position = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ArticleGames", x => new { x.TranslationGroupId, x.TwitchId });
                });

            migrationBuilder.CreateIndex(
                name: "IX_ArticleGames_TwitchId",
                table: "ArticleGames",
                column: "TwitchId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ArticleGames");
        }
    }
}
