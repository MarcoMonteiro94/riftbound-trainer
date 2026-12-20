CREATE TABLE "match_history" (
	"match_id" uuid PRIMARY KEY NOT NULL,
	"room_id" uuid NOT NULL,
	"rematch_of" uuid,
	"mode" text NOT NULL,
	"season" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone DEFAULT now() NOT NULL,
	"duration_ms" integer NOT NULL,
	"end_reason" text NOT NULL,
	"winner_seat" text NOT NULL,
	"p1_account_id" uuid,
	"p2_account_id" uuid,
	"winner_account_id" uuid NOT NULL,
	"p1_deck_source" text NOT NULL,
	"p1_deck_id" uuid,
	"p1_deck_name" text NOT NULL,
	"p1_legend" text NOT NULL,
	"p1_champion" text NOT NULL,
	"p2_deck_source" text NOT NULL,
	"p2_deck_id" uuid,
	"p2_deck_name" text NOT NULL,
	"p2_legend" text NOT NULL,
	"p2_champion" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "match_history_mode_check" CHECK ("match_history"."mode" in ('casual', 'ranked')),
	CONSTRAINT "match_history_season_check" CHECK ("match_history"."season" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "match_history_duration_check" CHECK ("match_history"."duration_ms" >= 0),
	CONSTRAINT "match_history_end_reason_check" CHECK ("match_history"."end_reason" in ('concede', 'victory')),
	CONSTRAINT "match_history_winner_seat_check" CHECK ("match_history"."winner_seat" in ('p1', 'p2')),
	CONSTRAINT "match_history_accounts_check" CHECK ("match_history"."p1_account_id" is null or "match_history"."p2_account_id" is null or "match_history"."p1_account_id" <> "match_history"."p2_account_id"),
	CONSTRAINT "match_history_winner_account_check" CHECK (("match_history"."winner_seat" = 'p1' and "match_history"."winner_account_id" = "match_history"."p1_account_id") or ("match_history"."winner_seat" = 'p2' and "match_history"."winner_account_id" = "match_history"."p2_account_id")),
	CONSTRAINT "match_history_p1_deck_source_check" CHECK ("match_history"."p1_deck_source" in ('starter', 'saved', 'custom')),
	CONSTRAINT "match_history_p2_deck_source_check" CHECK ("match_history"."p2_deck_source" in ('starter', 'saved', 'custom')),
	CONSTRAINT "match_history_p1_deck_name_check" CHECK (length(btrim("match_history"."p1_deck_name")) > 0 and length(btrim("match_history"."p1_legend")) > 0 and length(btrim("match_history"."p1_champion")) > 0),
	CONSTRAINT "match_history_p2_deck_name_check" CHECK (length(btrim("match_history"."p2_deck_name")) > 0 and length(btrim("match_history"."p2_legend")) > 0 and length(btrim("match_history"."p2_champion")) > 0)
);
--> statement-breakpoint
ALTER TABLE "online_matches" ADD COLUMN IF NOT EXISTS "deck_meta" jsonb;--> statement-breakpoint
CREATE INDEX "match_history_p1_finished_idx" ON "match_history" USING btree ("p1_account_id","finished_at" DESC NULLS LAST,"match_id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "match_history_p2_finished_idx" ON "match_history" USING btree ("p2_account_id","finished_at" DESC NULLS LAST,"match_id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "match_history_finished_idx" ON "match_history" USING btree ("finished_at" DESC NULLS LAST,"match_id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "match_history_mode_finished_idx" ON "match_history" USING btree ("mode","finished_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "match_history_season_mode_idx" ON "match_history" USING btree ("season","mode");--> statement-breakpoint
ALTER TABLE "match_history" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DO $do$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		EXECUTE 'REVOKE ALL ON TABLE "match_history" FROM anon';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
		EXECUTE 'REVOKE ALL ON TABLE "match_history" FROM authenticated';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
		EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "match_history" TO service_role';
	END IF;
END
$do$;
