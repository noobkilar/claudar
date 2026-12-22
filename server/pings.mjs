export const PING_PREFIX = '[claudar keep-alive]';
export const PING_TEXT = '[claudar keep-alive] reply with "ok" only.';

function userText(line) {
  const content = line.message?.content;
  if (typeof content === 'string') return content;
  return Array.isArray(content) ? content.filter((c) => c.type === 'text').map((c) => c.text).join('\n') : '';
}

const isToolResult = (line) => Array.isArray(line.message?.content) && line.message.content.some((c) => c.type === 'tool_result');

export const isPingLine = (line) => line?.type === 'user' && userText(line).trimStart().startsWith(PING_PREFIX);

// A ping's turn runs until the next user line that is neither a tool result nor meta.
export function createPingFilter() {
  let isInPing = false;
  let count = 0;
  return {
    accept(line) {
      if (isPingLine(line)) {
        isInPing = true;
        count += 1;
        return false;
      }
      if (!isInPing) return true;
      if (line?.type === 'user' && !line.isMeta && !isToolResult(line)) {
        isInPing = false;
        return true;
      }
      return false;
    },
    pings: () => count,
  };
}
