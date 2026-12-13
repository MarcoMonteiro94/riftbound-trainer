CREATE TABLE "deck_cards" (
	"deck_id" uuid NOT NULL,
	"card_name" text NOT NULL,
	"slot" text NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "deck_cards_deck_id_slot_card_name_pk" PRIMARY KEY("deck_id","slot","card_name"),
	CONSTRAINT "deck_cards_slot_check" CHECK ("deck_cards"."slot" in ('main', 'rune', 'battlefield', 'sideboard')),
	CONSTRAINT "deck_cards_count_check" CHECK ("deck_cards"."count" between 1 and 12)
);
--> statement-breakpoint
ALTER TABLE "decks" ADD COLUMN "owner_id" uuid;--> statement-breakpoint
ALTER TABLE "decks" ADD COLUMN "legend" text NOT NULL;--> statement-breakpoint
ALTER TABLE "decks" ADD COLUMN "champion" text NOT NULL;--> statement-breakpoint
ALTER TABLE "decks" ADD COLUMN "format" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "decks" ADD COLUMN "is_legal" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "deck_cards" ADD CONSTRAINT "deck_cards_deck_id_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."decks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deck_cards_card_name_idx" ON "deck_cards" USING btree ("card_name");--> statement-breakpoint
CREATE INDEX "decks_owner_id_idx" ON "decks" USING btree ("owner_id");