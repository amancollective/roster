// The public pages: a landing page with a form (and times to book), the thank-you page,
// and the page that stops emails. Plain HTML that works without JavaScript.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const para = (s) => esc(s).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');

export function shell(title, inner, { business = '' } = {}) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><link rel="stylesheet" href="/p/brand.css"><link rel="stylesheet" href="/public.css"></head><body><main class="pub">${inner}</main><footer class="pub-foot">${esc(business)}</footer></body></html>`;
}

/** The colour the person chose, as a small stylesheet (inline styles aren't allowed). */
export function brandCss(colour) {
  const c = /^#[0-9A-Fa-f]{6}$/.test(colour) ? colour : '#2B4BDB';
  return `:root{--brand:${c}}\n`;
}

const field = (name, labelText, input, hint = '') => `<label class="f" for="f-${name}">${esc(labelText)}${hint ? `<span class="hint">${esc(hint)}</span>` : ''}${input}</label>`;

/** The landing page. v comes from Roster.viewPage; values and error refill the form after a mistake. */
export function landing(v, { values = {}, error = '', utm = {} } = {}) {
  const p = v.page;
  const val = (k) => esc(values[k] ?? '');
  const days = [];
  for (const t of v.times) { let d = days.find((x) => x.day === t.day); if (!d) { d = { day: t.day, times: [] }; days.push(d); } d.times.push(t); }
  const times = p.booking ? (days.length ? `<fieldset class="times"><legend>Pick a time <span class="hint">Times are ${esc(v.tz.split('/').pop().replace(/_/g, ' '))} time</span></legend>${days.slice(0, 7).map((d) => `<div class="day"><p class="day-name">${esc(d.day)}</p><div class="opts">${d.times.map((t) => `<label class="opt"><input type="radio" name="time" value="${esc(t.value)}"${values.time === t.value ? ' checked' : ''} required><span>${esc(t.time)}</span></label>`).join('')}</div></div>`).join('')}</fieldset>` : '<p class="note">There are no free times in the next couple of weeks. Send the form and we\'ll find one with you.</p>') : '';
  const hidden = Object.entries(utm).filter(([, x]) => x).map(([k, x]) => `<input type="hidden" name="${esc(k)}" value="${esc(String(x).slice(0, 80))}">`).join('');
  return shell(p.headline, `
<header class="pub-head"><p class="biz">${esc(v.business)}</p><h1>${esc(p.headline)}</h1>${p.subhead ? `<p class="sub">${esc(p.subhead)}</p>` : ''}</header>
<form method="post" action="/p/${esc(p.slug)}" class="pub-form">
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}
${times}
${field('name', 'Your name', `<input id="f-name" name="name" autocomplete="name" required maxlength="100" value="${val('name')}">`)}
${field('email', 'Email', `<input id="f-email" name="email" type="email" autocomplete="email" required maxlength="200" value="${val('email')}">`)}
${field('phone', 'Mobile', `<input id="f-phone" name="phone" type="tel" autocomplete="tel" maxlength="30" value="${val('phone')}">`, 'Optional')}
${v.textsReady ? `<label class="check"><input type="checkbox" name="texts" value="yes"${values.texts === 'yes' ? ' checked' : ''}> Text me a reminder before my call. Reply STOP any time to stop texts.</label>` : ''}
${field('message', 'Anything we should know?', `<textarea id="f-message" name="message" rows="3" maxlength="2000">${val('message')}</textarea>`, 'Optional')}
<label class="hp" aria-hidden="true">Leave this empty <input name="website" tabindex="-1" autocomplete="off"></label>
${hidden}
<button type="submit">${esc(p.cta)}</button>
<p class="fine">We'll email you about your enquiry. Every email has a link to stop them.</p>
</form>`, { business: v.business });
}

export function thanks(v, res) {
  const head = res.booking ? 'You\'re booked' : res.taken ? 'That time was just taken' : 'Thanks, we\'ve got it';
  const body = res.booking ? `<p>Your call is <strong>${esc(res.booking.when)}</strong> (${esc(v.tz.split('/').pop().replace(/_/g, ' '))} time). We've sent the details to your email.</p>` : res.taken ? `<p>Someone booked that time a moment ago. We have your details and will email you to find another, or you can <a href="/p/${esc(v.page.slug)}">pick another time</a>.</p>` : '<p>We\'ll be in touch soon by email.</p>';
  return shell(head, `<header class="pub-head"><p class="biz">${esc(v.business)}</p><h1>${head}</h1></header><div class="pub-form">${body}</div>`, { business: v.business });
}

export function unsubscribe(info, token, { done = false } = {}) {
  const inner = done || info.done
    ? `<h1>You won't get more emails</h1><p>${esc(info.business)} won't send you more follow-up emails.</p>`
    : `<h1>Stop emails from ${esc(info.business)}?</h1><form method="post" action="/u/${esc(token)}"><button type="submit">Stop the emails</button></form>`;
  return shell('Emails', `<div class="pub-form">${inner}</div>`, { business: info.business });
}

export function notFound(text = 'This page isn\'t here.') { return shell('Not found', `<div class="pub-form"><h1>${esc(text)}</h1></div>`); }
export { esc, para };
