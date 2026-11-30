const MODEL = "@cf/meta/llama-4-scout-17b-16e-instruct";
const MAX_IMAGE = 4 * 1024 * 1024;

const PROMPT = `The image shows one or more contract bridge deals: hand diagrams with four hands around a box marked N, E, S, W, a hand record, a screenshot or cards on a table. A diagram can be partial (some hands not shown) or an ending with fewer than 13 cards per hand. A diagonal line drawn across a diagram only marks the screen; ignore it.
For EVERY deal diagram in the image, in order from top to bottom, write one block exactly like this and nothing else:
DEAL
TITLE: <the heading of that deal, e.g. Problem 3, or ?>
BOARD: <board number or ?>
DEALER: <N, E, S, W or ?>
VUL: <None, NS, EW, All or ?>
TOP: S <ranks> H <ranks> D <ranks> C <ranks>
LEFT: S <ranks> H <ranks> D <ranks> C <ranks>
RIGHT: S <ranks> H <ranks> D <ranks> C <ranks>
BOTTOM: S <ranks> H <ranks> D <ranks> C <ranks>
END
Text like "South/EW" next to a diagram means dealer South with East-West vulnerable; "None" means nobody and "Both" means All.
Name each hand only by where it is printed relative to the box in the middle of its diagram: TOP is above the box, BOTTOM is below it, LEFT is to its left, RIGHT is to its right. Ignore the letters inside the box. Each diagram normally shows all four hands; the RIGHT hand can stand close to other text, so do not miss it.
Each suit line starts with a suit symbol (♠ ♥ ♦ ♣); the symbol is not a card, so never read it as an A.
Ranks are A K Q J T 9 8 7 6 5 4 3 2, highest first, with T for the ten; write - for a void.
Write ? instead of the cards of a hand that is not shown. Read each suit only from its own line, copy every card exactly, and do not guess or complete a hand.`;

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
        max_tokens: 1200,
        temperature: 0,
      });
      return respond({ text: out.response ?? "" }, 200, origin);
    } catch (e) {
      return respond({ error: "reading the photo failed", detail: String(e && e.message || e).slice(0, 300) }, 502, origin);
    }
  },
};
