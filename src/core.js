// Roster: the pipeline, contacts, landing pages that take bookings, follow-up emails and
// texts, reports by source, and the dashboard's routes (shared by the server and the
// in-browser demo).
import { newId, newSecret, sealer } from './crypto.js';
import { InputError } from './store.js';
import { NICHES, setup } from './templates.js';
import { checkHours, freeSlots, label, parseBusy, feed } from './slots.js';
import { cleanEmail, cleanPhone, firstName, parseCsv, fromRow } from './contacts.js';
import { request } from './http.js';

const KINDS = ['open', 'booked', 'won', 'lost'];
const STALE_HOURS = 48; // a follow-up more than this late is skipped, not sent
const clean = (s, max = 120) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanBlock = (s, max = 4000) => String(s ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const slugOf = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const month = (iso) => String(iso).slice(0, 7);

export class Roster {
  constructor({ store, now = () => Date.now(), log = () => {}, publicUrl = '', send = null, fetch: f = globalThis.fetch }) {
    Object.assign(this, { store, now, logger: log, publicUrl: publicUrl.replace(/\/$/, ''), sender: send, fetch: f });
    this.busyCache = null;
  }
  static async create(opts) { const r = new Roster(opts); r.box = await sealer(opts.secret); if (!r.store.data.feedKey) { r.store.data.feedKey = newSecret(18); r.store.save(); } return r; }
  get settings() { return this.store.settings; }
  get data() { return this.store.data; }
  log(level, text) { this.store.log(level, text); this.logger(level, text); }
  async secret(sealed) { return sealed ? (await this.box.open(sealed)).v : null; }
  iso(ms = this.now()) { return new Date(ms).toISOString(); }

  /* ------------------------------------------------------------ setup and settings */
  useNiche(niche) {
    if (!NICHES[niche]) throw new InputError('Pick one of the ready-made setups.');
    if (this.data.contacts.length) throw new InputError('A setup can only be picked before you have contacts. Change the stages and follow-ups instead.');
    Object.assign(this.data, setup(niche, newId));
    this.store.save();
  }
  async saveSettings(b) {
    const s = this.settings;
    if ('business' in b) s.business = clean(b.business, 80) || 'Your business';
    if ('colour' in b) { if (!/^#[0-9a-fA-F]{6}$/.test(b.colour)) throw new InputError('Write the colour as a hex code, like #2B4BDB.'); s.colour = b.colour.toUpperCase(); }
    if ('replyTo' in b) { const e = cleanEmail(b.replyTo); if (e === null) throw new InputError('That reply-to address doesn\'t look right.'); s.replyTo = e; }
    if ('signature' in b) s.signature = cleanBlock(b.signature, 500);
    if (b.hours) { try { s.hours = checkHours({ ...s.hours, ...b.hours }); } catch (e) { throw new InputError(e.message); } }
    if ('busyUrl' in b) {
      const u = clean(b.busyUrl, 600);
      if (u && !/^https:\/\/[^\s/]+\.[^\s/]+\//.test(u)) throw new InputError('Paste the secret https address of your calendar (an .ics link), or leave it empty.');
      s.busyUrl = u ? await this.box.seal({ v: u }) : null;
      this.busyCache = null;
    }
    if (b.mail) {
      const m = b.mail;
      const from = clean(m.from ?? s.mail.from, 200);
      if (from && !/^[^<>]*<?[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}>?$/i.test(from)) throw new InputError('Write the from address like "Sam at Brightpath <sam@brightpath.example>".');
      const port = Number(m.port ?? s.mail.port);
      if (![25, 465, 587, 2525].includes(port)) throw new InputError('Use port 465 or 587 (or 25 or 2525 if your provider says so).');
      s.mail = { ...s.mail, host: clean(m.host ?? s.mail.host, 200), port, user: clean(m.user ?? s.mail.user, 200), from };
      if (m.pass) s.mail.pass = await this.box.seal({ v: String(m.pass) });
    }
    if (b.twilio) {
      const t = b.twilio;
      const sid = clean(t.sid ?? s.twilio.sid, 64);
      if (sid && !/^AC[0-9a-f]{32}$/i.test(sid)) throw new InputError('Your Twilio account SID starts with AC and has 34 characters.');
      const from = clean(t.from ?? s.twilio.from, 40);
      if (from && !/^(\+\d{8,15}|MG[0-9a-f]{32})$/i.test(from)) throw new InputError('Write the from number like +14165550100, or paste a messaging service SID (it starts with MG).');
      s.twilio = { ...s.twilio, sid, from };
      if (t.token) s.twilio.token = await this.box.seal({ v: String(t.token).trim() });
    }
    this.store.save();
  }
  forget(what) {
    if (what === 'mail') this.settings.mail = { host: '', port: 587, user: '', pass: null, from: '' };
    else if (what === 'twilio') this.settings.twilio = { sid: '', token: null, from: '' };
    else throw new InputError('Not found.', 404);
    this.store.save();
  }
  mailReady() { const m = this.settings.mail; return Boolean(m.host && m.from && m.user && m.pass); }
  textReady() { const t = this.settings.twilio; return Boolean(t.sid && t.token && t.from); }

  /* ------------------------------------------------------------ stages, pages, follow-ups */
  saveStages(list) {
    if (!Array.isArray(list) || list.length < 2 || list.length > 12) throw new InputError('Keep between 2 and 12 stages.');
    const seen = new Set();
    const out = list.map((x) => {
      const name = clean(x.name, 40);
      if (!name) throw new InputError('Every stage needs a name.');
      const id = slugOf(x.id || name) || newId('sg_').toLowerCase();
      if (seen.has(id)) throw new InputError(`Two stages are both called "${name}".`);
      seen.add(id);
      if (!KINDS.includes(x.kind)) throw new InputError('Each stage is open, booked, won or lost.');
      return { id, name, kind: x.kind };
    });
    if (!out.some((s) => s.kind === 'open')) throw new InputError('Keep at least one open stage, for new leads.');
    if (!out.some((s) => s.kind === 'booked')) throw new InputError('Keep a booked stage, for people who book a call.');
    const first = out.find((s) => s.kind === 'open').id;
    for (const c of this.data.contacts) if (!seen.has(c.stage)) { c.stage = first; c.enteredAt = this.iso(); }
    for (const st of this.data.steps) if (st.trigger.startsWith('enter:') && !seen.has(st.trigger.slice(6))) st.on = false;
    this.data.stages = out;
    this.store.save();
  }
  firstOf(kind) { return this.data.stages.find((s) => s.kind === kind) ?? null; }
  savePage(id, b) {
    const p = id ? this.store.page(id) : { id: newId('pg_'), views: 0, leads: 0, on: true, booking: true };
    const slug = slugOf(b.slug ?? p.slug);
    if (!slug) throw new InputError('Give the page a short address, like "book".');
    if (this.data.pages.some((x) => x.slug === slug && x.id !== p.id)) throw new InputError(`Another page already uses /p/${slug}.`);
    p.slug = slug;
    p.headline = clean(b.headline ?? p.headline, 100) || 'Book a call';
    p.subhead = cleanBlock(b.subhead ?? p.subhead ?? '', 400);
    p.cta = clean(b.cta ?? p.cta, 40) || 'Send';
    if ('booking' in b) p.booking = Boolean(b.booking);
    if ('on' in b) p.on = Boolean(b.on);
    if (!id) this.data.pages.push(p);
    this.store.save();
    return p;
  }
  removePage(id) { const p = this.store.page(id); this.data.pages = this.data.pages.filter((x) => x !== p); this.store.save(); }
  saveStep(id, b) {
    const s = id ? this.store.step(id) : { id: newId('st_'), on: true };
    const trigger = String(b.trigger ?? s.trigger ?? '');
    if (trigger !== 'call' && !(trigger.startsWith('enter:') && this.store.stage(trigger.slice(6)))) throw new InputError('Choose when this follow-up goes: when someone enters a stage, or around their booked call.');
    const hours = Number(b.hours ?? s.hours ?? 0);
    if (!Number.isFinite(hours) || Math.abs(hours) > 24 * 60) throw new InputError('Choose a number of hours up to 1440 (60 days).');
    if (trigger.startsWith('enter:') && hours < 0) throw new InputError('A follow-up can\'t go before someone enters a stage. Use 0 or more hours.');
    const channel = b.channel ?? s.channel;
    if (!['email', 'text'].includes(channel)) throw new InputError('A follow-up is an email or a text.');
    const body = cleanBlock(b.body ?? s.body, channel === 'text' ? 480 : 4000);
    if (!body) throw new InputError('Write the message.');
    const subject = channel === 'email' ? clean(b.subject ?? s.subject, 120) : '';
    if (channel === 'email' && !subject) throw new InputError('An email needs a subject.');
    if (channel === 'text' && !/\bSTOP\b/.test(body)) throw new InputError('End a text with how to stop them, such as "Reply STOP to stop texts."');
    Object.assign(s, { trigger, hours, channel, subject, body });
    if ('on' in b) s.on = Boolean(b.on);
    if (!id) this.data.steps.push(s);
    this.store.save();
    return s;
  }
  removeStep(id) { const s = this.store.step(id); this.data.steps = this.data.steps.filter((x) => x !== s); this.store.save(); }

  /* ------------------------------------------------------------ contacts */
  checkDetails(b, c = {}) {
    const name = clean(b.name ?? c.name, 100);
    const email = cleanEmail(b.email ?? c.email);
    if (email === null) throw new InputError('That email address doesn\'t look right.');
    const phone = cleanPhone(b.phone ?? c.phone);
    if (phone === null) throw new InputError('That phone number doesn\'t look right. Include the country code if it isn\'t North American.');
    if (!name && !email && !phone) throw new InputError('Give at least a name, an email or a phone number.');
    return { name: name || email || phone, email, phone, company: clean(b.company ?? c.company, 100) };
  }
  findByEmail(email) { return email ? this.data.contacts.find((c) => c.email === email) ?? null : null; }
  addContact(b, { at = this.iso() } = {}) {
    const d = this.checkDetails(b);
    if (this.findByEmail(d.email)) throw new InputError(`${d.email} is already a contact.`);
    const stage = b.stage && this.store.stage(b.stage) ? b.stage : this.firstOf('open').id;
    const c = {
      id: newId('ct_'), ...d, source: clean(b.source, 60) || 'added by hand', campaign: clean(b.campaign, 80), page: b.page ?? null,
      stage, enteredAt: at, createdAt: at, notes: [], emailOk: Boolean(b.emailOk), smsOk: Boolean(b.smsOk && d.phone), smsConsentAt: b.smsOk && d.phone ? at : null,
      unsub: false, stopTexts: false, paused: false, callAt: null, booking: null, sent: {}, token: newSecret(18),
    };
    if (b.note) c.notes.push({ at, text: cleanBlock(b.note, 2000) });
    this.data.contacts.unshift(c);
    this.store.save();
    return c;
  }
  updateContact(id, b) {
    const c = this.store.contact(id);
    Object.assign(c, this.checkDetails(b, c));
    if ('emailOk' in b) c.emailOk = Boolean(b.emailOk);
    if ('smsOk' in b) { const on = Boolean(b.smsOk && c.phone); if (on && !c.smsOk) c.smsConsentAt = this.iso(); c.smsOk = on; }
    if ('paused' in b) c.paused = Boolean(b.paused);
    if ('source' in b) c.source = clean(b.source, 60) || c.source;
    if (b.note) c.notes.unshift({ at: this.iso(), text: cleanBlock(b.note, 2000) });
    this.store.save();
    return c;
  }
  move(id, stageId) {
    const c = this.store.contact(id);
    const st = this.store.stage(stageId);
    if (!st) throw new InputError('That stage isn\'t here any more.');
    if (c.stage === stageId) return c;
    c.stage = stageId;
    c.enteredAt = this.iso();
    this.store.save();
    return c;
  }
  removeContact(id) {
    const c = this.store.contact(id);
    this.data.contacts = this.data.contacts.filter((x) => x !== c);
    for (const b of this.data.bookings) if (b.contact === id) b.status = 'cancelled';
    this.store.save();
  }
  importCsv(text, { source = 'imported', consent = false, stage = null } = {}) {
    const rows = parseCsv(text);
    if (!rows.length) throw new InputError('That file has no rows under its header row.');
    if (rows.length > 5000) throw new InputError('Import up to 5,000 rows at a time.');
    const r = { added: 0, skipped: [] };
    rows.forEach((row, i) => {
      try { this.addContact({ ...fromRow(row), note: fromRow(row).notes, source: clean(source, 60) || 'imported', emailOk: consent, stage }); r.added++; } catch (e) { r.skipped.push(`Row ${i + 2}: ${e.message}`); }
    });
    return r;
  }

  /* ------------------------------------------------------------ bookings and the public pages */
  async busy() {
    const books = this.data.bookings.filter((b) => b.status === 'booked').map((b) => ({ start: b.start, end: b.end }));
    const url = await this.secret(this.settings.busyUrl);
    if (!url) return books;
    if (!this.busyCache || this.now() - this.busyCache.at > 10 * 60e3) {
      try {
        const res = await request(this.fetch, url, { label: 'Your calendar', tries: 1, raw: true });
        this.busyCache = { at: this.now(), list: parseBusy(typeof res === 'string' ? res : String(res), { tz: this.settings.hours.tz, from: this.now() - 86400e3 }) };
      } catch (e) { this.log('warn', `Couldn't read your calendar's busy times, so only Roster's own bookings are blocked: ${e.message}`); this.busyCache = { at: this.now(), list: [] }; }
    }
    return books.concat(this.busyCache.list);
  }
  async slots() { return freeSlots(this.settings.hours, await this.busy(), this.now(), { max: 60 }); }
  pageBySlug(slug) { const p = this.data.pages.find((x) => x.slug === slug && x.on); if (!p) throw new InputError('This page isn\'t here.', 404); return p; }
  async viewPage(slug, { count = true } = {}) {
    const p = this.pageBySlug(slug);
    if (count) { p.views++; this.store.save(); }
    const tz = this.settings.hours.tz;
    const times = p.booking ? (await this.slots()).map((ms) => ({ value: String(ms), day: label(ms, tz, { long: true }).replace(/ at .*| \d+(:\d\d)? [AP]M$/, ''), time: new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(new Date(ms)) })) : [];
    return { page: p, business: this.settings.business, colour: this.settings.colour, tz, times, textsReady: this.textReady() };
  }
  /** A form sent from a landing page. Returns what to show the person. */
  async submit(slug, f) {
    const p = this.pageBySlug(slug);
    if (clean(f.website)) return { ok: true, spam: true }; // the hidden field people can't see
    const email = cleanEmail(f.email);
    if (!email) throw new InputError('Please give an email address we can reply to.');
    const name = clean(f.name, 100);
    if (!name) throw new InputError('Please give your name.');
    const smsOk = f.texts === 'yes' || f.texts === true;
    if (smsOk && !clean(f.phone)) throw new InputError('Give a mobile number if you\'d like text reminders.');
    let c = this.findByEmail(email);
    const now = this.iso();
    const details = { name, email, phone: f.phone, company: f.company };
    if (c) {
      Object.assign(c, this.checkDetails(details, c));
      if (smsOk && !c.smsOk) { c.smsOk = Boolean(c.phone); c.smsConsentAt = now; c.stopTexts = false; }
      c.emailOk = true;
      c.unsub = false;
      if (clean(f.message)) c.notes.unshift({ at: now, text: `From the ${p.slug} page: ${cleanBlock(f.message, 2000)}` });
    } else {
      c = this.addContact({ ...details, source: clean(f.utm_source, 60) || 'your page', campaign: clean(f.utm_campaign, 80), page: p.id, emailOk: true, smsOk, note: clean(f.message) ? `From the ${p.slug} page: ${cleanBlock(f.message, 2000)}` : '' });
    }
    p.leads++;
    let booked = null;
    if (p.booking && f.time) {
      const start = Number(f.time);
      if (!(await this.slots()).includes(start)) { this.store.save(); return { ok: true, contact: c.id, taken: true }; }
      booked = this.book(c.id, start);
    }
    this.store.save();
    this.log('ok', `${c.name} ${booked ? `booked ${label(booked.start, this.settings.hours.tz)}` : 'sent the form'} on /p/${p.slug}.`);
    return { ok: true, contact: c.id, booking: booked ? { id: booked.id, when: label(booked.start, this.settings.hours.tz, { long: true }) } : null };
  }
  book(contactId, start) {
    const c = this.store.contact(contactId);
    const len = this.settings.hours.length * 60e3;
    for (const b of this.data.bookings) if (b.contact === c.id && b.status === 'booked') b.status = 'moved';
    const b = { id: newId('bk_'), contact: c.id, start, end: start + len, status: 'booked', title: `Call with ${c.name}`, notes: [c.email, c.phone, c.company].filter(Boolean).join(' · '), at: this.iso() };
    this.data.bookings.push(b);
    c.callAt = start;
    c.booking = b.id;
    const st = this.firstOf('booked');
    if (st && this.store.stage(c.stage)?.kind === 'open') { c.stage = st.id; c.enteredAt = this.iso(); }
    this.store.save();
    return b;
  }
  cancelBooking(id) {
    const b = this.data.bookings.find((x) => x.id === id);
    if (!b) throw new InputError('That booking isn\'t here any more.', 404);
    b.status = 'cancelled';
    const c = this.data.contacts.find((x) => x.id === b.contact);
    if (c && c.booking === id) { c.callAt = null; c.booking = null; }
    this.store.save();
  }
  unsubscribeInfo(token) { const c = this.data.contacts.find((x) => x.token === token); if (!c) throw new InputError('This link isn\'t valid any more.', 404); return { business: this.settings.business, done: c.unsub }; }
  unsubscribe(token) {
    const c = this.data.contacts.find((x) => x.token === token);
    if (!c) throw new InputError('This link isn\'t valid any more.', 404);
    if (!c.unsub) { c.unsub = true; this.log('ok', `${c.name} stopped your emails.`); this.store.save(); }
  }
  calendar(key) { if (!key || key !== this.data.feedKey) throw new InputError('Not found.', 404); return feed(`${this.settings.business} bookings`, this.data.bookings.filter((b) => b.status === 'booked' || b.status === 'cancelled'), this.now()); }

  /* ------------------------------------------------------------ follow-ups */
  bookingLink() { const p = this.data.pages.find((x) => x.on && x.booking); return p ? `${this.publicUrl}/p/${p.slug}` : this.publicUrl; }
  fill(text, c) {
    const s = this.settings;
    const vals = { first_name: firstName(c.name) || 'there', name: c.name, business: s.business, booking_link: this.bookingLink(), call_time: c.callAt ? label(c.callAt, s.hours.tz, { long: true }) : 'your call', signature: s.signature || s.business, company: c.company || '' };
    return String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vals ? vals[k] : m));
  }
  /** Each follow-up that is due now, with the reason it would or wouldn't go. */
  due() {
    const now = this.now();
    const out = [];
    for (const c of this.data.contacts) {
      for (const s of this.data.steps) {
        if (!s.on) continue;
        let base;
        if (s.trigger === 'call') { if (!c.callAt) continue; base = c.callAt; } else { if (c.stage !== s.trigger.slice(6)) continue; base = Date.parse(c.enteredAt); }
        const when = base + s.hours * 3600e3;
        const key = `${s.id}:${base}`;
        if (c.sent[key] || when > now) continue;
        let skip = null;
        if (now - when > STALE_HOURS * 3600e3) skip = 'too late';
        else if (s.trigger === 'call' && c.callAt <= now) skip = 'call passed';
        else if (s.trigger === 'call' && Date.parse(this.data.bookings.find((b) => b.id === c.booking)?.at ?? 0) > when) skip = 'booked later';
        else if (c.paused) skip = 'paused';
        else if (s.channel === 'email' && (!c.email || !c.emailOk || c.unsub)) skip = !c.email ? 'no email' : c.unsub ? 'unsubscribed' : 'no permission to email';
        else if (s.channel === 'text' && (!c.phone || !c.smsOk || c.stopTexts)) skip = !c.phone ? 'no phone' : c.stopTexts ? 'replied STOP' : 'no permission to text';
        out.push({ contact: c, step: s, key, when, skip });
      }
    }
    return out;
  }
  async tick({ demo = false } = {}) {
    const r = { sent: 0, failed: 0, skipped: 0, waiting: 0 };
    for (const d of this.due()) {
      const { contact: c, step: s, key } = d;
      if (d.skip) { if (d.skip !== 'paused') c.sent[key] = this.iso(); r.skipped++; continue; } // a paused contact gets it if you un-pause them in time
      const ready = s.channel === 'email' ? this.mailReady() : this.textReady();
      if (!ready && !demo) { r.waiting++; continue; }
      const subject = this.fill(s.subject, c);
      const body = this.fill(s.body, c);
      const msg = { contact: c.id, step: s.id, channel: s.channel, to: s.channel === 'email' ? c.email : c.phone, subject, body, status: 'sent' };
      c.sent[key] = this.iso();
      try {
        if (demo) msg.status = 'demo';
        else if (s.channel === 'email') await this.sendEmail(c, subject, body);
        else await this.sendText(c, body);
        r.sent++;
      } catch (e) {
        msg.status = 'failed';
        msg.error = e.message;
        r.failed++;
        if (/STOP/.test(e.message)) c.stopTexts = true;
        this.log('warn', `Couldn't send "${subject || 'a text'}" to ${c.name}: ${e.message}`);
      }
      this.store.addMessage(msg);
    }
    if (r.waiting) this.log('warn', `${r.waiting} follow-ups are waiting until you set up ${this.mailReady() ? 'texts' : 'email'}.`);
    this.store.save();
    return r;
  }
  async sendEmail(c, subject, body) {
    const m = this.settings.mail;
    const unsubscribe = `${this.publicUrl}/u/${c.token}`;
    const text = `${body}\n\n--\nTo stop these emails: ${unsubscribe}`;
    return this.sender.email({ host: m.host, port: m.port, user: m.user, pass: await this.secret(m.pass) }, { from: m.from, to: c.email, replyTo: this.settings.replyTo, subject, text, id: newId('m_'), unsubscribe });
  }
  async sendText(c, body) {
    const t = this.settings.twilio;
    return this.sender.text({ sid: t.sid, token: await this.secret(t.token), from: t.from }, { to: c.phone, body });
  }
  /** Sends one email by hand from a contact's page (it still respects unsubscribes). */
  async sendOne(id, { subject, body }, { demo = false } = {}) {
    const c = this.store.contact(id);
    if (!c.email) throw new InputError('This contact has no email address.');
    if (c.unsub) throw new InputError(`${c.name} has stopped your emails, so Roster won't send them more.`);
    subject = clean(subject, 120); body = cleanBlock(body);
    if (!subject || !body) throw new InputError('Write a subject and a message.');
    if (!demo && !this.mailReady()) throw new InputError('Set up email in Settings first.');
    const msg = { contact: c.id, step: null, channel: 'email', to: c.email, subject, body: this.fill(body, c), status: demo ? 'demo' : 'sent' };
    if (!demo) { try { await this.sendEmail(c, subject, msg.body); } catch (e) { msg.status = 'failed'; msg.error = e.message; this.store.addMessage(msg); throw new InputError(`It didn't send: ${e.message}`, 502); } }
    this.store.addMessage(msg);
    return msg;
  }

  /* ------------------------------------------------------------ reports and state */
  report() {
    const kind = (id) => this.store.stage(id)?.kind ?? 'open';
    const by = {};
    const months = {};
    for (const c of this.data.contacts) {
      const src = c.source || 'unknown';
      by[src] ??= { source: src, leads: 0, booked: 0, won: 0, lost: 0 };
      const m = month(c.createdAt);
      months[m] ??= { month: m, leads: 0, booked: 0, won: 0, lost: 0 };
      const k = kind(c.stage);
      for (const row of [by[src], months[m]]) {
        row.leads++;
        if (c.booking || k === 'booked' || k === 'won') row.booked++;
        if (k === 'won') row.won++;
        if (k === 'lost') row.lost++;
      }
    }
    const pages = this.data.pages.map((p) => ({ slug: p.slug, views: p.views, leads: p.leads, rate: p.views ? Math.round((p.leads / p.views) * 1000) / 10 : null }));
    return { sources: Object.values(by).sort((a, b) => b.leads - a.leads), months: Object.values(months).sort((a, b) => b.month.localeCompare(a.month)).slice(0, 12), pages };
  }
  state() {
    const s = this.settings;
    const now = this.now();
    const waiting = this.due().filter((d) => !d.skip).length;
    return {
      setUp: this.data.stages.length > 0,
      niches: Object.entries(NICHES).map(([id, n]) => ({ id, label: n.label })),
      niche: this.data.niche,
      settings: { business: s.business, colour: s.colour, replyTo: s.replyTo, signature: s.signature, hours: s.hours, busyUrlSet: Boolean(s.busyUrl), mail: { host: s.mail.host, port: s.mail.port, user: s.mail.user, from: s.mail.from, passSet: Boolean(s.mail.pass) }, twilio: { sid: s.twilio.sid, from: s.twilio.from, tokenSet: Boolean(s.twilio.token) } },
      mailReady: this.mailReady(), textReady: this.textReady(), waiting,
      publicUrl: this.publicUrl, bookingLink: this.bookingLink(), feedUrl: `${this.publicUrl}/calendar/${this.data.feedKey}.ics`,
      stages: this.data.stages,
      pages: this.data.pages.map((p) => ({ ...p, url: `${this.publicUrl}/p/${p.slug}` })),
      steps: this.data.steps,
      contacts: this.data.contacts.map(({ token, sent, ...c }) => ({ ...c, call: c.callAt ? label(c.callAt, s.hours.tz, { long: true }) : null, sentCount: Object.keys(sent).length })),
      bookings: this.data.bookings.filter((b) => b.status === 'booked' && b.end > now - 86400e3).sort((a, b) => a.start - b.start).map((b) => ({ ...b, when: label(b.start, s.hours.tz, { long: true }) })),
      messages: this.data.messages.slice(0, 300),
      logs: this.data.logs.slice(0, 200),
      report: this.report(),
    };
  }
}

/** The dashboard's routes. */
export async function dashboard(r, method, path, body = {}, { demo = false } = {}) {
  let m;
  const ok = (data, status = 200) => ({ status, data });
  const st = (extra = {}) => ok({ ...r.state(), ...extra });
  try {
    if (path === '/api/state' && method === 'GET') return st();
    if (path === '/api/setup' && method === 'POST') { r.useNiche(body.niche); if (body.business) await r.saveSettings({ business: body.business }); return st({ message: 'Your pipeline, booking page and follow-ups are ready to change.' }); }
    if (path === '/api/settings' && method === 'POST') { await r.saveSettings(body); return st({ message: 'Saved.' }); }
    if ((m = path.match(/^\/api\/settings\/(mail|twilio)$/)) && method === 'DELETE') { r.forget(m[1]); return st({ message: 'Removed.' }); }
    if (path === '/api/stages' && method === 'POST') { r.saveStages(body.stages); return st({ message: 'Saved your stages.' }); }
    if (path === '/api/pages' && method === 'POST') { const p = r.savePage(null, body); return st({ page: p.id, message: 'Page added.' }); }
    if ((m = path.match(/^\/api\/pages\/(pg_[a-z0-9]+)$/))) {
      if (method === 'POST') { r.savePage(m[1], body); return st({ message: 'Saved.' }); }
      if (method === 'DELETE') { r.removePage(m[1]); return st({ message: 'Page removed.' }); }
    }
    if ((m = path.match(/^\/api\/pages\/([a-z0-9-]+)\/(preview|try)$/))) {
      if (m[2] === 'preview' && method === 'GET') return ok(await r.viewPage(m[1], { count: false }));
      if (m[2] === 'try' && method === 'POST' && demo) { const res = await r.submit(m[1], body); await r.tick({ demo }); return st({ result: res, message: res.booking ? `Booked: ${res.booking.when}.` : res.taken ? 'That time was just taken.' : 'Sent.' }); }
    }
    if (path === '/api/steps' && method === 'POST') { const s = r.saveStep(null, body); return st({ step: s.id, message: 'Follow-up added.' }); }
    if ((m = path.match(/^\/api\/steps\/(st_[a-z0-9]+)$/))) {
      if (method === 'POST') { r.saveStep(m[1], body); return st({ message: 'Saved.' }); }
      if (method === 'DELETE') { r.removeStep(m[1]); return st({ message: 'Follow-up removed.' }); }
    }
    if (path === '/api/contacts' && method === 'POST') { const c = r.addContact({ ...body, emailOk: Boolean(body.emailOk) }); return st({ contact: c.id, message: `Added ${c.name}.` }); }
    if (path === '/api/contacts/import' && method === 'POST') { const x = r.importCsv(body.csv, body); return st({ import: x, message: `Added ${x.added} contacts${x.skipped.length ? `, skipped ${x.skipped.length}` : ''}.` }); }
    if ((m = path.match(/^\/api\/contacts\/(ct_[a-z0-9]+)(?:\/(move|book|email))?$/))) {
      if (!m[2] && method === 'POST') { r.updateContact(m[1], body); return st({ message: 'Saved.' }); }
      if (!m[2] && method === 'DELETE') { r.removeContact(m[1]); return st({ message: 'Contact deleted.' }); }
      if (m[2] === 'move' && method === 'POST') { const c = r.move(m[1], body.stage); return st({ message: `Moved ${c.name} to ${r.store.stage(c.stage).name}.` }); }
      if (m[2] === 'book' && method === 'POST') {
        const start = Number(body.start);
        if (!(await r.slots()).includes(start)) throw new InputError('That time isn\'t free any more. Pick another.');
        r.book(m[1], start); return st({ message: 'Booked.' });
      }
      if (m[2] === 'email' && method === 'POST') { await r.sendOne(m[1], body, { demo }); return st({ message: demo ? 'In the demo nothing is sent. It\'s in Messages.' : 'Sent.' }); }
    }
    if (path === '/api/slots' && method === 'GET') { const tz = r.settings.hours.tz; return ok({ slots: (await r.slots()).slice(0, 40).map((ms) => ({ start: ms, label: label(ms, tz, { long: true }) })) }); }
    if ((m = path.match(/^\/api\/bookings\/(bk_[a-z0-9]+)\/cancel$/)) && method === 'POST') { r.cancelBooking(m[1]); return st({ message: 'Booking cancelled. Nothing was sent to them.' }); }
    if (path === '/api/tick' && method === 'POST') {
      const x = await r.tick({ demo });
      const parts = [`${x.sent} ${demo ? 'would have gone (nothing is sent in the demo)' : 'sent'}`];
      if (x.failed) parts.push(`${x.failed} failed`);
      if (x.waiting) parts.push(`${x.waiting} waiting for setup`);
      return st({ message: `Follow-ups: ${parts.join(', ')}.` });
    }
    return null;
  } catch (e) {
    if (e instanceof InputError) return { status: e.status ?? 400, data: { error: e.message } };
    throw e;
  }
}
