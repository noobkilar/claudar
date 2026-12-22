// A minimal MCP server over Streamable HTTP, JSON responses only: what `claude --mcp-config` needs
// to call the orchestrator's tools. Notifications get no body.
const VERSION = '2025-06-18';

export async function handleMcp(message, { tools, call }) {
  if (Array.isArray(message)) {
    const out = (await Promise.all(message.map((m) => handleMcp(m, { tools, call })))).filter(Boolean);
    return out.length ? out : null;
  }
  const { id, method, params } = message ?? {};
  if (id === undefined || id === null) return null;
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, text) => ({ jsonrpc: '2.0', id, error: { code, message: text } });
  if (method === 'initialize') return ok({ protocolVersion: params?.protocolVersion ?? VERSION, capabilities: { tools: {} }, serverInfo: { name: 'claudar', version: '1' } });
  if (method === 'ping') return ok({});
  if (method === 'tools/list') return ok({ tools });
  if (method === 'tools/call') {
    try {
      const result = await call(params?.name, params?.arguments ?? {});
      return ok({ content: [{ type: 'text', text: JSON.stringify(result, null, 1) }] });
    } catch (err) {
      return ok({ content: [{ type: 'text', text: `${err.code ?? 'error'}: ${err.message}` }], isError: true });
    }
  }
  return fail(-32601, `method ${method}`);
}
