import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createForges, signOf } from '../web/forge.js';
import { parseProfile, publicProfile, useProfile } from '../server/profile.mjs';
import { liveRefOf, reviewRefOf } from '../server/forgerefs.mjs';

const f = createForges({ gitlab: { host: 'https://git.example.com:8443/gitlab' } });

test('self-hosted remotes resolve on the default host', () => {
  for (const r of ['git@git.example.com:g/sub/app.git', 'ssh://git@git.example.com:2222/g/sub/app.git', 'https://u@git.example.com:8443/gitlab/g/sub/app'])
    assert.deepEqual(f.parseRemote(r), { forge: 'gitlab', project: 'g/sub/app' }, r);
});

test('public hosts stay known, with a host when not the default', () => {
  assert.deepEqual(f.parseRemote('git@gitlab.com:g/app.git'), { forge: 'gitlab', project: 'g/app', host: 'gitlab.com' });
  assert.deepEqual(f.parseRemote('git@github.com:me/app.git'), { forge: 'github', project: 'me/app' });
  assert.deepEqual(f.parseRemote('https://github.com/me/app/'), { forge: 'github', project: 'me/app' });
});

test('look-alike hosts and non-remotes are unknown', () => {
  for (const r of ['git@notgitlab.com:g/a.git', 'https://gitlab.com.evil.tld/g/a', 'https://evil.tld/gitlab.com/g/a', '/tmp/repo', '', null])
    assert.equal(createForges().parseRemote(r), null, String(r));
});

test('URLs and links round-trip', () => {
  const url = 'https://git.example.com:8443/gitlab/g/app/-/merge_requests/3';
  assert.deepEqual(f.parseUrl(url), { forge: 'gitlab', project: 'g/app', iid: 3 });
  assert.equal(f.webLink({ forge: 'gitlab', project: 'g/app', iid: 3 }), url);
  assert.equal(f.webLink({ forge: 'github', project: 'me/app', iid: 4 }), 'https://github.com/me/app/pull/4');
  assert.equal(f.parseUrl('https://evil.tld/g/app/-/merge_requests/3'), null);
});

test('only a known host is given back', () => {
  assert.equal(f.knownHost('gitlab', 'gitlab.com'), 'gitlab.com');
  assert.equal(f.knownHost('gitlab', 'evil.tld'), null);
  assert.equal(f.knownHost('github', 'gitlab.com'), null);
});

test('URLs are found in a text, each with its place', () => {
  const text = 'voir (https://github.com/me/app/pull/7) puis https://gitlab.com/g/a/-/merge_requests/1/diffs.';
  assert.deepEqual(createForges().findUrls(text), [
    { at: 6, url: 'https://github.com/me/app/pull/7', forge: 'github', project: 'me/app', iid: 7 },
    { at: 45, url: 'https://gitlab.com/g/a/-/merge_requests/1', forge: 'gitlab', project: 'g/a', iid: 1 },
  ]);
});

test('the board serves default hosts only, and each forge has its sign', () => {
  assert.equal(f.isBoardHost({ forge: 'gitlab' }), true);
  assert.equal(f.isBoardHost({ forge: 'gitlab', host: 'gitlab.com' }), false);
  assert.equal(signOf('github'), '#');
  assert.equal(signOf('gitlab'), '!');
});

test('the profile publishes the github hosts', () => {
  assert.deepEqual(publicProfile(parseProfile('{"github":{"host":"ghe.example.com"}}')).github, { host: 'ghe.example.com' });
});

test('a host the profile does not declare gives no reference to read', () => {
  const forges = createForges({ gitlab: { host: 'git.example.com' } });
  assert.equal(reviewRefOf(forges, { forge: 'gitlab', project: 'g/a', iid: 1, host: 'evil.tld' }), null);
  assert.equal(reviewRefOf(forges, { forge: 'gitlab', project: 'g/a', iid: 1, host: 'git.example.com@evil.tld' }), null);
  assert.deepEqual(reviewRefOf(forges, { forge: 'gitlab', project: 'g/a', iid: 1, host: 'gitlab.com' }), { forge: 'gitlab', project: 'g/a', iid: 1, host: 'gitlab.com' });
  assert.deepEqual(reviewRefOf(forges, { forge: 'gitlab', project: 'g/a', iid: 1, host: null }), { forge: 'gitlab', project: 'g/a', iid: 1 });
  assert.equal(liveRefOf(forges, 'mr:@evil.tld|g/a!1'), null);
  assert.deepEqual(liveRefOf(forges, 'mr:github:me/a!2'), { forge: 'github', project: 'me/a', iid: 2 });
  assert.deepEqual(liveRefOf(forges, 'mr:@gitlab.com|g/a!1'), { forge: 'gitlab', project: 'g/a', iid: 1, host: 'gitlab.com' });
  assert.equal(liveRefOf(forges, 'mr:t1'), null);
});
