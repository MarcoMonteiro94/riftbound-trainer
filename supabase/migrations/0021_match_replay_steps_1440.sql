-- #1440: os passos prontos do replay (brotli), gravados no fim da partida.
-- Aditiva e opcional: sem a coluna (ou sem valor), o replay é refeito pelas
-- jogadas, como antes. A RLS e os grants de 0018 valem para a coluna.
-- Reversão: ALTER TABLE "match_replays" DROP COLUMN "frozen_steps";
ALTER TABLE "match_replays" ADD COLUMN IF NOT EXISTS "frozen_steps" bytea;
