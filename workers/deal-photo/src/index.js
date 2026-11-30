const MODEL = "@cf/meta/llama-4-scout-17b-16e-instruct";
const MAX_IMAGE = 4 * 1024 * 1024;

const PROMPT = `The image shows a contract bridge deal: a hand diagram, a hand record, a screenshot or cards on a table.
Read the cards of each player that you can see. Answer with exactly these lines and nothing else:
N: S <ranks> H <ranks> D <ranks> C <ranks>
E: S <ranks> H <ranks> D <ranks> C <ranks>
S: S <ranks> H <ranks> D <ranks> C <ranks>
W: S <ranks> H <ranks> D <ranks> C <ranks>
BOARD: <number or ?>
DEALER: <N, E, S, W or ?>
VUL: <None, NS, EW, All or ?>
Ranks are A K Q J T 9 8 7 6 5 4 3 2, highest first, with T for the ten; write - for a void.
Place each hand by where it sits around the middle of the diagram: the hand above the middle is North, below is South, left is West, right is East. A seat with only suit symbols and no cards next to them is not shown.
Write ? instead of the cards of a player whose hand is not shown. Read each suit only from its own line, copy the cards exactly, and do not guess or complete a hand.`;

function allowedOrigin(origin) {
  if (origin === "https://bridge.zdenektomis.eu") return true;
  try {
    const { hostname } = new URL(origin);
    return hostname === "localhost" || hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

function respond(body, status, origin) {
  const headers = { "Content-Type": "application/json", Vary: "Origin" };
  if (allowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
  }
  return new Response(body === null ? null : JSON.stringify(body), { status, headers });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return respond(null, 204, origin);
    if (url.pathname !== "/read" || request.method !== "POST") return respond({ error: "not found" }, 404, origin);
    if (origin && !allowedOrigin(origin)) return respond({ error: "origin not allowed" }, 403, origin);

    const body = await request.json().catch(() => null);
    const image = body && body.image;
    if (typeof image !== "string" || !/^data:image\/(png|jpeg|webp);base64,/.test(image) || image.length > MAX_IMAGE * 1.4) {
      return respond({ error: "image must be a PNG, JPEG or WebP data URL under 4 MB" }, 400, origin);
    }
    try {
      const out = await env.AI.run(MODEL, {
        messages: [
          { role: "user", content: [{ type: "text", text: PROMPT }, { type: "image_url", image_url: { url: image } }] },
        ],
        max_tokens: 300,
        temperature: 0,
      });
      return respond({ text: out.response ?? "" }, 200, origin);
    } catch (e) {
      return respond({ error: "reading the photo failed", detail: String(e && e.message || e).slice(0, 300) }, 502, origin);
    }
  },
};
