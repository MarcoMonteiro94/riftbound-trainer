ALTER TABLE "online_matches" ADD COLUMN "undone_intents" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "online_rooms" ADD COLUMN "practice" boolean DEFAULT false NOT NULL;