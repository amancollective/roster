import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compose, text } from '../src/send.js';

test('an email carries the unsubscribe headers, and non-English subjects are encoded', () => {
  const raw = compose({ from: 'Jo <jo@brightpath.example>', to: 'ann@example.com', replyTo: 'hello@brightpath.example', subject: 'Réservé', text: 'Hi Ann', id: 'm_1', unsubscribe: 'https://roster.example/u/abc', date: new Date('2026-12-16T15:00:00Z') });
  assert.match(raw, /^List-Unsubscribe: <https:\/\/roster\.example\/u\/abc>$/m);
  assert.match(raw, /^List-Unsubscribe-Post: List-Unsubscribe=One-Click$/m);
  assert.match(raw, /^Subject: =\?UTF-8\?B\?/m);
  assert.match(raw, /^Reply-To: hello@brightpath\.example$/m);
});

test('a text goes to Twilio with the account\'s own sign-in, and STOP replies are explained', async () => {
  const calls = [];
  const f = async (url, o) => { calls.push({ url, o }); return new Response(JSON.stringify({ sid: 'SM1' }), { status: 201 }); };
  await text({ sid: 'AC' + 'a'.repeat(32), token: 'tok', from: '+14165550100' }, { to: '+14165550199', body: 'Hi' }, f);
  assert.match(calls[0].url, /\/Accounts\/ACa+\/Messages\.json$/);
  assert.equal(new URLSearchParams(calls[0].o.body).get('From'), '+14165550100');
  const stop = async () => new Response(JSON.stringify({ code: 21610, message: 'unsubscribed' }), { status: 400 });
  await assert.rejects(() => text({ sid: 'AC1', token: 't', from: 'MG' + 'b'.repeat(32) }, { to: '+1', body: 'x' }, stop), /replied STOP/);
});
