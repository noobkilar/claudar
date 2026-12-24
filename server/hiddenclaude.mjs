const PASSED_ENV = ['HOME', 'PATH', 'XDG_RUNTIME_DIR', 'CLAUDE_CONFIG_DIR', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy', 'NODE_EXTRA_CA_CERTS'];

// The environment of a `claude` run out of sight in a private tmux server.
export function hiddenEnv(extraNames = []) {
  const env = { TERM: 'xterm-256color', LANG: 'C.UTF-8' };
  for (const name of [...PASSED_ENV, ...extraNames]) if (process.env[name]) env[name] = process.env[name];
  return env;
}
