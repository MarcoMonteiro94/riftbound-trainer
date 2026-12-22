CREATE TABLE "account_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"label" text,
	"email" text,
	"user_id" uuid,
	"created_by" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"joined_at" timestamp with time zone,
	"canceled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_invites_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "account_invites_token_hash_check" CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "account_invites_label_check" CHECK ("label" is null or (char_length(btrim("label")) between 1 and 80)),
	CONSTRAINT "account_invites_email_check" CHECK ("email" is null or (char_length(btrim("email")) between 3 and 254)),
	CONSTRAINT "account_invites_state_check" CHECK ("joined_at" is null or "canceled_at" is null),
	CONSTRAINT "account_invites_expiry_check" CHECK ("expires_at" > "created_at")
);
--> statement-breakpoint
CREATE INDEX "account_invites_created_at_idx" ON "account_invites" USING btree ("created_at" DESC NULLS LAST);
--> statement-breakpoint
-- #1320: RLS ligada sem policies e sem grants para anon/authenticated. O app
-- acessa só pelo servidor (postgres/service_role); o cliente nunca lê a tabela.
ALTER TABLE "account_invites" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $do$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		EXECUTE 'REVOKE ALL ON TABLE "account_invites" FROM anon';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
		EXECUTE 'REVOKE ALL ON TABLE "account_invites" FROM authenticated';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
		EXECUTE 'GRANT ALL ON TABLE "account_invites" TO service_role';
	END IF;
END
$do$;
