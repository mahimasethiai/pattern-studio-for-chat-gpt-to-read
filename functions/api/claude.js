/**
 * Cloudflare Pages Function: POST /api/claude
 * Proxies requests to the Anthropic API so the API key never
 * reaches the browser.
 *
 * Setup: Cloudflare dashboard → your Pages project → Settings →
 * Variables and Secrets → add a SECRET named ANTHROPIC_API_KEY.
 * Without it, the app still works — only the optional
 * "AI suggest piece types" button is disabled.
 */
export async function onRequestPost(context) {
  const key = context.env.ANTHROPIC_API_KEY;
  if (!key) {
    return new Response(
      JSON.stringify({ error: "ANTHROPIC_API_KEY is not configured on the server." }),
      { status: 501, headers: { "content-type": "application/json" } }
    );
  }
  const body = await context.request.text();
  const upstream = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
    body,
  });
  return new Response(await upstream.text(), {
    status: upstream.status,
    headers: { "content-type": "application/json" },
  });
}
