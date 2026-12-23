-- #1465: prints do feedback privados (só a própria pasta lê pelo Storage; o
-- admin lê pela rota do site, com a chave secreta) e anon sem grant nas
-- tabelas online. A policy de insert da 0013 fica como está.
DO $do$
BEGIN
	IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
		EXECUTE $sql$UPDATE storage.buckets SET public = false WHERE id = 'feedback-screenshots'$sql$;
	END IF;
	IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects')
		AND to_regprocedure('storage.foldername(text)') IS NOT NULL THEN
		EXECUTE $sql$DROP POLICY IF EXISTS "feedback_screenshots_select" ON storage.objects$sql$;
		EXECUTE $sql$CREATE POLICY "feedback_screenshots_select" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'feedback-screenshots' AND (storage.foldername(name))[1] = auth.uid()::text)$sql$;
	END IF;
END
$do$;
--> statement-breakpoint
DO $do$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		EXECUTE 'REVOKE ALL ON TABLE "online_rooms", "online_matches" FROM anon';
	END IF;
END
$do$;
