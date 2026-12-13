// Diagnostic endpoint: no imports at all. If this responds but
// /api/actions crashes, the problem is in the actions import graph.
// If this also 500s, the deployment itself is stale or broken.

export const config = { runtime: "nodejs" };

export async function GET(): Promise<Response> {
  return new Response(
    JSON.stringify({
      ok: true,
      tursoUrlSet: Boolean(process.env.TURSO_DATABASE_URL),
      tursoTokenSet: Boolean(process.env.TURSO_AUTH_TOKEN),
      time: new Date().toISOString(),
    }),
    { headers: { "content-type": "application/json" } },
  );
}
