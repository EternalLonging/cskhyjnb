const DEEPSEEK_ENDPOINT = "https://api.deepseek.com/chat/completions";
const DEEPSEEK_MODEL = "deepseek-flash";
const MAX_BODY_BYTES = 256 * 1024;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(status: number, message: string) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse(405, "仅支持 POST 请求。");

  const apiKey = Deno.env.get("DEEPSEEK_API_KEY");
  if (!apiKey) return jsonResponse(503, "AI 服务尚未配置。");

  const bodyText = await req.text();
  if (new TextEncoder().encode(bodyText).byteLength > MAX_BODY_BYTES) {
    return jsonResponse(413, "AI 请求内容过大。");
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return jsonResponse(400, "AI 请求格式无效。");
  }
  if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
    return jsonResponse(400, "AI 请求缺少对话内容。");
  }

  try {
    const upstream = await fetch(DEEPSEEK_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        ...body,
        model: DEEPSEEK_MODEL,
        max_tokens: Number(body.max_tokens) || 1400,
      }),
    });
    const headers = new Headers(corsHeaders);
    headers.set("Content-Type", upstream.headers.get("content-type") || "application/json");
    headers.set("Cache-Control", "no-store");
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    return jsonResponse(502, "AI 服务连接失败，请稍后重试。");
  }
});
