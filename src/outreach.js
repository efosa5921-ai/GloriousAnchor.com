/* Know Jesus, the prayer clock, testimonies and events: what happens in the browser. Pages: scripts/lib/outreach.js. */
(() => {
  const P = window.REACH || {}; const $ = (id) => document.getElementById(id); const H = 3600e3; const say = P.say || {};
  const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const get = async (path) => { const r = await fetch(P.bridge + path); if (!r.ok) throw new Error(); return r.json(); };

  // ---- the form ----
  const form = $('careForm');
  if (form) {
    const f = form.elements; const out = form.querySelector('.reach__say'); const send = form.querySelector('button[type=submit]');
    const tell = (text, wrong, at) => { out.textContent = text; out.className = `reach__say${text ? (wrong ? ' is-wrong' : ' is-good') : ''}`; for (const x of form.querySelectorAll('[aria-invalid]')) x.removeAttribute('aria-invalid'); (at ? at.closest('label') || at : send).after(out); if (at) { at.setAttribute('aria-invalid', 'true'); at.focus(); } };
    $('prayed')?.addEventListener('click', () => { f.kind.value = 'decision'; });
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); if (send.disabled) return;
      const kind = f.kind.value;
      if (kind !== 'decision' && f.text.value.trim().length < 5) return tell(say.needText, true, f.text);
      if (!f.name.value.trim()) return tell(say.needName, true, f.name);
      if (!f.agree.checked) return tell(say.needAgree, true, f.agree);
      send.disabled = true; send.textContent = say.sending; tell('');
      try {
        const r = await fetch(`${P.bridge}/care`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, name: f.name.value, country: f.country.value, contact: f.contact.value, text: f.text.value, anon: Boolean(f.anon?.checked), agree: true, website: f.website.value }) });
        const a = await r.json().catch(() => ({}));
        if (r.ok && a.ok) { form.reset(); tell(say[{ decision: 'thanksDecision', prayer: 'thanksPrayer', testimony: 'thanksTestimony' }[kind]], false); } else tell((document.documentElement.lang === 'en' && a.message) || say.fail, true);
      } catch { tell(say.fail, true); }
      send.disabled = false; send.textContent = say.send;
    });
  }

  // ---- 21 days in John: kept on this device ----
  const plan = $('planList');
  if (plan) {
    const KEY = 'ga-john'; let done = []; try { done = JSON.parse(localStorage.getItem(KEY)) || []; } catch { /* private browsing */ }
    for (const box of plan.querySelectorAll('input')) {
      const n = Number(box.dataset.day); box.checked = done.includes(n);
      box.addEventListener('change', () => { done = done.filter((x) => x !== n); if (box.checked) done.push(n); try { localStorage.setItem(KEY, JSON.stringify(done)); } catch { /* not kept */ } });
    }
  }

  // ---- testimonies ----
  const stories = $('stories');
  if (stories) {
    get('/testimonies').then(({ list }) => {
      if (!list.length) return stories.replaceChildren(make('p', 'reach__empty', 'No testimonies here yet. Yours could be the first.'));
      stories.replaceChildren(...list.map((x) => {
        const card = make('article', 'reach__story');
        card.append(...x.text.split('\n').filter((t) => t.trim()).map((t) => make('p', '', t)));
        card.append(make('p', 'reach__by', [x.name || 'A believer', x.country, new Date(x.at).toLocaleDateString([], { month: 'long', year: 'numeric' })].filter(Boolean).join(' · ')));
        return card;
      }));
    }).catch(() => stories.replaceChildren(make('p', 'reach__empty', 'We could not load the testimonies. Please check your connection and reload the page.')));
  }

  // ---- events ----
  const events = $('events');
  if (events) {
    for (const t of document.querySelectorAll('[data-local]')) t.textContent = new Date(t.dateTime).toLocaleString([], { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
    for (const d of document.querySelectorAll('[data-at]')) { const w = new Date(d.dataset.at); d.replaceChildren(make('span', '', w.getDate()), w.toLocaleDateString([], { month: 'short' })); }
    for (const s of document.querySelectorAll('.event__in[data-day]')) { const [y, m, d] = s.dataset.day.split('-').map(Number); const now = new Date(); const n = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5); s.textContent = n > 1 ? `in ${n} days` : n === 1 ? 'tomorrow' : n === 0 ? 'today' : ''; }
    for (const e of events.querySelectorAll('.event')) if (new Date(e.dataset.end) < new Date()) e.remove();
    if (!events.children.length || !events.querySelector('.event')) $('noEvents').hidden = false;
  }

  // ---- the prayer clock ----
  const face = $('clockFace');
  if (face) {
    let W = null; const svg = (tag, at) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(at)) n.setAttribute(k, v); return n; };
    const begun = (t) => Math.floor((t - W.first * H) / (W.length * H)) * W.length * H + W.first * H;
    const kept = (t) => { const d = new Date(begun(t)); return W.kept.includes(`${d.getUTCDay()}-${String(d.getUTCHours()).padStart(2, '0')}`); };
    const midnight = (ahead = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + ahead); return d; };
    const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const hours = (d) => Array.from({ length: 48 }, (_, i) => kept(+d + i * H / 2)); // half hours, for the time zones that need them
    const count = (d) => { const n = hours(d).filter(Boolean).length / 2; return `${n} of 24 hours`; };
    const point = (turn, r) => { const a = turn * 2 * Math.PI - Math.PI / 2; return [160 + r * Math.cos(a), 160 + r * Math.sin(a)]; };
    const draw = () => {
      const now = Date.now(); const today = midnight(); const parts = [];
      for (let i = 0; i < 96; i++) { const [x1, y1] = point((i + .5) / 96, 112); const [x2, y2] = point((i + .5) / 96, 142); parts.push(svg('line', { x1, y1, x2, y2, class: kept(+today + i * H / 4) ? 'is-kept' : 'is-free' })); }
      for (const [h, words] of [[0, '12 AM'], [6, '6 AM'], [12, '12 PM'], [18, '6 PM']]) { const [x, y] = point(h / 24, 90); const t = svg('text', { x, y: y + 4, 'text-anchor': 'middle' }); t.textContent = words; parts.push(t); }
      const d = new Date(now); const turn = (d.getHours() + d.getMinutes() / 60) / 24; const [x1, y1] = point(turn, 104); const [x2, y2] = point(turn, 152);
      parts.push(svg('line', { x1, y1, x2, y2, class: 'clock__hand' })); const [cx, cy] = point(turn, 152); parts.push(svg('circle', { cx, cy, r: 6, class: 'clock__dot' }));
      const time = svg('text', { x: 160, y: 168, 'text-anchor': 'middle', class: 'clock__time' }); time.textContent = clock(now); parts.push(time);
      face.replaceChildren(...parts); face.setAttribute('aria-label', `Today: ${count(today)} have somebody praying`);
      const on = kept(now); let t = begun(now) + W.length * H; const week = now + 7 * 24 * H; while (t < week && kept(t) === on) t += W.length * H;
      $('clockNow').textContent = on ? (t < week ? `This hour is covered, until ${clock(t)}.` : 'This hour is covered.') : 'Nobody has this hour yet.';
      $('clockToday').textContent = `${on || t >= week ? '' : `The next covered time begins ${new Date(t).toLocaleDateString() === new Date(now).toLocaleDateString() ? 'today' : new Date(t).toLocaleDateString([], { weekday: 'long' })} at ${clock(t)}. `}Today, ${count(today)} are covered.`;
      const zone = (Intl.DateTimeFormat().resolvedOptions().timeZone || '').split('/').pop().replace(/_/g, ' '); $('clockZone').textContent = `Shown on your own clock${zone ? ` (${zone})` : ''}.`;
      $('clockWeek').replaceChildren(...Array.from({ length: 7 }, (_, i) => {
        const day = midnight(i); const row = make('div', 'clock__row'); const strip = make('div', 'clock__strip'); strip.setAttribute('aria-hidden', 'true');
        strip.append(...hours(day).map((k) => make('i', k ? 'is-kept' : '')));
        row.append(make('strong', '', i ? day.toLocaleDateString([], { weekday: 'long' }) : 'Today'), strip, make('span', '', count(day))); return row;
      }));
    };
    const fail = (text) => { $('clockNow').textContent = text; };
    get('/watch').then((w) => { if (!w.open) return fail('The prayer altar is not open just now.'); W = w.hours ? { length: 1, first: 0, kept: w.hours } : w; draw(); setInterval(draw, 30e3); }).catch(() => fail('We could not load the hours. Please check your connection and reload the page.'));
  }
})();
