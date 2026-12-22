import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';

// The page carries the secret, so a browser proves once that its user can read the state directory.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const COOKIE = 'claudar_access';
const MAX_AGE_S = 400 * 86_400;

const normalized = (code) => String(code ?? '').replace(/[\s-]/g, '').toUpperCase();
const isSame = (a, b) => {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
};
const newCode = () => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')).join('-');

export function createAccess({ stateDir, secret }) {
  const path = join(stateDir, 'access-code');
  if (!existsSync(path)) writeFileSync(path, `${newCode()}\n`, { mode: 0o600 });
  const code = normalized(readFileSync(path, 'utf8'));
  const token = createHmac('sha256', secret).update(`access:${code}`).digest('hex');
  return {
    isCode: (given) => isSame(normalized(given), code),
    // Lax, not Strict: a link to Claudar from another site must open the page.
    setCookie: () => `${COOKIE}=${token}; Path=/; Max-Age=${MAX_AGE_S}; HttpOnly; SameSite=Lax`,
    hasCookie: (header) => String(header ?? '').split(';').some((part) => {
      const [name, value = ''] = part.trim().split('=');
      return name === COOKIE && isSame(value, token);
    }),
  };
}

export const accessPage = ({ isWrong = false } = {}) => `<!doctype html>
<html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Claudar</title>
<style>:root{color-scheme:dark light}body{font:15px/1.5 system-ui,sans-serif;max-width:26rem;margin:15vh auto;padding:0 1rem}input,button{font:inherit;padding:.5rem .7rem;width:100%;box-sizing:border-box;margin-top:.5rem}input{text-transform:uppercase;letter-spacing:.1em}.wrong{color:#e5484d}</style>
<h1>Claudar</h1>
<p>Entre le code d'accès. Dans un terminal : <code>claudar code</code>.<br><small>Enter the access code. In a terminal: <code>claudar code</code>.</small></p>
${isWrong ? '<p class="wrong">Code refusé. <small>Wrong code.</small></p>' : ''}
<form method="post"><input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" autofocus required aria-label="Code"><button>Ouvrir / Open</button></form>
</html>`;
