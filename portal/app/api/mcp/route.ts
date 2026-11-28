/**
 * The erena MCP server (E169): a power user's AI assistant (Claude, Codex…) reads erena's curated
 * record and files drafts back, authenticated with a personal AI-assistant key (Settings), not a
 * session. Editors and admins only. Stateless: a fresh server per request, no sessions to keep.
 * The tools and what they leave out are in lib/mcp-tools.ts.
 */
import { z } from 'zod';
import { createMcpHandler, Server, type AuthInfo, type Tool } from '@modelcontextprotocol/server';
import { TOKEN_ERRORS, authenticateToken } from '@/lib/api-tokens';
import { roleHas } from '@/lib/roles';
import { RATE_LIMITS, hit } from '@/lib/rate-limit';
import { createLogger } from '@/lib/logger';
import { MCP_TOOLS, SERVER_INSTRUCTIONS, WRITE_TOOLS, runMcpTool, type McpCaller } from '@/lib/mcp-tools';

export const runtime = 'nodejs';

const log = createLogger('mcp');

/** Built once: the tool surface is the same for every caller. */
const TOOL_LIST: Tool[] = MCP_TOOLS.map((t) => ({
  name: t.name,
  description: t.description,
  inputSchema: z.toJSONSchema(t.input, { io: 'input' }) as Tool['inputSchema'],
  annotations: WRITE_TOOLS.has(t.name) ? { readOnlyHint: false, destructiveHint: false } : { readOnlyHint: true },
}));

function rpcError(status: number, message: string): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32001, message }, id: null }), {
    status,
    headers: { 'Content-Type': 'application/json', ...(status === 401 ? { 'WWW-Authenticate': 'Bearer realm="erena-mcp"' } : {}) },
  });
}

function buildServer(caller: McpCaller): Server {
  const server = new Server({ name: 'erena', version: '1.0.0' }, { capabilities: { tools: {} }, instructions: SERVER_INSTRUCTIONS });
  server.setRequestHandler('tools/list', async () => ({ tools: TOOL_LIST }));
  server.setRequestHandler('tools/call', async (req) => {
    const { name, arguments: args } = req.params;
    try {
      const { text, isError } = await runMcpTool(name, args, caller);
      return { content: [{ type: 'text' as const, text }], ...(isError ? { isError } : {}) };
    } catch (err) {
      // Never hand internals (stack traces, Prisma errors) to an outside client.
      log.error({ err: (err as Error).message, tool: name, userId: caller.id }, 'MCP tool failed');
      return { content: [{ type: 'text' as const, text: `${name} failed on erena's side. Try again in a moment.` }], isError: true };
    }
  });
  return server;
}

// The SDK does not verify tokens: POST authenticates first and passes the caller in authInfo.
const handler = createMcpHandler(({ authInfo }) => {
  const caller = authInfo?.extra?.caller as McpCaller | undefined;
  if (!caller) throw new Error('MCP request without an authenticated caller');
  return buildServer(caller);
}, { legacy: 'stateless' });

export async function POST(req: Request): Promise<Response> {
  const auth = await authenticateToken(req, 'mcp');
  if (!auth.ok) return rpcError(401, `${TOKEN_ERRORS[auth.reason]} AI-assistant keys are in erena: Settings → AI assistant.`);
  const { user } = auth;
  // Checked on every request: a key outlives a role change.
  if (!roleHas(user.role, 'EDITOR')) return rpcError(403, 'The erena MCP server is for editors and admins.');
  if (!(await hit(`mcp:${user.id}`, RATE_LIMITS.mcp))) return rpcError(429, 'Rate limit reached; try again later.');
  const caller: McpCaller = { id: user.id, name: user.name, role: user.role };
  const authInfo: AuthInfo = { token: auth.tokenId, clientId: auth.tokenId, scopes: ['mcp'], extra: { caller } };
  return handler.fetch(req, { authInfo });
}

/** Stateless: no server-initiated stream (GET) and no session to end (DELETE). */
function methodNotAllowed(): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed: this MCP server is stateless; use POST.' }, id: null }), {
    status: 405,
    headers: { 'Content-Type': 'application/json', Allow: 'POST' },
  });
}
export const GET = methodNotAllowed;
export const DELETE = methodNotAllowed;
