CREATE TABLE "online_matches" (
	"id" uuid PRIMARY KEY NOT NULL,
	"room_id" uuid NOT NULL,
	"rematch_of" uuid,
	"config" jsonb NOT NULL,
	"deck_lists" jsonb NOT NULL,
	"defs_hash" text NOT NULL,
	"intents" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"seq" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'playing' NOT NULL,
	"result" jsonb,
	"final_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "online_matches_status_check" CHECK ("online_matches"."status" in ('playing', 'finished')),
	CONSTRAINT "online_matches_seq_check" CHECK ("online_matches"."seq" >= 0)
);
--> statement-breakpoint
CREATE TABLE "online_rooms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"host_seat" text NOT NULL,
	"seats" jsonb NOT NULL,
	"current_match_id" uuid,
	"rematch_votes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "online_rooms_code_unique" UNIQUE("code"),
	CONSTRAINT "online_rooms_host_seat_check" CHECK ("online_rooms"."host_seat" in ('p1', 'p2')),
	CONSTRAINT "online_rooms_rematch_votes_check" CHECK (jsonb_typeof("online_rooms"."rematch_votes") = 'array')
);
--> statement-breakpoint
ALTER TABLE "online_matches" ADD CONSTRAINT "online_matches_room_id_online_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."online_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "online_matches_room_created_idx" ON "online_matches" USING btree ("room_id","created_at");--> statement-breakpoint
CREATE INDEX "online_rooms_expires_at_idx" ON "online_rooms" USING btree ("expires_at");