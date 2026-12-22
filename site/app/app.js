/* Roster's dashboard: the pipeline, contacts, landing pages, follow-ups, reports and
   settings. On GitHub Pages (or with #demo) it runs a demo: the same code, with a made-up
   coaching business. Nothing is sent from the demo. */
(function () {
  'use strict';
  var E = window.RosterEngine;
  if (location.hash.indexOf('#demo') === 0) { try { sessionStorage.setItem('roster-demo', '1'); } catch (e) { /* private mode */ } history.replaceState(null, '', location.pathname + '#/'); }
  var DEMO = location.hostname.endsWith('github.io') || location.protocol === 'file:' || (function () { try { return sessionStorage.getItem('roster-demo') === '1'; } catch (e) { return false; } })();
  var S = null, D = null;
  var ui = { busy: false, q: '', preview: null, slots: null };
  var KIND = { open: 'Open', booked: 'Booked', won: 'Won', lost: 'Lost' };
  var STATUS = { sent: 'Sent', demo: 'Demo, not sent', failed: 'Failed' };
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === undefined || v === null || v === false) return;
      if (k === 'text') n.textContent = v; else if (k === 'class') n.className = v; else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else if (k === 'value') n.value = v; else if (k === 'checked' || k === 'disabled' || k === 'selected') n[k] = Boolean(v); else n.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) { if (c !== null && c !== undefined && c !== false) n.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c); });
    return n;
  }
  function toast(t) { var x = $('toast'); x.textContent = t; x.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { x.hidden = true; }, 6500); }
  function head(title, acts) { return el('div', { class: 'head' }, [el('h1', { text: title }), el('div', { class: 'acts' }, acts || [])]); }
  function field(label, input, hint) { return el('label', {}, [label, hint ? el('span', { class: 'hint', text: hint }) : null, input]); }
  function ago(iso) { if (!iso) return 'never'; var s = Math.round((Date.now() - Date.parse(iso)) / 1000); if (DEMO) s = Math.round((E.sim.DEMO_NOW - Date.parse(iso)) / 1000); if (s < 60) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago'; return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); }
  function stageOf(id) { return S.stages.filter(function (s) { return s.id === id; })[0] || { name: id, kind: 'open' }; }
  function contactOf(id) { return S.contacts.filter(function (c) { return c.id === id; })[0] || null; }
  function pct(a, b) { return b ? Math.round((a / b) * 100) + '%' : '–'; }

  async function call(method, path, body) {
    var r;
    if (DEMO) {
      r = await E.core.dashboard(D, method, path, body || {}, { demo: true });
      if (!r) r = { status: 404, data: { error: 'Not found.' } };
      r = JSON.parse(JSON.stringify(r));
    } else {
      var res = await fetch(path, { method: method, credentials: 'same-origin', headers: Object.assign({ 'X-Roster': '1' }, body !== undefined ? { 'Content-Type': 'application/json' } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
      var data = {};
      try { data = await res.json(); } catch (e) { /* not JSON */ }
      if (res.status === 401) { showLogin(); throw new Error(data.error || 'Please sign in.'); }
      r = { status: res.status, data: data };
    }
    if (r.data.contacts) S = r.data;
    if (r.status >= 400) throw new Error(r.data.error || 'Something went wrong. Try again.');
    return r.data;
  }
  async function act(method, path, body, done) {
    if (ui.busy) return null;
    ui.busy = true;
    try { var r = await call(method, path, body); var msg = typeof done === 'function' ? done(r) : done || r.message; if (msg) toast(msg); return r; } catch (e) { toast(e.message); return null; } finally { ui.busy = false; render(); }
  }
  async function demoSetup() {
    var clock = { t: E.sim.DEMO_NOW };
    var store = new E.store.Store({ now: function () { return clock.t; } });
    D = await E.core.Roster.create({ store: store, now: function () { return clock.t; }, secret: 'demo-secret', publicUrl: '' });
    await E.sim.demoSetup(D);
    S = D.state();
  }

  function render() {
    if (!S) return;
    $('shell').hidden = false;
    $('demo-bar').hidden = !DEMO;
    var v = (location.hash.replace(/^#\/?/, '').split('?')[0] || 'pipeline').split('/');
    document.querySelectorAll('[data-nav]').forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-nav') === v[0]); });
    var main = $('main');
    var keep = document.activeElement && main.contains(document.activeElement) ? document.activeElement.id : null;
    main.textContent = '';
    if (!S.setUp) main.appendChild(setupPage());
    else main.appendChild(v[0] === 'contacts' ? (v[1] ? contactPage(v[1]) : contactsPage()) : v[0] === 'pages' ? pagesPage() : v[0] === 'followups' ? stepsPage() : v[0] === 'messages' ? messagesPage() : v[0] === 'reports' ? reportsPage() : v[0] === 'settings' ? settingsPage() : v[0] === 'logs' ? logsPage() : pipelinePage());
    if (keep && $(keep)) $(keep).focus();
  }

  function setupPage() {
    var niche = el('select', { id: 'niche' }, S.niches.map(function (n) { return el('option', { value: n.id, text: n.label }); }));
    var biz = el('input', { id: 'biz', placeholder: 'Your business name', required: true });
    return el('div', {}, [head('Set up Roster'), el('form', { class: 'card stack', onsubmit: function (e) { e.preventDefault(); act('POST', '/api/setup', { niche: niche.value, business: biz.value }); } }, [
      el('p', { text: 'Pick the kind of business you run. Roster sets up a pipeline, a booking page and follow-up emails and texts to match. You can change all of it.' }),
      el('div', { class: 'two-col' }, [field('Kind of business', niche), field('Business name', biz)]),
      el('div', {}, [el('button', { class: 'btn primary', type: 'submit', text: 'Set it up' })]),
    ])]);
  }

  function warnings() {
    var out = [];
    if (S.waiting && (!S.mailReady || !S.textReady) && !DEMO) out.push(el('div', { class: 'card warn' }, [S.waiting + ' follow-ups are waiting. ', el('a', { href: '#/settings', text: !S.mailReady ? 'Set up email' : 'Set up texts' }), ' to send them.']));
    return out;
  }
  function pipelinePage() {
    var open = S.contacts.filter(function (c) { return stageOf(c.stage).kind !== 'lost'; });
    var cols = S.stages.map(function (st) {
      var list = S.contacts.filter(function (c) { return c.stage === st.id; });
      return el('section', { class: 'col ' + st.kind }, [
        el('h2', {}, [st.name, el('span', { class: 'count', text: String(list.length) })]),
        el('div', { class: 'cards' }, list.slice(0, 40).map(function (c) {
          return el('a', { class: 'lead', href: '#/contacts/' + c.id }, [el('b', { text: c.name }), el('span', { class: 'meta', text: c.call && st.kind === 'booked' ? 'Call ' + c.call : c.source + ' · ' + ago(c.enteredAt) }), c.paused ? el('span', { class: 'tag', text: 'Paused' }) : null]);
        }).concat(list.length > 40 ? [el('p', { class: 'meta', text: (list.length - 40) + ' more in Contacts' })] : [])),
      ]);
    });
    return el('div', {}, [
      head('Pipeline', [el('a', { class: 'btn', href: '#/contacts', text: 'Add a contact' }), el('button', { class: 'btn primary', type: 'button', text: DEMO ? 'Run follow-ups (demo)' : 'Send due follow-ups', onclick: function () { act('POST', '/api/tick', {}); } })]),
    ].concat(warnings()).concat([
      el('div', { class: 'figures card' }, [
        el('div', {}, [el('b', { text: String(open.length) }), el('span', { text: 'People in the pipeline' })]),
        el('div', {}, [el('b', { text: String(S.bookings.length) }), el('span', { text: 'Calls booked' })]),
        el('div', {}, [el('b', { text: String(S.waiting) }), el('span', { text: 'Follow-ups due now' })]),
        el('div', {}, [el('b', { text: S.report.pages[0] && S.report.pages[0].rate !== null ? S.report.pages[0].rate + '%' : '–' }), el('span', { text: 'Visitors who send the form' })]),
      ]),
      el('div', { class: 'board' }, cols),
      S.bookings.length ? el('div', { class: 'card' }, [el('h2', { text: 'Coming calls' }), el('ul', { class: 'plain' }, S.bookings.map(function (b) { var c = contactOf(b.contact); return el('li', {}, [el('b', { text: b.when }), ' · ', c ? el('a', { href: '#/contacts/' + c.id, text: c.name }) : 'Removed contact']); }))]) : null,
    ]));
  }

  function contactsPage() {
    var q = el('input', { id: 'q', type: 'search', placeholder: 'Search by name, email, company or source', value: ui.q, oninput: function () { ui.q = q.value; render(); } });
    var t = ui.q.toLowerCase();
    var list = S.contacts.filter(function (c) { return !t || [c.name, c.email, c.company, c.source].join(' ').toLowerCase().indexOf(t) >= 0; });
    var f = { name: el('input', { placeholder: 'Name' }), email: el('input', { type: 'email', placeholder: 'Email' }), phone: el('input', { placeholder: 'Phone' }), source: el('input', { placeholder: 'Where they came from' }), ok: el('input', { type: 'checkbox' }) };
    var csv = el('textarea', { rows: 4, placeholder: 'name,email,phone,company\nAnn Lee,ann@example.com,416-555-0122,Lee Studio' });
    var src = el('input', { placeholder: 'Source, such as "Spring expo"' }), consent = el('input', { type: 'checkbox' });
    var file = el('input', { type: 'file', accept: '.csv,text/csv', onchange: function () { var r = new FileReader(); r.onload = function () { csv.value = String(r.result); }; if (file.files[0]) r.readAsText(file.files[0]); } });
    return el('div', {}, [
      head('Contacts', [el('span', { class: 'meta', text: S.contacts.length + ' in all' })]),
      el('div', { class: 'card' }, [q, el('div', { class: 'table-wrap' }, [el('table', {}, [
        el('thead', {}, [el('tr', {}, ['Name', 'Stage', 'Source', 'Email', 'Added'].map(function (h) { return el('th', { text: h }); }))]),
        el('tbody', {}, list.slice(0, 300).map(function (c) { return el('tr', {}, [el('td', {}, [el('a', { href: '#/contacts/' + c.id, text: c.name })]), el('td', { text: stageOf(c.stage).name }), el('td', { text: c.source }), el('td', { text: c.email ? (c.unsub ? c.email + ' (stopped emails)' : c.email) : '–' }), el('td', { class: 'meta', text: ago(c.createdAt) })]); })),
      ])])]),
      el('form', { class: 'card stack', onsubmit: function (e) { e.preventDefault(); act('POST', '/api/contacts', { name: f.name.value, email: f.email.value, phone: f.phone.value, source: f.source.value, emailOk: f.ok.checked }); } }, [
        el('h2', { text: 'Add a contact' }),
        el('div', { class: 'inline' }, [f.name, f.email, f.phone, f.source]),
        el('label', { class: 'check' }, [f.ok, 'They asked to hear from me, so Roster may send them follow-up emails']),
        el('div', {}, [el('button', { class: 'btn primary', type: 'submit', text: 'Add' })]),
      ]),
      el('form', { class: 'card stack', onsubmit: function (e) { e.preventDefault(); act('POST', '/api/contacts/import', { csv: csv.value, source: src.value, consent: consent.checked }, function (r) { csv.value = ''; return r.message + (r.import.skipped.length ? ' ' + r.import.skipped.slice(0, 3).join(' ') : ''); }); } }, [
        el('h2', { text: 'Import a CSV' }),
        el('p', { class: 'meta', text: 'From a spreadsheet, a sign-up sheet or another CRM. Roster reads name (or first and last name), email, phone, company and notes columns.' }),
        file, csv, field('Source', src),
        el('label', { class: 'check' }, [consent, 'These people agreed to hear from me by email. (Texts need each person\'s own consent, which they give on your page.)']),
        el('div', {}, [el('button', { class: 'btn primary', type: 'submit', text: 'Import' })]),
      ]),
    ]);
  }

  function contactPage(id) {
    var c = contactOf(id);
    if (!c) return el('div', {}, [head('Contact'), el('div', { class: 'card', text: 'This contact isn\'t here any more.' })]);
    var f = { name: el('input', { value: c.name }), email: el('input', { type: 'email', value: c.email }), phone: el('input', { value: c.phone }), company: el('input', { value: c.company }), emailOk: el('input', { type: 'checkbox', checked: c.emailOk }), smsOk: el('input', { type: 'checkbox', checked: c.smsOk }) };
    var note = el('textarea', { rows: 2, placeholder: 'Add a note' });
    var stage = el('select', { onchange: function () { act('POST', '/api/contacts/' + c.id + '/move', { stage: stage.value }); } }, S.stages.map(function (s) { return el('option', { value: s.id, selected: s.id === c.stage, text: s.name }); }));
    var subj = el('input', { placeholder: 'Subject' }), body = el('textarea', { rows: 4, placeholder: 'Hi {first_name}, ...' });
    var slot = el('select', {}, (ui.slots || []).map(function (s) { return el('option', { value: String(s.start), text: s.label }); }));
    var msgs = S.messages.filter(function (m) { return m.contact === c.id; });
    return el('div', {}, [
      head(c.name, [el('a', { class: 'btn', href: '#/contacts', text: 'All contacts' })]),
      el('div', { class: 'two-col top' }, [
        el('div', { class: 'stack' }, [
          el('div', { class: 'card stack' }, [
            el('div', { class: 'inline' }, [field('Stage', stage), el('span', { class: 'meta', text: 'Came from ' + c.source + (c.campaign ? ' (' + c.campaign + ')' : '') + ', ' + ago(c.createdAt) })]),
            c.call ? el('p', {}, [el('b', { text: 'Call: ' + c.call }), ' ', el('button', { class: 'btn small', type: 'button', text: 'Cancel the call', onclick: function () { if (window.confirm('Cancel this call? Roster doesn\'t tell them, so let them know yourself.')) act('POST', '/api/bookings/' + c.booking + '/cancel', {}); } })]) : null,
            c.unsub ? el('p', { class: 'bad-text', text: 'Stopped your emails. Roster won\'t email them again.' }) : null,
            c.stopTexts ? el('p', { class: 'bad-text', text: 'Replied STOP to your texts.' }) : null,
            el('div', { class: 'acts' }, [el('button', { class: 'btn', type: 'button', text: c.paused ? 'Start follow-ups again' : 'Pause follow-ups', onclick: function () { act('POST', '/api/contacts/' + c.id, { paused: !c.paused }); } }), el('button', { class: 'btn danger', type: 'button', text: 'Delete', onclick: function () { if (window.confirm('Delete ' + c.name + ' and their notes? This can\'t be undone.')) act('DELETE', '/api/contacts/' + c.id).then(function (r) { if (r) location.hash = '#/contacts'; }); } })]),
          ]),
          el('form', { class: 'card stack', onsubmit: function (e) { e.preventDefault(); act('POST', '/api/contacts/' + c.id, { name: f.name.value, email: f.email.value, phone: f.phone.value, company: f.company.value, emailOk: f.emailOk.checked, smsOk: f.smsOk.checked }); } }, [
            el('h2', { text: 'Details' }),
            el('div', { class: 'two-col' }, [field('Name', f.name), field('Company', f.company)]),
            el('div', { class: 'two-col' }, [field('Email', f.email), field('Mobile', f.phone)]),
            el('label', { class: 'check' }, [f.emailOk, 'May get follow-up emails']),
            el('label', { class: 'check' }, [f.smsOk, 'Agreed to texts' + (c.smsConsentAt ? ' (' + ago(c.smsConsentAt) + ')' : '')]),
            el('div', {}, [el('button', { class: 'btn primary', type: 'submit', text: 'Save' })]),
          ]),
          el('div', { class: 'card stack' }, [
            el('h2', { text: c.call ? 'Move the call' : 'Book a call' }),
            ui.slots ? el('div', { class: 'inline' }, [slot, el('button', { class: 'btn primary', type: 'button', text: 'Book', onclick: function () { act('POST', '/api/contacts/' + c.id + '/book', { start: Number(slot.value) }, function () { ui.slots = null; return 'Booked. Their follow-ups will go as set.'; }); } })]) : el('div', {}, [el('button', { class: 'btn', type: 'button', text: 'Show free times', onclick: async function () { try { ui.slots = (await call('GET', '/api/slots')).slots; render(); } catch (e) { toast(e.message); } } })]),
          ]),
        ]),
        el('div', { class: 'stack' }, [
          el('form', { class: 'card stack', onsubmit: function (e) { e.preventDefault(); act('POST', '/api/contacts/' + c.id, { note: note.value }); } }, [
            el('h2', { text: 'Notes' }), note, el('div', {}, [el('button', { class: 'btn', type: 'submit', text: 'Add note' })]),
            el('ul', { class: 'notes' }, c.notes.map(function (n) { return el('li', {}, [el('span', { class: 'meta', text: ago(n.at) }), el('p', { text: n.text })]); })),
          ]),
          c.email && !c.unsub ? el('form', { class: 'card stack', onsubmit: function (e) { e.preventDefault(); act('POST', '/api/contacts/' + c.id + '/email', { subject: subj.value, body: body.value }); } }, [el('h2', { text: 'Send an email' }), subj, body, el('div', {}, [el('button', { class: 'btn primary', type: 'submit', text: DEMO ? 'Send (demo, nothing goes)' : 'Send' })])]) : null,
          el('div', { class: 'card' }, [el('h2', { text: 'Messages' }), msgs.length ? el('ul', { class: 'msgs' }, msgs.map(msgRow)) : el('p', { class: 'meta', text: 'Nothing sent yet.' })]),
        ]),
      ]),
    ]);
  }
  function msgRow(m) {
    var c = contactOf(m.contact);
    return el('li', { class: 'msg' }, [el('div', { class: 'row' }, [el('b', { text: (m.channel === 'text' ? 'Text' : m.subject) + (c ? ' · ' + c.name : '') }), el('span', { class: 'status ' + m.status, text: STATUS[m.status] || m.status })]), el('span', { class: 'meta', text: 'To ' + m.to + ' · ' + ago(m.at) }), el('pre', { text: m.body }), m.error ? el('p', { class: 'bad-text', text: m.error }) : null]);
  }

  function pagesPage() {
    var kids = [head('Pages'), el('p', { class: 'meta', text: 'Share these links in your bio, ads, emails and posts. Add ?utm_source=instagram (or any name) to a link and Roster records where each lead came from.' })];
    S.pages.forEach(function (p) {
      var f = { slug: el('input', { value: p.slug }), headline: el('input', { value: p.headline }), subhead: el('textarea', { rows: 2, value: p.subhead }), cta: el('input', { value: p.cta }), booking: el('input', { type: 'checkbox', checked: p.booking }), on: el('input', { type: 'checkbox', checked: p.on }) };
      kids.push(el('div', { class: 'card stack' }, [
        el('div', { class: 'row' }, [el('div', {}, [el('h2', { text: p.headline }), el('a', { href: DEMO ? '#/pages' : p.url, target: DEMO ? null : '_blank', rel: 'noopener', text: DEMO ? '/p/' + p.slug : p.url })]), el('span', { class: 'meta', text: p.views + ' visits · ' + p.leads + ' forms · ' + pct(p.leads, p.views) })]),
        el('form', { class: 'stack', onsubmit: function (e) { e.preventDefault(); act('POST', '/api/pages/' + p.id, { slug: f.slug.value, headline: f.headline.value, subhead: f.subhead.value, cta: f.cta.value, booking: f.booking.checked, on: f.on.checked }); } }, [
          el('div', { class: 'two-col' }, [field('Address', f.slug, '/p/ and this'), field('Button', f.cta)]),
          field('Headline', f.headline), field('Under the headline', f.subhead),
          el('label', { class: 'check' }, [f.booking, 'Let people pick a time for a call']),
          el('label', { class: 'check' }, [f.on, 'The page is live']),
          el('div', { class: 'acts' }, [el('button', { class: 'btn primary', type: 'submit', text: 'Save' }), el('button', { class: 'btn', type: 'button', text: 'Preview and try it', onclick: async function () { try { ui.preview = await call('GET', '/api/pages/' + p.slug + '/preview'); render(); } catch (e) { toast(e.message); } } }), el('button', { class: 'btn danger', type: 'button', text: 'Remove', onclick: function () { if (window.confirm('Remove this page? Its link stops working.')) act('DELETE', '/api/pages/' + p.id); } })]),
        ]),
        ui.preview && ui.preview.page.id === p.id ? preview(ui.preview) : null,
      ]));
    });
    kids.push(el('div', {}, [el('button', { class: 'btn', type: 'button', text: 'Add another page', onclick: function () { act('POST', '/api/pages', { slug: 'page-' + (S.pages.length + 1), headline: 'Get in touch', cta: 'Send', booking: false }); } })]));
    return el('div', {}, kids);
  }
  function preview(v) {
    var p = v.page;
    var name = el('input', { placeholder: 'Your name' }), email = el('input', { type: 'email', placeholder: 'Email' }), phone = el('input', { placeholder: 'Mobile (optional)' }), texts = el('input', { type: 'checkbox' });
    var time = el('select', {}, v.times.slice(0, 40).map(function (t) { return el('option', { value: t.value, text: t.day + ', ' + t.time }); }));
    return el('div', { class: 'preview' }, [
      el('p', { class: 'meta', text: 'Preview' }),
      el('p', { class: 'biz', text: v.business }), el('h2', { text: p.headline }), p.subhead ? el('p', { text: p.subhead }) : null,
      el('form', { class: 'stack', onsubmit: function (e) {
        e.preventDefault();
        if (!DEMO) { toast('Open the page\'s link to try it for real.'); return; }
        act('POST', '/api/pages/' + p.slug + '/try', { name: name.value, email: email.value, phone: phone.value, texts: texts.checked ? 'yes' : '', time: p.booking ? time.value : '', utm_source: 'demo preview' }, function (r) { ui.preview = null; return r.message + ' Find them in the pipeline, with their welcome email in Messages.'; });
      } }, [p.booking ? field('Pick a time (' + v.tz.split('/').pop().replace(/_/g, ' ') + ' time)', time) : null, name, email, phone, v.textsReady || DEMO ? el('label', { class: 'check' }, [texts, 'Text me a reminder before my call. Reply STOP any time to stop texts.']) : null, el('div', {}, [el('button', { class: 'btn primary', type: 'submit', text: p.cta })])]),
    ]);
  }

  var TRIG = function (s) { return s.trigger === 'call' ? (s.hours < 0 ? (-s.hours) + ' hours before the call' : s.hours + ' hours after the call') : (s.hours ? s.hours + ' hours after' : 'When') + ' they enter ' + stageOf(s.trigger.slice(6)).name; };
  function stepForm(s) {
    var opts = S.stages.map(function (st) { return el('option', { value: 'enter:' + st.id, selected: s && s.trigger === 'enter:' + st.id, text: 'Entering ' + st.name }); }).concat([el('option', { value: 'call', selected: s && s.trigger === 'call', text: 'Around their booked call' })]);
    var f = { trigger: el('select', {}, opts), hours: el('input', { value: s ? String(s.hours) : '24', class: 'w90', inputmode: 'numeric' }), channel: el('select', {}, [el('option', { value: 'email', selected: !s || s.channel === 'email', text: 'Email' }), el('option', { value: 'text', selected: s && s.channel === 'text', text: 'Text' })]), subject: el('input', { value: s ? s.subject : '', placeholder: 'Subject (emails)' }), body: el('textarea', { rows: s && s.channel === 'text' ? 2 : 5, value: s ? s.body : '' }), on: el('input', { type: 'checkbox', checked: !s || s.on }) };
    return el('form', { class: 'stack', onsubmit: function (e) { e.preventDefault(); act('POST', s ? '/api/steps/' + s.id : '/api/steps', { trigger: f.trigger.value, hours: Number(f.hours.value), channel: f.channel.value, subject: f.subject.value, body: f.body.value, on: f.on.checked }); } }, [
      el('div', { class: 'inline' }, [field('When', f.trigger), field('Hours', f.hours, 'Before a call: use a minus, like -24'), field('Send', f.channel)]),
      f.subject, f.body,
      el('label', { class: 'check' }, [f.on, 'On']),
      el('div', { class: 'acts' }, [el('button', { class: 'btn primary', type: 'submit', text: s ? 'Save' : 'Add' }), s ? el('button', { class: 'btn danger', type: 'button', text: 'Remove', onclick: function () { act('DELETE', '/api/steps/' + s.id); } }) : null]),
    ]);
  }
  function stepsPage() {
    var kids = [head('Follow-ups'), el('p', { class: 'meta', text: 'Words in braces are filled in: {first_name}, {name}, {business}, {booking_link}, {call_time}, {signature}. Emails go only to people who agreed to hear from you, and each one ends with a link to stop them. Texts go only to people who ticked the box on your page.' })];
    S.steps.forEach(function (s) { kids.push(el('div', { class: 'card stack' + (s.on ? '' : ' off') }, [el('h2', { text: TRIG(s) + ': ' + (s.channel === 'text' ? 'a text' : s.subject) }), stepForm(s)])); });
    kids.push(el('div', { class: 'card stack' }, [el('h2', { text: 'Add a follow-up' }), stepForm(null)]));
    var rows = S.stages.map(function (st) {
      var name = el('input', { value: st.name }), kind = el('select', {}, Object.keys(KIND).map(function (k) { return el('option', { value: k, selected: k === st.kind, text: KIND[k] }); }));
      return { id: st.id, name: name, kind: kind, row: el('div', { class: 'inline' }, [name, kind]) };
    });
    var extra = el('input', { placeholder: 'Add a stage' });
    kids.push(el('form', { class: 'card stack', onsubmit: function (e) { e.preventDefault(); var list = rows.map(function (r) { return { id: r.id, name: r.name.value, kind: r.kind.value }; }).filter(function (r) { return r.name.trim(); }); if (extra.value.trim()) list.splice(list.length - 2 > 0 ? list.length - 2 : list.length, 0, { name: extra.value, kind: 'open' }); act('POST', '/api/stages', { stages: list }); } }, [
      el('h2', { text: 'Stages' }), el('p', { class: 'meta', text: 'Empty a name to remove a stage. People in it move to the first open stage.' }),
    ].concat(rows.map(function (r) { return r.row; })).concat([extra, el('div', {}, [el('button', { class: 'btn primary', type: 'submit', text: 'Save the stages' })])])));
    return el('div', {}, kids);
  }

  function messagesPage() {
    return el('div', {}, [head('Messages'), el('p', { class: 'meta', text: DEMO ? 'In the demo nothing is sent. These show what would have gone.' : 'Every email and text Roster sent, newest first.' }), el('div', { class: 'card' }, [S.messages.length ? el('ul', { class: 'msgs' }, S.messages.slice(0, 100).map(msgRow)) : el('p', { class: 'meta', text: 'Nothing yet.' })])]);
  }

  function reportsPage() {
    var r = S.report;
    var table = function (rows, first) { return el('div', { class: 'table-wrap' }, [el('table', {}, [el('thead', {}, [el('tr', {}, [first, 'Leads', 'Booked a call', 'Won', 'Lost', 'Won of leads'].map(function (h, i) { return el('th', { class: i ? 'num' : '', text: h }); }))]), el('tbody', {}, rows.map(function (x) { return el('tr', {}, [el('td', { text: x.source || x.month }), el('td', { class: 'num', text: String(x.leads) }), el('td', { class: 'num', text: String(x.booked) }), el('td', { class: 'num', text: String(x.won) }), el('td', { class: 'num', text: String(x.lost) }), el('td', { class: 'num', text: pct(x.won, x.leads) })]); }))])]); };
    var max = Math.max.apply(null, r.sources.map(function (x) { return x.leads; }).concat([1]));
    return el('div', {}, [head('Reports'),
      el('div', { class: 'card' }, [el('h2', { text: 'Where your leads come from' }), el('div', { class: 'bars' }, r.sources.map(function (x) { var w = Math.round((x.leads / max) * 20) * 5; return el('div', { class: 'bar-row' }, [el('span', { text: x.source }), el('div', { class: 'bar' }, [el('i', { class: 'w' + w }), el('i', { class: 'won w' + Math.round((x.won / max) * 20) * 5 })]), el('span', { class: 'meta', text: x.leads + ' leads, ' + x.won + ' won' })]); })), table(r.sources, 'Source')]),
      el('div', { class: 'card' }, [el('h2', { text: 'By month' }), table(r.months, 'Month')]),
      el('div', { class: 'card' }, [el('h2', { text: 'Pages' }), el('ul', { class: 'plain' }, r.pages.map(function (p) { return el('li', { text: '/p/' + p.slug + ': ' + p.views + ' visits, ' + p.leads + ' forms (' + (p.rate === null ? '–' : p.rate + '%') + ')' }); }))]),
    ]);
  }

  function settingsPage() {
    var s = S.settings, h = s.hours;
    var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var b = { business: el('input', { value: s.business }), colour: el('input', { value: s.colour, class: 'w140' }), replyTo: el('input', { type: 'email', value: s.replyTo }), signature: el('textarea', { rows: 2, value: s.signature }) };
    var hf = { tz: el('input', { value: h.tz }), from: el('input', { value: h.from, class: 'w90' }), to: el('input', { value: h.to, class: 'w90' }), length: el('input', { value: String(h.length), class: 'w90' }), buffer: el('input', { value: String(h.buffer), class: 'w90' }), notice: el('input', { value: String(h.noticeHours), class: 'w90' }), horizon: el('input', { value: String(h.horizonDays), class: 'w90' }), days: DAYS.map(function (d, i) { return el('input', { type: 'checkbox', checked: h.days.indexOf(i) >= 0 }); }), busy: el('input', { placeholder: s.busyUrlSet ? 'Saved. Paste a new one to change it, or a space to remove it.' : 'https://…/basic.ics' }) };
    var m = { host: el('input', { value: s.mail.host, placeholder: 'smtp.example.com' }), port: el('input', { value: String(s.mail.port), class: 'w90' }), user: el('input', { value: s.mail.user }), pass: el('input', { type: 'password', autocomplete: 'off', placeholder: s.mail.passSet ? 'Saved. Type a new one to change it.' : 'Password or app password' }), from: el('input', { value: s.mail.from, placeholder: 'Jo at Brightpath <jo@brightpath.example>' }) };
    var t = { sid: el('input', { value: s.twilio.sid, placeholder: 'AC…' }), token: el('input', { type: 'password', autocomplete: 'off', placeholder: s.twilio.tokenSet ? 'Saved. Paste a new one to change it.' : 'Auth token' }), from: el('input', { value: s.twilio.from, placeholder: '+14165550100' }) };
    return el('div', {}, [head('Settings'),
      el('form', { class: 'card stack', onsubmit: function (e) { e.preventDefault(); act('POST', '/api/settings', { business: b.business.value, colour: b.colour.value, replyTo: b.replyTo.value, signature: b.signature.value }); } }, [el('h2', { text: 'Your business' }), el('div', { class: 'two-col' }, [field('Name', b.business), field('Colour on your pages', b.colour, 'A hex code')]), el('div', { class: 'two-col' }, [field('Replies go to', b.replyTo), field('Signature', b.signature, 'Fills {signature}')]), el('div', {}, [el('button', { class: 'btn primary', type: 'submit', text: 'Save' })])]),
      el('form', { class: 'card stack', onsubmit: function (e) { e.preventDefault(); var days = []; hf.days.forEach(function (x, i) { if (x.checked) days.push(i); }); var body = { hours: { tz: hf.tz.value, from: hf.from.value, to: hf.to.value, length: Number(hf.length.value), buffer: Number(hf.buffer.value), noticeHours: Number(hf.notice.value), horizonDays: Number(hf.horizon.value), days: days } }; if (hf.busy.value) body.busyUrl = hf.busy.value.trim(); act('POST', '/api/settings', body); } }, [
        el('h2', { text: 'When people can book' }),
        el('div', { class: 'inline' }, [field('Time zone', hf.tz), field('From', hf.from), field('To', hf.to), field('Call minutes', hf.length), field('Gap between calls', hf.buffer, 'Minutes')]),
        el('div', { class: 'inline days' }, DAYS.map(function (d, i) { return el('label', { class: 'check' }, [hf.days[i], d]); })),
        el('div', { class: 'inline' }, [field('Notice', hf.notice, 'Hours ahead, at least'), field('Up to', hf.horizon, 'Days ahead')]),
        field('Your calendar\'s secret address (optional)', hf.busy, 'Busy times in it can\'t be booked. In Google Calendar: Settings, your calendar, "Secret address in iCal format".'),
        S.feedUrl && !DEMO ? el('p', { class: 'meta' }, ['Add your bookings to your calendar app by subscribing to: ', el('code', { text: S.feedUrl })]) : null,
        el('div', {}, [el('button', { class: 'btn primary', type: 'submit', text: 'Save' })]),
      ]),
      el('form', { class: 'card stack', onsubmit: function (e) { e.preventDefault(); act('POST', '/api/settings', { mail: { host: m.host.value, port: Number(m.port.value), user: m.user.value, pass: m.pass.value || undefined, from: m.from.value } }); } }, [
        el('div', { class: 'row' }, [el('h2', { text: 'Email' }), el('span', { class: 'status ' + (S.mailReady ? 'sent' : 'failed'), text: S.mailReady ? 'Set up' : 'Not set up' })]),
        el('p', { class: 'meta', text: 'Roster sends through your own mail account (SMTP), so emails come from you. Use your provider\'s SMTP details; with Gmail or Outlook, make an app password.' }),
        el('div', { class: 'inline' }, [field('Server', m.host), field('Port', m.port)]),
        el('div', { class: 'two-col' }, [field('User name', m.user), field('Password', m.pass)]),
        field('From', m.from),
        el('div', { class: 'acts' }, [el('button', { class: 'btn primary', type: 'submit', text: 'Save' }), S.mailReady ? el('button', { class: 'btn danger', type: 'button', text: 'Remove', onclick: function () { act('DELETE', '/api/settings/mail'); } }) : null]),
      ]),
      el('form', { class: 'card stack', onsubmit: function (e) { e.preventDefault(); act('POST', '/api/settings', { twilio: { sid: t.sid.value, token: t.token.value || undefined, from: t.from.value } }); } }, [
        el('div', { class: 'row' }, [el('h2', { text: 'Texts' }), el('span', { class: 'status ' + (S.textReady ? 'sent' : 'failed'), text: S.textReady ? 'Set up' : 'Not set up' })]),
        el('p', { class: 'meta', text: 'Texts go through your Twilio account. In the US and Canada, register your number for business texting (A2P 10DLC) in Twilio first, or carriers may block them.' }),
        el('div', { class: 'inline' }, [field('Account SID', t.sid), field('Auth token', t.token), field('From', t.from, 'A number, or a messaging service SID')]),
        el('div', { class: 'acts' }, [el('button', { class: 'btn primary', type: 'submit', text: 'Save' }), S.textReady ? el('button', { class: 'btn danger', type: 'button', text: 'Remove', onclick: function () { act('DELETE', '/api/settings/twilio'); } }) : null]),
      ]),
    ]);
  }
  function logsPage() {
    return el('div', {}, [head('Logs'), el('div', { class: 'card table-wrap' }, [S.logs.length ? el('table', {}, [el('tbody', {}, S.logs.map(function (l) { return el('tr', {}, [el('td', { class: 'meta', text: ago(l.at) }), el('td', {}, [el('span', { class: 'badge ' + (l.level === 'ok' ? 'ok' : 'wait'), text: l.level })]), el('td', { text: l.text })]); }))]) : el('p', { class: 'meta', text: 'Nothing yet.' })])]);
  }

  function showLogin() { $('shell').hidden = true; $('login').hidden = false; $('login-password').focus(); }
  $('login-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Roster': '1' }, body: JSON.stringify({ password: $('login-password').value }) });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) { $('login-error').textContent = data.error || 'That didn\'t work.'; return; }
    $('login').hidden = true;
    start();
  });
  window.addEventListener('hashchange', function () { ui.preview = null; ui.slots = null; render(); $('main').focus(); });
  async function start() {
    try { if (DEMO) await demoSetup(); else await call('GET', '/api/state'); render(); } catch (e) { if (!$('login').hidden) return; toast(e.message); }
  }
  start();
})();
