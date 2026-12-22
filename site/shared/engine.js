// Made from src/ by scripts/build.mjs. Don't edit this copy; run "npm run build".
(function () {
'use strict';
var mods = {};
mods["crypto"] = (function () {
// Random ids, hashes, and sealing the Meta access tokens, with WebCrypto, so the same
// code runs in Node and in the browser demo.
const subtle = () => globalThis.crypto.subtle;
const enc = new TextEncoder();
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

const ABC = 'abcdefghijklmnopqrstuvwxyz0123456789';
/** A random id such as acc_k3j9x2m1q8w4. */
function newId(prefix, n = 12) {
  const a = new Uint8Array(n);
  globalThis.crypto.getRandomValues(a);
  return prefix + Array.from(a, (b) => ABC[b % 36]).join('');
}
/** A long random secret, as URL-safe base64. */
function newSecret(n = 32) {
  const a = new Uint8Array(n);
  globalThis.crypto.getRandomValues(a);
  let s = '';
  for (const b of a) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256Hex(text) { return hex(await subtle().digest('SHA-256', enc.encode(String(text)))); }

async function hmacHex(secret, text) {
  const key = await subtle().importKey('raw', enc.encode(String(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await subtle().sign('HMAC', key, enc.encode(String(text))));
}

const b64 = (u8) => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Seals and opens account secrets (mail and Twilio passwords) with AES-256-GCM. */
async function sealer(secret) {
  const raw = await subtle().digest('SHA-256', enc.encode(`roster-tokens:${secret}`));
  const key = await subtle().importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  return {
    async seal(obj) {
      const iv = new Uint8Array(12);
      globalThis.crypto.getRandomValues(iv);
      const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
      return `v1.${b64(iv)}.${b64(new Uint8Array(ct))}`;
    },
    async open(sealed) {
      const [v, iv, ct] = String(sealed ?? '').split('.');
      if (v !== 'v1') throw new Error('This token is in a format Roster doesn\'t know.');
      try {
        const pt = await subtle().decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(ct));
        return JSON.parse(new TextDecoder().decode(pt));
      } catch { throw new Error('Roster couldn\'t open a saved token. Was ROSTER_SECRET changed?'); }
    },
  };
}

return { newId, newSecret, sha256Hex, hmacHex, sealer };
})();
mods["http"] = (function () {
// JSON (or text) over HTTP for Twilio and your calendar: waits and tries again when a platform
// says to slow down, and turns errors into plain words.

class SourceError extends Error {
  constructor(message, { status = 502, code = 'SOURCE', retryable = false } = {}) { super(message); this.status = status; this.code = code; this.retryable = retryable; }
}

async function request(f, url, { method = 'GET', headers = {}, body, label = 'The platform', tries = 3, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), explain = () => '', raw = false } = {}) {
  for (let i = 0; ; i++) {
    let res;
    try { res = await f(url, { method, headers, body }); } catch (e) {
      if (i < tries - 1) { await sleep(1000 * (i + 1)); continue; }
      throw new SourceError(`Couldn't reach ${label}: ${e.message}`, { code: 'NETWORK', retryable: true });
    }
    if ((res.status === 429 || res.status === 503) && i < tries - 1) {
      await sleep(Math.min(Number(res.headers.get('retry-after')) || 2 ** i * 2, 60) * 1000);
      continue;
    }
    const text = await res.text();
    if (raw && res.ok) return text;
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (res.ok) return data;
    const err = Array.isArray(data) ? data[0]?.error : data?.error;
    const msg = (typeof err === 'string' ? err : err?.message) ?? data?.error_description ?? '';
    const own = explain(res.status, data, msg);
    if (own) throw new SourceError(own, { status: res.status === 401 ? 401 : 502, code: res.status === 401 ? 'AUTH' : 'SOURCE' });
    if (res.status === 401) throw new SourceError(`${label} didn't accept the sign-in. Connect it again under Connections.`, { status: 401, code: 'AUTH' });
    throw new SourceError(`${label} said: ${res.status}${msg ? ` ${msg}` : ''}`, { retryable: res.status >= 500 });
  }
}

return { SourceError, request };
})();
mods["store"] = (function () {
// Contacts, the pipeline, pages, follow-ups, messages and logs, kept in one JSON file (or
// in memory, for the demo).
const { newId } = mods["crypto"];

class InputError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const DEFAULT_SETTINGS = {
  business: 'Your business', colour: '#2B4BDB', replyTo: '', signature: '',
  hours: { tz: 'UTC', days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00', length: 30, buffer: 15, noticeHours: 12, horizonDays: 14 },
  mail: { host: '', port: 587, user: '', pass: null, from: '' },
  twilio: { sid: '', token: null, from: '' },
};

class Store {
  constructor({ now = () => Date.now(), persist = null } = {}) {
    this.now = now;
    this.persist = persist;
    const saved = persist?.load() ?? null;
    this.data = { version: 1, settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), niche: null, stages: [], pages: [], steps: [], contacts: [], bookings: [], messages: [], logs: [], feedKey: null, ...(saved ?? {}) };
  }
  save() { this.persist?.save(this.data); }
  iso() { return new Date(this.now()).toISOString(); }
  get settings() { return this.data.settings; }
  get contacts() { return this.data.contacts; }
  contact(id) { const c = this.data.contacts.find((x) => x.id === id); if (!c) throw new InputError('That contact isn\'t here any more.', 404); return c; }
  stage(id) { return this.data.stages.find((s) => s.id === id) ?? null; }
  page(id) { const p = this.data.pages.find((x) => x.id === id); if (!p) throw new InputError('That page isn\'t here any more.', 404); return p; }
  step(id) { const s = this.data.steps.find((x) => x.id === id); if (!s) throw new InputError('That follow-up isn\'t here any more.', 404); return s; }
  addMessage(m) {
    const msg = { id: newId('ms_'), at: this.iso(), ...m };
    this.data.messages.unshift(msg);
    if (this.data.messages.length > 5000) this.data.messages.length = 5000;
    this.save();
    return msg;
  }
  log(level, text) {
    this.data.logs.unshift({ at: this.iso(), level, text: String(text).slice(0, 500) });
    if (this.data.logs.length > 500) this.data.logs.length = 500;
    this.save();
  }
}

/** Keeps the store in roster.json in a folder. Writes are gathered for a second. */
async function fileStore(dir, opts = {}) {
  const fs = await import('node:fs');
  const path = await import('node:path');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'roster.json');
  let timer = null, latest = null;
  const flush = () => { if (!latest) return; const tmp = `${file}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(latest), { mode: 0o600 }); fs.renameSync(tmp, file); latest = null; clearTimeout(timer); timer = null; };
  const store = new Store({ ...opts, persist: {
    load: () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } },
    save: (d) => { latest = d; if (!timer) { timer = setTimeout(flush, 1000); timer.unref?.(); } },
  } });
  store.flush = flush;
  return store;
}

return { InputError, DEFAULT_SETTINGS, Store, fileStore };
})();
mods["templates"] = (function () {
// Ready-made setups for a few kinds of business: the stages of the pipeline, the landing
// page, and the follow-up emails and texts. Pick one, then change any of it.
//
// A follow-up step runs on a trigger: when someone enters a stage ("enter", hours after),
// or before their booked call ("call", hours before). Words in {braces} are filled in.

const step = (trigger, hours, channel, subject, body) => ({ trigger, hours, channel, subject, body });

const NICHES = {
  coaching: {
    label: 'Coaching',
    stages: [['enquiry', 'Enquiry', 'open'], ['call', 'Discovery call', 'booked'], ['offer', 'Programme offer', 'open'], ['won', 'Enrolled', 'won'], ['lost', 'Not now', 'lost']],
    page: { headline: 'Book a free intro call', subhead: 'Twenty minutes to talk about where you are, where you want to be, and whether coaching is the way to get there.', cta: 'Book my call' },
    steps: [
      step('enter:enquiry', 24, 'email', 'Still want to talk?', 'Hi {first_name},\n\nThanks for getting in touch with {business}. If you\'d still like a free intro call, you can pick a time here: {booking_link}\n\n{signature}'),
      step('enter:call', 0, 'email', 'Your call is booked', 'Hi {first_name},\n\nThanks for booking. Your call is {call_time}. Before then, think about one thing you\'d most like to change in the next three months.\n\n{signature}'),
      step('call', -24, 'text', '', 'Hi {first_name}, a reminder that your call with {business} is tomorrow, {call_time}. Reply STOP to stop texts.'),
      step('enter:offer', 0, 'email', 'Your programme, as we talked about', 'Hi {first_name},\n\nThanks for the call. As promised, here are the details of the programme we talked about. Reply with any questions.\n\n{signature}'),
      step('enter:offer', 96, 'text', '', 'Hi {first_name}, any questions about the programme? Happy to help. Reply STOP to stop texts.'),
    ],
  },
  agency: {
    label: 'Marketing agency',
    stages: [['lead', 'Lead', 'open'], ['call', 'Strategy call', 'booked'], ['proposal', 'Proposal', 'open'], ['won', 'Retainer signed', 'won'], ['lost', 'Lost', 'lost']],
    page: { headline: 'Get a free growth plan', subhead: 'Book a 30-minute strategy call. We\'ll look at your numbers and leave you with three things to try, whether or not we work together.', cta: 'Book my strategy call' },
    steps: [
      step('enter:lead', 24, 'email', 'Your free growth plan', 'Hi {first_name},\n\nThanks for your interest in {business}. Pick a time for your strategy call here: {booking_link}\n\n{signature}'),
      step('enter:call', 0, 'email', 'Your strategy call is booked', 'Hi {first_name},\n\nYou\'re booked for {call_time}. If you can, send over your last three months of ad and sales numbers before the call.\n\n{signature}'),
      step('call', -24, 'text', '', 'Hi {first_name}, a reminder that your strategy call with {business} is tomorrow, {call_time}. Reply STOP to stop texts.'),
      step('enter:proposal', 72, 'email', 'Here\'s the proposal we talked about', 'Hi {first_name},\n\nJust making sure the proposal reached you. Happy to walk through it on a quick call.\n\n{signature}'),
      step('enter:proposal', 168, 'text', '', 'Hi {first_name}, any questions on the proposal? Reply STOP to stop texts.'),
    ],
  },
  consulting: {
    label: 'Consulting',
    stages: [['enquiry', 'Enquiry', 'open'], ['call', 'Scoping call', 'booked'], ['sow', 'Statement of work', 'open'], ['won', 'Engaged', 'won'], ['lost', 'Not a fit', 'lost']],
    page: { headline: 'Talk through your project', subhead: 'Book a scoping call. You\'ll leave with a clear idea of what it would take, and what it would cost.', cta: 'Book a scoping call' },
    steps: [
      step('enter:enquiry', 24, 'email', 'Shall we find a time?', 'Hi {first_name},\n\nThanks for reaching out to {business}. You can book a scoping call here: {booking_link}\n\n{signature}'),
      step('enter:call', 0, 'email', 'Your scoping call is booked', 'Hi {first_name},\n\nYou\'re booked for {call_time}. A short note on what you\'re hoping to get done would help me prepare.\n\n{signature}'),
      step('call', -24, 'text', '', 'Hi {first_name}, a reminder that your call with {business} is tomorrow, {call_time}. Reply STOP to stop texts.'),
      step('enter:sow', 120, 'email', 'Any questions on the statement of work?', 'Hi {first_name},\n\nI wanted to check whether the statement of work answers your questions, and whether the dates still suit you.\n\n{signature}'),
    ],
  },
};

/** A fresh setup from a niche: stages, one landing page and the follow-up steps. */
function setup(niche, newId) {
  const n = NICHES[niche] ?? NICHES.coaching;
  return {
    niche: NICHES[niche] ? niche : 'coaching',
    stages: n.stages.map(([id, name, kind]) => ({ id, name, kind })),
    pages: [{ id: newId('pg_'), slug: 'book', ...n.page, booking: true, on: true, views: 0, leads: 0 }],
    steps: n.steps.map((s) => ({ id: newId('st_'), on: true, ...s })),
  };
}

return { NICHES, setup };
})();
mods["slots"] = (function () {
// Free times for calls: your working hours, minus calls already booked and anything busy
// in your own calendar (read from its private iCal address), and an iCal feed of the calls
// Roster books, to add to the calendar you already use.

const pad = (n) => String(n).padStart(2, '0');
const fmts = new Map();
function fmt(tz) {
  if (!fmts.has(tz)) fmts.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' }));
  return fmts.get(tz);
}
function validZone(tz) { try { fmt(tz); return true; } catch { return false; } }

/** The wall clock in a time zone. */
function local(ms, tz) {
  const p = Object.fromEntries(fmt(tz).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, minute: +p.minute, weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}
/** The moment a wall-clock date and time happens in a time zone. */
function at(date, time, tz) {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const want = Date.UTC(y, mo - 1, d, h, mi);
  let guess = want;
  for (let i = 0; i < 3; i++) {
    const l = local(guess, tz);
    const [ly, lm, ld] = l.date.split('-').map(Number);
    guess += want - Date.UTC(ly, lm - 1, ld, l.hour, l.minute);
  }
  return guess;
}
const addDay = (date, n) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const mins = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

const DEFAULT_HOURS = { tz: 'UTC', days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00', length: 15, buffer: 0, noticeHours: 2, horizonDays: 10 };

function checkHours(h = {}) {
  const out = { ...DEFAULT_HOURS, ...h };
  if (!validZone(out.tz)) throw new Error(`"${out.tz}" isn't a time zone. Use one like America/Toronto or Europe/London.`);
  for (const k of ['from', 'to']) if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(out[k])) throw new Error('Write times as HH:MM, such as 09:00.');
  if (mins(out.to) <= mins(out.from)) throw new Error('The day has to end after it starts.');
  out.days = [...new Set((out.days ?? []).map(Number))].filter((d) => d >= 0 && d <= 6).sort();
  if (!out.days.length) throw new Error('Choose at least one day for calls.');
  for (const [k, lo, hi] of [['length', 5, 240], ['buffer', 0, 120], ['noticeHours', 0, 168], ['horizonDays', 1, 60]]) {
    const n = Number(out[k]);
    if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`Choose ${k} from ${lo} to ${hi}.`);
    out[k] = n;
  }
  return out;
}

/** Every free start time, as ms, from now. busy is a list of { start, end } in ms. */
function freeSlots(hours, busy, now, { max = 200 } = {}) {
  const h = checkHours(hours);
  const step = Math.max(h.length, 15);
  const earliest = now + h.noticeHours * 3600e3;
  const out = [];
  const today = local(now, h.tz).date;
  for (let i = 0; i <= h.horizonDays && out.length < max; i++) {
    const date = addDay(today, i);
    const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (!h.days.includes(wd)) continue;
    for (let m = mins(h.from); m + h.length <= mins(h.to); m += step) {
      const start = at(date, `${pad(Math.floor(m / 60))}:${pad(m % 60)}`, h.tz);
      const end = start + h.length * 60e3;
      if (start < earliest) continue;
      const pad0 = h.buffer * 60e3;
      if (busy.some((b) => start < b.end + pad0 && end > b.start - pad0)) continue;
      out.push(start);
    }
  }
  return out;
}

/** A few times to offer: the first free one, then the first that's at least 3 hours later, and so on. */
function pickOffer(free, count = 2, { after = 0 } = {}) {
  const list = free.filter((t) => t > after);
  const out = [];
  for (const t of list) {
    if (out.length >= count) break;
    if (!out.length || t - out[out.length - 1] >= 3 * 3600e3) out.push(t);
  }
  for (const t of list) { if (out.length >= count) break; if (!out.includes(t)) out.push(t); }
  return out.sort((a, b) => a - b);
}

/** "Thu 2:30 PM" in the business's time zone. */
function label(ms, tz, { long = false } = {}) {
  const o = long ? { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: tz } : { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: tz };
  return new Intl.DateTimeFormat('en-US', o).format(new Date(ms)).replace(/:00(?= [AP]M)/, '').replace(',', '');
}

/* ------------------------------------------------------------ iCal */

const unfold = (t) => String(t).replace(/\r?\n[ \t]/g, '');
function icsTime(v, params, defaultTz) {
  const tz = (params.match(/TZID=([^;:]+)/) ?? [])[1];
  if (/VALUE=DATE(?!-)/.test(params) || /^\d{8}$/.test(v)) {
    const d = `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
    return { ms: at(d, '00:00', tz && validZone(tz) ? tz : defaultTz), allDay: true, date: d };
  }
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!m) return null;
  if (m[7] === 'Z') return { ms: Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) };
  return { ms: at(`${m[1]}-${m[2]}-${m[3]}`, `${m[4]}:${m[5]}`, tz && validZone(tz) ? tz : defaultTz) };
}

/** Busy times from an iCal file. Repeating events aren't expanded; free and cancelled events are skipped. */
function parseBusy(text, { tz = 'UTC', from = 0, to = Infinity } = {}) {
  const out = [];
  for (const block of unfold(text).split('BEGIN:VEVENT').slice(1)) {
    const body = block.split('END:VEVENT')[0];
    const line = (name) => body.split(/\r?\n/).find((l) => l.toUpperCase().startsWith(name + ':') || l.toUpperCase().startsWith(name + ';'));
    const get = (name) => { const l = line(name); if (!l) return null; const i = l.indexOf(':'); return { params: l.slice(0, i), value: l.slice(i + 1).trim() }; };
    if (/^TRANSPARENT$/i.test(get('TRANSP')?.value ?? '') || /^CANCELLED$/i.test(get('STATUS')?.value ?? '')) continue;
    const s = get('DTSTART'), e = get('DTEND');
    if (!s) continue;
    const start = icsTime(s.value, s.params, tz);
    if (!start) continue;
    let end = e ? icsTime(e.value, e.params, tz) : null;
    if (!end) end = { ms: start.allDay ? start.ms + 86400e3 : start.ms + 3600e3 };
    if (end.ms <= from || start.ms >= to) continue;
    out.push({ start: start.ms, end: end.ms });
  }
  return out;
}

const icsStamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = (l) => { const out = []; let s = l; while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74); } out.push(s); return out.join('\r\n'); };

/** An iCal feed of bookings. */
function feed(name, bookings, now = Date.now()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Roster//Bookings//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${icsText(name)}`];
  for (const b of bookings) {
    lines.push('BEGIN:VEVENT', `UID:${b.id}@roster`, `DTSTAMP:${icsStamp(now)}`, `DTSTART:${icsStamp(b.start)}`, `DTEND:${icsStamp(b.end)}`, `SUMMARY:${icsText(b.title)}`, `DESCRIPTION:${icsText(b.notes)}`, b.status === 'cancelled' ? 'STATUS:CANCELLED' : 'STATUS:CONFIRMED', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

return { validZone, local, at, DEFAULT_HOURS, checkHours, freeSlots, pickOffer, label, parseBusy, feed };
})();
mods["contacts"] = (function () {
// Cleaning contact details, and reading a CSV of leads.

const cleanEmail = (s) => {
  const v = String(s ?? '').trim().toLowerCase();
  if (!v) return '';
  return /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z]{2,}$/.test(v) && v.length <= 200 ? v : null;
};

/** Phone numbers as +15551234567. A number without a country code gets the default one. */
function cleanPhone(s, country = '1') {
  const raw = String(s ?? '').trim();
  if (!raw) return '';
  const digits = raw.replace(/[^\d]/g, '');
  if (raw.startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (country === '1' && digits.length === 10) return `+1${digits}`;
  if (country === '1' && digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return digits.length >= 8 && digits.length <= 15 ? `+${country}${digits.replace(/^0/, '')}` : null;
}

const firstName = (name) => String(name ?? '').trim().split(/\s+/)[0] ?? '';

/** Rows from CSV text, as objects keyed by the header row (lower case). Handles quotes. */
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const s = String(text ?? '').replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',' || c === ';' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const data = rows.filter((r) => r.some((x) => x.trim()));
  if (!data.length) return [];
  const head = data[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  return data.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

/** Pulls the usual columns out of a CSV row, whatever the export called them. */
function fromRow(r) {
  const pick = (...keys) => { for (const k of keys) if (r[k]) return r[k]; return ''; };
  const name = pick('name', 'full_name', 'contact', 'contact_name') || [pick('first_name', 'firstname', 'first'), pick('last_name', 'lastname', 'last')].filter(Boolean).join(' ');
  return { name, email: pick('email', 'email_address', 'e_mail'), phone: pick('phone', 'phone_number', 'mobile', 'cell'), company: pick('company', 'business', 'organization', 'organisation'), notes: pick('notes', 'note', 'message') };
}

return { cleanEmail, cleanPhone, firstName, parseCsv, fromRow };
})();
mods["core"] = (function () {
// Roster: the pipeline, contacts, landing pages that take bookings, follow-up emails and
// texts, reports by source, and the dashboard's routes (shared by the server and the
// in-browser demo).
const { newId, newSecret, sealer } = mods["crypto"];
const { InputError } = mods["store"];
const { NICHES, setup } = mods["templates"];
const { checkHours, freeSlots, label, parseBusy, feed } = mods["slots"];
const { cleanEmail, cleanPhone, firstName, parseCsv, fromRow } = mods["contacts"];
const { request } = mods["http"];

const KINDS = ['open', 'booked', 'won', 'lost'];
const STALE_HOURS = 48; // a follow-up more than this late is skipped, not sent
const clean = (s, max = 120) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanBlock = (s, max = 4000) => String(s ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const slugOf = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const month = (iso) => String(iso).slice(0, 7);

class Roster {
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
async function dashboard(r, method, path, body = {}, { demo = false } = {}) {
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

return { Roster, dashboard };
})();
mods["sim"] = (function () {
// The demo: a coaching business with a few weeks of leads, bookings and follow-ups. Used by
// the in-browser demo on GitHub Pages, the tests and the screenshots. Nothing is sent.

const DEMO_NOW = Date.parse('2026-12-16T15:05:00Z'); // a Wednesday, 10:05 in Toronto

const PEOPLE = [
  ['Maya Okafor', 'maya.okafor@example.com', '+14165550131', 'Instagram', 'won', 26],
  ['Daniel Reyes', 'd.reyes@example.com', '', 'Google', 'won', 22],
  ['Priya Natarajan', 'priya.n@example.com', '+16475550172', 'Instagram', 'offer', 9],
  ['Tom Alvarez', 'tom@alvarez.example', '+14375550119', 'Referral', 'offer', 6],
  ['Hannah Weiss', 'hannah.weiss@example.com', '+14165550188', 'Instagram', 'call', 3],
  ['Kofi Mensah', 'kofi.mensah@example.com', '', 'Podcast', 'call', 2],
  ['Lena Park', 'lena.park@example.com', '+16475550144', 'Google', 'enquiry', 1],
  ['Sam Whitfield', 'sam.w@example.com', '', 'Instagram', 'enquiry', 1.6],
  ['Aisha Rahman', 'aisha.r@example.com', '+14375550156', 'Referral', 'enquiry', 0.3],
  ['Grace Liu', 'grace.liu@example.com', '', 'Google', 'lost', 19],
  ['Omar Haddad', 'omar.haddad@example.com', '', 'Podcast', 'lost', 14],
  ['Chloe Martin', 'chloe.martin@example.com', '+14165550163', 'Instagram', 'won', 41],
  ['Ben Foster', 'ben.foster@example.com', '', 'Google', 'enquiry', 38],
];

async function demoSetup(r) {
  const now = r.now();
  r.useNiche('coaching');
  await r.saveSettings({
    business: 'Brightpath Coaching', colour: '#2B4BDB', replyTo: 'hello@brightpath.example', signature: 'Jo Ramirez\nBrightpath Coaching',
    hours: { tz: 'America/Toronto', days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00', length: 30, buffer: 15, noticeHours: 12, horizonDays: 14 },
  });
  const page = r.data.pages[0];
  page.views = 412; page.leads = 0;
  for (const [name, email, phone, source, stage, daysAgo] of PEOPLE) {
    const at = new Date(now - daysAgo * 86400e3).toISOString();
    const c = r.addContact({ name, email, phone, source, stage: 'enquiry', emailOk: true, smsOk: Boolean(phone), page: page.id }, { at });
    page.leads++;
    if (stage !== 'enquiry') {
      const callAt = stage === 'call' ? (await r.slots())[name.startsWith('H') ? 2 : 9] : now - (daysAgo - 1) * 86400e3;
      if (stage === 'call') r.book(c.id, callAt).at = at;
      else { c.callAt = Math.round(callAt / 1800e3) * 1800e3; }
      c.stage = stage;
      c.enteredAt = new Date(now - Math.max(daysAgo - 2, 0.2) * 86400e3).toISOString();
      if (stage === 'call') c.enteredAt = at;
    }
    // what already went out
    for (const d of r.due()) if (d.contact === c && d.when < now - 3600e3) c.sent[d.key] = new Date(d.when).toISOString();
  }
  const add = (who, subject, body, channel = 'email', hoursAgo = 5) => {
    const c = r.data.contacts.find((x) => x.name === who);
    r.data.messages.push({ id: `ms_demo${r.data.messages.length}`, at: new Date(now - hoursAgo * 3600e3).toISOString(), contact: c.id, step: null, channel, to: channel === 'email' ? c.email : c.phone, subject, body: r.fill(body, c), status: 'demo' });
  };
  add('Hannah Weiss', 'Your call is booked', 'Hi {first_name},\n\nThanks for booking. Your call is {call_time}. Before then, think about one thing you\'d most like to change in the next three months.\n\n{signature}', 'email', 70);
  add('Priya Natarajan', 'Your programme, as we talked about', 'Hi {first_name},\n\nThanks for the call. As promised, here are the details of the programme we talked about. Reply with any questions.\n\n{signature}', 'email', 30);
  add('Kofi Mensah', 'Your call is booked', 'Hi {first_name},\n\nThanks for booking. Your call is {call_time}.\n\n{signature}', 'email', 47);
  r.data.contacts.find((x) => x.name === 'Tom Alvarez').notes.push({ at: new Date(now - 5 * 86400e3).toISOString(), text: 'Wants to start in January. Asked about paying monthly.' });
  r.data.contacts.find((x) => x.name === 'Ben Foster').paused = true;
  r.data.contacts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  r.log('ok', 'Demo set up: Brightpath Coaching, with 13 contacts.');
  r.store.save();
}

return { DEMO_NOW, demoSetup };
})();
window.RosterEngine = mods;
})();
