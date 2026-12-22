import { test } from 'node:test';
import assert from 'node:assert/strict';
import { framingOf, isLocalPage } from '../server/framing.mjs';

test('framing refused', () => {
  assert.equal(framingOf({ 'x-frame-options': 'DENY' }), false);
  assert.equal(framingOf({ 'x-frame-options': 'SAMEORIGIN' }), false);
  assert.equal(framingOf({ 'content-security-policy': "default-src 'self'; frame-ancestors 'self'" }), false);
  assert.equal(framingOf({ 'content-security-policy': "frame-ancestors 'none'" }), false);
  assert.equal(framingOf({}), true);
  assert.equal(framingOf({ 'content-security-policy': "default-src 'self'" }), true);
  assert.equal(framingOf({ 'content-security-policy': "frame-ancestors 'self' http://localhost:3020" }), true);
  assert.equal(framingOf({ 'content-security-policy': 'frame-ancestors *' }), true);
});

test('a page framing Claudar is matched on the port Claudar listens on', () => {
  const headers = { 'content-security-policy': 'frame-ancestors http://127.0.0.1:4111' };
  assert.equal(framingOf(headers, { port: 4111 }), true);
  assert.equal(framingOf(headers, { port: 3020 }), false);
});

test('only localhost is a local page', () => {
  assert.equal(isLocalPage('http://localhost:6006/'), true);
  assert.equal(isLocalPage('http://127.0.0.1:3020/x'), true);
  assert.equal(isLocalPage('https://example.test/'), false);
  assert.equal(isLocalPage('not a url'), false);
});
