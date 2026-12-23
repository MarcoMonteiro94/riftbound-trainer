-- #1318: histórico de versões das personas (pesos, deck, data, motivo e a
-- versão anterior). A versão 0 é o catálogo e não é gravada. Só servidor: RLS
-- sem policies e sem grants para anon/authenticated. Sem esta tabela o servidor
-- joga com o catálogo, como antes.
CREATE TABLE "persona_versions" (
	"persona_id" text NOT NULL,
	"version" integer NOT NULL,
	"weights" jsonb NOT NULL,
	"deck_id" text NOT NULL,
	"reason" text NOT NULL,
	"previous_version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "persona_versions_persona_id_version_pk" PRIMARY KEY("persona_id","version"),
	CONSTRAINT "persona_versions_version_check" CHECK ("persona_versions"."version" >= 1),
	CONSTRAINT "persona_versions_previous_check" CHECK ("persona_versions"."previous_version" >= 0 and "persona_versions"."previous_version" < "persona_versions"."version"),
	CONSTRAINT "persona_versions_weights_check" CHECK (jsonb_typeof("persona_versions"."weights") = 'object'),
	CONSTRAINT "persona_versions_deck_check" CHECK (char_length(btrim("persona_versions"."deck_id")) between 1 and 80),
	CONSTRAINT "persona_versions_reason_check" CHECK (char_length(btrim("persona_versions"."reason")) between 1 and 400)
);
--> statement-breakpoint
ALTER TABLE "persona_versions" ADD CONSTRAINT "persona_versions_persona_id_personas_id_fk" FOREIGN KEY ("persona_id") REFERENCES "public"."personas"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "persona_versions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $do$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		EXECUTE 'REVOKE ALL ON TABLE "persona_versions" FROM anon';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
		EXECUTE 'REVOKE ALL ON TABLE "persona_versions" FROM authenticated';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
		EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "persona_versions" TO service_role';
	END IF;
END
$do$;
--> statement-breakpoint
-- Reversão (manual; produção só com o OK do Marco). O servidor volta ao
-- catálogo sem a tabela:
-- DROP TABLE IF EXISTS "persona_versions";
