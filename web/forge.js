// What GitHub and GitLab differ by, shared by the server and the page: hosts, remotes, links, words.

const FORGE_PUBLIC_HOSTS = { gitlab: 'gitlab.com', github: 'github.com' };

export const signOf = (forge) => (forge === 'github' ? '#' : '!');

export const FORGE_WORDS = {
  github: { name: 'GitHub', title: 'Pull requests', noneForBranch: 'Pas de PR pour cette branche', unreadable: 'état de la PR illisible' },
  gitlab: { name: 'GitLab', title: 'Merge requests', noneForBranch: 'Pas de MR pour cette branche', unreadable: 'état de la MR illisible' },
};

// `https://git.example.com:8443/gitlab/` and `git.example.com:8443/gitlab` are the same host.
const forgeHostOf = (value) => {
  const [authority, ...path] = String(value ?? '').trim().replace(/^[a-z][\w+.-]*:\/\//i, '').replace(/^[^/@]*@/, '').replace(/\/+$/, '').split('/');
  return [authority.toLowerCase(), ...path].join('/');
};

function forgeAddressOf(remote) {
  const text = String(remote ?? '').trim();
  const url = /^(https?|ssh|git):\/\/(?:[^/@]*@)?([^/:]+)(?::\d+)?\/(.+)$/i.exec(text);
  if (url) return { isWeb: url[1].toLowerCase().startsWith('http'), hostname: url[2].toLowerCase(), path: url[3] };
  const scp = /^(?:[\w.-]+@)?([\w.-]{2,}):(?!\/)(.+)$/.exec(text);
  return scp ? { isWeb: false, hostname: scp[1].toLowerCase(), path: scp[2] } : null;
}

export function createForges({ gitlab, github } = {}) {
  const declared = { gitlab: gitlab?.host, github: github?.host };
  const hosts = Object.fromEntries(Object.entries(FORGE_PUBLIC_HOSTS).map(([forge, publicHost]) => {
    const own = [declared[forge]].flat().filter(Boolean).map(forgeHostOf);
    return [forge, [...new Set([...own, publicHost])]];
  }));
  const defaultHost = (forge) => hosts[forge][0];
  const entries = Object.entries(hosts).flatMap(([forge, list]) => list.map((host) => {
    const [authority, ...prefix] = host.split('/');
    return { forge, host, hostname: authority.replace(/:\d+$/, ''), prefix: prefix.map((p) => `${p}/`).join('') };
  })).sort((a, b) => b.prefix.length - a.prefix.length);

  // An SSH remote carries no web path prefix; an HTTP one must.
  const locate = (address) => {
    for (const e of address ? entries : []) {
      if (e.hostname !== address.hostname) continue;
      if (address.path.startsWith(e.prefix)) return { ...e, rest: address.path.slice(e.prefix.length) };
      if (!address.isWeb) return { ...e, rest: address.path };
    }
    return null;
  };
  const refOf = (e, rest) => ({ forge: e.forge, ...rest, ...(e.host === defaultHost(e.forge) ? {} : { host: e.host }) });

  function parseRemote(remote) {
    const at = locate(forgeAddressOf(remote));
    const project = at?.rest.replace(/\/+$/, '').replace(/\.git$/, '');
    const shape = at?.forge === 'github' ? /^[\w.-]+\/[\w.-]+$/ : /^[\w.-]+(\/[\w.-]+)*$/;
    return project && shape.test(project) ? refOf(at, { project }) : null;
  }

  function parseUrl(url) {
    const text = String(url ?? '').trim();
    const at = /^https?:\/\//i.test(text) ? locate(forgeAddressOf(text)) : null;
    if (!at) return null;
    const shape = at.forge === 'github' ? /^([\w.-]+\/[\w.-]+)\/pull\/(\d+)/ : /^([\w./-]+?)\/-\/merge_requests\/(\d+)/;
    const m = shape.exec(at.rest);
    return m ? refOf(at, { project: m[1], iid: Number(m[2]) }) : null;
  }

  function findUrls(text) {
    const found = [];
    for (const m of String(text ?? '').matchAll(/https?:\/\/[^\s)\]<>"'`]+/g)) {
      const url = /^.*?\/(?:-\/merge_requests|pull)\/\d+/.exec(m[0])?.[0];
      const ref = url && parseUrl(url);
      if (ref) found.push({ at: m.index, url, ...ref });
    }
    return found;
  }

  const knownHost = (forge, host) => {
    const wanted = forgeHostOf(host);
    return hosts[forge]?.includes(wanted) ? wanted : null;
  };

  const webLink = ({ forge, host, project, iid }) => (forge === 'github'
    ? `https://${host ?? defaultHost('github')}/${project}/pull/${iid}`
    : `https://${host ?? defaultHost('gitlab')}/${project}/-/merge_requests/${iid}`);

  return { defaultHost, knownHost, parseRemote, parseUrl, findUrls, webLink, isBoardHost: (ref) => ref.host == null };
}

const FORGE_VERBS = 'create|merge|close|reopen|ready|approve|revoke|note|comment|review|update|edit|delete';
const FORGE_SUBCOMMANDS = [
  { noun: 'pr', re: new RegExp(`^(?:pr|mr)\\s+(${FORGE_VERBS})\\b`) },
  { noun: 'issue', re: new RegExp(`^issue\\s+(${FORGE_VERBS})\\b`) },
  { noun: 'release', re: /^release\s+(create|edit|update|delete)\b/ },
  { noun: 'run', re: /^(?:workflow\s+(run)|run\s+(rerun|cancel)|ci\s+(run|retry|cancel))\b/ },
];

// `gh api` writes by its method, or by a field with no method said; a graphql call only by a mutation.
function isForgeApiWrite(args, raw) {
  if (/^api\s+graphql\b/.test(args)) return /\bmutation\b/.test(raw);
  const method = /(?:^|\s)(?:-X|--method)[\s=]*(\w+)/.exec(args)?.[1]?.toUpperCase();
  return method ? /^(POST|PATCH|PUT|DELETE)$/.test(method) : /(?:^|\s)(?:-f|-F|--field|--raw-field|--input)(?=[\s=]|$)/.test(args);
}

// The first gh or glab write a command runs. `executed` is the command without its quoted text.
export function forgeCommandOf(executed, raw) {
  for (const clause of String(executed ?? '').split(/[;&|\n()]+/)) {
    const m = /(?:^|[\s`$])(gh|glab)\s+(?:(?:-R|--repo)[\s=]+\S+\s+)?(.*)$/.exec(clause);
    if (!m) continue;
    const forge = m[1] === 'gh' ? 'github' : 'gitlab';
    const args = m[2];
    if (/^api\b/.test(args)) {
      if (isForgeApiWrite(args, String(raw ?? ''))) return { forge, noun: 'api', verb: 'api' };
      continue;
    }
    for (const { noun, re } of FORGE_SUBCOMMANDS) {
      const found = re.exec(args);
      if (found) return { forge, noun, verb: found.slice(1).find(Boolean) };
    }
  }
  return null;
}
