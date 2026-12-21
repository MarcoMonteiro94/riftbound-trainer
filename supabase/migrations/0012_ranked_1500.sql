-- #1178: todos começam com 1500 pontos (rank visível por faixa de pontos).
-- Defaults novos para perfis criados a partir desta migração.
ALTER TABLE "ranked_profiles" ALTER COLUMN "rating" SET DEFAULT 1500;--> statement-breakpoint
ALTER TABLE "ranked_profiles" ALTER COLUMN "peak_rating" SET DEFAULT 1500;--> statement-breakpoint
-- Temporada atual (mês UTC no momento da migração): +300 para ninguém perder a
-- posição relativa com a troca de base 1200 -> 1500. Temporadas passadas ficam
-- como registro histórico.
UPDATE "ranked_profiles"
SET "rating" = "rating" + 300, "peak_rating" = "peak_rating" + 300
WHERE "season" = to_char(now() at time zone 'utc', 'YYYY-MM');--> statement-breakpoint
UPDATE "ranked_matches"
SET "p1_rating_before" = "p1_rating_before" + 300,
    "p1_rating_after" = "p1_rating_after" + 300,
    "p2_rating_before" = "p2_rating_before" + 300,
    "p2_rating_after" = "p2_rating_after" + 300
WHERE "season" = to_char(now() at time zone 'utc', 'YYYY-MM');
-- Reversão (rodar manualmente com a temporada em que a migração foi aplicada,
-- substituindo o to_char(now()) por 'YYYY-MM' do mês da migração):
-- UPDATE "ranked_profiles" SET "rating" = "rating" - 300, "peak_rating" = "peak_rating" - 300 WHERE "season" = 'YYYY-MM';
-- UPDATE "ranked_matches" SET "p1_rating_before" = "p1_rating_before" - 300, "p1_rating_after" = "p1_rating_after" - 300, "p2_rating_before" = "p2_rating_before" - 300, "p2_rating_after" = "p2_rating_after" - 300 WHERE "season" = 'YYYY-MM';
-- ALTER TABLE "ranked_profiles" ALTER COLUMN "rating" SET DEFAULT 1200;
-- ALTER TABLE "ranked_profiles" ALTER COLUMN "peak_rating" SET DEFAULT 1200;
