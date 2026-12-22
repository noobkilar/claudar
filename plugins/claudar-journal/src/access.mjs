// Who may read the journal served without Claudar: a caller with the secret, or a browser that gave
// the access code once. Claudar's server/access.mjs, again: an installed plugin is copied alone.
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
// Not Claudar's cookie name: a browser shares cookies between the ports of one host.
const COOKIE = 'claudar_journal_access';
const MAX_AGE_S = 400 * 86_400;

export const isSame = (a, b) => {
  const [left, right] = [Buffer.from(String(a ?? '')), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
};
const normalized = (code) => String(code ?? '').replace(/[\s-]/g, '').toUpperCase();
const newCode = () => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')).join('-');

function privateValue(path, make) {
  try {
    writeFileSync(path, `${make()}\n`, { mode: 0o600, flag: 'wx' });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
  }
  const value = readFileSync(path, 'utf8').trim();
  if (!value) throw new Error(`${path} is empty: delete it`);
  return value;
}

export function createAccess(dir) {
  const secret = privateValue(join(dir, 'secret'), () => randomBytes(32).toString('hex'));
  const code = privateValue(join(dir, 'access-code'), newCode);
  const sign = (text) => createHmac('sha256', secret).update(text).digest('hex');
  const token = sign(`access:${normalized(code)}`);
  return {
    secret,
    code,
    isCode: (given) => isSame(normalized(given), normalized(code)),
    setCookie: () => `${COOKIE}=${token}; Path=/; Max-Age=${MAX_AGE_S}; HttpOnly; SameSite=Lax`,
    hasCookie: (header) => String(header ?? '').split(';').some((part) => {
      const [name, value = ''] = part.trim().split('=');
      return name === COOKIE && isSame(value, token);
    }),
    // Tells this journal from another account's on the same port, without sending it the secret.
    proofOf: (nonce) => sign(`ping:${nonce}`),
  };
}

export const accessPage = ({ isWrong = false } = {}) => `<!doctype html>
<html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Claudar journal</title>
<style>:root{color-scheme:dark light}body{font:15px/1.5 system-ui,sans-serif;max-width:26rem;margin:15vh auto;padding:0 1rem}input,button{font:inherit;padding:.5rem .7rem;width:100%;box-sizing:border-box;margin-top:.5rem}input{text-transform:uppercase;letter-spacing:.1em}.wrong{color:#e5484d}</style>
<h1>Claudar journal</h1>
<p>Entre le code d'accès. Dans un terminal : <code>claudar-journal.mjs code</code>.<br><small>Enter the access code. In a terminal: <code>claudar-journal.mjs code</code>.</small></p>
${isWrong ? '<p class="wrong">Code refusé. <small>Wrong code.</small></p>' : ''}
<form method="post"><input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" autofocus required aria-label="Code"><button>Ouvrir / Open</button></form>
</html>`;
