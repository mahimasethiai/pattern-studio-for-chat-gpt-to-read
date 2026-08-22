const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json" },
  });

export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); }
  catch { return json({ error: "Invalid JSON body" }, 400); }
  const provider = body.provider || "claude";
  const prompt = body.prompt || "";
  const imageBase64 = body.imageBase64 || null;
  const mediaType = body.mediaType || "image/jpeg";
  // Segmentation responses (one mask+box+label per piece, up to ~40 pieces)
  // are far bigger than the short classification answers this endpoint was
  // originally sized for — let the caller raise the ceiling when it knows
  // it's asking for something bigger. Only ever a ceiling, so a caller that
  // doesn't pass this gets the exact previous behaviour.
  const maxTokens = Number(body.maxTokens) || null;

  try {
    if (provider === "claude") {
      if (!env.ANTHROPIC_API_KEY)
        return json({ error: "Claude API key not configured on the server" }, 501);
      const content = [];
      if (imageBase64)
        content.push({ type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } });
      content.push({ type: "text", text: prompt });
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": env.ANTHROPIC_API_KEY,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: maxTokens || 4000,
          messages: [{ role: "user", content }],
        }),
      });
      const d = await r.json();
      if (!r.ok) return json({ error: d?.error?.message || "Claude request failed" }, r.status);
      const text = (d.content || []).filter(b => b.type === "text").map(b => b.text).join("");
      return json({ text });
    }

    if (provider === "gemini") {
      if (!env.GEMINI_API_KEY)
        return json({ error: "Gemini API key not configured on the server" }, 501);
      const parts = [];
      if (imageBase64) parts.push({ inline_data: { mime_type: mediaType, data: imageBase64 } });
      parts.push({ text: prompt });
      // "gemini-flash-latest" removed: Google's own model docs describe it
      // as pointing to an EXPERIMENTAL model with MORE restrictive rate
      // limits than the stable models — exactly the wrong thing to fall
      // back to during a capacity error, which is the main reason this
      // fallback chain gets exercised at all. "gemini-2.0-flash" removed:
      // shut down by Google on June 1, 2026 — every attempt against it was
      // a guaranteed wasted round-trip, not a real fallback.
      const models = ["gemini-2.5-flash", "gemini-2.5-flash-lite"];
      let lastErr = null;
      for (const model of models) {
        // 429 (rate-limited) and 503 ("high demand"/overloaded) are
        // explicitly transient per Google's own error text ("usually
        // temporary... try again later") — worth one short retry on the
        // SAME model before moving on, rather than surfacing a one-shot
        // failure for something that often clears in a second or two.
        // Kept to a single retry with a short fixed delay (not an
        // escalating backoff) to stay well inside typical serverless
        // function time limits even in the worst case (2 models × 2
        // attempts each).
        for (let attempt = 0; attempt < 2; attempt++) {
          const r = await fetch(
            "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent?key=" + env.GEMINI_API_KEY,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [{ parts }],
                generationConfig: { maxOutputTokens: maxTokens || 4000, thinkingConfig: { thinkingBudget: 0 } },
              }),
            }
          );
          const d = await r.json();
          if (r.ok) {
            const text = (d.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join("");
            return json({ text });
          }
          lastErr = { status: r.status, msg: d?.error?.message || "Gemini request failed (" + r.status + ")" };
          const retryable = r.status === 429 || r.status === 503;
          if (retryable && attempt === 0) { await new Promise(res => setTimeout(res, 1500)); continue; }
          break;
        }
        const notFound = lastErr.status === 404 || /not found|is not supported|does not exist/i.test(lastErr.msg);
        const stillOverloaded = lastErr.status === 429 || lastErr.status === 503;
        // Try the next model on "doesn't exist" (obviously) but also on
        // "still overloaded after retrying" — a different model has a
        // separate capacity pool, so it may simply not be under the same
        // load right now. Any other error (auth, bad request, etc.) won't
        // be fixed by switching models, so stop immediately instead of
        // wasting the remaining attempts.
        if (!notFound && !stillOverloaded) break;
      }
      return json({ error: "Gemini: " + (lastErr?.msg || "request failed") + (lastErr ? " (tried " + models.join(", ") + ")" : "") }, lastErr?.status || 500);
    }

    if (provider === "openai") {
      if (!env.OPENAI_API_KEY)
        return json({ error: "OpenAI API key not configured on the server" }, 501);
      const content = [];
      if (imageBase64)
        content.push({ type: "image_url", image_url: { url: `data:${mediaType};base64,${imageBase64}` } });
      content.push({ type: "text", text: prompt });
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.OPENAI_API_KEY },
        body: JSON.stringify({ model: "gpt-4o-mini", max_tokens: maxTokens || 4000, messages: [{ role: "user", content }] }),
      });
      const d = await r.json();
      if (!r.ok) return json({ error: d?.error?.message || "OpenAI request failed" }, r.status);
      return json({ text: d.choices?.[0]?.message?.content || "" });
    }

    return json({ error: "Unknown provider: " + provider }, 400);
  } catch (e) {
    return json({ error: e?.message || "AI proxy error" }, 500);
  }
}
