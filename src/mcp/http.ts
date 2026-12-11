/**
 * HTTP-Seite des MCP-Servers (Streamable HTTP, ohne Sitzungszustand, JSON-Antworten).
 * Getrennt von der Route, damit Tests sie direkt aufrufen können.
 */
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { bearer, verifyMcpToken } from "./tokens";
import { buildMcpServer } from "./server";

const PER_MINUTE = 60;
const hits = new Map<number, { minute: number; n: number }>();

/** Höchstens 60 Aufrufe pro Minute je Schlüssel */
export function rateLimited(tokenId: number, now = Date.now()): boolean {
  const minute = Math.floor(now / 60_000);
  const h = hits.get(tokenId);
  if (!h || h.minute !== minute) {
    hits.set(tokenId, { minute, n: 1 });
    return false;
  }
  h.n++;
  return h.n > PER_MINUTE;
}

/** Erlaubte Browser-Herkunft: keine (Server-zu-Server), die eigene App oder Claude */
function originAllowed(origin: string | null): boolean {
  if (!origin) return true;
  const allowed = ["https://claude.ai", "https://claude.com"];
  if (process.env.APP_URL) allowed.push(new URL(process.env.APP_URL).origin);
  return allowed.includes(origin);
}

const json = (status: number, message: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32001, message }, id: null }), {
    status, headers: { "content-type": "application/json", ...headers },
  });

export async function handleMcp(req: Request): Promise<Response> {
  if (!originAllowed(req.headers.get("origin"))) return json(403, "Herkunft nicht erlaubt");
  const ctx = await verifyMcpToken(bearer(req.headers.get("authorization")));
  if (!ctx) {
    return json(401, "Zugangsschlüssel fehlt oder ist ungültig. Neuen Schlüssel unter Einstellungen → Claude-Zugang anlegen.", {
      "www-authenticate": 'Bearer realm="linkedin-outreach", error="invalid_token"',
    });
  }
  if (rateLimited(ctx.tokenId ?? 0)) return json(429, "Zu viele Aufrufe, bitte kurz warten", { "retry-after": "60" });
  if (req.method !== "POST") {
    // Ohne Sitzungen gibt es keinen Ereignis-Strom vom Server
    return new Response(null, { status: 405, headers: { allow: "POST" } });
  }
  const server = buildMcpServer(ctx);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    // Antwort ist bei enableJsonResponse vollständig, danach aufräumen
    void server.close().catch(() => {});
  }
}
