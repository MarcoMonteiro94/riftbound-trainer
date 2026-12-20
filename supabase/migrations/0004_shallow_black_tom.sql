CREATE TABLE "ranked_matches" (
	"match_id" uuid PRIMARY KEY NOT NULL,
	"season" text NOT NULL,
	"account_p1" uuid NOT NULL,
	"account_p2" uuid NOT NULL,
	"winner_seat" text NOT NULL,
	"winner_account_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"p1_rating_before" integer NOT NULL,
	"p1_rating_after" integer NOT NULL,
	"p2_rating_before" integer NOT NULL,
	"p2_rating_after" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ranked_matches_season_check" CHECK ("ranked_matches"."season" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "ranked_matches_winner_seat_check" CHECK ("ranked_matches"."winner_seat" in ('p1', 'p2')),
	CONSTRAINT "ranked_matches_reason_check" CHECK ("ranked_matches"."reason" in ('concede', 'victory')),
	CONSTRAINT "ranked_matches_accounts_check" CHECK ("ranked_matches"."account_p1" <> "ranked_matches"."account_p2"),
	CONSTRAINT "ranked_matches_winner_account_check" CHECK (("ranked_matches"."winner_seat" = 'p1' and "ranked_matches"."winner_account_id" = "ranked_matches"."account_p1") or ("ranked_matches"."winner_seat" = 'p2' and "ranked_matches"."winner_account_id" = "ranked_matches"."account_p2")),
	CONSTRAINT "ranked_matches_ratings_check" CHECK ("ranked_matches"."p1_rating_before" between 100 and 1000000 and "ranked_matches"."p1_rating_after" between 100 and 1000000 and "ranked_matches"."p2_rating_before" between 100 and 1000000 and "ranked_matches"."p2_rating_after" between 100 and 1000000)
);
--> statement-breakpoint
CREATE TABLE "ranked_profiles" (
	"account_id" uuid NOT NULL,
	"season" text NOT NULL,
	"rating" integer DEFAULT 1200 NOT NULL,
	"peak_rating" integer DEFAULT 1200 NOT NULL,
	"games" integer DEFAULT 0 NOT NULL,
	"wins" integer DEFAULT 0 NOT NULL,
	"losses" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ranked_profiles_account_id_season_pk" PRIMARY KEY("account_id","season"),
	CONSTRAINT "ranked_profiles_season_check" CHECK ("ranked_profiles"."season" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "ranked_profiles_rating_check" CHECK ("ranked_profiles"."rating" between 100 and 1000000 and "ranked_profiles"."peak_rating" between 100 and 1000000),
	CONSTRAINT "ranked_profiles_peak_check" CHECK ("ranked_profiles"."peak_rating" >= "ranked_profiles"."rating"),
	CONSTRAINT "ranked_profiles_counts_check" CHECK ("ranked_profiles"."games" >= 0 and "ranked_profiles"."wins" >= 0 and "ranked_profiles"."losses" >= 0 and "ranked_profiles"."games" = "ranked_profiles"."wins" + "ranked_profiles"."losses")
);
--> statement-breakpoint
ALTER TABLE "online_rooms" ADD COLUMN "mode" text DEFAULT 'casual' NOT NULL;--> statement-breakpoint
CREATE INDEX "ranked_matches_season_created_idx" ON "ranked_matches" USING btree ("season","created_at");--> statement-breakpoint
CREATE INDEX "ranked_matches_account_p1_idx" ON "ranked_matches" USING btree ("account_p1");--> statement-breakpoint
CREATE INDEX "ranked_matches_account_p2_idx" ON "ranked_matches" USING btree ("account_p2");--> statement-breakpoint
CREATE INDEX "ranked_profiles_season_rating_idx" ON "ranked_profiles" USING btree ("season","rating");--> statement-breakpoint
ALTER TABLE "online_rooms" ADD CONSTRAINT "online_rooms_mode_check" CHECK ("online_rooms"."mode" in ('casual', 'ranked'));--> statement-breakpoint
ALTER TABLE "ranked_profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ranked_matches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DO $do$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		EXECUTE 'REVOKE ALL ON TABLE "ranked_profiles", "ranked_matches" FROM anon';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
		EXECUTE 'REVOKE ALL ON TABLE "ranked_profiles", "ranked_matches" FROM authenticated';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
		EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "ranked_profiles", "ranked_matches" TO service_role';
	END IF;
END
$do$;
