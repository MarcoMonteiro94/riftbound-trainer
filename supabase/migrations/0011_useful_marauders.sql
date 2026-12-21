ALTER TABLE "match_history" DROP CONSTRAINT "match_history_season_check";--> statement-breakpoint
ALTER TABLE "ranked_matches" DROP CONSTRAINT "ranked_matches_season_check";--> statement-breakpoint
ALTER TABLE "ranked_profiles" DROP CONSTRAINT "ranked_profiles_season_check";--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_season_check" CHECK ("match_history"."season" ~ '^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])$');--> statement-breakpoint
ALTER TABLE "ranked_matches" ADD CONSTRAINT "ranked_matches_season_check" CHECK ("ranked_matches"."season" ~ '^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])$');--> statement-breakpoint
ALTER TABLE "ranked_profiles" ADD CONSTRAINT "ranked_profiles_season_check" CHECK ("ranked_profiles"."season" ~ '^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])$');