import { handleMcp } from "@/mcp/http";

// MCP-Server für Claude (Konnektor-Adresse: <APP_URL>/mcp)
export const dynamic = "force-dynamic";

export const POST = (req: Request) => handleMcp(req);
export const GET = (req: Request) => handleMcp(req);
export const DELETE = (req: Request) => handleMcp(req);
