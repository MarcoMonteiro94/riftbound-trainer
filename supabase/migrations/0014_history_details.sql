ALTER TABLE "match_history" ADD COLUMN IF NOT EXISTS "first_player" text;--> statement-breakpoint
ALTER TABLE "match_history" ADD COLUMN IF NOT EXISTS "turns" integer;--> statement-breakpoint
ALTER TABLE "match_history" ADD COLUMN IF NOT EXISTS "p1_score" integer;--> statement-breakpoint
ALTER TABLE "match_history" ADD COLUMN IF NOT EXISTS "p2_score" integer;--> statement-breakpoint
ALTER TABLE "match_history" ADD COLUMN IF NOT EXISTS "p1_battlefield" text;--> statement-breakpoint
ALTER TABLE "match_history" ADD COLUMN IF NOT EXISTS "p2_battlefield" text;--> statement-breakpoint
ALTER TABLE "match_history" ADD COLUMN IF NOT EXISTS "p1_opening_hand" jsonb;--> statement-breakpoint
ALTER TABLE "match_history" ADD COLUMN IF NOT EXISTS "p2_opening_hand" jsonb;--> statement-breakpoint
ALTER TABLE "match_history" ADD COLUMN IF NOT EXISTS "p1_mulligan_returned" jsonb;--> statement-breakpoint
ALTER TABLE "match_history" ADD COLUMN IF NOT EXISTS "p2_mulligan_returned" jsonb;--> statement-breakpoint
ALTER TABLE "match_history" ADD COLUMN IF NOT EXISTS "p1_hand_kept" jsonb;--> statement-breakpoint
ALTER TABLE "match_history" ADD COLUMN IF NOT EXISTS "p2_hand_kept" jsonb;--> statement-breakpoint
ALTER TABLE "match_history" ADD COLUMN IF NOT EXISTS "details_recorded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_first_player_check" CHECK ("match_history"."first_player" is null or "match_history"."first_player" in ('p1', 'p2'));--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_turns_check" CHECK ("match_history"."turns" is null or "match_history"."turns" >= 0);--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_p1_score_check" CHECK ("match_history"."p1_score" is null or "match_history"."p1_score" >= 0);--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_p2_score_check" CHECK ("match_history"."p2_score" is null or "match_history"."p2_score" >= 0);--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_p1_battlefield_check" CHECK ("match_history"."p1_battlefield" is null or length(btrim("match_history"."p1_battlefield")) > 0);--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_p2_battlefield_check" CHECK ("match_history"."p2_battlefield" is null or length(btrim("match_history"."p2_battlefield")) > 0);--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_p1_opening_hand_check" CHECK ("match_history"."p1_opening_hand" is null or jsonb_typeof("match_history"."p1_opening_hand") = 'array');--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_p2_opening_hand_check" CHECK ("match_history"."p2_opening_hand" is null or jsonb_typeof("match_history"."p2_opening_hand") = 'array');--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_p1_mulligan_returned_check" CHECK ("match_history"."p1_mulligan_returned" is null or jsonb_typeof("match_history"."p1_mulligan_returned") = 'array');--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_p2_mulligan_returned_check" CHECK ("match_history"."p2_mulligan_returned" is null or jsonb_typeof("match_history"."p2_mulligan_returned") = 'array');--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_p1_hand_kept_check" CHECK ("match_history"."p1_hand_kept" is null or jsonb_typeof("match_history"."p1_hand_kept") = 'array');--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_p2_hand_kept_check" CHECK ("match_history"."p2_hand_kept" is null or jsonb_typeof("match_history"."p2_hand_kept") = 'array');--> statement-breakpoint
CREATE TABLE "match_history_deck_cards" (
	"match_id" uuid NOT NULL,
	"seat" text NOT NULL,
	"section" text NOT NULL,
	"card_name" text NOT NULL,
	"copies" integer NOT NULL,
	CONSTRAINT "match_history_deck_cards_match_id_match_history_match_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."match_history"("match_id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "match_history_deck_cards_pkey" PRIMARY KEY("match_id","seat","section","card_name"),
	CONSTRAINT "match_history_deck_cards_seat_check" CHECK ("match_history_deck_cards"."seat" in ('p1', 'p2')),
	CONSTRAINT "match_history_deck_cards_section_check" CHECK ("match_history_deck_cards"."section" in ('main', 'rune', 'battlefield')),
	CONSTRAINT "match_history_deck_cards_copies_check" CHECK ("match_history_deck_cards"."copies" between 1 and 99),
	CONSTRAINT "match_history_deck_cards_card_name_check" CHECK (length(btrim("match_history_deck_cards"."card_name")) > 0)
);--> statement-breakpoint
CREATE INDEX "match_history_deck_cards_card_name_idx" ON "match_history_deck_cards" USING btree ("card_name","section");--> statement-breakpoint
ALTER TABLE "match_history_deck_cards" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DO $do$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		EXECUTE 'REVOKE ALL ON TABLE "match_history_deck_cards" FROM anon';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
		EXECUTE 'REVOKE ALL ON TABLE "match_history_deck_cards" FROM authenticated';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
		EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "match_history_deck_cards" TO service_role';
	END IF;
END
$do$;
