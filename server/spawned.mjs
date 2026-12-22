// Sessions a session starts on its own, with rules of its own: it opens a herdr pane and runs claude
// in it. Only a session in a herdr pane has a card, so only those launches are followed (herdr 0.9.5).
// Only where the shell would run it: a heredoc, a quoted string or a comment only mentions it.
const HEREDOC = /(?<!<)<<-?[ \t]*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n[ \t]*\2(?=\n|$)/g;
const QUOTED_OR_COMMENT = /\\.|(?<=^|\s)#[^\n]*|'[^']*'|"(?:[^"\\$]|\\.|\$(?!\())*"/gm;
const LAUNCH = /(?:^|[\n;&|(]|\b(?:then|do|else)[ \t])[ \t]*(?:\w+=\S*[ \t]+)*(?:timeout[ \t]+\S+[ \t]+)?herdr\b[^\n;&|]*\b(?:agent\s+start|pane\s+(?:run|send-text))\b/;
const PANE = /\bw[0-9A-Za-z]+:p[0-9A-Za-z]+\b/g;
// How long after the command its session may write its first transcript line.
const BIRTH_MS = 60_000;
const CLOCK_SLACK_MS = 5_000;
const KEPT = 100;

const textOf = (content) => (typeof content === 'string' ? content : Array.isArray(content) ? content.map((c) => c?.text ?? '').join('\n') : '');

export function createLaunchTracker() {
  const launches = [];
  const byId = new Map();
  return {
    launches,
    push(line) {
      const content = line?.message?.content;
      if (line?.isSidechain || !Array.isArray(content)) return;
      for (const c of content) {
        if (line.type === 'assistant' && c?.type === 'tool_use' && c.name === 'Bash') {
          const command = String(c.input?.command ?? '').replace(HEREDOC, '$3');
          if (!LAUNCH.test(command.replace(QUOTED_OR_COMMENT, '""')) || !/\bclaude\b/.test(command)) continue;
          const at = Date.parse(line.timestamp);
          const launch = { at, until: at + BIRTH_MS, panes: new Set(command.match(PANE) ?? []) };
          byId.set(c.id, launch);
          launches.push(launch);
          if (launches.length > KEPT) launches.shift();
        } else if (line.type === 'user' && c?.type === 'tool_result' && byId.has(c.tool_use_id)) {
          const launch = byId.get(c.tool_use_id);
          byId.delete(c.tool_use_id);
          launch.until = Date.parse(line.timestamp) + BIRTH_MS;
          for (const pane of textOf(c.content).match(PANE) ?? []) launch.panes.add(pane);
        }
      }
    },
  };
}

// The rows a session started: the pane its command names, else the only session born right after it.
export function childrenOf(launches, candidates, bornAt) {
  const found = new Set();
  for (const launch of launches) {
    const born = candidates.filter((r) => { const at = bornAt(r.sessionId); return at != null && at >= launch.at - CLOCK_SLACK_MS; });
    const named = born.filter((r) => launch.panes.has(r.pane));
    const inWindow = born.filter((r) => bornAt(r.sessionId) <= launch.until);
    for (const r of named.length ? named : inWindow.length === 1 ? inWindow : []) found.add(r);
  }
  return [...found];
}
