/* Hawke — Drone Pilot Logbook
 *
 * Data lives on the server (Supabase). Each device keeps a copy of the signed-in
 * pilot's logbook so it works with no signal; changes are uploaded automatically
 * when the connection comes back.
 */
(() => {
  'use strict';

  // ---------------------------------------------------------------------------
  // Constants
  // ---------------------------------------------------------------------------
  const LEGACY_KEY = 'hawke.logbook.v1';   // data from the device-only version
  const LAST_USER_KEY = 'hawke.lastUser';
  const dataKey = (userId) => `hawke.data.${userId}`;
  const PULL_OVERLAP_MS = 30000;

  const PURPOSES = ['Recreational', 'Training', 'Photography / Video', 'Inspection', 'Survey / Mapping', 'Commercial', 'Search & Rescue', 'Test flight', 'Other'];
  const CONDITIONS = ['Clear', 'Partly cloudy', 'Overcast', 'Haze', 'Light rain', 'Windy', 'Night'];
  const DRONE_STATUS = ['Active', 'In maintenance', 'Retired'];
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const USERNAME_RE = /^[a-z0-9][a-z0-9_.-]{2,29}$/;

  const api = window.HawkeApi.create(window.HAWKE_CONFIG || {});

  // ---------------------------------------------------------------------------
  // Session + local copy of the pilot's data
  // ---------------------------------------------------------------------------
  let session = null; // { userId }
  let db = null;      // this user's local data (see emptyData)

  function emptyData() {
    return {
      version: 2,
      profile: null,          // { id, username, role, status } cached from server
      pilot: {}, pilotDirty: false,
      drones: [], flights: [], // records: { id, ...fields, updatedAt, deleted?, _dirty? }
      timer: null,
      cursor: { drones: null, flights: null },
      lastSync: null,
    };
  }

  function loadData(userId) {
    try {
      const d = JSON.parse(localStorage.getItem(dataKey(userId)) || 'null');
      if (!d || typeof d !== 'object') return emptyData();
      return { ...emptyData(), ...d, cursor: { ...emptyData().cursor, ...(d.cursor || {}) } };
    } catch (_) {
      return emptyData();
    }
  }

  function save() {
    if (!session || !db) return;
    try {
      localStorage.setItem(dataKey(session.userId), JSON.stringify(db));
    } catch (e) {
      toast('Could not save — storage full?');
      console.error(e);
    }
    updateSyncBadge();
  }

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
  const pad = (n) => String(n).padStart(2, '0');
  function uid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  const nowISO = () => new Date().toISOString();
  const ts = (s) => Date.parse(s) || 0;

  const todayISO = () => dateISO(new Date());
  const timeHM = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const dateISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseDate = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };

  function fmtDuration(mins) {
    mins = Math.round(Number(mins) || 0);
    const h = Math.floor(mins / 60), m = mins % 60;
    return h ? `${h}h ${pad(m)}m` : `${m}m`;
  }
  const fmtHours = (mins) => ((Number(mins) || 0) / 60).toFixed(1);
  const fmtDate = (s, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => parseDate(s).toLocaleDateString(undefined, opts);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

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
    return Math.round((parseDate(isoDate) - parseDate(todayISO())) / 86400000);
  }

  const live = (arr) => arr.filter((r) => !r.deleted);
  const flights = () => live(db.flights);
  const drones = () => live(db.drones);
  const droneById = (id, list = db.drones) => list.find((d) => d.id === id);
  const droneName = (id, list) => { const d = droneById(id, list); return d ? d.name : 'Unknown aircraft'; };
  const byNewest = (a, b) => (b.date + (b.takeoff || '')).localeCompare(a.date + (a.takeoff || ''));
  const sortedFlights = () => flights().sort(byNewest);
  const isAdmin = () => !!(db && db.profile && db.profile.role === 'admin' && db.profile.status === 'approved');
  const unsyncedCount = () => (db ? db.drones.filter((r) => r._dirty).length + db.flights.filter((r) => r._dirty).length + (db.pilotDirty ? 1 : 0) : 0);

  // Insert or replace a record and mark it for upload.
  function putRecord(table, rec) {
    const r = { ...rec, updatedAt: nowISO(), _dirty: true };
    const i = db[table].findIndex((x) => x.id === r.id);
    if (i >= 0) db[table][i] = r; else db[table].push(r);
    save();
    scheduleSync();
    return r;
  }
  function deleteRecord(table, id) {
    const r = db[table].find((x) => x.id === id);
    if (r) putRecord(table, { ...r, deleted: true });
  }

  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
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
  const option = (value, label, selected) => `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(label)}</option>`;

  // ---------------------------------------------------------------------------
  // Sync with the server
  // ---------------------------------------------------------------------------
  let syncing = false, syncAgain = false, syncTimer = null, syncError = '';

  function scheduleSync(delay = 800) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(sync, delay);
  }

  function toRow(r) {
    const { _dirty, deleted, ...data } = r;
    return { id: r.id, data, deleted: !!deleted, client_updated_at: r.updatedAt || nowISO() };
  }

  // Apply rows pulled from the server. A local edit that hasn't been uploaded
  // yet wins only if it is newer than the server's copy.
  function merge(table, rows) {
    let changed = false;
    for (const row of rows) {
      const remoteAt = (row.data && row.data.updatedAt) || row.client_updated_at;
      const i = db[table].findIndex((x) => x.id === row.id);
      const local = i >= 0 ? db[table][i] : null;
      if (local && local._dirty && ts(local.updatedAt) > ts(remoteAt)) continue;
      const rec = { ...row.data, id: row.id, updatedAt: remoteAt };
      if (row.deleted) rec.deleted = true; else delete rec.deleted;
      if (i >= 0) db[table][i] = rec; else db[table].push(rec);
      changed = true;
    }
    if (rows.length) {
      const latest = rows.reduce((m, r) => (ts(r.synced_at) > ts(m) ? r.synced_at : m), db.cursor[table] || rows[0].synced_at);
      db.cursor[table] = latest;
    }
    return changed;
  }

  async function sync() {
    if (!session || !db || !api.configured) return;
    if (syncing) { syncAgain = true; return; }
    if (!navigator.onLine) { updateSyncBadge(); return; }
    const mine = db;
    syncing = true; syncError = '';
    updateSyncBadge();
    let changed = false;
    try {
      const prof = await api.getProfile();
      if (db !== mine) return;
      const prevStatus = db.profile && `${db.profile.status}/${db.profile.role}`;
      db.profile = { id: prof.id, username: prof.username, role: prof.role, status: prof.status };
      const accessChanged = prevStatus !== `${prof.status}/${prof.role}`;

      if (db.pilotDirty) {
        const snapshot = JSON.stringify(db.pilot);
        await api.savePilot(db.pilot);
        if (JSON.stringify(db.pilot) === snapshot) db.pilotDirty = false;
      } else if (JSON.stringify(prof.pilot || {}) !== JSON.stringify(db.pilot)) {
        db.pilot = prof.pilot || {};
        changed = true;
      }

      if (prof.status === 'approved') {
        for (const table of ['drones', 'flights']) {
          const dirty = db[table].filter((r) => r._dirty);
          if (dirty.length) {
            const sent = new Map(dirty.map((r) => [r.id, r.updatedAt]));
            await api.push(table, dirty.map(toRow));
            if (db !== mine) return;
            for (const r of db[table]) if (r._dirty && sent.get(r.id) === r.updatedAt) delete r._dirty;
          }
          const since = db.cursor[table] ? new Date(ts(db.cursor[table]) - PULL_OVERLAP_MS).toISOString() : null;
          const rows = await api.pull(table, since);
          if (db !== mine) return;
          if (merge(table, rows)) changed = true;
        }
      }
      db.lastSync = nowISO();
      save();
      if (accessChanged) route({ keepScroll: true });
      else if (changed) refreshView();
    } catch (err) {
      console.warn('Sync failed', err);
      syncError = err.message || 'Sync failed';
      if (/not signed in|jwt|refresh token|session/i.test(syncError)) {
        // Session expired or revoked: keep local data, ask to sign in again.
        session = null;
        toast('Please sign in again');
        route();
      } else if (!db.profile) {
        route(); // show the error on the "loading your account" screen
      }
    } finally {
      syncing = false;
      updateSyncBadge();
      if (syncAgain) { syncAgain = false; scheduleSync(100); }
    }
  }

  // Re-render after background changes, but never under a pilot who is typing.
  function refreshView() {
    const path = location.hash;
    const onForm = /\/(new|edit)(\?|$)/.test(path) || /^#\/drones\/[^/]+$/.test(path) || /^#\/settings/.test(path);
    if (!onForm) route({ keepScroll: true });
    else updateChrome();
  }

  function updateSyncBadge() {
    const el = $('#sync-badge');
    if (!el) return;
    if (!session || !db) { el.hidden = true; return; }
    el.hidden = false;
    const n = unsyncedCount();
    let text, cls;
    if (!navigator.onLine) { text = n ? `Offline · ${n} to upload` : 'Offline'; cls = 'badge-warn'; }
    else if (syncing) { text = 'Syncing…'; cls = ''; }
    else if (syncError) { text = 'Sync error'; cls = 'badge-danger'; }
    else if (n) { text = `${n} to upload`; cls = 'badge-warn'; }
    else { text = '✓ Synced'; cls = 'badge-ok'; }
    el.textContent = text;
    el.className = `badge sync-badge ${cls}`;
    el.title = syncError || (db.lastSync ? `Last synced ${new Date(db.lastSync).toLocaleString()}` : 'Not synced yet');
  }

  // ---------------------------------------------------------------------------
  // Sign in / out
  // ---------------------------------------------------------------------------
  function startSession(userId) {
    session = { userId };
    db = loadData(userId);
    localStorage.setItem(LAST_USER_KEY, JSON.stringify({ userId }));
    route();
    sync();
  }

  async function signOut() {
    const n = unsyncedCount();
    if (n && !confirm(`${plural(n, 'change')} on this phone haven't been uploaded yet and will be lost if you sign out now. Sign out anyway?`)) return;
    if (!n && !confirm('Sign out of Hawke on this device?')) return;
    try { await api.signOut(); } catch (_) { /* offline is fine */ }
    if (session) localStorage.removeItem(dataKey(session.userId));
    localStorage.removeItem(LAST_USER_KEY);
    session = null; db = null;
    location.hash = '#/';
    route();
  }

  function renderSetup() {
    setChrome(false);
    setTitle('Setup');
    view.innerHTML = `
      <div class="card auth-card">
        <h2 style="margin-top:0">Server not connected</h2>
        <p>This copy of Hawke hasn't been connected to a Supabase project yet.</p>
        <p class="muted">Open <code>config.js</code> and fill in <code>supabaseUrl</code> and <code>supabaseAnonKey</code>, then run <code>supabase/schema.sql</code> in your project. See the README for step-by-step instructions.</p>
      </div>`;
  }

  let authMode = 'login';
  function renderAuth(notice) {
    setChrome(false);
    setTitle(authMode === 'login' ? 'Sign in' : 'Register');
    const reg = authMode === 'register';
    view.innerHTML = `
      <div class="auth-wrap">
        <img src="icons/logo.png" alt="Kompeni Bantuan crest" width="140" height="140" class="auth-logo">
        <h1 class="auth-title">Hawke</h1>
        <p class="muted auth-sub">Drone pilot logbook</p>
        <div class="segmented" role="tablist">
          <button type="button" role="tab" aria-selected="${!reg}" data-mode="login">Sign in</button>
          <button type="button" role="tab" aria-selected="${reg}" data-mode="register">Register</button>
        </div>
        ${notice ? `<div class="alert alert-warn">${esc(notice)}</div>` : ''}
        ${!navigator.onLine ? '<div class="alert alert-warn">You\'re offline. Connect to the internet to sign in.</div>' : ''}
        <form id="auth-form" class="card" novalidate>
          <label><span>Username</span><input name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required></label>
          ${reg ? '<p class="hint">3–30 characters: letters, numbers, dot, dash or underscore.</p>' : ''}
          ${reg ? '<div class="spacer"></div><label><span>Your name</span><input name="name" autocomplete="name"></label>' : ''}
          <div class="spacer"></div>
          <label><span>Password</span><input type="password" name="password" autocomplete="${reg ? 'new-password' : 'current-password'}" required minlength="8"></label>
          ${reg ? '<div class="spacer"></div><label><span>Confirm password</span><input type="password" name="password2" autocomplete="new-password" required></label>' : ''}
          <div id="auth-error" class="form-error" role="alert"></div>
          <button type="submit" class="btn btn-primary btn-block" style="margin-top:16px">${reg ? 'Create account' : 'Sign in'}</button>
          ${reg ? '<p class="hint" style="text-align:center">New accounts must be approved by an admin before they can log flights.</p>' : ''}
        </form>
      </div>`;

    $$('.segmented button').forEach((b) => { b.onclick = () => { authMode = b.dataset.mode; renderAuth(); }; });
    const form = $('#auth-form');
    const err = $('#auth-error');
    form.username.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      const username = form.username.value.trim().toLowerCase();
      const password = form.password.value;
      if (!USERNAME_RE.test(username)) { err.textContent = 'Usernames are 3–30 characters: letters, numbers, dot, dash or underscore, starting with a letter or number.'; return; }
      if (password.length < 8) { err.textContent = 'Password must be at least 8 characters.'; return; }
      if (reg && password !== form.password2.value) { err.textContent = 'Passwords don\'t match.'; return; }
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = reg ? 'Creating account…' : 'Signing in…';
      try {
        if (reg) {
          const fullName = form.elements.namedItem('name').value.trim();
          const res = await api.signUp(username, password, fullName);
          if (!res.hasSession) {
            err.textContent = 'Account created, but the server requires email confirmation. Ask your admin to turn off "Confirm email" in Supabase (see README).';
            return;
          }
          startSession(res.userId);
          if (fullName && db) { db.pilot = { ...db.pilot, name: fullName }; db.pilotDirty = true; save(); }
        } else {
          const res = await api.signIn(username, password);
          startSession(res.userId);
        }
      } catch (ex) {
        err.textContent = ex.message || 'Something went wrong.';
      } finally {
        btn.disabled = false; btn.textContent = reg ? 'Create account' : 'Sign in';
      }
    });
  }

  function renderWaiting() {
    setChrome(false, true);
    const p = db.profile;
    const disabled = p && p.status === 'disabled';
    setTitle(disabled ? 'Account disabled' : p ? 'Awaiting approval' : 'Loading');
    view.innerHTML = `
      <div class="auth-wrap">
        <img src="icons/logo.png" alt="Kompeni Bantuan crest" width="140" height="140" class="auth-logo">
        ${!p ? (syncError && navigator.onLine
            ? `<div class="alert alert-danger"><b>Couldn't load your account.</b><br>${esc(syncError)}</div><p class="muted">If you're the admin, check that <code>supabase/schema.sql</code> has been run in your Supabase project (see README).</p>`
            : `<p class="muted" style="text-align:center">${navigator.onLine ? 'Loading your account…' : 'Connect to the internet to finish signing in.'}</p>`)
          : disabled ? `<div class="card"><h2 style="margin-top:0">Account disabled</h2><p>The account <b>@${esc(p.username)}</b> has been disabled by an admin. Contact your admin if you think this is a mistake.</p></div>`
          : `<div class="card"><h2 style="margin-top:0">Waiting for approval</h2><p>Your account <b>@${esc(p.username)}</b> has been created. An admin needs to approve it before you can start logging flights.</p><p class="muted" style="margin-bottom:0">This page will update once you're approved. You can also check again now.</p></div>`}
        <div class="actions">
          <button class="btn" id="signout-btn">Sign out</button>
          ${!disabled ? '<button class="btn btn-primary" id="recheck-btn">Check again</button>' : ''}
        </div>
      </div>`;
    $('#signout-btn').onclick = signOut;
    const rc = $('#recheck-btn');
    if (rc) rc.onclick = async () => { rc.disabled = true; await sync(); if (db && db.profile && db.profile.status !== 'approved') toast('Not approved yet'); else if (syncError) toast('Still not working — see the message'); route(); };
  }

  // ---------------------------------------------------------------------------
  // Stats
  // ---------------------------------------------------------------------------
  function computeStats(list = flights()) {
    const totalMins = list.reduce((s, f) => s + (Number(f.duration) || 0), 0);
    const now = new Date();
    const monthKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
    const monthMins = list.filter((f) => String(f.date).startsWith(monthKey)).reduce((s, f) => s + (Number(f.duration) || 0), 0);
    const since90 = dateISO(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 90));
    const recent90 = list.filter((f) => f.date >= since90).length;
    const byDrone = {};
    for (const f of list) {
      byDrone[f.droneId] = byDrone[f.droneId] || { mins: 0, count: 0 };
      byDrone[f.droneId].mins += Number(f.duration) || 0;
      byDrone[f.droneId].count += 1;
    }
    return { totalMins, monthMins, recent90, byDrone, count: list.length };
  }

  // ---------------------------------------------------------------------------
  // Dashboard
  // ---------------------------------------------------------------------------
  let tick;

  function legacyData() {
    try {
      const d = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
      if (d && ((d.flights && d.flights.length) || (d.drones && d.drones.length))) return d;
    } catch (_) { /* ignore */ }
    return null;
  }

  function renderDashboard(params) {
    setTitle('Dashboard');
    const s = computeStats();
    const p = db.pilot;
    const alerts = [];

    const legacy = legacyData();
    if (legacy) {
      alerts.push(`<div class="alert alert-warn">This phone has ${plural((legacy.flights || []).length, 'flight')} and ${plural((legacy.drones || []).length, 'aircraft')} saved from before accounts existed.
        <div class="actions" style="margin-top:10px"><button class="btn btn-sm" id="legacy-skip">Not mine</button><button class="btn btn-sm btn-primary" id="legacy-import">Add to my account</button></div></div>`);
    }

    const licDays = daysUntil(p.licenseExpiry);
    if (licDays !== null && licDays < 0) alerts.push(`<div class="alert alert-danger">Your pilot certificate expired on ${esc(fmtDate(p.licenseExpiry))}.</div>`);
    else if (licDays !== null && licDays <= 60) alerts.push(`<div class="alert alert-warn">Your pilot certificate expires in ${plural(licDays, 'day')}.</div>`);
    const insDays = daysUntil(p.insuranceExpiry);
    if (insDays !== null && insDays < 0) alerts.push(`<div class="alert alert-danger">Your insurance expired on ${esc(fmtDate(p.insuranceExpiry))}.</div>`);
    else if (insDays !== null && insDays <= 30) alerts.push(`<div class="alert alert-warn">Your insurance expires in ${plural(insDays, 'day')}.</div>`);
    for (const d of drones()) {
      const rd = daysUntil(d.registrationExpiry);
      if (d.status !== 'Retired' && rd !== null && rd <= 30) {
        alerts.push(`<div class="alert ${rd < 0 ? 'alert-danger' : 'alert-warn'}">Registration for <b>${esc(d.name)}</b> ${rd < 0 ? 'has expired' : `expires in ${plural(rd, 'day')}`}.</div>`);
      }
    }

    const droneRows = Object.entries(s.byDrone)
      .sort((a, b) => b[1].mins - a[1].mins)
      .map(([id, v]) => {
        const pct = s.totalMins ? Math.max(2, Math.round((v.mins / s.totalMins) * 100)) : 0;
        return `<div class="bar-row"><span>${esc(droneName(id))}</span><span class="muted">${fmtDuration(v.mins)} · ${plural(v.count, 'flight')}</span><div class="bar"><span style="width:${pct}%"></span></div></div>`;
      }).join('');

    const recent = sortedFlights().slice(0, 5);
    const welcome = !p.name && !drones().length;

    view.innerHTML = `
      ${welcome ? `<div class="alert alert-warn">Welcome to Hawke! <a href="#/settings">Fill in your pilot profile</a> and <a href="#/drones/new">add an aircraft</a> to get started.</div>` : ''}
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
      ${recent.length ? `<ul class="list">${recent.map((f) => flightRow(f)).join('')}</ul>
        ${s.count > 5 ? '<p style="text-align:center"><a href="#/flights">View all flights →</a></p>' : ''}`
        : `<div class="card empty"><p>No flights logged yet.</p><a class="btn btn-primary" href="#/flights/new">Log your first flight</a></div>`}
    `;
    renderTimerCard();

    if (legacy) {
      $('#legacy-import').onclick = () => {
        const n = importBackup(legacy);
        localStorage.removeItem(LEGACY_KEY);
        toast(`Added ${plural(n, 'record')} to your account`);
        route({ keepScroll: true });
      };
      $('#legacy-skip').onclick = () => {
        if (!confirm('Delete the old logbook data stored on this phone? It will not be added to your account.')) return;
        localStorage.removeItem(LEGACY_KEY);
        route({ keepScroll: true });
      };
    }
    if (params.get('start') === '1' && !db.timer) startTimer();
  }

  function renderTimerCard() {
    const el = $('#timer-card');
    if (!el) return;
    clearInterval(tick);
    const t = db.timer;
    if (!t) {
      const active = drones().filter((d) => d.status !== 'Retired');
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
    const active = drones().filter((d) => d.status !== 'Retired');
    const droneId = sel ? sel.value : (active[0] && active[0].id) || '';
    db.timer = { start: nowISO(), droneId };
    save();
    renderTimerCard();
    toast('Timer started — fly safe!');
    const mine = db;
    getPosition().then((pos) => {
      if (db === mine && db.timer) { db.timer.lat = pos.lat; db.timer.lng = pos.lng; save(); }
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

  function flightRow(f, opts = {}) {
    const d = parseDate(f.date);
    const inner = `
      <div class="date-chip"><b>${d.getDate()}</b><small>${esc(d.toLocaleDateString(undefined, { month: 'short' }))}</small></div>
      <div class="main">
        <div class="title">${esc(f.location || 'Unnamed location')}</div>
        <div class="sub">${esc(droneName(f.droneId, opts.drones))} · ${esc(f.purpose || '')}${f.incident ? ' · <span class="badge badge-danger">Incident</span>' : ''}${f._dirty ? ' · <span class="badge badge-warn" title="Not uploaded yet">⇡</span>' : ''}</div>
      </div>
      <div class="end">${fmtDuration(f.duration)}${f.takeoff ? `<small>${esc(f.takeoff)}</small>` : ''}</div>`;
    const href = opts.href ? opts.href(f) : `#/flights/${encodeURIComponent(f.id)}`;
    return `<li><a class="row" href="${href}">${inner}</a></li>`;
  }

  // ---------------------------------------------------------------------------
  // Flights
  // ---------------------------------------------------------------------------
  const listState = { q: '', drone: '' };

  function renderFlightList(list, droneList, opts = {}) {
    const st = opts.state || listState;
    const holder = opts.holder || view;
    holder.innerHTML = `
      <div class="toolbar">
        <input type="search" id="q" placeholder="Search location, notes…" value="${esc(st.q)}" aria-label="Search flights">
        <select id="fd" aria-label="Filter by aircraft">
          ${option('', 'All aircraft', !st.drone)}
          ${droneList.map((d) => option(d.id, d.name, d.id === st.drone)).join('')}
        </select>
      </div>
      <div id="flight-results"></div>`;
    const draw = () => {
      const q = st.q.trim().toLowerCase();
      const items = [...list].sort(byNewest).filter((f) => {
        if (st.drone && f.droneId !== st.drone) return false;
        if (!q) return true;
        return [f.location, f.notes, f.purpose, droneName(f.droneId, droneList), f.date, f.incidentNotes].join(' ').toLowerCase().includes(q);
      });
      if (!items.length) { $('#flight-results', holder).innerHTML = '<div class="empty">No matching flights.</div>'; return; }
      const groups = new Map();
      for (const f of items) {
        const key = String(f.date).slice(0, 7);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(f);
      }
      $('#flight-results', holder).innerHTML = [...groups].map(([key, fl]) => {
        const mins = fl.reduce((s, f) => s + (Number(f.duration) || 0), 0);
        const label = parseDate(key + '-01').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
        return `<div class="group-head"><span>${esc(label)}</span><span>${fl.length} · ${fmtDuration(mins)}</span></div><ul class="list">${fl.map((f) => flightRow(f, { drones: droneList, href: opts.href })).join('')}</ul>`;
      }).join('');
    };
    $('#q', holder).addEventListener('input', (e) => { st.q = e.target.value; draw(); });
    $('#fd', holder).addEventListener('change', (e) => { st.drone = e.target.value; draw(); });
    draw();
  }

  function renderFlights() {
    setTitle('Flights');
    if (!flights().length) {
      view.innerHTML = `<div class="card empty"><p>Your logbook is empty.</p><a class="btn btn-primary" href="#/flights/new">Log a flight</a></div>`;
      return;
    }
    renderFlightList(flights(), db.drones.filter((d) => !d.deleted));
  }

  function flightDetailHTML(f, droneList) {
    const row = (k, v) => (v === '' || v === undefined || v === null ? '' : `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`);
    const hasCoords = f.lat !== '' && f.lat != null && f.lng !== '' && f.lng != null;
    return `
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
          ${row('Aircraft', droneName(f.droneId, droneList))}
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
      ${f.notes ? `<h2>Notes</h2><div class="card"><p class="notes">${esc(f.notes)}</p></div>` : ''}`;
  }

  function renderFlightDetail(id) {
    const f = flights().find((x) => x.id === id);
    if (!f) return notFound();
    setTitle('Flight');
    view.innerHTML = `
      ${f._dirty ? '<div class="alert alert-warn">Saved on this phone — will upload when you\'re online.</div>' : ''}
      ${flightDetailHTML(f)}
      <div class="actions">
        <a class="btn" href="#/flights/${encodeURIComponent(f.id)}/edit">Edit</a>
        <button class="btn" id="dup">Duplicate</button>
      </div>`;
    $('#dup').onclick = () => {
      const { id: _i, createdAt: _c, updatedAt: _u, _dirty: _d, ...rest } = f;
      sessionStorage.setItem('hawke.prefill', JSON.stringify({ ...rest, date: todayISO(), takeoff: '', landing: '', duration: '', incident: false, incidentNotes: '' }));
      location.hash = '#/flights/new?from=dup';
    };
  }

  function renderFlightForm(id, params) {
    const editing = id ? flights().find((x) => x.id === id) : null;
    if (id && !editing) return notFound();
    setTitle(editing ? 'Edit flight' : 'Log flight');

    const firstDrone = drones().find((d) => d.status !== 'Retired');
    let f = editing ? { ...editing } : { date: todayISO(), droneId: db.pilot.lastDroneId || (firstDrone && firstDrone.id) || '', purpose: db.pilot.defaultPurpose || 'Recreational' };
    if (!editing && params.get('from')) {
      try { f = { ...f, ...JSON.parse(sessionStorage.getItem('hawke.prefill') || '{}') }; } catch (_) { /* ignore */ }
      sessionStorage.removeItem('hawke.prefill');
    }
    const droneChoices = drones().filter((d) => d.status !== 'Retired' || d.id === f.droneId);
    const v = (k) => esc(f[k] ?? '');

    view.innerHTML = `
      ${!drones().length ? `<div class="alert alert-warn">You haven't added any aircraft yet. <a href="#/drones/new">Add one</a> so flights can be linked to it.</div>` : ''}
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
              <select name="droneId">${droneChoices.length ? droneChoices.map((d) => option(d.id, d.name, d.id === f.droneId)).join('') : option('', '— none —', true)}</select>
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
            <datalist id="loc-list">${[...new Set(flights().map((x) => x.location).filter(Boolean))].map((l) => `<option value="${esc(l)}">`).join('')}</datalist>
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
        deleteRecord('flights', editing.id);
        toast('Flight deleted');
        location.hash = '#/flights';
      };
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(form).entries());
      data.preflight = !!form.preflight.checked;
      data.incident = !!form.incident.checked;
      if (!data.incident) data.incidentNotes = '';
      for (const k of Object.keys(data)) if (typeof data[k] === 'string') data[k] = data[k].trim();
      data.duration = Number(data.duration);

      if (!data.date) return toast('Please enter a date'), form.date.focus();
      if (!data.location) return toast('Please enter a location'), form.location.focus();
      if (!data.duration || data.duration < 1) return toast('Please enter a flight duration'), form.duration.focus();

      const saved = editing
        ? putRecord('flights', { ...editing, ...data })
        : putRecord('flights', { id: uid(), ...data, createdAt: nowISO() });
      if (data.droneId && db.pilot.lastDroneId !== data.droneId) { db.pilot = { ...db.pilot, lastDroneId: data.droneId }; db.pilotDirty = true; save(); }
      toast(editing ? 'Flight updated' : navigator.onLine ? 'Flight logged ✈' : 'Flight saved — will upload when online');
      location.hash = `#/flights/${encodeURIComponent(saved.id)}`;
    });
  }

  // ---------------------------------------------------------------------------
  // Aircraft
  // ---------------------------------------------------------------------------
  function renderDrones() {
    setTitle('Aircraft');
    const s = computeStats();
    if (!drones().length) {
      view.innerHTML = `<div class="card empty"><p>No aircraft in your fleet yet.</p><a class="btn btn-primary" href="#/drones/new">Add aircraft</a></div>`;
      return;
    }
    const order = { Active: 0, 'In maintenance': 1, Retired: 2 };
    const list = drones().sort((a, b) => (order[a.status] ?? 0) - (order[b.status] ?? 0) || String(a.name).localeCompare(String(b.name)));
    view.innerHTML = `
      <ul class="list">
        ${list.map((d) => {
          const st = s.byDrone[d.id] || { mins: 0, count: 0 };
          const badge = d.status === 'Retired' ? '<span class="badge">Retired</span>' : d.status === 'In maintenance' ? '<span class="badge badge-warn">Maintenance</span>' : '';
          return `<li><a class="row" href="#/drones/${encodeURIComponent(d.id)}">
            <div class="main">
              <div class="title">${esc(d.name)} ${badge}</div>
              <div class="sub">${esc([d.make, d.model].filter(Boolean).join(' ') || '—')}${d.registration ? ` · ${esc(d.registration)}` : ''}</div>
            </div>
            <div class="end">${fmtDuration(st.mins)}<small>${plural(st.count, 'flight')}</small></div>
          </a></li>`;
        }).join('')}
      </ul>
      <div class="actions"><a class="btn btn-primary" href="#/drones/new">Add aircraft</a></div>`;
  }

  function renderDroneForm(id) {
    const editing = id ? drones().find((d) => d.id === id) : null;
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
        const n = flights().filter((f) => f.droneId === editing.id).length;
        if (n) {
          alert(`${editing.name} has ${plural(n, 'logged flight')}. Set its status to "Retired" instead so your flight history stays intact.`);
          return;
        }
        if (!confirm(`Delete ${editing.name}?`)) return;
        deleteRecord('drones', editing.id);
        toast('Aircraft deleted');
        location.hash = '#/drones';
      };
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(form).entries());
      for (const k of Object.keys(data)) data[k] = data[k].trim();
      if (!data.name) return toast('Please give the aircraft a name'), form.elements.namedItem('name').focus();
      if (editing) putRecord('drones', { ...editing, ...data });
      else putRecord('drones', { id: uid(), ...data, createdAt: nowISO() });
      toast(editing ? 'Aircraft updated' : 'Aircraft added');
      location.hash = '#/drones';
    });
  }

  // ---------------------------------------------------------------------------
  // Pilot / account
  // ---------------------------------------------------------------------------
  let deferredInstall = null;

  function renderSettings() {
    setTitle('Pilot');
    const p = db.pilot;
    const prof = db.profile || {};
    const v = (k) => esc(p[k] ?? '');
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const n = unsyncedCount();

    view.innerHTML = `
      <h2>Account</h2>
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <div>
            <div style="font-weight:700">@${esc(prof.username || '')} ${prof.role === 'admin' ? '<span class="badge badge-ok">Admin</span>' : ''}</div>
            <div class="muted" style="font-size:.85rem">${n ? `${plural(n, 'change')} waiting to upload` : db.lastSync ? `Last synced ${esc(new Date(db.lastSync).toLocaleString())}` : 'Not synced yet'}</div>
          </div>
          <div style="display:flex;gap:8px">
            <button class="btn btn-sm" id="sync-now">Sync now</button>
            <button class="btn btn-sm btn-danger" id="signout">Sign out</button>
          </div>
        </div>
        <button class="btn btn-sm btn-block" id="pw-toggle" style="margin-top:12px">Change password</button>
        <form id="pw-form" hidden novalidate style="margin-top:12px">
          <label><span>Current password</span><input type="password" name="current" autocomplete="current-password"></label>
          <div class="spacer"></div>
          <label><span>New password</span><input type="password" name="next" autocomplete="new-password" minlength="8"></label>
          <p class="hint">At least 8 characters.</p>
          <label><span>Confirm new password</span><input type="password" name="next2" autocomplete="new-password"></label>
          <div id="pw-error" class="form-error" role="alert"></div>
          <div class="actions" style="margin-top:12px">
            <button type="button" class="btn" id="pw-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary">Save password</button>
          </div>
        </form>
      </div>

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
        <div class="actions" style="margin-top:8px"><button type="submit" class="btn btn-primary">Save profile</button></div>
      </form>

      <h2>Install app</h2>
      <div class="card">
        ${standalone ? '<span class="badge badge-ok">✓ Installed</span> <span class="muted">You\'re using Hawke as an app.</span>'
          : isIOS ? '<p style="margin:0">On iPhone/iPad: tap the <b>Share</b> button in Safari, then <b>Add to Home Screen</b>.</p>'
          : `<p style="margin:0 0 12px" class="muted">Install Hawke on your home screen to use it like a native app, even without signal.</p>
             <button class="btn btn-primary btn-block" id="install-btn" ${deferredInstall ? '' : 'disabled'}>Install Hawke</button>
             ${deferredInstall ? '' : '<p class="hint">If the button is disabled, use your browser menu → “Install app” / “Add to Home screen”.</p>'}`}
      </div>

      <h2>Your data</h2>
      <div class="card">
        <p class="muted" style="margin-top:0">Your logbook is stored on the server and kept on this phone for offline use.</p>
        <div class="actions" style="margin-top:0">
          <button class="btn" id="export-csv">Export CSV</button>
          <button class="btn" id="export-json">Download backup</button>
        </div>
        <div class="actions" style="margin-top:10px">
          <label class="btn" style="color:var(--text)">Import backup file<input type="file" id="import-json" accept="application/json,.json" hidden></label>
        </div>
      </div>
      <p class="muted" style="text-align:center;font-size:.8rem;margin-top:24px">Hawke · ${plural(flights().length, 'flight')} · ${drones().length} aircraft</p>
    `;

    $('#sync-now').onclick = async () => {
      if (!navigator.onLine) return toast('You\'re offline');
      await sync();
      toast(syncError ? `Sync failed: ${syncError}` : 'Synced');
      renderSettings();
    };
    $('#signout').onclick = signOut;

    const pwForm = $('#pw-form');
    const togglePw = (show) => { pwForm.hidden = !show; $('#pw-toggle').hidden = show; if (show) pwForm.current.focus(); else pwForm.reset(); $('#pw-error').textContent = ''; };
    $('#pw-toggle').onclick = () => togglePw(true);
    $('#pw-cancel').onclick = () => togglePw(false);
    pwForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#pw-error');
      err.textContent = '';
      if (!navigator.onLine) { err.textContent = 'You need an internet connection to change your password.'; return; }
      if (!pwForm.current.value) { err.textContent = 'Enter your current password.'; return; }
      if (pwForm.next.value.length < 8) { err.textContent = 'New password must be at least 8 characters.'; return; }
      if (pwForm.next.value !== pwForm.next2.value) { err.textContent = 'New passwords don\'t match.'; return; }
      const btn = pwForm.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'Saving…';
      try {
        await api.changePassword(pwForm.current.value, pwForm.next.value);
        togglePw(false);
        toast('Password changed');
      } catch (ex) {
        err.textContent = ex.message || 'Could not change password.';
      } finally {
        btn.disabled = false; btn.textContent = 'Save password';
      }
    });

    $('#pilot-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.target).entries());
      for (const k of Object.keys(data)) data[k] = data[k].trim();
      db.pilot = { ...db.pilot, ...data };
      db.pilotDirty = true;
      save(); scheduleSync(100);
      toast('Profile saved');
    });

    const ib = $('#install-btn');
    if (ib) ib.onclick = async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      await deferredInstall.userChoice;
      deferredInstall = null;
      renderSettings();
    };

    $('#export-csv').onclick = () => download(`hawke-flights-${todayISO()}.csv`, buildCSV(flights(), db.drones), 'text/csv;charset=utf-8');
    $('#export-json').onclick = () => {
      const strip = (arr) => live(arr).map(({ _dirty, ...r }) => r);
      download(`hawke-backup-${todayISO()}.json`, JSON.stringify({
        app: 'hawke', exportedAt: nowISO(), username: prof.username,
        pilot: db.pilot, drones: strip(db.drones), flights: strip(db.flights),
      }, null, 2), 'application/json');
    };
    $('#import-json').onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (!Array.isArray(parsed.flights) || !Array.isArray(parsed.drones)) throw new Error('Not a Hawke backup');
        if (!confirm(`Add ${plural(parsed.flights.length, 'flight')} and ${parsed.drones.length} aircraft from this file to your account? Records that already exist will be updated.`)) return;
        const count = importBackup(parsed);
        toast(`Imported ${plural(count, 'record')}`);
        renderSettings();
      } catch (_) {
        alert('That file could not be read as a Hawke backup.');
      } finally {
        e.target.value = '';
      }
    };
  }

  // Add records from a backup / legacy logbook to the signed-in account.
  function importBackup(data) {
    const idMap = new Map();
    const fixId = (id) => {
      if (UUID_RE.test(id)) return id;
      if (!idMap.has(id)) idMap.set(id, uid());
      return idMap.get(id);
    };
    let count = 0;
    const now = nowISO();
    for (const d of data.drones || []) {
      if (!d || typeof d !== 'object' || !d.name) continue;
      const { _dirty, deleted, ...rest } = d;
      const rec = { ...rest, id: fixId(String(d.id || uid())), updatedAt: now, _dirty: true };
      const i = db.drones.findIndex((x) => x.id === rec.id);
      if (i >= 0) db.drones[i] = rec; else db.drones.push(rec);
      count++;
    }
    for (const f of data.flights || []) {
      if (!f || typeof f !== 'object' || !f.date) continue;
      const { _dirty, deleted, ...rest } = f;
      const rec = { ...rest, id: fixId(String(f.id || uid())), droneId: f.droneId ? fixId(String(f.droneId)) : '', updatedAt: now, _dirty: true };
      const i = db.flights.findIndex((x) => x.id === rec.id);
      if (i >= 0) db.flights[i] = rec; else db.flights.push(rec);
      count++;
    }
    if (data.pilot && typeof data.pilot === 'object') {
      const merged = { ...data.pilot, ...Object.fromEntries(Object.entries(db.pilot).filter(([, v]) => v !== '' && v != null)) };
      if (JSON.stringify(merged) !== JSON.stringify(db.pilot)) { db.pilot = merged; db.pilotDirty = true; }
    }
    save();
    scheduleSync(100);
    return count;
  }

  function buildCSV(list, droneList, withPilot) {
    const cols = [
      ...(withPilot ? [['pilotUsername', 'Pilot username'], ['pilotName', 'Pilot name']] : []),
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
    const rows = [...list].sort((a, b) => byNewest(b, a)).map((f) => {
      const d = droneById(f.droneId, droneList) || {};
      const r = { ...f, aircraft: d.name || '', registration: d.registration || '', preflight: f.preflight ? 'Yes' : 'No', incident: f.incident ? 'Yes' : 'No' };
      return cols.map(([k]) => cell(r[k])).join(',');
    });
    return '﻿' + [cols.map(([, h]) => cell(h)).join(','), ...rows].join('\r\n');
  }

  // ---------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------
  const STATUS_BADGE = { approved: '<span class="badge badge-ok">Approved</span>', pending: '<span class="badge badge-warn">Pending</span>', disabled: '<span class="badge badge-danger">Disabled</span>' };
  let adminUsers = null;

  function offlineCard(what) {
    return `<div class="card empty"><p>You're offline. Connect to the internet to ${what}.</p></div>`;
  }

  async function renderAdmin() {
    setTitle('Admin');
    if (!navigator.onLine) { view.innerHTML = offlineCard('manage users'); return; }
    view.innerHTML = '<div class="empty">Loading users…</div>';
    const mine = db;
    try {
      adminUsers = await api.admin.listUsers();
    } catch (err) {
      if (db === mine) view.innerHTML = `<div class="alert alert-danger">${esc(err.message)}</div>`;
      return;
    }
    if (db !== mine || !location.hash.startsWith('#/admin')) return;

    const pending = adminUsers.filter((u) => u.status === 'pending');
    const others = adminUsers.filter((u) => u.status !== 'pending');
    const totalMins = adminUsers.reduce((s, u) => s + Number(u.minutes || 0), 0);
    const totalFlights = adminUsers.reduce((s, u) => s + Number(u.flights || 0), 0);
    const userRow = (u) => `<li><a class="row" href="#/admin/${encodeURIComponent(u.id)}">
        <div class="main">
          <div class="title">@${esc(u.username)} ${u.role === 'admin' ? '<span class="badge badge-ok">Admin</span>' : ''} ${u.status !== 'approved' ? STATUS_BADGE[u.status] || '' : ''}</div>
          <div class="sub">${esc((u.pilot && u.pilot.name) || '—')}${u.last_flight ? ` · last flight ${esc(fmtDate(u.last_flight))}` : ''}</div>
        </div>
        <div class="end">${fmtHours(u.minutes)} h<small>${plural(Number(u.flights), 'flight')}</small></div>
      </a></li>`;

    view.innerHTML = `
      <div class="stats" style="grid-template-columns:repeat(3,1fr)">
        <div class="stat"><div class="value">${adminUsers.filter((u) => u.status === 'approved').length}</div><div class="label">Active pilots</div></div>
        <div class="stat"><div class="value">${totalFlights}</div><div class="label">Flights</div></div>
        <div class="stat"><div class="value">${fmtHours(totalMins)}</div><div class="label">Total hours</div></div>
      </div>

      ${pending.length ? `<h2>Waiting for approval (${pending.length})</h2>
        <ul class="list">${pending.map((u) => `<li><div class="row">
          <div class="main"><div class="title">@${esc(u.username)}</div><div class="sub">${esc((u.pilot && u.pilot.name) || '—')} · registered ${esc(new Date(u.created_at).toLocaleDateString())}</div></div>
          <div style="display:flex;gap:6px"><button class="btn btn-sm btn-danger" data-act="disabled" data-id="${esc(u.id)}">Reject</button><button class="btn btn-sm btn-primary" data-act="approved" data-id="${esc(u.id)}">Approve</button></div>
        </div></li>`).join('')}</ul>` : ''}

      <h2>Pilots</h2>
      ${others.length ? `<ul class="list">${others.map(userRow).join('')}</ul>` : '<div class="card empty">No approved pilots yet.</div>'}

      <div class="actions"><button class="btn" id="export-all">Export all flights (CSV)</button></div>`;

    $$('[data-act]').forEach((b) => {
      b.onclick = async () => {
        const u = adminUsers.find((x) => x.id === b.dataset.id);
        if (b.dataset.act === 'disabled' && !confirm(`Reject @${u.username}? They won't be able to use Hawke.`)) return;
        b.disabled = true;
        try {
          await api.admin.setUser(u.id, { status: b.dataset.act });
          toast(b.dataset.act === 'approved' ? `@${u.username} approved` : `@${u.username} rejected`);
          renderAdmin();
        } catch (err) { b.disabled = false; toast(err.message); }
      };
    });

    $('#export-all').onclick = async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true; btn.textContent = 'Preparing…';
      try {
        const all = [];
        let allDrones = [];
        for (const u of adminUsers) {
          if (!Number(u.flights)) continue;
          const d = await api.admin.userData(u.id);
          allDrones = allDrones.concat(d.drones);
          for (const f of d.flights) all.push({ ...f, pilotUsername: u.username, pilotName: (u.pilot && u.pilot.name) || '' });
        }
        download(`hawke-all-flights-${todayISO()}.csv`, buildCSV(all, allDrones, true), 'text/csv;charset=utf-8');
      } catch (err) {
        toast(err.message);
      } finally {
        btn.disabled = false; btn.textContent = 'Export all flights (CSV)';
      }
    };
  }

  const adminListState = { q: '', drone: '' };
  let adminCache = { userId: null, data: null };

  async function renderAdminUser(userId, flightId) {
    setTitle('Admin');
    if (!navigator.onLine) { view.innerHTML = offlineCard('view pilots\' logbooks'); return; }
    const mine = db;
    try {
      if (!adminUsers || !adminUsers.find((u) => u.id === userId)) adminUsers = await api.admin.listUsers();
      if (adminCache.userId !== userId || !flightId) {
        view.innerHTML = '<div class="empty">Loading logbook…</div>';
        adminCache = { userId, data: await api.admin.userData(userId) };
      }
    } catch (err) {
      if (db === mine) view.innerHTML = `<div class="alert alert-danger">${esc(err.message)}</div>`;
      return;
    }
    if (db !== mine || !location.hash.startsWith(`#/admin/${encodeURIComponent(userId)}`)) return;
    const u = adminUsers.find((x) => x.id === userId);
    if (!u) return notFound();
    const { drones: uDrones, flights: uFlights } = adminCache.data;
    const back = `#/admin/${encodeURIComponent(userId)}`;

    if (flightId) {
      const f = uFlights.find((x) => x.id === flightId);
      if (!f) return notFound();
      view.innerHTML = `<p class="muted" style="margin-top:0"><a href="${back}">← @${esc(u.username)}'s logbook</a></p>${flightDetailHTML(f, uDrones)}`;
      return;
    }

    const isSelf = u.id === session.userId;
    const pilot = u.pilot || {};
    const s = computeStats(uFlights);
    const row = (k, val) => (val ? `<dt>${esc(k)}</dt><dd>${esc(val)}</dd>` : '');
    view.innerHTML = `
      <p class="muted" style="margin-top:0"><a href="#/admin">← All pilots</a></p>
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
          <div>
            <div style="font-size:1.2rem;font-weight:700">@${esc(u.username)} ${u.role === 'admin' ? '<span class="badge badge-ok">Admin</span>' : ''}</div>
            <div class="muted">${esc(pilot.name || '—')} · ${STATUS_BADGE[u.status] || ''}</div>
          </div>
        </div>
        <div class="spacer"></div>
        <dl class="kv">
          ${row('Certificate', pilot.license)}
          ${row('Certificate expiry', pilot.licenseExpiry && fmtDate(pilot.licenseExpiry))}
          ${row('Operator ID', pilot.operatorId)}
          ${row('Insurance expiry', pilot.insuranceExpiry && fmtDate(pilot.insuranceExpiry))}
          ${row('Registered', new Date(u.created_at).toLocaleDateString())}
        </dl>
        ${isSelf ? '' : `<div class="actions">
          ${u.status !== 'approved' ? '<button class="btn btn-primary" data-patch=\'{"status":"approved"}\'>Approve</button>' : '<button class="btn btn-danger" data-patch=\'{"status":"disabled"}\'>Disable account</button>'}
          ${u.status === 'approved' ? (u.role === 'admin' ? '<button class="btn" data-patch=\'{"role":"pilot"}\'>Remove admin</button>' : '<button class="btn" data-patch=\'{"role":"admin"}\'>Make admin</button>') : ''}
        </div>`}
        ${isSelf ? '' : `<button class="btn btn-block" id="reset-toggle" style="margin-top:10px">Reset password</button>
        <form id="reset-form" hidden novalidate style="margin-top:12px">
          <label><span>New password for @${esc(u.username)}</span></label>
          <div class="input-with-btn"><input name="pw" aria-label="New password" autocomplete="off" autocapitalize="none" spellcheck="false" minlength="8"><button type="button" class="btn" id="reset-gen">Generate</button></div>
          <p class="hint">At least 8 characters. Give this password to the pilot; they can change it on their Pilot tab. They'll be signed out on their other devices.</p>
          <div class="actions" style="margin-top:8px">
            <button type="button" class="btn" id="reset-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary">Set password</button>
          </div>
        </form>`}
      </div>

      <div class="stats" style="margin-top:12px">
        <div class="stat"><div class="value">${fmtHours(s.totalMins)}</div><div class="label">Total hours</div></div>
        <div class="stat"><div class="value">${s.count}</div><div class="label">Flights</div></div>
        <div class="stat"><div class="value">${uDrones.length}</div><div class="label">Aircraft</div></div>
        <div class="stat"><div class="value">${s.recent90}</div><div class="label">Flights, last 90 days</div></div>
      </div>

      <h2>Flights</h2>
      <div id="admin-flights">${uFlights.length ? '' : '<div class="card empty">No flights logged.</div>'}</div>
      ${uFlights.length ? '<div class="actions"><button class="btn" id="export-user">Export CSV</button></div>' : ''}`;

    if (uFlights.length) {
      if (adminListState.userId !== userId) Object.assign(adminListState, { userId, q: '', drone: '' });
      renderFlightList(uFlights, uDrones, { state: adminListState, holder: $('#admin-flights'), href: (f) => `${back}/flight/${encodeURIComponent(f.id)}` });
      $('#export-user').onclick = () => download(`hawke-${u.username}-flights-${todayISO()}.csv`, buildCSV(uFlights, uDrones), 'text/csv;charset=utf-8');
    }

    const resetForm = $('#reset-form');
    if (resetForm) {
      const toggleReset = (show) => { resetForm.hidden = !show; $('#reset-toggle').hidden = show; if (!show) resetForm.reset(); else resetForm.pw.focus(); };
      $('#reset-toggle').onclick = () => toggleReset(true);
      $('#reset-cancel').onclick = () => toggleReset(false);
      $('#reset-gen').onclick = () => { resetForm.pw.value = generatePassword(); };
      resetForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const pw = resetForm.pw.value.trim();
        if (pw.length < 8) return toast('Password must be at least 8 characters');
        const btn = resetForm.querySelector('button[type=submit]');
        btn.disabled = true; btn.textContent = 'Saving…';
        try {
          await api.admin.setPassword(u.id, pw);
          toggleReset(false);
          alert(`Password for @${u.username} is now:\n\n${pw}\n\nGive it to them so they can sign in.`);
        } catch (ex) {
          toast(ex.message);
        } finally {
          btn.disabled = false; btn.textContent = 'Set password';
        }
      });
    }

    $$('[data-patch]').forEach((b) => {
      b.onclick = async () => {
        const patch = JSON.parse(b.dataset.patch);
        const msg = patch.status === 'disabled' ? `Disable @${u.username}? They will lose access to Hawke (their data is kept).`
          : patch.role === 'admin' ? `Make @${u.username} an admin? They will be able to see every pilot's logbook and manage accounts.`
          : patch.role === 'pilot' ? `Remove admin rights from @${u.username}?` : null;
        if (msg && !confirm(msg)) return;
        b.disabled = true;
        try {
          await api.admin.setUser(u.id, patch);
          adminUsers = null;
          toast('Account updated');
          renderAdminUser(userId);
        } catch (err) { b.disabled = false; toast(err.message); }
      };
    });
  }

  // Easy-to-read temporary password, e.g. "kite-river-4827".
  function generatePassword() {
    const words = ['kite', 'river', 'falcon', 'cloud', 'rotor', 'cedar', 'harbor', 'summit', 'meadow', 'pilot', 'comet', 'delta', 'ember', 'glider', 'lunar', 'maple', 'orbit', 'prairie', 'quartz', 'ridge', 'solar', 'tango', 'valley', 'willow', 'zephyr'];
    const r = crypto.getRandomValues(new Uint32Array(3));
    return `${words[r[0] % words.length]}-${words[r[1] % words.length]}-${String(1000 + (r[2] % 9000))}`;
  }

  function notFound() {
    setTitle('Not found');
    view.innerHTML = `<div class="card empty"><p>That page doesn't exist.</p><a class="btn" href="#/">Back to dashboard</a></div>`;
  }

  // ---------------------------------------------------------------------------
  // Chrome (tab bar, FAB) + router
  // ---------------------------------------------------------------------------
  function setChrome(showNav) {
    document.body.classList.toggle('no-nav', !showNav);
    updateSyncBadge();
  }

  function updateChrome() {
    $('#admin-tab').hidden = !isAdmin();
    $('.tabbar').style.gridTemplateColumns = `repeat(${isAdmin() ? 5 : 4}, 1fr)`;
    updateSyncBadge();
  }

  function route(opts = {}) {
    clearInterval(tick);
    if (!api.configured) return renderSetup();
    if (!session) return renderAuth();
    if (!db.profile || db.profile.status !== 'approved') return renderWaiting();

    setChrome(true);
    updateChrome();
    const raw = location.hash.replace(/^#/, '') || '/';
    const [path, query = ''] = raw.split('?');
    const params = new URLSearchParams(query);
    const parts = path.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch (_) { return p; } });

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
    } else if (parts[0] === 'admin' && isAdmin()) {
      tab = 'admin';
      if (parts[1]) renderAdminUser(parts[1], parts[2] === 'flight' ? parts[3] : null);
      else renderAdmin();
    } else if (parts.length) {
      notFound();
    } else {
      renderDashboard(params);
    }

    $$('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
    const onForm = /\/(new|edit)$/.test(path) || (parts[0] === 'drones' && parts[1]) || tab === 'admin';
    $('#fab').hidden = !!onForm;
    if (!opts.keepScroll) window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', () => route());

  // Keep multiple open tabs in sync.
  window.addEventListener('storage', (e) => {
    if (session && e.key === dataKey(session.userId)) { db = loadData(session.userId); refreshView(); }
  });

  window.addEventListener('online', () => { updateSyncBadge(); sync(); });
  window.addEventListener('offline', updateSyncBadge);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
  setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 120000);
  $('#sync-badge').addEventListener('click', () => { if (navigator.onLine) sync(); });

  // Install prompt (Android / desktop Chrome, Edge)
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    if (location.hash.startsWith('#/settings') && session) renderSettings();
  });
  window.addEventListener('appinstalled', () => { deferredInstall = null; toast('Hawke installed!'); });

  // Service worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW registration failed', err));
    });
  }

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------
  (async function boot() {
    if (!api.configured) return renderSetup();
    let s = null;
    try { s = await api.getSession(); } catch (_) { /* offline or storage issue */ }
    if (!s) {
      // Offline with an expired token: still open the pilot's local logbook.
      try {
        const last = JSON.parse(localStorage.getItem(LAST_USER_KEY) || 'null');
        if (last && last.userId && !navigator.onLine) s = { userId: last.userId };
      } catch (_) { /* ignore */ }
    }
    if (s) startSession(s.userId);
    else route();
  })();
})();
