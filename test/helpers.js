import { Store } from '../src/store.js';
import { Roster } from '../src/core.js';
import * as sim from '../src/sim.js';

export const NOW = sim.DEMO_NOW;

export async function demo(opts = {}) {
  const clock = { t: opts.now ?? NOW };
  const outbox = [];
  const send = {
    email: async (server, m) => { if (opts.failEmail) throw new Error('535 login failed'); outbox.push({ kind: 'email', server, ...m }); },
    text: async (cfg, m) => { if (opts.stopText && m.to === opts.stopText) throw new Error('This person has replied STOP to your number, so Twilio won\'t send them texts.'); outbox.push({ kind: 'text', cfg, ...m }); },
  };
  const r = await Roster.create({ store: new Store({ now: () => clock.t }), now: () => clock.t, secret: 'test', publicUrl: 'https://roster.example', send, fetch: opts.fetch });
  if (!opts.empty) await sim.demoSetup(r);
  return { r, clock, outbox };
}

export async function ready(r) {
  await r.saveSettings({ mail: { host: 'smtp.example.com', port: 587, user: 'jo', pass: 'secret', from: 'Jo at Brightpath <jo@brightpath.example>' }, twilio: { sid: 'AC' + 'a'.repeat(32), token: 'tok', from: '+14165550100' } });
}
