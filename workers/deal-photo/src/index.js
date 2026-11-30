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
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
  }
  return new Response(body === null ? null : JSON.stringify(body), { status, headers });
}

/**
 * Passes on one file of a Tournament Calculator online presentation, for servers that do not let
 * other sites read them. Only settings.json and the board files p<number>.json, only JSON.
 */
async function tournamentCalculator(url, origin) {
  if (origin && !allowedOrigin(origin)) return respond({ error: "origin not allowed" }, 403, origin);
  let target;
  try {
    target = new URL(url.searchParams.get("url") || "");
  } catch {
    return respond({ error: "bad url" }, 400, origin);
  }
  if (!/^https?:$/.test(target.protocol) || !/\/(settings|p\d{1,4})\.json$/.test(target.pathname)) {
    return respond({ error: "only settings.json and p<number>.json of a presentation" }, 400, origin);
  }
  try {
    const res = await fetch(target.toString(), { headers: { Accept: "application/json" }, cf: { cacheTtl: 300 } });
    const text = await res.text();
    if (!res.ok || text.length > 2_000_000) return respond({ error: `presentation answered ${res.status}` }, 502, origin);
    return respond(JSON.parse(text), 200, origin);
  } catch {
    return respond({ error: "presentation could not be read" }, 502, origin);
  }
}

/**
 * Passes on one score sheet page (traveller.php) of a GoodLuck presentation made by Giborg, whose
 * BBO hand viewer links hold the deal. Only that page, returned as text.
 */
async function goodLuck(url, origin) {
  if (origin && !allowedOrigin(origin)) return respond({ error: "origin not allowed" }, 403, origin);
  let target;
  try {
    target = new URL(url.searchParams.get("url") || "");
  } catch {
    return respond({ error: "bad url" }, 400, origin);
  }
  const p = target.searchParams;
  if (!/^https?:$/.test(target.protocol) || !/\/traveller\.php$/.test(target.pathname) || !/^\d{1,3}$/.test(p.get("round_number") || "") || !/^\d{1,3}$/.test(p.get("board_number") || "")) {
    return respond({ error: "only traveller.php of a presentation" }, 400, origin);
  }
  try {
    const res = await fetch(target.toString(), { cf: { cacheTtl: 300 } });
    const text = await res.text();
    if (!res.ok || text.length > 1_000_000) return respond({ error: `presentation answered ${res.status}` }, 502, origin);
    return respond({ html: text }, 200, origin);
  } catch {
    return respond({ error: "presentation could not be read" }, 502, origin);
  }
}

/**
 * Passes on the travellers of one BridgeWebs event, whose BBO LIN strings hold every deal. The
 * address is built here from the club and event names, so it can only ever reach BridgeWebs.
 */
async function bridgeWebs(url, origin) {
  if (origin && !allowedOrigin(origin)) return respond({ error: "origin not allowed" }, 403, origin);
  const club = url.searchParams.get("club") || "";
  const event = url.searchParams.get("event") || "";
  const section = url.searchParams.get("msec") || "1";
  if (!/^[a-z0-9_-]{1,40}$/i.test(club) || !/^[a-z0-9_-]{1,40}$/i.test(event) || !/^\d{1,2}$/.test(section)) {
    return respond({ error: "club and event names only" }, 400, origin);
  }
  const target = `https://www.bridgewebs.com/cgi-bin/bwor/bw.cgi?xml=1&club=${club}&pid=xml_results_travs&msec=${section}&mod=Results&ekey=${event}`;
  try {
    const res = await fetch(target, { cf: { cacheTtl: 300 } });
    const text = await res.text();
    if (!res.ok || text.length > 5_000_000) return respond({ error: `BridgeWebs answered ${res.status}` }, 502, origin);
    return respond({ xml: text }, 200, origin);
  } catch {
    return respond({ error: "BridgeWebs could not be read" }, 502, origin);
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return respond(null, 204, origin);
    if (url.pathname === "/tc" && request.method === "GET") return tournamentCalculator(url, origin);
    if (url.pathname === "/gl" && request.method === "GET") return goodLuck(url, origin);
    if (url.pathname === "/bw" && request.method === "GET") return bridgeWebs(url, origin);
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
