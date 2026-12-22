import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demo, ready, NOW } from './helpers.js';
import { parseCsv, cleanPhone } from '../src/contacts.js';
import { dashboard } from '../src/core.js';

test('a new lead books from the page, gets the welcome email now and a text the day before', async () => {
  const { r, clock, outbox } = await demo();
  await ready(r);
  await r.tick();
  outbox.length = 0;
  const v = await r.viewPage('book');
  assert.ok(v.times.length > 20, 'free times are offered');
  assert.equal(v.times.some((t) => Number(t.value) === r.data.bookings.find((b) => b.status === 'booked').start), false, 'booked times are not offered');
  const pick = v.times.find((t) => Number(t.value) > NOW + 3 * 86400e3);
  const res = await r.submit('book', { name: 'Nina Cole', email: 'Nina@Example.com', phone: '(416) 555-0199', texts: 'yes', time: pick.value, utm_source: 'facebook', utm_campaign: 'winter' });
  assert.ok(res.booking);
  const c = r.data.contacts.find((x) => x.email === 'nina@example.com');
  assert.equal(c.phone, '+14165550199');
  assert.equal(c.source, 'facebook');
  assert.equal(r.store.stage(c.stage).kind, 'booked');
  assert.ok(c.smsOk && c.smsConsentAt);
  await r.tick();
  const mine = () => outbox.filter((m) => m.to === 'nina@example.com' || m.to === '+14165550199');
  assert.deepEqual(mine().map((m) => m.subject ?? 'text'), ['Your call is booked']);
  assert.match(mine()[0].text, /Hi Nina,/);
  assert.match(mine()[0].text, /To stop these emails: https:\/\/roster\.example\/u\//);
  assert.equal(mine()[0].server.pass, 'secret', 'the sealed password is opened to send');
  await r.tick();
  assert.equal(mine().length, 1, 'never sent twice');
  clock.t = Number(pick.value) - 23.9 * 3600e3;
  await r.tick();
  assert.equal(mine().length, 2);
  assert.match(mine()[1].body, /tomorrow, .*Reply STOP/);
  assert.equal((await r.submit('book', { name: 'X', email: 'x@example.com', time: pick.value })).taken, true, 'a taken time can\'t be booked twice');
});

test('no email without permission, after unsubscribing, or to a paused contact; no texts without consent', async () => {
  const { r, outbox } = await demo();
  await ready(r);
  const a = r.addContact({ name: 'Imported Ian', email: 'ian@example.com', phone: '4165550111' });
  const b = r.addContact({ name: 'Una Sub', email: 'una@example.com', emailOk: true });
  const p = r.addContact({ name: 'Paul Paused', email: 'paul@example.com', emailOk: true });
  r.updateContact(p.id, { paused: true });
  r.unsubscribe(b.token);
  r.now = () => NOW + 25 * 3600e3; // the enquiry email goes 24 hours after they arrive
  await r.tick();
  assert.equal(outbox.filter((m) => /ian@|una@|paul@/.test(m.to)).length, 0);
  assert.equal(r.data.contacts.find((x) => x.id === a.id).smsOk, false, 'a typed-in number isn\'t consent to text');
  r.updateContact(p.id, { paused: false });
  await r.tick();
  assert.equal(outbox.filter((m) => m.to === 'paul@example.com').length, 1, 'un-pausing in time still sends it');
  await assert.rejects(() => r.sendOne(b.id, { subject: 'Hi', body: 'Hi' }), /stopped your emails/);
});

test('a text to someone who replied STOP marks them, and failures are logged, not retried', async () => {
  const { r, outbox } = await demo({ stopText: '+14375550119', failEmail: true });
  await ready(r);
  const x = await r.tick();
  const tom = r.data.contacts.find((c) => c.name === 'Tom Alvarez');
  assert.equal(tom.stopTexts, true);
  assert.ok(x.failed >= 2);
  assert.ok(r.data.messages.some((m) => m.status === 'failed' && /535/.test(m.error)));
  const y = await r.tick();
  assert.equal(y.failed, 0);
  assert.ok(outbox.every((m) => m.kind === 'text' && m.to !== '+14375550119'));
});

test('follow-ups wait while email isn\'t set up, and stale ones are skipped', async () => {
  const { r, outbox } = await demo();
  const x = await r.tick();
  assert.ok(x.waiting > 0);
  assert.equal(outbox.length, 0);
  assert.match(r.state().logs[0].text, /waiting until you set up email/);
  r.now = () => NOW + 5 * 86400e3;
  await ready(r);
  await r.tick();
  assert.equal(outbox.filter((m) => m.to === 'lena.park@example.com').length, 0, 'a follow-up four days late isn\'t sent');
});

test('stages, pages, steps and CSV import are checked', async () => {
  const { r } = await demo();
  assert.throws(() => r.saveStages([{ name: 'Only', kind: 'open' }]), /between 2 and 12/);
  assert.throws(() => r.saveStages([{ name: 'New', kind: 'open' }, { name: 'Won', kind: 'won' }]), /booked stage/);
  assert.throws(() => r.saveStep(null, { trigger: 'call', hours: -2, channel: 'text', body: 'See you soon' }), /how to stop/);
  assert.throws(() => r.savePage(null, { slug: 'book' }), /already uses/);
  r.saveStages([{ id: 'new', name: 'New lead', kind: 'open' }, { id: 'call', name: 'Call', kind: 'booked' }, { id: 'won', name: 'Client', kind: 'won' }]);
  assert.ok(r.data.contacts.every((c) => ['new', 'call', 'won'].includes(c.stage)), 'contacts in removed stages move to the first open stage');
  assert.equal(r.data.steps.find((s) => s.trigger === 'enter:offer').on, false);
  const csv = 'First Name,Last Name,Email,Phone,Notes\n"Ann","Lee",ann@example.com,416-555-0122,"Met at the expo, ""keen"""\nBob,,not-an-email,,\n';
  const out = r.importCsv(csv, { source: 'Expo', consent: false });
  assert.equal(out.added, 1);
  assert.match(out.skipped[0], /Row 3: That email address/);
  const ann = r.data.contacts.find((c) => c.email === 'ann@example.com');
  assert.equal(ann.name, 'Ann Lee');
  assert.equal(ann.emailOk, false);
  assert.match(ann.notes[0].text, /"keen"/);
  assert.deepEqual(parseCsv('a;b\n1;2'), [{ a: '1', b: '2' }]);
  assert.equal(cleanPhone('+44 20 7946 0958'), '+442079460958');
  assert.equal(cleanPhone('12'), null);
});

test('reports by source and month, the bookings calendar, and the demo routes', async () => {
  const { r } = await demo();
  const rep = r.report();
  assert.deepEqual(rep.sources[0], { source: 'Instagram', leads: 5, booked: 3, won: 2, lost: 0 });
  assert.equal(rep.pages[0].rate, 3.2);
  const ics = r.calendar(r.data.feedKey);
  assert.match(ics, /BEGIN:VEVENT[\s\S]*SUMMARY:Call with Hannah Weiss/);
  assert.throws(() => r.calendar('nope'), /Not found/);
  const t = await dashboard(r, 'POST', '/api/tick', {}, { demo: true });
  assert.match(t.data.message, /would have gone/);
  assert.ok(r.data.messages.every((m) => m.status === 'demo'));
  const s = await dashboard(r, 'POST', '/api/settings', { colour: 'blue' });
  assert.equal(s.status, 400);
  assert.equal(JSON.stringify(r.state()).includes('"token"'), false, 'unsubscribe tokens stay out of the dashboard');
});
