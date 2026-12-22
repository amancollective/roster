import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server.mjs';
import { NOW } from './helpers.js';

async function start(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roster-'));
  const outbox = [];
  const sender = { email: async (s, m) => { outbox.push(m); }, text: async (c, m) => { outbox.push(m); } };
  const server = await createServer({ env: { ROSTER_PASSWORD: 'correct horse', ROSTER_PUBLIC_URL: 'https://roster.example', ...env }, dataDir: dir, log: () => {}, now: () => NOW, sender, fetch: async () => new Response('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const call = async (method, p, body, headers = {}) => {
    const form = typeof body === 'string';
    const res = await fetch(base + p, { method, redirect: 'manual', headers: { 'X-Roster': '1', ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' } : {}), ...headers }, body: body ? (form ? body : JSON.stringify(body)) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let data = text; try { data = JSON.parse(text); } catch { /* html */ }
    return { status: res.status, data, headers: res.headers };
  };
  return { server, call, outbox, dir, stop: async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('sign-in, setup, a booking from the public page, unsubscribing and the calendar feed', async () => {
  const s = await start();
  assert.equal((await s.call('GET', '/api/state')).status, 401);
  assert.equal((await s.call('POST', '/api/login', { password: 'correct horse' })).status, 200);
  assert.equal((await s.call('POST', '/api/setup', { niche: 'agency', business: 'Northpeak' }, { 'X-Roster': '' })).status, 403);
  const set = await s.call('POST', '/api/setup', { niche: 'agency', business: 'Northpeak' });
  assert.equal(set.data.stages[0].name, 'Lead');
  await s.call('POST', '/api/settings', { hours: { tz: 'America/Toronto', length: 30 }, mail: { host: 'smtp.example.com', port: 587, user: 'n', pass: 'mailpass', from: 'Northpeak <hi@northpeak.example>' } });
  const page = await s.call('GET', '/p/book?utm_source=linkedin&utm_campaign=q1');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /form-action 'self'/);
  assert.match(page.data, /name="utm_source" value="linkedin"/);
  const time = page.data.match(/name="time" value="(\d+)"/)[1];
  const bad = await s.call('POST', '/p/book', `name=Ada&email=nope&time=${time}`);
  assert.equal(bad.status, 400);
  assert.match(bad.data, /Please give an email/);
  const bot = await s.call('POST', '/p/book', 'name=Bot&email=bot@example.com&website=http://spam.example');
  assert.match(bot.data, /got it/);
  const ok = await s.call('POST', '/p/book', `name=Ada%20Byron&email=ada@example.com&time=${time}&utm_source=linkedin`);
  assert.match(ok.data, /booked/);
  const st = (await s.call('GET', '/api/state')).data;
  assert.equal(st.contacts.length, 1, 'the bot was turned away');
  assert.equal(st.contacts[0].source, 'linkedin');
  assert.equal(st.bookings.length, 1);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(s.outbox[0].subject, 'Your strategy call is booked');
  const token = s.outbox[0].unsubscribe.split('/u/')[1];
  assert.match((await s.call('GET', `/u/${token}`)).data, /Stop emails from Northpeak/);
  assert.match((await s.call('POST', `/u/${token}`, 'List-Unsubscribe=One-Click')).data, /won't get more/);
  assert.equal((await s.call('GET', '/api/state')).data.contacts[0].unsub, true);
  const feed = await s.call('GET', new URL(st.feedUrl).pathname);
  assert.match(feed.data, /SUMMARY:Call with Ada Byron/);
  assert.equal((await s.call('GET', '/calendar/wrongwrongwrong.ics')).status, 404);
  s.server.store.flush();
  const saved = fs.readFileSync(path.join(s.dir, 'roster.json'), 'utf8');
  assert.equal(saved.includes('mailpass'), false, 'the mail password is sealed');
  assert.equal((await s.call('GET', '/p/brand.css')).data.includes('--brand:#2B4BDB'), true);
  assert.equal((await s.call('GET', '/p/nope')).status, 404);
  assert.equal((await s.call('GET', '/app/../server.mjs')).status, 404);
  await s.stop();
});
