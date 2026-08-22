export const AI_PROVIDERS = [
  { id: "claude", label: "Claude" },
  { id: "gemini", label: "Gemini" },
  { id: "openai", label: "OpenAI" },
];


export async function callAI(provider, imageBase64, prompt, maxTokens) {
  try {
    const r = await fetch("/api/ai", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider, prompt, imageBase64, mediaType: "image/jpeg", maxTokens }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && typeof j.text === "string") return j.text;
    if (r.status === 501) throw new Error(j.error || provider + " API key not configured on the server");
    if (provider !== "claude") {
      if (r.status === 404 || r.status === 405) throw new Error(provider + " needs the deployed /api/ai function — available on your live site, not in this preview.");
      throw new Error(j.error || "AI request failed (" + r.status + ")");
    }
  } catch (e) {
    if (provider !== "claude" || (e.message || "").includes("not configured")) throw e;
  }
  // Claude fallback: direct keyless call (works inside the Claude artifact preview)
  const r2 = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-6", max_tokens: maxTokens || 1000,
      messages: [{
        role: "user", content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: imageBase64 } },
          { type: "text", text: prompt },
        ],
      }],
    }),
  });
  if (!r2.ok) throw new Error(r2.status === 401 || r2.status === 403
    ? "Add ANTHROPIC_API_KEY in Cloudflare → your Pages project → Settings → Variables and Secrets, then redeploy."
    : "AI request failed (" + r2.status + ")");
  const d = await r2.json();
  return (d.content || []).filter(b => b.type === "text").map(b => b.text).join("");
}

/* ================= storage ================= */
