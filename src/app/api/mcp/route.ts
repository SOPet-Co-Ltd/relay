import type { AuthInfo } from "@modelcontextprotocol/server";
import { createMcpHandler } from "mcp-handler";
import { verifyApiKeyToken } from "@/lib/api-keys";
import { registerExecutionTools } from "@/lib/mcp/tools-execution";
import { registerGitTools } from "@/lib/mcp/tools-git";
import { registerProjectTools } from "@/lib/mcp/tools-projects";
import { registerWorkTools } from "@/lib/mcp/tools-work";
import { registerWorkspaceTools } from "@/lib/mcp/tools-workspace";

const mcpHandler = createMcpHandler(
  (server) => {
    registerWorkspaceTools(server);
    registerProjectTools(server);
    registerWorkTools(server);
    registerExecutionTools(server);
    registerGitTools(server);
  },
  {
    serverInfo: {
      name: "relay",
      version: "2.0.0",
    },
  },
);

function unauthorized(message: string) {
  // Plain JSON 401 — no OAuth WWW-Authenticate challenge. Cursor treats OAuth
  // discovery responses as a signal to ignore configured Authorization headers.
  return new Response(JSON.stringify({ error: "unauthorized", message }), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  });
}

function parseBearerToken(req: Request): string | undefined {
  const authHeader = req.headers.get("Authorization");
  const [type, token] = authHeader?.split(" ") ?? [];
  return type?.toLowerCase() === "bearer" && token ? token : undefined;
}

async function handler(req: Request): Promise<Response> {
  const bearerToken = parseBearerToken(req);
  if (!bearerToken) {
    return unauthorized("Missing Bearer token in Authorization header");
  }

  const user = await verifyApiKeyToken(bearerToken);
  if (!user) {
    return unauthorized("Invalid or revoked API key");
  }

  const authInfo: AuthInfo = {
    token: bearerToken,
    clientId: user.id,
    scopes: [],
    extra: { user },
  };

  req.auth = authInfo;
  return mcpHandler(req);
}

export { handler as GET, handler as POST, handler as DELETE };
