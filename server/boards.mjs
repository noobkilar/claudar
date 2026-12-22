// The boards the developer watches often, listed in the header: claude.ai artifacts and local boards. An
// artifact's title needs their claude.ai login, so the Chrome extension reports it from the open tab.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { framingOf, isLocalPage } from './framing.mjs';

const READ_TIMEOUT_MS = 5_000;
const GENERIC_TITLES = new Set(['claude artifact', 'claude', 'artifact']);
const ARTIFACT = /^https:\/\/claude\.ai\/(?:code\/)?artifact\/([A-Za-z0-9_-]+)/;

const keyOf = (url) => { const m = ARTIFACT.exec(url); return m ? `claude:${m[1]}` : url.replace(/\/$/, ''); };
const decode = (text) => text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
// claude.ai suffixes its tab titles with the product name.
const cleanTitle = (title) => String(title ?? '').replace(/\s*[-|·]\s*Claude\s*$/i, '').trim();

export function createBoards({ stateDir, fetchImpl = fetch }) {
  const file = join(stateDir, 'boards.json');
  const read = () => { try { return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []; } catch { return []; } };
  const write = (boards) => writeFileSync(file, `${JSON.stringify(boards, null, 2)}\n`);
  const list = () => read();

  async function readPage(url) {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
      const html = String(await res.text()).slice(0, 200_000);
      const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim();
      return { title: title || null, isFramable: isLocalPage(url) && framingOf(res.headers) };
    } catch {
      return { title: null, isFramable: isLocalPage(url) };
    }
  }

  async function add(rawUrl) {
    let url;
    try { url = new URL(String(rawUrl ?? '').trim()); } catch { throw Object.assign(new Error('a board is an http(s) URL'), { status: 400, code: 'bad_url' }); }
    if (!/^https?:$/.test(url.protocol)) throw Object.assign(new Error('a board is an http(s) URL'), { status: 400, code: 'bad_url' });
    const href = url.href;
    const known = read().find((b) => keyOf(b.url) === keyOf(href));
    if (known) return known;
    const artifact = ARTIFACT.exec(href);
    const board = artifact
      ? { id: randomUUID(), url: href, title: `Artefact ${artifact[1].slice(0, 8)}`, isTitleManual: false, isFramable: false, kind: 'claude' }
      : await (async () => { const page = await readPage(href); return { id: randomUUID(), url: href, title: page.title ?? href.replace(/^https?:\/\//, '').replace(/\/$/, ''), isTitleManual: false, isFramable: page.isFramable, kind: 'web' }; })();
    write([...read(), board]);
    return board;
  }

  function rename(id, title) {
    const text = String(title ?? '').trim().slice(0, 120);
    const boards = read();
    const board = boards.find((b) => b.id === id);
    if (!board) return null;
    if (text) Object.assign(board, { title: text, isTitleManual: true });
    else board.isTitleManual = false;
    write(boards);
    return board;
  }

  function remove(id) { write(read().filter((b) => b.id !== id)); }

  function move(id, toIndex) {
    const boards = read();
    const from = boards.findIndex((b) => b.id === id);
    if (from < 0) return;
    const [board] = boards.splice(from, 1);
    boards.splice(Math.max(0, Math.min(boards.length, Number(toIndex) || 0)), 0, board);
    write(boards);
  }

  // From the extension: the title of an open tab whose URL is a listed board.
  function reportTitle(url, title) {
    const text = cleanTitle(title).slice(0, 120);
    if (!text || GENERIC_TITLES.has(text.toLowerCase())) return false;
    const boards = read();
    const board = boards.find((b) => keyOf(b.url) === keyOf(String(url ?? '')));
    if (!board || board.isTitleManual || board.title === text) return false;
    board.title = text;
    write(boards);
    return true;
  }

  return { list, add, rename, remove, move, reportTitle };
}
