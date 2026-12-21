CREATE TABLE "feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"screenshot_url" text,
	"status" text DEFAULT 'open' NOT NULL,
	"admin_response" text,
	"responded_at" timestamp with time zone,
	"responded_by" uuid,
	"github_issue_url" text,
	"github_issue_number" integer,
	"context" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feedback_type_check" CHECK ("feedback"."type" in ('bug', 'feedback')),
	CONSTRAINT "feedback_status_check" CHECK ("feedback"."status" in ('open', 'resolved', 'closed')),
	CONSTRAINT "feedback_title_check" CHECK (char_length(btrim("feedback"."title")) > 0 and char_length("feedback"."title") <= 200),
	CONSTRAINT "feedback_description_check" CHECK (char_length(btrim("feedback"."description")) > 0 and char_length("feedback"."description") <= 5000),
	CONSTRAINT "feedback_admin_response_check" CHECK ("feedback"."admin_response" is null or (char_length(btrim("feedback"."admin_response")) > 0 and char_length("feedback"."admin_response") <= 5000)),
	CONSTRAINT "feedback_github_issue_check" CHECK (("feedback"."github_issue_url" is null and "feedback"."github_issue_number" is null) or ("feedback"."github_issue_url" is not null and "feedback"."github_issue_number" is not null and "feedback"."github_issue_number" > 0))
);
--> statement-breakpoint
CREATE INDEX "feedback_user_created_idx" ON "feedback" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "feedback_status_created_idx" ON "feedback" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "feedback_created_idx" ON "feedback" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
-- #1210: admin da allowlist (ADMIN_EMAILS no servidor; app.admin_emails na RLS).
-- A função lê o e-mail do JWT do PostgREST e compara em minúsculas com a lista
-- separada por vírgula; sem GUC/claims válidos devolve false (nunca abre acesso).
CREATE OR REPLACE FUNCTION "public"."feedback_is_admin"() RETURNS boolean
LANGUAGE sql STABLE SET search_path = public AS $$
	SELECT CASE
		WHEN NULLIF(current_setting('app.admin_emails', true), '') IS NULL THEN false
		WHEN NULLIF(current_setting('request.jwt.claims', true), '') IS NULL THEN false
		ELSE EXISTS (
			SELECT 1
			FROM unnest(string_to_array(lower(current_setting('app.admin_emails', true)), ',')) AS allowed(email)
			WHERE btrim(allowed.email) = lower(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email')
		)
	END
$$;--> statement-breakpoint
ALTER TABLE "feedback" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "feedback_select_own" ON "feedback";--> statement-breakpoint
CREATE POLICY "feedback_select_own" ON "feedback" FOR SELECT TO "authenticated" USING ("user_id" = "auth"."uid"());--> statement-breakpoint
DROP POLICY IF EXISTS "feedback_insert_own" ON "feedback";--> statement-breakpoint
CREATE POLICY "feedback_insert_own" ON "feedback" FOR INSERT TO "authenticated" WITH CHECK (
	"user_id" = "auth"."uid"()
	AND "status" = 'open'
	AND "admin_response" IS NULL
	AND "responded_at" IS NULL
	AND "responded_by" IS NULL
	AND "github_issue_url" IS NULL
	AND "github_issue_number" IS NULL
);--> statement-breakpoint
DROP POLICY IF EXISTS "feedback_select_admin" ON "feedback";--> statement-breakpoint
CREATE POLICY "feedback_select_admin" ON "feedback" FOR SELECT TO "authenticated" USING ("public"."feedback_is_admin"());--> statement-breakpoint
DROP POLICY IF EXISTS "feedback_update_admin" ON "feedback";--> statement-breakpoint
CREATE POLICY "feedback_update_admin" ON "feedback" FOR UPDATE TO "authenticated" USING ("public"."feedback_is_admin"()) WITH CHECK ("public"."feedback_is_admin"());--> statement-breakpoint
DO $do$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		EXECUTE 'REVOKE ALL ON TABLE "feedback" FROM anon';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
		EXECUTE 'REVOKE ALL ON TABLE "feedback" FROM authenticated';
		EXECUTE 'GRANT SELECT, INSERT, UPDATE ON TABLE "feedback" TO authenticated';
		EXECUTE 'GRANT EXECUTE ON FUNCTION public.feedback_is_admin() TO authenticated';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
		EXECUTE 'GRANT ALL ON TABLE "feedback" TO service_role';
	END IF;
END
$do$;--> statement-breakpoint
-- Bucket de screenshots: só existe no Supabase (o Postgres local/CI não tem o
-- schema storage); criação e policies ficam dentro do guard.
DO $do$
BEGIN
	IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
		EXECUTE $sql$INSERT INTO storage.buckets (id, name, public) VALUES ('feedback-screenshots', 'feedback-screenshots', true) ON CONFLICT (id) DO NOTHING$sql$;
	END IF;
	IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects')
		AND to_regprocedure('storage.foldername(text)') IS NOT NULL THEN
		EXECUTE $sql$DROP POLICY IF EXISTS "feedback_screenshots_insert" ON storage.objects$sql$;
		EXECUTE $sql$CREATE POLICY "feedback_screenshots_insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'feedback-screenshots' AND (storage.foldername(name))[1] = auth.uid()::text)$sql$;
		EXECUTE $sql$DROP POLICY IF EXISTS "feedback_screenshots_select" ON storage.objects$sql$;
		EXECUTE $sql$CREATE POLICY "feedback_screenshots_select" ON storage.objects FOR SELECT USING (bucket_id = 'feedback-screenshots')$sql$;
	END IF;
END
$do$;
