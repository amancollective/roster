// The demo: a coaching business with a few weeks of leads, bookings and follow-ups. Used by
// the in-browser demo on GitHub Pages, the tests and the screenshots. Nothing is sent.

export const DEMO_NOW = Date.parse('2026-12-16T15:05:00Z'); // a Wednesday, 10:05 in Toronto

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

export async function demoSetup(r) {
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
