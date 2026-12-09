/* Hawke — Drone Pilot Logbook
 * All data is stored locally on the device (localStorage). No server, no account.
 */
(() => {
  'use strict';

  // ---------------------------------------------------------------------------
  // Storage
  // ---------------------------------------------------------------------------
  const STORAGE_KEY = 'hawke.logbook.v1';
  const SCHEMA_VERSION = 1;

  const PURPOSES = ['Recreational', 'Training', 'Photography / Video', 'Inspection', 'Survey / Mapping', 'Commercial', 'Search & Rescue', 'Test flight', 'Other'];
  const CONDITIONS = ['Clear', 'Partly cloudy', 'Overcast', 'Haze', 'Light rain', 'Windy', 'Night'];
  const DRONE_STATUS = ['Active', 'In maintenance', 'Retired'];

  function emptyData() {
    return { version: SCHEMA_VERSION, pilot: {}, drones: [], flights: [], timer: null };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return emptyData();
      return normalize(JSON.parse(raw));
    } catch (e) {
      console.error('Failed to load data', e);
      return emptyData();
    }
  }

  function normalize(d) {
    const base = emptyData();
    if (!d || typeof d !== 'object') return base;
    return {
      version: SCHEMA_VERSION,
      pilot: d.pilot && typeof d.pilot === 'object' ? d.pilot : {},
      drones: Array.isArray(d.drones) ? d.drones : [],
      flights: Array.isArray(d.flights) ? d.flights : [],
      timer: d.timer || null,
    };
  }

  let db = load();

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch (e) {
      toast('Could not save — storage full?');
      console.error(e);
    }
  }

  // Ask the browser not to evict our data.
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persisted().then((p) => { if (!p) navigator.storage.persist(); }).catch(() => {});
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const view = $('#view');

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const pad = (n) => String(n).padStart(2, '0');

  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const timeHM = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const dateISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseDate = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };

  function fmtDuration(mins) {
    mins = Math.round(Number(mins) || 0);
    const h = Math.floor(mins / 60), m = mins % 60;
    return h ? `${h}h ${pad(m)}m` : `${m}m`;
  }
  const fmtHours = (mins) => (mins / 60).toFixed(1);
  const fmtDate = (s, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => parseDate(s).toLocaleDateString(undefined, opts);

  function minutesBetween(t1, t2) {
    if (!t1 || !t2) return null;
    const [h1, m1] = t1.split(':').map(Number);
    const [h2, m2] = t2.split(':').map(Number);
    let diff = (h2 * 60 + m2) - (h1 * 60 + m1);
    if (diff < 0) diff += 24 * 60; // landed after midnight
    return diff;
  }

  function daysUntil(isoDate) {
    if (!isoDate) return null;
    const ms = parseDate(isoDate) - parseDate(todayISO());
    return Math.round(ms / 86400000);
  }

  const droneById = (id) => db.drones.find((d) => d.id === id);
  const droneName = (id) => { const d = droneById(id); return d ? d.name : 'Unknown aircraft'; };
  const sortedFlights = () => [...db.flights].sort((a, b) => (b.date + (b.takeoff || '')).localeCompare(a.date + (a.takeoff || '')));

  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  function getPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error('Geolocation not supported'));
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }),
        (err) => reject(err),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
      );
    });
  }

  function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function setTitle(t) { $('#page-title').textContent = t; document.title = `${t} · Hawke`; }

  function option(value, label, selected) {
    return `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(label)}</option>`;
  }

  // ---------------------------------------------------------------------------
  // Stats
  // ---------------------------------------------------------------------------
  function computeStats() {
    const flights = db.flights;
    const totalMins = flights.reduce((s, f) => s + (Number(f.duration) || 0), 0);
    const now = new Date();
    const monthKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
    const monthMins = flights.filter((f) => f.date.startsWith(monthKey)).reduce((s, f) => s + (Number(f.duration) || 0), 0);
    const since90 = dateISO(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 90));
    const recent90 = flights.filter((f) => f.date >= since90).length;
    const longest = flights.reduce((m, f) => Math.max(m, Number(f.duration) || 0), 0);
    const byDrone = {};
    for (const f of flights) {
      byDrone[f.droneId] = byDrone[f.droneId] || { mins: 0, count: 0 };
      byDrone[f.droneId].mins += Number(f.duration) || 0;
      byDrone[f.droneId].count += 1;
    }
    const last = sortedFlights()[0];
    return { totalMins, monthMins, recent90, longest, byDrone, last, count: flights.length };
  }

  // ---------------------------------------------------------------------------
  // Views
  // ---------------------------------------------------------------------------
  let tick;

  function renderDashboard(params) {
    setTitle('Dashboard');
    const s = computeStats();
    const p = db.pilot;
    const alerts = [];

    const licDays = daysUntil(p.licenseExpiry);
    if (licDays !== null && licDays < 0) alerts.push(`<div class="alert alert-danger">Your pilot certificate expired on ${esc(fmtDate(p.licenseExpiry))}.</div>`);
    else if (licDays !== null && licDays <= 60) alerts.push(`<div class="alert alert-warn">Your pilot certificate expires in ${licDays} day${licDays === 1 ? '' : 's'}.</div>`);
    const insDays = daysUntil(p.insuranceExpiry);
    if (insDays !== null && insDays < 0) alerts.push(`<div class="alert alert-danger">Your insurance expired on ${esc(fmtDate(p.insuranceExpiry))}.</div>`);
    else if (insDays !== null && insDays <= 30) alerts.push(`<div class="alert alert-warn">Your insurance expires in ${insDays} day${insDays === 1 ? '' : 's'}.</div>`);
    for (const d of db.drones) {
      const rd = daysUntil(d.registrationExpiry);
      if (d.status !== 'Retired' && rd !== null && rd <= 30) {
        alerts.push(`<div class="alert ${rd < 0 ? 'alert-danger' : 'alert-warn'}">Registration for <b>${esc(d.name)}</b> ${rd < 0 ? 'has expired' : `expires in ${rd} day${rd === 1 ? '' : 's'}`}.</div>`);
      }
    }

    const droneRows = Object.entries(s.byDrone)
      .sort((a, b) => b[1].mins - a[1].mins)
      .map(([id, v]) => {
        const pct = s.totalMins ? Math.max(2, Math.round((v.mins / s.totalMins) * 100)) : 0;
        return `<div class="bar-row"><span>${esc(droneName(id))}</span><span class="muted">${fmtDuration(v.mins)} · ${v.count} flight${v.count === 1 ? '' : 's'}</span><div class="bar"><span style="width:${pct}%"></span></div></div>`;
      }).join('');

    const recent = sortedFlights().slice(0, 5);

    view.innerHTML = `
      ${p.name ? '' : `<div class="alert alert-warn">Welcome to Hawke! <a href="#/settings">Set up your pilot profile</a> and <a href="#/drones/new">add an aircraft</a> to get started.</div>`}
      ${alerts.join('')}
      <div id="timer-card"></div>

      <h2>Totals</h2>
      <div class="stats">
        <div class="stat"><div class="value">${fmtHours(s.totalMins)}</div><div class="label">Total hours</div></div>
        <div class="stat"><div class="value">${s.count}</div><div class="label">Flights</div></div>
        <div class="stat"><div class="value">${fmtHours(s.monthMins)}</div><div class="label">Hours this month</div></div>
        <div class="stat"><div class="value">${s.recent90}</div><div class="label">Flights, last 90 days</div></div>
      </div>

      ${droneRows ? `<h2>Time by aircraft</h2><div class="card">${droneRows}</div>` : ''}

      <h2>Recent flights</h2>
      ${recent.length ? `<ul class="list">${recent.map(flightRow).join('')}</ul>
        ${db.flights.length > 5 ? '<p style="text-align:center"><a href="#/flights">View all flights →</a></p>' : ''}`
        : `<div class="card empty"><p>No flights logged yet.</p><a class="btn btn-primary" href="#/flights/new">Log your first flight</a></div>`}
    `;
    renderTimerCard();
    if (params.get('start') === '1' && !db.timer) startTimer();
  }

  function renderTimerCard() {
    const el = $('#timer-card');
    if (!el) return;
    clearInterval(tick);
    const t = db.timer;
    if (!t) {
      const active = db.drones.filter((d) => d.status !== 'Retired');
      el.innerHTML = `
        <div class="card timer">
          <div>
            <div class="muted" style="font-size:.85rem">Flight timer</div>
            <div class="clock">00:00:00</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            ${active.length > 1 ? `<select id="timer-drone" aria-label="Aircraft" style="width:auto">${active.map((d) => option(d.id, d.name, d.id === db.pilot.lastDroneId)).join('')}</select>` : ''}
            <button class="btn btn-amber" id="start-btn">Take off</button>
          </div>
        </div>`;
      $('#start-btn').onclick = startTimer;
      return;
    }
    el.innerHTML = `
      <div class="card timer live">
        <div>
          <div class="muted" style="font-size:.85rem"><span class="live-dot"></span>In flight · ${esc(t.droneId ? droneName(t.droneId) : 'No aircraft')} · since ${esc(timeHM(new Date(t.start)))}</div>
          <div class="clock" id="clock">00:00:00</div>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-sm btn-danger" id="cancel-btn">Cancel</button>
          <button class="btn btn-primary" id="land-btn">Land</button>
        </div>
      </div>`;
    const clock = $('#clock');
    const update = () => {
      const secs = Math.max(0, Math.floor((Date.now() - new Date(t.start)) / 1000));
      clock.textContent = `${pad(Math.floor(secs / 3600))}:${pad(Math.floor((secs % 3600) / 60))}:${pad(secs % 60)}`;
    };
    update();
    tick = setInterval(update, 1000);
    $('#land-btn').onclick = landTimer;
    $('#cancel-btn').onclick = () => {
      if (!confirm('Discard the running flight timer?')) return;
      db.timer = null; save(); renderTimerCard();
    };
  }

  function startTimer() {
    const sel = $('#timer-drone');
    const active = db.drones.filter((d) => d.status !== 'Retired');
    const droneId = sel ? sel.value : (active[0] && active[0].id) || '';
    db.timer = { start: new Date().toISOString(), droneId };
    save();
    renderTimerCard();
    toast('Timer started — fly safe!');
    getPosition().then((pos) => {
      if (db.timer && db.timer.start) { db.timer.lat = pos.lat; db.timer.lng = pos.lng; save(); }
    }).catch(() => {});
  }

  function landTimer() {
    const t = db.timer;
    if (!t) return;
    const start = new Date(t.start);
    const end = new Date();
    const mins = Math.max(1, Math.round((end - start) / 60000));
    sessionStorage.setItem('hawke.prefill', JSON.stringify({
      date: dateISO(start), takeoff: timeHM(start), landing: timeHM(end), duration: mins,
      droneId: t.droneId, lat: t.lat ?? '', lng: t.lng ?? '',
    }));
    db.timer = null;
    save();
    clearInterval(tick);
    location.hash = '#/flights/new?from=timer';
  }

  function flightRow(f) {
    const d = parseDate(f.date);
    return `<li><a class="row" href="#/flights/${encodeURIComponent(f.id)}">
      <div class="date-chip"><b>${d.getDate()}</b><small>${esc(d.toLocaleDateString(undefined, { month: 'short' }))}</small></div>
      <div class="main">
        <div class="title">${esc(f.location || 'Unnamed location')}</div>
        <div class="sub">${esc(droneName(f.droneId))} · ${esc(f.purpose || '')}${f.incident ? ' · <span class="badge badge-danger">Incident</span>' : ''}</div>
      </div>
      <div class="end">${fmtDuration(f.duration)}${f.takeoff ? `<small>${esc(f.takeoff)}</small>` : ''}</div>
    </a></li>`;
  }

  // ---- Flights list ----
  const listState = { q: '', drone: '' };

  function renderFlights() {
    setTitle('Flights');
    if (!db.flights.length) {
      view.innerHTML = `<div class="card empty"><p>Your logbook is empty.</p><a class="btn btn-primary" href="#/flights/new">Log a flight</a></div>`;
      return;
    }
    view.innerHTML = `
      <div class="toolbar">
        <input type="search" id="q" placeholder="Search location, notes…" value="${esc(listState.q)}" aria-label="Search flights">
        <select id="fd" aria-label="Filter by aircraft">
          ${option('', 'All aircraft', !listState.drone)}
          ${db.drones.map((d) => option(d.id, d.name, d.id === listState.drone)).join('')}
        </select>
      </div>
      <div id="flight-results"></div>`;
    const draw = () => {
      const q = listState.q.trim().toLowerCase();
      const items = sortedFlights().filter((f) => {
        if (listState.drone && f.droneId !== listState.drone) return false;
        if (!q) return true;
        return [f.location, f.notes, f.purpose, droneName(f.droneId), f.date, f.incidentNotes].join(' ').toLowerCase().includes(q);
      });
      if (!items.length) { $('#flight-results').innerHTML = '<div class="empty">No matching flights.</div>'; return; }
      const groups = new Map();
      for (const f of items) {
        const key = f.date.slice(0, 7);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(f);
      }
      $('#flight-results').innerHTML = [...groups].map(([key, fl]) => {
        const mins = fl.reduce((s, f) => s + (Number(f.duration) || 0), 0);
        const label = parseDate(key + '-01').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
        return `<div class="group-head"><span>${esc(label)}</span><span>${fl.length} · ${fmtDuration(mins)}</span></div><ul class="list">${fl.map(flightRow).join('')}</ul>`;
      }).join('');
    };
    $('#q').addEventListener('input', (e) => { listState.q = e.target.value; draw(); });
    $('#fd').addEventListener('change', (e) => { listState.drone = e.target.value; draw(); });
    draw();
  }

  // ---- Flight detail ----
  function renderFlightDetail(id) {
    const f = db.flights.find((x) => x.id === id);
    if (!f) return notFound();
    setTitle('Flight');
    const row = (k, v) => (v === '' || v === undefined || v === null ? '' : `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`);
    const hasCoords = f.lat !== '' && f.lat != null && f.lng !== '' && f.lng != null;
    view.innerHTML = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
          <div>
            <div style="font-size:1.25rem;font-weight:700">${esc(f.location || 'Unnamed location')}</div>
            <div class="muted">${esc(fmtDate(f.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</div>
          </div>
          <div style="font-size:1.5rem;font-weight:700;font-variant-numeric:tabular-nums">${fmtDuration(f.duration)}</div>
        </div>
        ${f.incident ? '<div class="spacer"></div><span class="badge badge-danger">Incident reported</span>' : ''}
      </div>
      <div class="card">
        <dl class="kv">
          ${row('Aircraft', droneName(f.droneId))}
          ${row('Purpose', f.purpose)}
          ${row('Take-off', f.takeoff)}
          ${row('Landing', f.landing)}
          ${row('Flight mode', f.mode)}
          ${row('Max altitude', f.maxAlt ? `${f.maxAlt} m AGL` : '')}
          ${row('Max distance', f.maxDist ? `${f.maxDist} m` : '')}
          ${row('Batteries used', f.batteries)}
          ${row('Conditions', f.conditions)}
          ${row('Wind', f.wind ? `${f.wind} km/h` : '')}
          ${row('Temperature', f.temp !== '' && f.temp != null ? `${f.temp} °C` : '')}
          ${row('Airspace', f.airspace)}
          ${row('Authorization', f.authorization)}
          ${row('Visual observer', f.observer)}
          ${hasCoords ? `<dt>Coordinates</dt><dd><a href="https://www.openstreetmap.org/?mlat=${encodeURIComponent(f.lat)}&mlon=${encodeURIComponent(f.lng)}#map=15/${encodeURIComponent(f.lat)}/${encodeURIComponent(f.lng)}" target="_blank" rel="noopener">${esc(f.lat)}, ${esc(f.lng)}</a></dd>` : ''}
        </dl>
      </div>
      ${f.preflight ? `<div class="card"><span class="badge badge-ok">✓ Pre-flight checklist completed</span></div>` : ''}
      ${f.incident && f.incidentNotes ? `<h2>Incident</h2><div class="card"><p class="notes">${esc(f.incidentNotes)}</p></div>` : ''}
      ${f.notes ? `<h2>Notes</h2><div class="card"><p class="notes">${esc(f.notes)}</p></div>` : ''}
      <div class="actions">
        <a class="btn" href="#/flights/${encodeURIComponent(f.id)}/edit">Edit</a>
        <button class="btn" id="dup">Duplicate</button>
      </div>`;
    $('#dup').onclick = () => {
      const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = f;
      sessionStorage.setItem('hawke.prefill', JSON.stringify({ ...rest, date: todayISO(), takeoff: '', landing: '', duration: '', incident: false, incidentNotes: '' }));
      location.hash = '#/flights/new?from=dup';
    };
  }

  // ---- Flight form ----
  function renderFlightForm(id, params) {
    const editing = id ? db.flights.find((x) => x.id === id) : null;
    if (id && !editing) return notFound();
    setTitle(editing ? 'Edit flight' : 'Log flight');

    let f = editing ? { ...editing } : { date: todayISO(), droneId: db.pilot.lastDroneId || (db.drones[0] && db.drones[0].id) || '', purpose: db.pilot.defaultPurpose || 'Recreational' };
    if (!editing && params.get('from')) {
      try { f = { ...f, ...JSON.parse(sessionStorage.getItem('hawke.prefill') || '{}') }; } catch (_) { /* ignore */ }
      sessionStorage.removeItem('hawke.prefill');
    }
    const drones = db.drones.filter((d) => d.status !== 'Retired' || d.id === f.droneId);
    const v = (k) => esc(f[k] ?? '');

    view.innerHTML = `
      ${!db.drones.length ? `<div class="alert alert-warn">You haven't added any aircraft yet. <a href="#/drones/new">Add one</a> so flights can be linked to it.</div>` : ''}
      <form id="flight-form" novalidate>
        <fieldset>
          <legend>Flight</legend>
          <div class="grid">
            <label class="full"><span>Date *</span><input type="date" name="date" required value="${v('date')}"></label>
            <label><span>Take-off</span><input type="time" name="takeoff" value="${v('takeoff')}"></label>
            <label><span>Landing</span><input type="time" name="landing" value="${v('landing')}"></label>
            <label><span>Duration (min) *</span><input type="number" name="duration" inputmode="numeric" min="1" step="1" required value="${v('duration')}"></label>
            <label><span>Batteries used</span><input type="number" name="batteries" inputmode="numeric" min="0" step="1" value="${v('batteries')}"></label>
            <label class="full"><span>Aircraft</span>
              <select name="droneId">${drones.length ? drones.map((d) => option(d.id, d.name, d.id === f.droneId)).join('') : option('', '— none —', true)}</select>
            </label>
            <label class="full"><span>Purpose</span>
              <select name="purpose">${PURPOSES.map((p) => option(p, p, p === f.purpose)).join('')}</select>
            </label>
          </div>
        </fieldset>

        <fieldset>
          <legend>Location</legend>
          <div class="grid">
            <label class="full"><span>Location name *</span><input name="location" required placeholder="e.g. Riverside Park" value="${v('location')}" list="loc-list" autocomplete="off"></label>
            <datalist id="loc-list">${[...new Set(db.flights.map((x) => x.location).filter(Boolean))].map((l) => `<option value="${esc(l)}">`).join('')}</datalist>
            <label><span>Latitude</span><input name="lat" inputmode="decimal" value="${v('lat')}"></label>
            <label><span>Longitude</span><input name="lng" inputmode="decimal" value="${v('lng')}"></label>
            <div class="full"><button type="button" class="btn btn-block" id="gps-btn">📍 Use current location</button></div>
            <label><span>Airspace</span><input name="airspace" placeholder="e.g. Class G" value="${v('airspace')}"></label>
            <label><span>Authorization</span><input name="authorization" placeholder="e.g. LAANC ref" value="${v('authorization')}"></label>
          </div>
        </fieldset>

        <fieldset>
          <legend>Operation</legend>
          <div class="grid">
            <label><span>Max altitude (m AGL)</span><input type="number" name="maxAlt" inputmode="decimal" min="0" value="${v('maxAlt')}"></label>
            <label><span>Max distance (m)</span><input type="number" name="maxDist" inputmode="decimal" min="0" value="${v('maxDist')}"></label>
            <label><span>Flight mode</span><select name="mode">${['', 'VLOS', 'EVLOS', 'BVLOS', 'FPV'].map((m) => option(m, m || '—', m === (f.mode || ''))).join('')}</select></label>
            <label><span>Visual observer</span><input name="observer" value="${v('observer')}"></label>
          </div>
        </fieldset>

        <fieldset>
          <legend>Weather</legend>
          <div class="grid grid-3">
            <label><span>Conditions</span><select name="conditions">${['', ...CONDITIONS].map((c) => option(c, c || '—', c === (f.conditions || ''))).join('')}</select></label>
            <label><span>Wind (km/h)</span><input type="number" name="wind" inputmode="decimal" min="0" value="${v('wind')}"></label>
            <label><span>Temp (°C)</span><input type="number" name="temp" inputmode="decimal" value="${v('temp')}"></label>
          </div>
        </fieldset>

        <fieldset>
          <legend>Safety &amp; notes</legend>
          <label class="check"><input type="checkbox" name="preflight"${f.preflight ? ' checked' : ''}> Pre-flight checklist completed</label>
          <label class="check"><input type="checkbox" name="incident" id="incident"${f.incident ? ' checked' : ''}> Incident / anomaly occurred</label>
          <label id="incident-wrap"${f.incident ? '' : ' hidden'}><span>Incident details</span><textarea name="incidentNotes">${v('incidentNotes')}</textarea></label>
          <div class="spacer"></div>
          <label><span>Notes</span><textarea name="notes" placeholder="Anything worth remembering…">${v('notes')}</textarea></label>
        </fieldset>

        <div class="actions">
          ${editing ? '<button type="button" class="btn btn-danger" id="del-btn">Delete</button>' : ''}
          <a class="btn" href="${editing ? `#/flights/${encodeURIComponent(editing.id)}` : '#/flights'}">Cancel</a>
          <button type="submit" class="btn btn-primary">Save flight</button>
        </div>
      </form>`;

    const form = $('#flight-form');
    const recalc = () => {
      const m = minutesBetween(form.takeoff.value, form.landing.value);
      if (m) form.duration.value = m;
    };
    form.takeoff.addEventListener('change', recalc);
    form.landing.addEventListener('change', recalc);
    $('#incident').addEventListener('change', (e) => { $('#incident-wrap').hidden = !e.target.checked; });

    $('#gps-btn').onclick = async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true; btn.textContent = 'Locating…';
      try {
        const pos = await getPosition();
        form.lat.value = pos.lat; form.lng.value = pos.lng;
        toast('Location captured');
      } catch (err) {
        toast(err.code === 1 ? 'Location permission denied' : 'Could not get location');
      } finally {
        btn.disabled = false; btn.textContent = '📍 Use current location';
      }
    };

    if (editing) {
      $('#del-btn').onclick = () => {
        if (!confirm('Delete this flight? This cannot be undone.')) return;
        db.flights = db.flights.filter((x) => x.id !== editing.id);
        save(); toast('Flight deleted');
        location.hash = '#/flights';
      };
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const data = Object.fromEntries(fd.entries());
      data.preflight = !!form.preflight.checked;
      data.incident = !!form.incident.checked;
      if (!data.incident) data.incidentNotes = '';
      data.duration = Number(data.duration);
      for (const k of Object.keys(data)) if (typeof data[k] === 'string') data[k] = data[k].trim();

      if (!data.date) return toast('Please enter a date'), form.date.focus();
      if (!data.location) return toast('Please enter a location'), form.location.focus();
      if (!data.duration || data.duration < 1) return toast('Please enter a flight duration'), form.duration.focus();

      const now = new Date().toISOString();
      let saved;
      if (editing) {
        saved = { ...editing, ...data, updatedAt: now };
        db.flights = db.flights.map((x) => (x.id === editing.id ? saved : x));
      } else {
        saved = { id: uid(), ...data, createdAt: now, updatedAt: now };
        db.flights.push(saved);
      }
      if (data.droneId) db.pilot.lastDroneId = data.droneId;
      save();
      toast(editing ? 'Flight updated' : 'Flight logged ✈');
      location.hash = `#/flights/${encodeURIComponent(saved.id)}`;
    });
  }

  // ---- Drones ----
  function renderDrones() {
    setTitle('Aircraft');
    const s = computeStats();
    if (!db.drones.length) {
      view.innerHTML = `<div class="card empty"><p>No aircraft in your fleet yet.</p><a class="btn btn-primary" href="#/drones/new">Add aircraft</a></div>`;
      return;
    }
    const order = { Active: 0, 'In maintenance': 1, Retired: 2 };
    const drones = [...db.drones].sort((a, b) => (order[a.status] ?? 0) - (order[b.status] ?? 0) || a.name.localeCompare(b.name));
    view.innerHTML = `
      <ul class="list">
        ${drones.map((d) => {
          const st = s.byDrone[d.id] || { mins: 0, count: 0 };
          const badge = d.status === 'Retired' ? '<span class="badge">Retired</span>' : d.status === 'In maintenance' ? '<span class="badge badge-warn">Maintenance</span>' : '';
          return `<li><a class="row" href="#/drones/${encodeURIComponent(d.id)}">
            <div class="main">
              <div class="title">${esc(d.name)} ${badge}</div>
              <div class="sub">${esc([d.make, d.model].filter(Boolean).join(' ') || '—')}${d.registration ? ` · ${esc(d.registration)}` : ''}</div>
            </div>
            <div class="end">${fmtDuration(st.mins)}<small>${st.count} flight${st.count === 1 ? '' : 's'}</small></div>
          </a></li>`;
        }).join('')}
      </ul>
      <div class="actions"><a class="btn btn-primary" href="#/drones/new">Add aircraft</a></div>`;
  }

  function renderDroneForm(id) {
    const editing = id ? droneById(id) : null;
    if (id && !editing) return notFound();
    setTitle(editing ? 'Edit aircraft' : 'Add aircraft');
    const d = editing || { status: 'Active' };
    const v = (k) => esc(d[k] ?? '');
    const st = editing ? (computeStats().byDrone[editing.id] || { mins: 0, count: 0 }) : null;

    view.innerHTML = `
      ${st ? `<div class="stats" style="grid-template-columns:1fr 1fr;margin-bottom:8px">
        <div class="stat"><div class="value">${fmtHours(st.mins)}</div><div class="label">Hours flown</div></div>
        <div class="stat"><div class="value">${st.count}</div><div class="label">Flights</div></div>
      </div>` : ''}
      <form id="drone-form" novalidate>
        <fieldset>
          <legend>Aircraft</legend>
          <div class="grid">
            <label class="full"><span>Nickname *</span><input name="name" required placeholder="e.g. Mavic #1" value="${v('name')}"></label>
            <label><span>Make</span><input name="make" placeholder="e.g. DJI" value="${v('make')}"></label>
            <label><span>Model</span><input name="model" placeholder="e.g. Mini 4 Pro" value="${v('model')}"></label>
            <label><span>Serial number</span><input name="serial" value="${v('serial')}"></label>
            <label><span>Takeoff weight (g)</span><input type="number" name="weight" inputmode="numeric" min="0" value="${v('weight')}"></label>
            <label><span>Registration no.</span><input name="registration" value="${v('registration')}"></label>
            <label><span>Registration expiry</span><input type="date" name="registrationExpiry" value="${v('registrationExpiry')}"></label>
            <label><span>Purchased</span><input type="date" name="purchased" value="${v('purchased')}"></label>
            <label><span>Status</span><select name="status">${DRONE_STATUS.map((s) => option(s, s, s === d.status)).join('')}</select></label>
            <label class="full"><span>Notes / maintenance log</span><textarea name="notes">${v('notes')}</textarea></label>
          </div>
        </fieldset>
        <div class="actions">
          ${editing ? '<button type="button" class="btn btn-danger" id="del-btn">Delete</button>' : ''}
          <a class="btn" href="#/drones">Cancel</a>
          <button type="submit" class="btn btn-primary">Save</button>
        </div>
      </form>`;

    const form = $('#drone-form');
    if (editing) {
      $('#del-btn').onclick = () => {
        const n = db.flights.filter((f) => f.droneId === editing.id).length;
        if (n) {
          alert(`${editing.name} has ${n} logged flight${n === 1 ? '' : 's'}. Set its status to "Retired" instead so your flight history stays intact.`);
          return;
        }
        if (!confirm(`Delete ${editing.name}?`)) return;
        db.drones = db.drones.filter((x) => x.id !== editing.id);
        save(); toast('Aircraft deleted');
        location.hash = '#/drones';
      };
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(form).entries());
      for (const k of Object.keys(data)) data[k] = data[k].trim();
      if (!data.name) return toast('Please give the aircraft a name'), form.name.focus();
      if (editing) {
        db.drones = db.drones.map((x) => (x.id === editing.id ? { ...x, ...data } : x));
      } else {
        db.drones.push({ id: uid(), ...data, createdAt: new Date().toISOString() });
      }
      save();
      toast(editing ? 'Aircraft updated' : 'Aircraft added');
      location.hash = '#/drones';
    });
  }

  // ---- Settings / pilot ----
  let deferredInstall = null;

  function renderSettings() {
    setTitle('Pilot');
    const p = db.pilot;
    const v = (k) => esc(p[k] ?? '');
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);

    view.innerHTML = `
      <form id="pilot-form" novalidate>
        <fieldset>
          <legend>Pilot profile</legend>
          <div class="grid">
            <label class="full"><span>Name</span><input name="name" autocomplete="name" value="${v('name')}"></label>
            <label><span>Certificate / licence no.</span><input name="license" value="${v('license')}"></label>
            <label><span>Certificate expiry</span><input type="date" name="licenseExpiry" value="${v('licenseExpiry')}"></label>
            <label><span>Operator ID</span><input name="operatorId" value="${v('operatorId')}"></label>
            <label><span>Insurance expiry</span><input type="date" name="insuranceExpiry" value="${v('insuranceExpiry')}"></label>
            <label class="full"><span>Default flight purpose</span><select name="defaultPurpose">${PURPOSES.map((x) => option(x, x, x === (p.defaultPurpose || 'Recreational'))).join('')}</select></label>
          </div>
        </fieldset>
        <div class="actions"><button type="submit" class="btn btn-primary">Save profile</button></div>
      </form>

      <h2>Install app</h2>
      <div class="card">
        ${standalone ? '<span class="badge badge-ok">✓ Installed</span> <span class="muted">You\'re using Hawke as an app.</span>'
          : isIOS ? '<p style="margin:0">On iPhone/iPad: tap the <b>Share</b> button in Safari, then <b>Add to Home Screen</b>.</p>'
          : `<p style="margin:0 0 12px" class="muted">Install Hawke on your home screen to use it offline like a native app.</p>
             <button class="btn btn-primary btn-block" id="install-btn" ${deferredInstall ? '' : 'disabled'}>Install Hawke</button>
             ${deferredInstall ? '' : '<p class="hint">If the button is disabled, use your browser menu → “Install app” / “Add to Home screen”.</p>'}`}
      </div>

      <h2>Your data</h2>
      <div class="card">
        <p class="muted" style="margin-top:0">Everything is stored only on this device. Export a backup regularly.</p>
        <div class="actions" style="margin-top:0">
          <button class="btn" id="export-csv">Export CSV</button>
          <button class="btn" id="export-json">Backup (JSON)</button>
        </div>
        <div class="actions" style="margin-top:10px">
          <label class="btn" style="color:var(--text)">Restore backup<input type="file" id="import-json" accept="application/json,.json" hidden></label>
          <button class="btn btn-danger" id="wipe">Erase all data</button>
        </div>
      </div>
      <p class="muted" style="text-align:center;font-size:.8rem;margin-top:24px">Hawke · ${db.flights.length} flights · ${db.drones.length} aircraft</p>
    `;

    $('#pilot-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.target).entries());
      for (const k of Object.keys(data)) data[k] = data[k].trim();
      db.pilot = { ...db.pilot, ...data };
      save(); toast('Profile saved');
    });

    const ib = $('#install-btn');
    if (ib) ib.onclick = async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      await deferredInstall.userChoice;
      deferredInstall = null;
      renderSettings();
    };

    $('#export-csv').onclick = exportCSV;
    $('#export-json').onclick = () => {
      download(`hawke-backup-${todayISO()}.json`, JSON.stringify({ ...db, exportedAt: new Date().toISOString(), app: 'hawke' }, null, 2), 'application/json');
    };
    $('#import-json').onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (!Array.isArray(parsed.flights) || !Array.isArray(parsed.drones)) throw new Error('Not a Hawke backup');
        if (!confirm(`Restore ${parsed.flights.length} flights and ${parsed.drones.length} aircraft? This replaces the data currently on this device.`)) return;
        const { exportedAt: _e, app: _a, ...rest } = parsed;
        db = normalize(rest);
        save(); toast('Backup restored');
        renderSettings();
      } catch (err) {
        alert('That file could not be read as a Hawke backup.');
      } finally {
        e.target.value = '';
      }
    };
    $('#wipe').onclick = () => {
      if (!confirm('Erase ALL flights, aircraft and your profile from this device?')) return;
      if (prompt('Type ERASE to confirm') !== 'ERASE') return;
      db = emptyData(); save(); toast('All data erased');
      location.hash = '#/';
    };
  }

  function exportCSV() {
    const cols = [
      ['date', 'Date'], ['takeoff', 'Take-off'], ['landing', 'Landing'], ['duration', 'Duration (min)'],
      ['aircraft', 'Aircraft'], ['registration', 'Registration'], ['purpose', 'Purpose'], ['location', 'Location'],
      ['lat', 'Latitude'], ['lng', 'Longitude'], ['airspace', 'Airspace'], ['authorization', 'Authorization'],
      ['mode', 'Flight mode'], ['maxAlt', 'Max alt (m)'], ['maxDist', 'Max dist (m)'], ['batteries', 'Batteries'],
      ['conditions', 'Conditions'], ['wind', 'Wind (km/h)'], ['temp', 'Temp (C)'], ['observer', 'Observer'],
      ['preflight', 'Pre-flight checklist'], ['incident', 'Incident'], ['incidentNotes', 'Incident details'], ['notes', 'Notes'],
    ];
    const cell = (x) => {
      let s = String(x ?? '');
      if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; // guard against spreadsheet formula injection
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [...db.flights].sort((a, b) => (a.date + (a.takeoff || '')).localeCompare(b.date + (b.takeoff || ''))).map((f) => {
      const d = droneById(f.droneId) || {};
      const r = { ...f, aircraft: d.name || '', registration: d.registration || '', preflight: f.preflight ? 'Yes' : 'No', incident: f.incident ? 'Yes' : 'No' };
      return cols.map(([k]) => cell(r[k])).join(',');
    });
    download(`hawke-flights-${todayISO()}.csv`, '﻿' + [cols.map(([, h]) => cell(h)).join(','), ...rows].join('\r\n'), 'text/csv;charset=utf-8');
  }

  function notFound() {
    setTitle('Not found');
    view.innerHTML = `<div class="card empty"><p>That page doesn't exist.</p><a class="btn" href="#/">Back to dashboard</a></div>`;
  }

  // ---------------------------------------------------------------------------
  // Router
  // ---------------------------------------------------------------------------
  function route() {
    clearInterval(tick);
    const raw = location.hash.replace(/^#/, '') || '/';
    const [path, query = ''] = raw.split('?');
    const params = new URLSearchParams(query);
    const parts = path.split('/').filter(Boolean).map(decodeURIComponent);

    let tab = 'dashboard';
    if (parts[0] === 'flights') {
      tab = 'flights';
      if (parts[1] === 'new') renderFlightForm(null, params);
      else if (parts[1] && parts[2] === 'edit') renderFlightForm(parts[1], params);
      else if (parts[1]) renderFlightDetail(parts[1]);
      else renderFlights();
    } else if (parts[0] === 'drones') {
      tab = 'drones';
      if (parts[1] === 'new') renderDroneForm(null);
      else if (parts[1]) renderDroneForm(parts[1]);
      else renderDrones();
    } else if (parts[0] === 'settings') {
      tab = 'settings';
      renderSettings();
    } else {
      renderDashboard(params);
    }

    $$('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
    const onForm = /\/(new|edit)$/.test(path) || (parts[0] === 'drones' && parts[1]);
    $('#fab').hidden = !!onForm;
    window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', route);

  // Keep multiple open tabs in sync.
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) { db = load(); route(); }
  });

  // Online / offline indicator
  const updateOnline = () => { $('#offline-badge').hidden = navigator.onLine; };
  window.addEventListener('online', updateOnline);
  window.addEventListener('offline', updateOnline);
  updateOnline();

  // Install prompt (Android / desktop Chrome, Edge)
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    if (location.hash.startsWith('#/settings')) renderSettings();
  });
  window.addEventListener('appinstalled', () => { deferredInstall = null; toast('Hawke installed!'); });

  // Service worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').then((reg) => {
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          nw && nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) toast('App updated to the latest version');
          });
        });
      }).catch((err) => console.warn('SW registration failed', err));
    });
  }

  route();
})();
