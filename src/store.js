// Contacts, the pipeline, pages, follow-ups, messages and logs, kept in one JSON file (or
// in memory, for the demo).
import { newId } from './crypto.js';

export class InputError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export const DEFAULT_SETTINGS = {
  business: 'Your business', colour: '#2B4BDB', replyTo: '', signature: '',
  hours: { tz: 'UTC', days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00', length: 30, buffer: 15, noticeHours: 12, horizonDays: 14 },
  mail: { host: '', port: 587, user: '', pass: null, from: '' },
  twilio: { sid: '', token: null, from: '' },
};

export class Store {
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
export async function fileStore(dir, opts = {}) {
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
