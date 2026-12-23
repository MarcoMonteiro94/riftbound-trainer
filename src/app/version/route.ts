/**
 * Id da publicação que está no ar (#1459). A aba chama sem `x-deployment-id`,
 * então a Vercel responde pela publicação mais nova. Só o id, nunca em cache.
 */
export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json(
    { id: process.env.NEXT_DEPLOYMENT_ID || null },
    {
      headers: {
        "cache-control": "private, no-store, max-age=0",
        "cdn-cache-control": "no-store",
        "vercel-cdn-cache-control": "no-store",
      },
    },
  );
}
