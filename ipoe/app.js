/* IPOE Workspace — Intelligence Preparation of the Operational Environment.
 * Works offline. All data is stored on this device (localStorage); nothing is sent anywhere.
 */
(() => {
  'use strict';
  const G = window.IPOEGeo;

  // ---------------------------------------------------------------------------
  // Reference data
  // ---------------------------------------------------------------------------
  const STEPS = [
    { n: 1, short: 'Define the OE', title: 'Define the operational environment' },
    { n: 2, short: 'Environmental effects', title: 'Describe environmental effects on operations' },
    { n: 3, short: 'Evaluate the threat', title: 'Evaluate the threat' },
    { n: 4, short: 'Threat COAs', title: 'Determine threat courses of action' },
  ];

  const OAKOC = [
    { k: 'obs', name: 'Observation & fields of fire', hint: 'Line of sight, dominant heights, dead space, ranges for direct-fire systems and sensors.' },
    { k: 'aa', name: 'Avenues of approach', hint: 'Routes for a force of a given size to reach an objective or key terrain. Note mobility corridors and their capacity.' },
    { k: 'kt', name: 'Key terrain', hint: 'Terrain whose seizure or retention gives a marked advantage to either side. Note decisive terrain if any.' },
    { k: 'obst', name: 'Obstacles', hint: 'Natural and man-made: rivers, slopes, vegetation, urban areas, minefields. Rate as unrestricted, restricted or severely restricted.' },
    { k: 'cc', name: 'Cover & concealment', hint: 'Protection from fire (cover) and from observation (concealment), including from air and ISR.' },
  ];

  const WX_FACTORS = [
    { k: 'vis', name: 'Visibility' },
    { k: 'wind', name: 'Wind' },
    { k: 'precip', name: 'Precipitation' },
    { k: 'cloud', name: 'Cloud cover / ceiling' },
    { k: 'temp', name: 'Temperature' },
    { k: 'hum', name: 'Humidity' },
    { k: 'illum', name: 'Illumination' },
  ];
  const WX_SYSTEMS = [
    { k: 'dis', name: 'Dismounted' },
    { k: 'mtd', name: 'Mounted' },
    { k: 'rw', name: 'Rotary-wing' },
    { k: 'uas', name: 'UAS' },
    { k: 'isr', name: 'ISR / optics' },
    { k: 'fires', name: 'Fires' },
  ];
  const WX_RATINGS = { '': '—', F: 'Favorable', M: 'Marginal', U: 'Unfavorable' };
  const WX_CYCLE = ['', 'F', 'M', 'U'];

  const ASCOPE = [
    { k: 'A', name: 'Areas' }, { k: 'S', name: 'Structures' }, { k: 'C', name: 'Capabilities' },
    { k: 'O', name: 'Organizations' }, { k: 'P', name: 'People' }, { k: 'E', name: 'Events' },
  ];
  const PMESII = [
    { k: 'P', name: 'Political' }, { k: 'M', name: 'Military' }, { k: 'E', name: 'Economic' }, { k: 'S', name: 'Social' },
    { k: 'I', name: 'Information' }, { k: 'I2', name: 'Infrastructure' }, { k: 'PE', name: 'Physical environment' }, { k: 'T', name: 'Time' },
  ];

  // Repeating records. `fields` describe the item editor.
  const LISTS = {
    pirs: {
      path: 's1.pirs', step: 1, noun: 'PIR', plural: 'Priority intelligence requirements',
      label: (it, i) => it.question || `PIR ${i + 1}`,
      sub: (it) => [it.status || 'Open', it.ltiov && `LTIOV ${it.ltiov}`].filter(Boolean).join(' · '),
      fields: [
        { key: 'question', label: 'Question', type: 'textarea', rows: 2, ph: 'e.g. Will the enemy reinforce across the river before H+12?' },
        { key: 'ltiov', label: 'LTIOV (latest time information is of value)', ph: 'DTG or H-hour, e.g. 120600ZDEC26' },
        { key: 'decision', label: 'Supports which decision', ph: 'e.g. Commit the reserve north or south' },
        { key: 'indicators', label: 'Indicators (one per line)', type: 'textarea', rows: 4 },
        { key: 'nais', label: 'Linked NAIs', ph: 'e.g. NAI 1, NAI 3' },
        { key: 'status', label: 'Status', type: 'select', options: ['Open', 'Partially answered', 'Answered', 'Closed'] },
        { key: 'answer', label: 'Answer / latest reporting', type: 'textarea', rows: 3 },
      ],
    },
    threats: {
      path: 's3.threats', step: 3, noun: 'threat force', plural: 'Threat forces',
      label: (it, i) => it.name || `Threat ${i + 1}`,
      sub: (it) => [it.type, it.echelon, it.strength].filter(Boolean).join(' · '),
      fields: [
        { key: 'name', label: 'Designation / name', ph: 'e.g. 23rd Motorized Brigade' },
        { key: 'type', label: 'Type', type: 'select', options: ['', 'Conventional', 'Irregular / insurgent', 'Hybrid', 'Criminal', 'Terrorist', 'Other'] },
        { key: 'echelon', label: 'Echelon', ph: 'e.g. Battalion, Company, Cell' },
        { key: 'strength', label: 'Strength', ph: 'e.g. ~450 pax, 80% effective' },
        { key: 'location', label: 'Location / disposition', ph: 'Grid or description' },
        { key: 'composition', label: 'Composition (major systems, sub-units)', type: 'textarea', rows: 3 },
        { key: 'activity', label: 'Recent activity', type: 'textarea', rows: 3 },
        { key: 'capabilities', label: 'Capabilities', type: 'textarea', rows: 3, ph: 'What it can do: attack, defend, reinforce, delay, ISR, fires, EW…' },
        { key: 'vulnerabilities', label: 'Vulnerabilities', type: 'textarea', rows: 3 },
        { key: 'ttps', label: 'Doctrine, tactics & patterns', type: 'textarea', rows: 3 },
        { key: 'confidence', label: 'Assessment confidence', type: 'select', options: ['', 'Low', 'Moderate', 'High'] },
      ],
    },
    hvts: {
      path: 's3.hvts', step: 3, noun: 'HVT', plural: 'High-value targets',
      label: (it, i) => it.name || `HVT ${i + 1}`,
      sub: (it) => [it.priority && `Priority ${it.priority}`, it.category].filter(Boolean).join(' · '),
      fields: [
        { key: 'name', label: 'Target', ph: 'e.g. Brigade main CP' },
        { key: 'category', label: 'Category', type: 'select', options: ['', 'Command & control', 'Fires', 'ISR', 'Maneuver', 'Air defense', 'Engineer', 'Logistics / sustainment', 'Communications / EW', 'Leadership', 'Other'] },
        { key: 'unit', label: 'Belongs to', ph: 'Threat force' },
        { key: 'priority', label: 'Priority', type: 'select', options: ['', '1', '2', '3', '4', '5'] },
        { key: 'why', label: 'Why it matters to the threat', type: 'textarea', rows: 3 },
        { key: 'location', label: 'Likely location / signature', type: 'textarea', rows: 2 },
      ],
    },
    coas: {
      path: 's4.coas', step: 4, noun: 'threat COA', plural: 'Threat courses of action',
      label: (it, i) => it.name || `COA ${i + 1}`,
      sub: (it) => [it.designation, (it.likelihood || it.danger) && `L${it.likelihood || '–'} / D${it.danger || '–'}`].filter(Boolean).join(' · '),
      fields: [
        { key: 'name', label: 'Name', ph: 'e.g. COA 1 — Defend along the ridge' },
        { key: 'designation', label: 'Designation', type: 'select', options: ['', 'MLCOA', 'MDCOA', 'Other'] },
        { key: 'objective', label: 'Threat objective & end state', type: 'textarea', rows: 2 },
        { key: 'description', label: 'Description (who, what, when, where, how, why)', type: 'textarea', rows: 5 },
        { key: 'phases', label: 'Phases / timeline', type: 'textarea', rows: 3, ph: 'e.g. H-6: recon screen… H-hour: main body crosses…' },
        { key: 'indicators', label: 'Indicators (one per line)', type: 'textarea', rows: 4 },
        { key: 'strengths', label: 'Strengths (for the threat)', type: 'textarea', rows: 2 },
        { key: 'weaknesses', label: 'Weaknesses / risks (for the threat)', type: 'textarea', rows: 2 },
        { key: 'likelihood', label: 'Likelihood (1 low – 5 high)', type: 'select', options: ['', '1', '2', '3', '4', '5'] },
        { key: 'danger', label: 'Danger to friendly forces (1 low – 5 high)', type: 'select', options: ['', '1', '2', '3', '4', '5'] },
      ],
    },
    nais: {
      path: 's4.nais', step: 4, noun: 'NAI', plural: 'Named areas of interest',
      label: (it, i) => it.code || `NAI ${i + 1}`,
      sub: (it, op) => [it.location, coaName(op, it.coa)].filter(Boolean).join(' · '),
      fields: [
        { key: 'code', label: 'NAI designation', ph: 'e.g. NAI 1' },
        { key: 'location', label: 'Location', ph: 'Grid or description, e.g. 38S MB 4312 8820' },
        { key: 'coa', label: 'Confirms or denies', type: 'select', options: (op) => [['', '—'], ...op.s4.coas.map((c, i) => [c.id, LISTS.coas.label(c, i)])] },
        { key: 'description', label: 'What to look for', type: 'textarea', rows: 2 },
        { key: 'indicators', label: 'Indicators (one per line)', type: 'textarea', rows: 3 },
        { key: 'net', label: 'NET (no earlier than)', ph: 'DTG or H-hour' },
        { key: 'nlt', label: 'NLT (no later than)', ph: 'DTG or H-hour' },
        { key: 'pir', label: 'Answers PIR', type: 'select', options: (op) => [['', '—'], ...op.s1.pirs.map((p, i) => [p.id, `PIR ${i + 1}: ${trunc(p.question, 40)}`])] },
        { key: 'assets', label: 'Collection assets', ph: 'e.g. UAS, scout section, OP 2' },
      ],
    },
  };

  // ---------------------------------------------------------------------------
  // Storage
  // ---------------------------------------------------------------------------
  const STORAGE_KEY = 'ipoe.workspace.v1';
  const SCHEMA = 1;

  function blankOp(name) {
    const now = new Date().toISOString();
    return {
      id: uid(), name: name || 'New operation', created: now, updated: now,
      classification: 'UNCLASSIFIED // FOR TRAINING',
      meta: { unit: '', analyst: '', mission: '', intent: '', start: '', end: '', lat: '', lon: '' },
      s1: { ao: '', aoi: '', aoinf: '', characteristics: '', holdings: '', gaps: '', assumptions: '', pirs: [] },
      s2: {
        threatEffects: '',
        terrain: Object.fromEntries(OAKOC.map((o) => [o.k, { desc: '', friendly: '', threat: '' }])),
        terrainSummary: '',
        wx: { period: '', vis: '', wind: '', precip: '', cloud: '', temp: '', hum: '', illum: '', summary: '' },
        wxfx: {},
        ascope: {},
        civilSummary: '',
      },
      s3: { situation: '', threats: [], hvts: [], models: '' },
      s4: { objectives: '', coas: [], nais: [], decisionPoints: '' },
    };
  }

  // Fill in any missing keys from the template, so older or imported data always has the full shape.
  function fillDefaults(target, template) {
    if (!target || typeof target !== 'object' || Array.isArray(target)) return structuredClone(template);
    for (const [k, v] of Object.entries(template)) {
      if (!(k in target) || target[k] === null || target[k] === undefined) target[k] = structuredClone(v);
      else if (Array.isArray(v)) { if (!Array.isArray(target[k])) target[k] = []; }
      else if (v && typeof v === 'object') target[k] = fillDefaults(target[k], v);
    }
    return target;
  }

  function normalizeOp(op) {
    const tpl = blankOp();
    op = fillDefaults(op, tpl);
    if (!op.id) op.id = uid();
    for (const def of Object.values(LISTS)) {
      for (const it of getPath(op, def.path)) if (!it.id) it.id = uid();
    }
    return op;
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const d = raw ? JSON.parse(raw) : {};
      return {
        version: SCHEMA,
        ops: Array.isArray(d.ops) ? d.ops.map(normalizeOp) : [],
        currentId: d.currentId || null,
      };
    } catch (e) {
      console.error('Failed to load data', e);
      return { version: SCHEMA, ops: [], currentId: null };
    }
  }

  let db = load();
  let saveTimer = null;

  function saveNow() {
    clearTimeout(saveTimer); saveTimer = null;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); }
    catch (e) { toast('Could not save — storage full?'); console.error(e); }
  }
  function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 300); }
  document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) saveNow(); });
  window.addEventListener('pagehide', () => { if (saveTimer) saveNow(); });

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
  function uid() { return crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2); }
  const pad = (n) => String(n).padStart(2, '0');
  const trunc = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const filled = (v) => (Array.isArray(v) ? v.length > 0 : String(v ?? '').trim() !== '');
  const lines = (s) => String(s || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const slug = (s) => String(s || 'operation').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'operation';
  const fmtTime = (d) => (d ? `${pad(d.getHours())}${pad(d.getMinutes())}` : '—');
  const fmtWhen = (iso) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  const opById = (id) => db.ops.find((o) => o.id === id);
  const currentOp = () => opById(db.currentId) || null;
  function coaName(op, id) {
    const i = op.s4.coas.findIndex((c) => c.id === id);
    return i < 0 ? '' : LISTS.coas.label(op.s4.coas[i], i);
  }

  // Paths look like "s1.ao" or "s4.nais.#<id>.code" — a "#" segment picks an array item by id.
  function getPath(obj, path) {
    let cur = obj;
    for (const seg of path.split('.')) {
      if (cur == null) return undefined;
      cur = seg.startsWith('#') ? (Array.isArray(cur) ? cur.find((x) => x.id === seg.slice(1)) : undefined) : cur[seg];
    }
    return cur;
  }
  function setPath(obj, path, value) {
    const segs = path.split('.');
    const last = segs.pop();
    let cur = obj;
    for (const seg of segs) {
      const next = seg.startsWith('#') ? cur.find((x) => x.id === seg.slice(1)) : cur[seg];
      if (next == null) { if (seg.startsWith('#')) return; cur[seg] = {}; cur = cur[seg]; } else cur = next;
    }
    cur[last] = value;
  }

  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast('Copied'); }
    catch { toast('Copy failed — select and copy manually'); }
  }

  function getPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error('Geolocation is not supported'));
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }),
        reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
    });
  }

  function setTitle(t) { $('#page-title').textContent = t; document.title = `${t} · IPOE`; }
  function setBanner(op) {
    const b = $('#class-banner');
    if (op && op.classification) { b.textContent = op.classification; b.hidden = false; }
    else b.hidden = true;
  }

  const opt = (value, label, selected) => `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(label)}</option>`;

  /** A form field bound to the op at `path`. Edits save automatically. */
  function field(op, path, label, o = {}) {
    const v = getPath(op, path) ?? '';
    const id = 'f-' + path.replace(/[^a-z0-9]/gi, '-');
    const attrs = `id="${id}" data-op="${esc(op.id)}" data-path="${esc(path)}"`;
    let input;
    if (o.type === 'textarea') {
      input = `<textarea ${attrs} rows="${o.rows || 3}" placeholder="${esc(o.ph || '')}">${esc(v)}</textarea>`;
    } else if (o.type === 'select') {
      const opts = (typeof o.options === 'function' ? o.options(op) : o.options)
        .map((x) => (Array.isArray(x) ? opt(x[0], x[1], x[0] === v) : opt(x, x || '—', x === v))).join('');
      input = `<select ${attrs}>${opts}</select>`;
    } else {
      input = `<input ${attrs} type="${o.type || 'text'}" value="${esc(v)}" placeholder="${esc(o.ph || '')}"${o.inputmode ? ` inputmode="${o.inputmode}"` : ''} autocomplete="off">`;
    }
    return `<label class="field${o.full ? ' full' : ''}" for="${id}"><span>${esc(label)}</span>${input}${o.hint ? `<small>${esc(o.hint)}</small>` : ''}</label>`;
  }

  // Auto-save any bound field.
  view.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.dataset || !el.dataset.path) return;
    const op = opById(el.dataset.op);
    if (!op) return;
    setPath(op, el.dataset.path, el.value);
    op.updated = new Date().toISOString();
    if (el.dataset.path === 'classification') setBanner(op);
    saveSoon();
  });

  // ---------------------------------------------------------------------------
  // Progress
  // ---------------------------------------------------------------------------
  function stepChecks(op, n) {
    const s1 = op.s1, s2 = op.s2, s3 = op.s3, s4 = op.s4;
    switch (n) {
      case 1: return [
        ['Area of operations', filled(s1.ao)], ['Area of interest', filled(s1.aoi)],
        ['Significant characteristics', filled(s1.characteristics)], ['Intelligence gaps', filled(s1.gaps)],
        ['Assumptions', filled(s1.assumptions)], ['At least one PIR', filled(s1.pirs)],
      ];
      case 2: return [
        ...OAKOC.map((o) => [o.name, filled(s2.terrain[o.k].desc)]),
        ['Terrain summary', filled(s2.terrainSummary)], ['Weather forecast', filled(s2.wx.summary) || WX_FACTORS.some((f) => filled(s2.wx[f.k]))],
        ['Weather effects matrix', Object.values(s2.wxfx).some(Boolean)],
        ['Civil considerations (ASCOPE / PMESII-PT)', Object.values(s2.ascope).filter(filled).length >= 3],
      ];
      case 3: return [
        ['Current threat situation', filled(s3.situation)], ['Threat forces', filled(s3.threats)],
        ['Threat models / doctrinal templates', filled(s3.models)], ['High-value targets', filled(s3.hvts)],
      ];
      case 4: return [
        ['Threat objectives & end state', filled(s4.objectives)], ['At least two COAs', s4.coas.length >= 2],
        ['MLCOA designated', s4.coas.some((c) => c.designation === 'MLCOA')],
        ['MDCOA designated', s4.coas.some((c) => c.designation === 'MDCOA')],
        ['Event template (NAIs)', filled(s4.nais)],
      ];
    }
    return [];
  }
  const pct = (checks) => Math.round((checks.filter((c) => c[1]).length / checks.length) * 100);
  const stepPct = (op, n) => pct(stepChecks(op, n));
  const opPct = (op) => pct([1, 2, 3, 4].flatMap((n) => stepChecks(op, n)));

  // ---------------------------------------------------------------------------
  // Router
  // ---------------------------------------------------------------------------
  function route() {
    const hash = location.hash.replace(/^#/, '') || '/';
    let parts = hash.split('?')[0].split('/').filter(Boolean);
    if (parts[0] === 'op' && parts[1] === 'current') {
      const op = currentOp() || db.ops[0];
      if (!op) {
        if (parts[2] === 'brief') toast('Create or open an operation first');
        location.replace('#/'); return;
      }
      location.replace('#/' + ['op', op.id, ...parts.slice(2)].join('/'));
      return;
    }

    cleanups.splice(0).forEach((fn) => fn());
    let tab = 'ops';
    window.scrollTo(0, 0);
    setBanner(null);
    if (!parts.length) renderHome();
    else if (parts[0] === 'op') {
      const op = opById(parts[1]);
      if (!op) { toast('Operation not found'); location.replace('#/'); return; }
      if (db.currentId !== op.id) { db.currentId = op.id; saveSoon(); }
      setBanner(op);
      tab = 'steps';
      if (!parts[2]) renderOverview(op);
      else if (parts[2] === 'step') renderStep(op, Math.min(4, Math.max(1, +parts[3] || 1)));
      else if (parts[2] === 'item') renderItem(op, parts[3], parts[4]);
      else if (parts[2] === 'brief') { tab = 'brief'; renderBrief(op); }
      else renderOverview(op);
    } else if (parts[0] === 'tools') { tab = 'tools'; renderTools(); }
    else if (parts[0] === 'guide') { tab = 'guide'; renderGuide(parts[1]); }
    else renderHome();

    $$('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
    view.focus({ preventScroll: true });
  }
  window.addEventListener('hashchange', route);
  // Per-page teardown, run before the next page renders.
  const cleanups = [];
  const onLeave = (fn) => cleanups.push(fn);

  // ---------------------------------------------------------------------------
  // Home: operations list, backup
  // ---------------------------------------------------------------------------
  function renderHome() {
    setTitle('Operations');
    const ops = [...db.ops].sort((a, b) => b.updated.localeCompare(a.updated));
    view.innerHTML = `
      <section class="hero card">
        <p class="eyebrow">Intelligence Preparation of the Operational Environment</p>
        <p>Work through the four IPOE steps for each operation, then generate a brief you can copy, print or share. Everything stays on this device and works offline.</p>
        <div class="row">
          <button class="btn primary" id="new-op">New operation</button>
          <button class="btn" id="example-op">Load training example</button>
        </div>
      </section>

      <h2>Operations</h2>
      ${ops.length ? ops.map((op) => `
        <a class="card op-card" href="#/op/${esc(op.id)}">
          <div class="op-head">
            <strong>${esc(op.name)}</strong>
            <span class="muted small">${opPct(op)}%</span>
          </div>
          ${op.meta.unit ? `<div class="muted small">${esc(op.meta.unit)}</div>` : ''}
          <div class="steps-mini">${[1, 2, 3, 4].map((n) => `<span title="Step ${n}"><i style="width:${stepPct(op, n)}%"></i></span>`).join('')}</div>
          <div class="muted small">Updated ${esc(fmtWhen(op.updated))}</div>
        </a>`).join('') : `<div class="card empty">No operations yet. Start a new one or load the training example to see how it works.</div>`}

      <h2>Data</h2>
      <div class="card">
        <div class="row">
          <button class="btn" id="backup">Back up all (JSON)</button>
          <label class="btn file-btn">Import JSON<input type="file" id="import" accept="application/json,.json" hidden></label>
          <button class="btn" id="install" hidden>Install app</button>
        </div>
        <p class="muted small">Your data lives only in this browser on this device. Back up regularly and use Import to move it to another device. Import adds operations; it never deletes existing ones.</p>
        <p class="muted small warn-note">Do not enter classified information on a personal or unaccredited device. Use this workspace for unclassified planning, training and exercises.</p>
      </div>
      <details class="card danger-zone">
        <summary>Delete all data</summary>
        <p class="muted small">Removes every operation from this device. This cannot be undone.</p>
        <button class="btn danger" id="wipe">Delete all operations</button>
      </details>`;

    $('#new-op').onclick = () => {
      const name = prompt('Operation name', 'OPERATION ');
      if (name === null) return;
      const op = blankOp(name.trim() || 'New operation');
      db.ops.push(op); db.currentId = op.id; saveNow();
      location.hash = `#/op/${op.id}`;
    };
    $('#example-op').onclick = () => {
      const op = exampleOp(); db.ops.push(op); db.currentId = op.id; saveNow();
      toast('Training example loaded'); location.hash = `#/op/${op.id}`;
    };
    $('#backup').onclick = () => {
      saveNow();
      download(`ipoe-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'ipoe', version: SCHEMA, exported: new Date().toISOString(), ops: db.ops }, null, 2), 'application/json');
    };
    $('#import').onchange = (e) => importFile(e.target.files[0]);
    $('#wipe').onclick = () => {
      if (!confirm('Delete ALL operations on this device? This cannot be undone.')) return;
      db.ops = []; db.currentId = null; saveNow(); renderHome(); toast('All data deleted');
    };
    const inst = $('#install');
    if (deferredInstall) { inst.hidden = false; inst.onclick = promptInstall; }
  }

  function importFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        const incoming = Array.isArray(data.ops) ? data.ops : (data.s1 && data.s4 ? [data] : null);
        if (!incoming) throw new Error('Not an IPOE file');
        let added = 0, replaced = 0;
        for (const raw of incoming) {
          const op = normalizeOp(raw);
          const i = db.ops.findIndex((o) => o.id === op.id);
          if (i >= 0) {
            if (!confirm(`"${op.name}" already exists here. Replace it with the imported copy?`)) continue;
            db.ops[i] = op; replaced++;
          } else { db.ops.push(op); added++; }
        }
        saveNow(); renderHome();
        toast(`Imported ${added} new, ${replaced} replaced`);
      } catch (err) {
        console.error(err); toast('Could not read that file');
      }
    };
    reader.readAsText(file);
  }

  // ---------------------------------------------------------------------------
  // Operation overview
  // ---------------------------------------------------------------------------
  function stepper(op, active) {
    return `<nav class="stepper" aria-label="IPOE steps">
      <a href="#/op/${esc(op.id)}" class="${active === 0 ? 'active' : ''}" aria-label="Overview">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11l9-7 9 7v9H3z"/></svg></a>
      ${STEPS.map((s) => `<a href="#/op/${esc(op.id)}/step/${s.n}" class="${active === s.n ? 'active' : ''} ${stepPct(op, s.n) === 100 ? 'done' : ''}">
        <b>${s.n}</b><span>${esc(s.short)}</span></a>`).join('')}
    </nav>`;
  }

  function renderOverview(op) {
    setTitle(trunc(op.name, 28));
    view.innerHTML = `
      ${stepper(op, 0)}
      <h2>Operation</h2>
      <div class="card grid">
        ${field(op, 'name', 'Operation name', { full: true })}
        ${field(op, 'classification', 'Classification / handling banner', { full: true, hint: 'Shown on every page and on the brief.' })}
        ${field(op, 'meta.unit', 'Unit / echelon', { ph: 'e.g. 2nd Battalion' })}
        ${field(op, 'meta.analyst', 'Prepared by', { ph: 'S2 / analyst' })}
        ${field(op, 'meta.start', 'Timeframe start', { type: 'datetime-local' })}
        ${field(op, 'meta.end', 'Timeframe end', { type: 'datetime-local' })}
        ${field(op, 'meta.mission', 'Friendly mission', { type: 'textarea', rows: 3, full: true, ph: 'Who, what, when, where, why' })}
        ${field(op, 'meta.intent', "Commander's intent / planning guidance", { type: 'textarea', rows: 3, full: true })}
        ${field(op, 'meta.lat', 'Reference latitude', { inputmode: 'decimal', ph: 'e.g. 34.5', hint: 'Used by the illumination tool.' })}
        ${field(op, 'meta.lon', 'Reference longitude', { inputmode: 'decimal', ph: 'e.g. 69.2' })}
      </div>

      <h2>Steps</h2>
      ${STEPS.map((s) => {
        const checks = stepChecks(op, s.n);
        const p = pct(checks);
        return `<a class="card step-card" href="#/op/${esc(op.id)}/step/${s.n}">
          <div class="op-head"><strong><span class="step-num">${s.n}</span>${esc(s.title)}</strong><span class="muted small">${p}%</span></div>
          <div class="bar"><span style="width:${p}%"></span></div>
          <ul class="checks">${checks.map(([l, ok]) => `<li class="${ok ? 'ok' : ''}">${esc(l)}</li>`).join('')}</ul>
        </a>`;
      }).join('')}

      <h2>Outputs</h2>
      <div class="card row">
        <a class="btn primary" href="#/op/${esc(op.id)}/brief">Open brief</a>
        <button class="btn" id="export-op">Export JSON</button>
        <button class="btn" id="dup-op">Duplicate</button>
        <button class="btn danger" id="del-op">Delete</button>
      </div>
      <p class="muted small center">Created ${esc(fmtWhen(op.created))} · updated ${esc(fmtWhen(op.updated))}</p>`;

    $('#export-op').onclick = () => { saveNow(); download(`${slug(op.name)}.ipoe.json`, JSON.stringify(op, null, 2), 'application/json'); };
    $('#dup-op').onclick = () => {
      const copy = normalizeOp(structuredClone(op));
      copy.id = uid(); copy.name = op.name + ' (copy)'; copy.created = copy.updated = new Date().toISOString();
      for (const def of Object.values(LISTS)) {
        // New ids for items, keeping cross-references (NAI → COA/PIR) intact.
        const map = {};
        for (const it of getPath(copy, def.path)) { const nid = uid(); map[it.id] = nid; it.id = nid; }
        def._map = map;
      }
      for (const n of copy.s4.nais) { n.coa = LISTS.coas._map[n.coa] || ''; n.pir = LISTS.pirs._map[n.pir] || ''; }
      db.ops.push(copy); db.currentId = copy.id; saveNow();
      toast('Duplicated'); location.hash = `#/op/${copy.id}`;
    };
    $('#del-op').onclick = () => {
      if (!confirm(`Delete "${op.name}"? This cannot be undone.`)) return;
      db.ops = db.ops.filter((o) => o.id !== op.id);
      if (db.currentId === op.id) db.currentId = null;
      saveNow(); toast('Operation deleted'); location.hash = '#/';
    };
  }

  // ---------------------------------------------------------------------------
  // Steps
  // ---------------------------------------------------------------------------
  function listBlock(op, key, intro) {
    const def = LISTS[key];
    const items = getPath(op, def.path);
    return `<div class="list-block">
      ${intro ? `<p class="muted small">${intro}</p>` : ''}
      ${items.length ? `<div class="items">${items.map((it, i) => `
        <a class="item" href="#/op/${esc(op.id)}/item/${key}/${esc(it.id)}">
          <div><strong>${esc(trunc(def.label(it, i), 90))}</strong>
          ${def.sub(it, op) ? `<div class="muted small">${esc(def.sub(it, op))}</div>` : ''}</div>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
        </a>`).join('')}</div>` : `<p class="muted small empty-inline">None yet.</p>`}
      <button class="btn add" data-add="${key}">+ Add ${esc(def.noun)}</button>
    </div>`;
  }

  function bindAddButtons(op) {
    $$('[data-add]', view).forEach((b) => b.onclick = () => {
      const key = b.dataset.add, def = LISTS[key];
      const arr = getPath(op, def.path);
      const it = { id: uid() };
      for (const f of def.fields) it[f.key] = '';
      if (key === 'nais') it.code = `NAI ${arr.length + 1}`;
      if (key === 'pirs') it.status = 'Open';
      arr.push(it);
      op.updated = new Date().toISOString(); saveNow();
      location.hash = `#/op/${op.id}/item/${key}/${it.id}`;
    });
  }

  function guidance(n) {
    const g = GUIDE.steps[n - 1];
    return `<details class="card guidance"><summary>What this step does</summary>
      <p>${g.summary}</p><ol>${g.substeps.map((s) => `<li>${s}</li>`).join('')}</ol>
      <p class="muted small"><b>Products:</b> ${g.products}</p></details>`;
  }

  function stepNav(op, n) {
    return `<div class="step-nav">
      ${n > 1 ? `<a class="btn" href="#/op/${esc(op.id)}/step/${n - 1}">← Step ${n - 1}</a>` : `<a class="btn" href="#/op/${esc(op.id)}">← Overview</a>`}
      ${n < 4 ? `<a class="btn primary" href="#/op/${esc(op.id)}/step/${n + 1}">Step ${n + 1} →</a>` : `<a class="btn primary" href="#/op/${esc(op.id)}/brief">Brief →</a>`}
    </div>`;
  }

  function renderStep(op, n) {
    setTitle(`Step ${n}`);
    const s = STEPS[n - 1];
    let body = '';
    if (n === 1) {
      body = `
        <h2>Boundaries</h2>
        <div class="card grid">
          ${field(op, 's1.ao', 'Area of operations (AO)', { type: 'textarea', full: true, ph: 'Boundaries, phase lines, grid extents' })}
          ${field(op, 's1.aoinf', 'Area of influence', { type: 'textarea', full: true, ph: 'Where friendly forces can directly affect operations by maneuver or fires' })}
          ${field(op, 's1.aoi', 'Area of interest (AOI)', { type: 'textarea', full: true, ph: 'Includes areas where threat forces or factors could affect the operation' })}
        </div>
        <h2>Significant characteristics</h2>
        <div class="card grid">
          ${field(op, 's1.characteristics', 'Characteristics of the OE that matter to this mission', { type: 'textarea', rows: 5, full: true, ph: 'Terrain types, weather, population, threat presence, infrastructure, information environment…' })}
          ${field(op, 's1.holdings', 'Current intelligence holdings', { type: 'textarea', rows: 3, full: true, ph: 'Existing products, databases, higher HQ IPOE, reporting' })}
        </div>
        <h2>Gaps & assumptions</h2>
        <div class="card grid">
          ${field(op, 's1.gaps', 'Intelligence & information gaps', { type: 'textarea', rows: 4, full: true, ph: 'One per line' })}
          ${field(op, 's1.assumptions', 'Assumptions (replace with facts as collection answers them)', { type: 'textarea', rows: 4, full: true, ph: 'One per line' })}
        </div>
        <h2>${LISTS.pirs.plural}</h2>
        <div class="card">${listBlock(op, 'pirs', 'Gaps the commander needs answered to make decisions. Link each to indicators and NAIs.')}</div>`;
    } else if (n === 2) {
      const t = op.s2.terrain;
      body = `
        <h2>Terrain (OAKOC)</h2>
        ${OAKOC.map((o) => `
          <details class="card section">
            <summary><span>${esc(o.name)}</span>${filled(t[o.k].desc) ? '<i class="dot ok"></i>' : '<i class="dot"></i>'}</summary>
            <p class="muted small">${esc(o.hint)}</p>
            <div class="grid">
              ${field(op, `s2.terrain.${o.k}.desc`, 'Analysis', { type: 'textarea', rows: 3, full: true })}
              ${field(op, `s2.terrain.${o.k}.friendly`, 'Effect on friendly operations', { type: 'textarea', rows: 2 })}
              ${field(op, `s2.terrain.${o.k}.threat`, 'Effect on threat operations', { type: 'textarea', rows: 2 })}
            </div>
          </details>`).join('')}
        <div class="card grid">${field(op, 's2.terrainSummary', 'Terrain summary / MCOO notes', { type: 'textarea', rows: 4, full: true, ph: 'Mobility corridors, restricted and severely restricted terrain, key terrain list' })}</div>

        <h2>Weather</h2>
        <div class="card grid">
          ${field(op, 's2.wx.period', 'Forecast period', { full: true, ph: 'e.g. 090600Z–120600ZDEC26' })}
          ${WX_FACTORS.map((f) => field(op, `s2.wx.${f.k}`, f.name, { ph: f.k === 'illum' ? 'BMNT, sunrise, sunset, EENT, moon %' : '' })).join('')}
          ${field(op, 's2.wx.summary', 'Weather summary & key effects', { type: 'textarea', rows: 3, full: true })}
          <a class="btn small-btn" href="#/tools">Calculate illumination →</a>
        </div>
        <h3 class="sub">Weather effects matrix</h3>
        <p class="muted small">Tap a cell to cycle Favorable → Marginal → Unfavorable → blank.</p>
        <div class="matrix-wrap"><table class="matrix wxfx">
          <thead><tr><th></th>${WX_SYSTEMS.map((s) => `<th>${esc(s.name)}</th>`).join('')}</tr></thead>
          <tbody>${WX_FACTORS.map((f) => `<tr><th>${esc(f.name)}</th>${WX_SYSTEMS.map((sy) => {
            const v = op.s2.wxfx[`${f.k}|${sy.k}`] || '';
            return `<td><button class="wx-cell r-${v || 'none'}" data-wx="${f.k}|${sy.k}" aria-label="${esc(f.name)} on ${esc(sy.name)}: ${WX_RATINGS[v]}">${v || '·'}</button></td>`;
          }).join('')}</tr>`).join('')}</tbody>
        </table></div>
        <p class="legend"><span class="r-F">F</span> Favorable <span class="r-M">M</span> Marginal <span class="r-U">U</span> Unfavorable</p>

        <h2>Civil considerations</h2>
        <p class="muted small">ASCOPE × PMESII-PT. Open a row and note what matters for each variable. Filled cells show in the grid.</p>
        <div class="matrix-wrap"><table class="matrix ascope-grid">
          <thead><tr><th></th>${PMESII.map((p) => `<th title="${esc(p.name)}">${esc(p.k === 'I2' ? 'I' : p.k)}</th>`).join('')}</tr></thead>
          <tbody>${ASCOPE.map((a) => `<tr><th>${esc(a.name)}</th>${PMESII.map((p) => `<td><span class="cell-dot ${filled(op.s2.ascope[`${a.k}|${p.k}`]) ? 'on' : ''}" title="${esc(a.name)} / ${esc(p.name)}"></span></td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>
        ${ASCOPE.map((a) => `
          <details class="card section">
            <summary><span>${esc(a.name)}</span><span class="muted small">${PMESII.filter((p) => filled(op.s2.ascope[`${a.k}|${p.k}`])).length}/8</span></summary>
            <div class="grid">${PMESII.map((p) => field(op, `s2.ascope.${a.k}|${p.k}`, p.name, { type: 'textarea', rows: 2 })).join('')}</div>
          </details>`).join('')}
        <div class="card grid">${field(op, 's2.civilSummary', 'Civil considerations summary', { type: 'textarea', rows: 3, full: true })}</div>

        <h2>Threat effects on operations</h2>
        <div class="card grid">${field(op, 's2.threatEffects', 'How threat forces, capabilities and influence affect friendly operations across the OE', { type: 'textarea', rows: 4, full: true })}</div>`;
    } else if (n === 3) {
      body = `
        <h2>Current situation</h2>
        <div class="card grid">${field(op, 's3.situation', 'Current threat situation', { type: 'textarea', rows: 5, full: true, ph: 'Disposition, composition, strength, recent activity and assessed intent' })}</div>
        <h2>${LISTS.threats.plural}</h2>
        <div class="card">${listBlock(op, 'threats', 'Order of battle: each force, its capabilities, vulnerabilities and how it fights.')}</div>
        <h2>Threat models</h2>
        <div class="card grid">${field(op, 's3.models', 'Doctrinal templates, tactics & options', { type: 'textarea', rows: 6, full: true, ph: 'How this threat normally fights: formations, frontages, timelines, sequence of actions, patterns observed' })}</div>
        <h2>${LISTS.hvts.plural}</h2>
        <div class="card">${listBlock(op, 'hvts', 'Assets the threat needs to succeed. Losing them significantly degrades its plan.')}</div>`;
    } else {
      const coas = op.s4.coas;
      body = `
        <h2>Threat objectives</h2>
        <div class="card grid">${field(op, 's4.objectives', 'Likely threat objectives & desired end state', { type: 'textarea', rows: 3, full: true })}</div>
        <h2>${LISTS.coas.plural}</h2>
        <div class="card">${listBlock(op, 'coas', 'Develop a full set of COAs, then designate the most likely (MLCOA) and most dangerous (MDCOA).')}</div>
        ${coas.length ? `<h3 class="sub">Likelihood × danger</h3>${riskPlot(op)}` : ''}
        <h2>Event template</h2>
        <div class="card">${listBlock(op, 'nais', 'NAIs where activity, or its absence, confirms or denies a threat COA.')}</div>
        ${op.s4.nais.length ? `<h3 class="sub">Event matrix</h3>${eventMatrixHTML(op)}` : ''}
        <h2>Decision support</h2>
        <div class="card grid">${field(op, 's4.decisionPoints', 'Decision points, TAIs & linked friendly decisions', { type: 'textarea', rows: 4, full: true, ph: 'e.g. DP 1: If enemy reaches PL GOLD before H+4 → commit reserve (TAI 2)' })}</div>`;
    }

    view.innerHTML = `${stepper(op, n)}
      <h2 class="step-title">Step ${n}: ${esc(s.title)}</h2>
      ${guidance(n)}
      ${body}
      ${stepNav(op, n)}`;

    bindAddButtons(op);
    $$('.wx-cell', view).forEach((b) => b.onclick = () => {
      const k = b.dataset.wx;
      const cur = op.s2.wxfx[k] || '';
      const next = WX_CYCLE[(WX_CYCLE.indexOf(cur) + 1) % WX_CYCLE.length];
      if (next) op.s2.wxfx[k] = next; else delete op.s2.wxfx[k];
      b.className = `wx-cell r-${next || 'none'}`;
      b.textContent = next || '·';
      op.updated = new Date().toISOString(); saveSoon();
    });
    // Keep the ASCOPE dot grid in sync while typing.
    if (n === 2) { view.addEventListener('input', ascopeSync); onLeave(() => view.removeEventListener('input', ascopeSync)); }
  }

  function ascopeSync(e) {
    const p = e.target.dataset && e.target.dataset.path;
    if (!p || !p.startsWith('s2.ascope.')) return;
    const [ak, pk] = p.slice(10).split('|');
    const r = ASCOPE.findIndex((a) => a.k === ak), c = PMESII.findIndex((x) => x.k === pk);
    const dot = $(`.ascope-grid tbody tr:nth-child(${r + 1}) td:nth-of-type(${c + 1}) .cell-dot`, view);
    if (dot) dot.classList.toggle('on', filled(e.target.value));
  }

  function riskPlot(op) {
    const pts = op.s4.coas.map((c, i) => ({ c, i, l: +c.likelihood || 0, d: +c.danger || 0 })).filter((p) => p.l && p.d);
    if (!pts.length) return `<p class="muted small">Rate likelihood and danger on each COA to plot them.</p>`;
    const S = 260, m = 28, cell = (S - m) / 5;
    const placed = {};
    const dots = pts.map((p) => {
      const key = `${p.l}|${p.d}`; const k = placed[key] = (placed[key] || 0) + 1;
      const x = m + (p.l - 0.5) * cell + (k - 1) * 9 - 4, y = (5 - p.d + 0.5) * cell + (k - 1) * 9 - 4;
      const cls = p.c.designation === 'MLCOA' ? 'ml' : p.c.designation === 'MDCOA' ? 'md' : '';
      return `<g class="pt ${cls}"><circle cx="${x}" cy="${y}" r="11"/><text x="${x}" y="${y + 4}" text-anchor="middle">${p.i + 1}</text></g>`;
    }).join('');
    let grid = '';
    for (let i = 0; i <= 5; i++) {
      grid += `<line x1="${m + i * cell}" y1="0" x2="${m + i * cell}" y2="${S - m}"/><line x1="${m}" y1="${i * cell}" x2="${S}" y2="${i * cell}"/>`;
    }
    return `<div class="card plot-card"><svg viewBox="0 0 ${S} ${S}" class="risk-plot" role="img" aria-label="COA likelihood versus danger">
      <rect x="${m + 2.5 * cell}" y="0" width="${2.5 * cell}" height="${2.5 * cell}" class="hot"/>
      <g class="grid">${grid}</g>${dots}
      <text x="${m + (S - m) / 2}" y="${S - 6}" text-anchor="middle" class="ax">Likelihood →</text>
      <text x="10" y="${(S - m) / 2}" text-anchor="middle" class="ax" transform="rotate(-90 10 ${(S - m) / 2})">Danger →</text>
    </svg>
    <ol class="plot-key">${op.s4.coas.map((c, i) => `<li>${esc(LISTS.coas.label(c, i))}${c.designation ? ` <b class="tag ${c.designation === 'MLCOA' ? 'ml' : c.designation === 'MDCOA' ? 'md' : ''}">${esc(c.designation)}</b>` : ''}</li>`).join('')}</ol></div>`;
  }

  function eventMatrixRows(op) {
    return op.s4.nais.map((n, i) => ({
      nai: n.code || `NAI ${i + 1}`,
      location: n.location || '',
      coa: coaName(op, n.coa),
      indicators: lines(n.indicators).join('; ') || n.description || '',
      net: n.net || '', nlt: n.nlt || '', assets: n.assets || '',
    }));
  }

  function eventMatrixHTML(op) {
    const rows = eventMatrixRows(op);
    return `<div class="matrix-wrap"><table class="matrix data">
      <thead><tr><th>NAI</th><th>Location</th><th>Confirms COA</th><th>Indicators</th><th>NET</th><th>NLT</th><th>Assets</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td>${esc(r.nai)}</td><td>${esc(r.location)}</td><td>${esc(r.coa)}</td><td>${esc(r.indicators)}</td><td>${esc(r.net)}</td><td>${esc(r.nlt)}</td><td>${esc(r.assets)}</td></tr>`).join('')}</tbody>
    </table></div>`;
  }

  // ---------------------------------------------------------------------------
  // Item editor (PIR, threat, HVT, COA, NAI)
  // ---------------------------------------------------------------------------
  function renderItem(op, key, itemId) {
    const def = LISTS[key];
    const arr = def && getPath(op, def.path);
    const idx = arr ? arr.findIndex((x) => x.id === itemId) : -1;
    if (idx < 0) { toast('Item not found'); location.replace(`#/op/${op.id}`); return; }
    const it = arr[idx];
    setTitle(def.noun.toUpperCase() === def.noun ? def.noun : def.noun[0].toUpperCase() + def.noun.slice(1));
    const back = `#/op/${op.id}/step/${def.step}`;
    view.innerHTML = `
      <a class="back" href="${back}">← Step ${def.step}: ${esc(STEPS[def.step - 1].short)}</a>
      <h2>${esc(def.noun)} ${idx + 1} of ${arr.length}</h2>
      <div class="card grid">
        ${def.fields.map((f) => field(op, `${def.path}.#${it.id}.${f.key}`, f.label, { ...f, full: true })).join('')}
      </div>
      <div class="step-nav">
        <div class="row">
          <button class="btn" id="move-up" ${idx === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
          <button class="btn" id="move-down" ${idx === arr.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
          <button class="btn danger" id="del-item">Delete</button>
        </div>
        <a class="btn primary" href="${back}">Done</a>
      </div>`;
    const move = (d) => {
      const j = idx + d; [arr[idx], arr[j]] = [arr[j], arr[idx]];
      op.updated = new Date().toISOString(); saveNow(); renderItem(op, key, itemId);
    };
    $('#move-up').onclick = () => move(-1);
    $('#move-down').onclick = () => move(1);
    $('#del-item').onclick = () => {
      if (!confirm(`Delete this ${def.noun}?`)) return;
      arr.splice(idx, 1);
      // Clear references to the deleted item.
      if (key === 'coas') op.s4.nais.forEach((n) => { if (n.coa === itemId) n.coa = ''; });
      if (key === 'pirs') op.s4.nais.forEach((n) => { if (n.pir === itemId) n.pir = ''; });
      op.updated = new Date().toISOString(); saveNow();
      location.hash = back;
    };
    const first = $('textarea, input', view);
    if (first && !first.value) first.focus();
  }

  // ---------------------------------------------------------------------------
  // Brief (summary product) — one model rendered to HTML and Markdown
  // ---------------------------------------------------------------------------
  function briefBlocks(op) {
    const B = [];
    const h = (level, text) => B.push({ t: 'h', level, text });
    const p = (text, label) => { if (filled(text)) B.push({ t: 'p', text, label }); };
    const list = (items, ordered) => { if (items.length) B.push({ t: 'list', items, ordered }); };
    const table = (head, rows) => { if (rows.length) B.push({ t: 'table', head, rows }); };

    B.push({ t: 'banner', text: op.classification });
    h(1, `IPOE — ${op.name}`);
    const metaLine = [op.meta.unit, op.meta.analyst && `Prepared by ${op.meta.analyst}`, `As of ${G.dtg(new Date())}`].filter(Boolean).join(' · ');
    B.push({ t: 'p', text: metaLine, muted: true });
    if (op.meta.start || op.meta.end) p(`${op.meta.start ? G.dtg(new Date(op.meta.start)) : '?'} to ${op.meta.end ? G.dtg(new Date(op.meta.end)) : '?'}`, 'Timeframe');
    p(op.meta.mission, 'Friendly mission');
    p(op.meta.intent, "Commander's intent");

    // Bottom line up front: MLCOA / MDCOA
    const ml = op.s4.coas.find((c) => c.designation === 'MLCOA');
    const md = op.s4.coas.find((c) => c.designation === 'MDCOA');
    if (ml || md) {
      h(2, 'Bottom line');
      if (ml) p(`${ml.name}${ml.objective ? ` — ${ml.objective}` : ''}`, 'Most likely COA');
      if (md) p(`${md.name}${md.objective ? ` — ${md.objective}` : ''}`, 'Most dangerous COA');
    }

    const s1 = op.s1;
    h(2, '1. Operational environment');
    p(s1.ao, 'Area of operations'); p(s1.aoinf, 'Area of influence'); p(s1.aoi, 'Area of interest');
    p(s1.characteristics, 'Significant characteristics');
    p(s1.holdings, 'Current holdings');
    if (lines(s1.gaps).length) { B.push({ t: 'p', label: 'Intelligence gaps', text: '' }); list(lines(s1.gaps)); }
    if (lines(s1.assumptions).length) { B.push({ t: 'p', label: 'Assumptions', text: '' }); list(lines(s1.assumptions)); }

    const s2 = op.s2;
    h(2, '2. Environmental effects');
    const tRows = OAKOC.filter((o) => filled(s2.terrain[o.k].desc) || filled(s2.terrain[o.k].friendly) || filled(s2.terrain[o.k].threat))
      .map((o) => [o.name, s2.terrain[o.k].desc, s2.terrain[o.k].friendly, s2.terrain[o.k].threat]);
    if (tRows.length) { h(3, 'Terrain (OAKOC)'); table(['Aspect', 'Analysis', 'Effect on friendly', 'Effect on threat'], tRows); }
    p(s2.terrainSummary, 'Terrain summary');
    const wxRows = WX_FACTORS.filter((f) => filled(s2.wx[f.k])).map((f) => [f.name, s2.wx[f.k]]);
    if (wxRows.length || filled(s2.wx.summary)) {
      h(3, `Weather${s2.wx.period ? ` (${s2.wx.period})` : ''}`);
      table(['Factor', 'Forecast'], wxRows);
      p(s2.wx.summary, 'Effects');
    }
    const usedWx = WX_FACTORS.filter((f) => WX_SYSTEMS.some((s) => s2.wxfx[`${f.k}|${s.k}`]));
    if (usedWx.length) {
      h(3, 'Weather effects matrix');
      table(['', ...WX_SYSTEMS.map((s) => s.name)], usedWx.map((f) => [f.name, ...WX_SYSTEMS.map((s) => WX_RATINGS[s2.wxfx[`${f.k}|${s.k}`] || ''])]));
    }
    const civ = [];
    for (const a of ASCOPE) for (const pm of PMESII) { const v = s2.ascope[`${a.k}|${pm.k}`]; if (filled(v)) civ.push([a.name, pm.name, v]); }
    if (civ.length || filled(s2.civilSummary)) { h(3, 'Civil considerations'); table(['ASCOPE', 'PMESII-PT', 'Consideration'], civ); p(s2.civilSummary, 'Summary'); }
    p(s2.threatEffects, 'Threat effects on operations');

    const s3 = op.s3;
    h(2, '3. Threat evaluation');
    p(s3.situation, 'Current situation');
    for (const [i, t] of s3.threats.entries()) {
      h(3, LISTS.threats.label(t, i));
      const kv = [['Type', t.type], ['Echelon', t.echelon], ['Strength', t.strength], ['Location', t.location], ['Composition', t.composition], ['Recent activity', t.activity], ['Capabilities', t.capabilities], ['Vulnerabilities', t.vulnerabilities], ['Doctrine & patterns', t.ttps], ['Confidence', t.confidence]].filter((r) => filled(r[1]));
      for (const [k, v] of kv) p(v, k);
    }
    p(s3.models, 'Threat models');
    if (s3.hvts.length) {
      h(3, 'High-value targets');
      table(['#', 'Target', 'Category', 'Priority', 'Why it matters'], s3.hvts.map((x, i) => [String(i + 1), x.name, x.category, x.priority, x.why]));
    }

    const s4 = op.s4;
    h(2, '4. Threat courses of action');
    p(s4.objectives, 'Threat objectives');
    const sorted = [...s4.coas].sort((a, b) => ({ MLCOA: 0, MDCOA: 1 }[a.designation] ?? 2) - ({ MLCOA: 0, MDCOA: 1 }[b.designation] ?? 2));
    for (const c of sorted) {
      const i = s4.coas.indexOf(c);
      h(3, `${LISTS.coas.label(c, i)}${c.designation ? ` (${c.designation})` : ''}`);
      const rating = [c.likelihood && `Likelihood ${c.likelihood}/5`, c.danger && `Danger ${c.danger}/5`].filter(Boolean).join(' · ');
      p(rating, 'Assessment');
      p(c.objective, 'Objective'); p(c.description, 'Description'); p(c.phases, 'Phases / timeline');
      if (lines(c.indicators).length) { B.push({ t: 'p', label: 'Indicators', text: '' }); list(lines(c.indicators)); }
      p(c.strengths, 'Strengths'); p(c.weaknesses, 'Weaknesses');
    }
    if (s4.nais.length) {
      h(3, 'Event matrix');
      table(['NAI', 'Location', 'Confirms COA', 'Indicators', 'NET', 'NLT', 'Assets'], eventMatrixRows(op).map((r) => [r.nai, r.location, r.coa, r.indicators, r.net, r.nlt, r.assets]));
    }
    p(s4.decisionPoints, 'Decision points');

    if (s1.pirs.length) {
      h(2, 'Information collection');
      table(['PIR', 'Question', 'Indicators', 'NAIs', 'LTIOV', 'Status'], s1.pirs.map((x, i) => {
        const linked = s4.nais.filter((n) => n.pir === x.id).map((n) => n.code).filter(Boolean);
        const nais = [x.nais, ...linked].filter(Boolean).join(', ');
        return [String(i + 1), x.question, lines(x.indicators).join('; '), nais, x.ltiov, x.status];
      }));
      for (const [i, x] of s1.pirs.entries()) if (filled(x.answer)) p(x.answer, `PIR ${i + 1} answer`);
    }
    B.push({ t: 'banner', text: op.classification });
    return B;
  }

  function blocksToHTML(B) {
    const nl = (s) => esc(s).replace(/\n/g, '<br>');
    return B.map((b) => {
      switch (b.t) {
        case 'banner': return b.text ? `<div class="brief-banner">${esc(b.text)}</div>` : '';
        case 'h': return `<h${b.level + 1}>${esc(b.text)}</h${b.level + 1}>`;
        case 'p': return `<p${b.muted ? ' class="muted"' : ''}>${b.label ? `<b>${esc(b.label)}${b.text ? ':' : ''}</b> ` : ''}${nl(b.text)}</p>`;
        case 'list': return `<${b.ordered ? 'ol' : 'ul'}>${b.items.map((i) => `<li>${esc(i)}</li>`).join('')}</${b.ordered ? 'ol' : 'ul'}>`;
        case 'table': return `<div class="matrix-wrap"><table class="matrix data"><thead><tr>${b.head.map((x) => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${nl(c || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
      }
      return '';
    }).join('\n');
  }

  function blocksToMarkdown(B) {
    const cell = (s) => String(s || '').replace(/\|/g, '\\|').replace(/\n+/g, '<br>');
    return B.map((b) => {
      switch (b.t) {
        case 'banner': return b.text ? `**${b.text}**` : '';
        case 'h': return `${'#'.repeat(b.level)} ${b.text}`;
        case 'p': return `${b.label ? `**${b.label}${b.text ? ':' : ''}** ` : ''}${b.muted ? `_${b.text}_` : b.text}`;
        case 'list': return b.items.map((i, n) => `${b.ordered ? `${n + 1}.` : '-'} ${i}`).join('\n');
        case 'table': return [`| ${b.head.map(cell).join(' | ')} |`, `| ${b.head.map(() => '---').join(' | ')} |`, ...b.rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');
      }
      return '';
    }).filter(Boolean).join('\n\n') + '\n';
  }

  function renderBrief(op) {
    setTitle('Brief');
    const B = briefBlocks(op);
    view.innerHTML = `
      <div class="row no-print brief-actions">
        <button class="btn primary" id="copy-md">Copy as text</button>
        <button class="btn" id="dl-md">Download .md</button>
        <button class="btn" id="print">Print / PDF</button>
        ${navigator.share ? '<button class="btn" id="share">Share</button>' : ''}
      </div>
      <article class="card brief">${blocksToHTML(B)}</article>
      <p class="muted small center no-print">The brief updates as you fill in the steps. Empty sections are left out.</p>`;
    const md = () => blocksToMarkdown(briefBlocks(op));
    $('#copy-md').onclick = () => copyText(md());
    $('#dl-md').onclick = () => download(`${slug(op.name)}-ipoe-brief.md`, md(), 'text/markdown');
    $('#print').onclick = () => window.print();
    const sh = $('#share');
    if (sh) sh.onclick = () => navigator.share({ title: `IPOE — ${op.name}`, text: md() }).catch(() => {});
  }

  // ---------------------------------------------------------------------------
  // Tools: DTG, position/MGRS, illumination
  // ---------------------------------------------------------------------------
  let clockTimer = null;
  function renderTools() {
    setTitle('Tools');
    const op = currentOp();
    const today = new Date();
    const iso = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    const lat0 = op && op.meta.lat ? op.meta.lat : (localStorage.getItem('ipoe.lastLat') || '');
    const lon0 = op && op.meta.lon ? op.meta.lon : (localStorage.getItem('ipoe.lastLon') || '');
    view.innerHTML = `
      <h2>Date-time group</h2>
      <div class="card dtg">
        <div><span class="muted small">Zulu</span><div class="big mono" id="dtg-z"></div></div>
        <div><span class="muted small">Local</span><div class="big mono" id="dtg-l"></div></div>
        <button class="btn" id="copy-dtg">Copy</button>
      </div>

      <h2>Position & MGRS</h2>
      <div class="card">
        <button class="btn primary" id="gps">Use my location</button>
        <div id="gps-out" class="out"></div>
        <div class="grid two">
          <label class="field"><span>Latitude</span><input id="cv-lat" inputmode="decimal" placeholder="e.g. 34.5553" value="${esc(lat0)}"></label>
          <label class="field"><span>Longitude</span><input id="cv-lon" inputmode="decimal" placeholder="e.g. 69.2075" value="${esc(lon0)}"></label>
        </div>
        <div id="ll-out" class="out"></div>
        <label class="field"><span>MGRS → lat/lon</span><input id="cv-mgrs" placeholder="e.g. 42S WD 15400 23500" autocapitalize="characters" autocomplete="off"></label>
        <div id="mgrs-out" class="out"></div>
      </div>

      <h2>Illumination data</h2>
      <div class="card">
        <p class="muted small">Sun and moon times for the latitude/longitude above, in this device's local time (${esc(Intl.DateTimeFormat().resolvedOptions().timeZone || 'local')}). Calculated offline.</p>
        <div class="grid two">
          <label class="field"><span>Start date</span><input type="date" id="il-date" value="${iso}"></label>
          <label class="field"><span>Days</span><select id="il-days">${[1, 3, 5, 7, 10, 14].map((d) => opt(d, d, d === 7)).join('')}</select></label>
        </div>
        <div class="row"><button class="btn primary" id="il-go">Calculate</button>
        ${op ? `<button class="btn" id="il-add" disabled>Add to ${esc(trunc(op.name, 20))} weather</button>` : ''}</div>
        <div id="il-out"></div>
      </div>`;

    const tick = () => {
      const z = $('#dtg-z'); if (!z) { clearInterval(clockTimer); return; }
      const now = new Date();
      z.textContent = G.dtg(now, true); $('#dtg-l').textContent = G.dtg(now, false);
    };
    clearInterval(clockTimer); tick(); clockTimer = setInterval(tick, 1000);
    $('#copy-dtg').onclick = () => copyText(G.dtg(new Date(), true));

    const showLL = () => {
      const lat = parseFloat($('#cv-lat').value), lon = parseFloat($('#cv-lon').value);
      const out = $('#ll-out');
      if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) { out.innerHTML = ''; return; }
      localStorage.setItem('ipoe.lastLat', lat); localStorage.setItem('ipoe.lastLon', lon);
      const m = G.toMGRS(lat, lon);
      out.innerHTML = `<div class="kv"><span>MGRS</span><b class="mono">${m ? esc(m) : 'Outside UTM/MGRS coverage (polar)'}</b>${m ? `<button class="btn tiny" data-copy="${esc(m)}">Copy</button>` : ''}</div>
        <div class="kv"><span>DMS</span><b class="mono">${esc(G.toDMS(lat, 'N', 'S'))} ${esc(G.toDMS(lon, 'E', 'W'))}</b></div>`;
    };
    $('#cv-lat').oninput = showLL; $('#cv-lon').oninput = showLL; showLL();

    $('#cv-mgrs').oninput = (e) => {
      const r = G.fromMGRS(e.target.value);
      const out = $('#mgrs-out');
      if (!e.target.value.trim()) { out.innerHTML = ''; return; }
      if (!r) { out.innerHTML = '<p class="muted small">Not a valid MGRS grid yet (zone, band, 100 km square, even number of digits).</p>'; return; }
      const c = r.center;
      out.innerHTML = `<div class="kv"><span>Centre</span><b class="mono">${c.lat.toFixed(5)}, ${c.lon.toFixed(5)}</b><button class="btn tiny" data-use="${c.lat.toFixed(6)},${c.lon.toFixed(6)}">Use</button></div>
        <div class="kv"><span>Precision</span><b>${r.precisionMeters >= 1000 ? r.precisionMeters / 1000 + ' km' : r.precisionMeters + ' m'}</b></div>`;
    };

    view.addEventListener('click', toolsClick);
    onLeave(() => { view.removeEventListener('click', toolsClick); clearInterval(clockTimer); });
    $('#gps').onclick = async () => {
      const out = $('#gps-out');
      out.innerHTML = '<p class="muted small">Getting position…</p>';
      try {
        const p = await getPosition();
        $('#cv-lat').value = p.lat.toFixed(6); $('#cv-lon').value = p.lon.toFixed(6); showLL();
        out.innerHTML = `<p class="muted small">Accuracy ±${Math.round(p.acc)} m</p>`;
      } catch (err) { out.innerHTML = `<p class="muted small">Location unavailable: ${esc(err.message || 'permission denied')}</p>`; }
    };

    let lastIllum = '';
    $('#il-go').onclick = () => {
      const lat = parseFloat($('#cv-lat').value), lon = parseFloat($('#cv-lon').value);
      if (!isFinite(lat) || !isFinite(lon)) { toast('Enter a latitude and longitude first'); return; }
      const [y, m, d] = $('#il-date').value.split('-').map(Number);
      if (!y) { toast('Pick a start date'); return; }
      const days = +$('#il-days').value;
      const rows = [];
      for (let i = 0; i < days; i++) {
        const day = new Date(y, m - 1, d + i);
        const r = G.illumination(day.getFullYear(), day.getMonth() + 1, day.getDate(), lat, lon);
        rows.push({ day, ...r });
      }
      const moonTxt = (t, r) => t ? fmtTime(t) : (r.moon.alwaysUp ? 'up' : r.moon.alwaysDown ? 'down' : '—');
      $('#il-out').innerHTML = `<div class="matrix-wrap"><table class="matrix data illum">
        <thead><tr><th>Date</th><th>BMNT</th><th>Sunrise</th><th>Sunset</th><th>EENT</th><th>Moonrise</th><th>Moonset</th><th>Moon</th></tr></thead>
        <tbody>${rows.map((r) => `<tr>
          <td>${r.day.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</td>
          <td>${fmtTime(r.sun.bmnt)}</td><td>${fmtTime(r.sun.sunrise)}</td><td>${fmtTime(r.sun.sunset)}</td><td>${fmtTime(r.sun.eent)}</td>
          <td>${moonTxt(r.moon.rise, r)}</td><td>${moonTxt(r.moon.set, r)}</td>
          <td>${Math.round(r.illum.fraction * 100)}%<br><span class="muted small">${esc(r.illum.name)}</span></td></tr>`).join('')}</tbody>
      </table></div><p class="muted small">BMNT/EENT: begin morning / end evening nautical twilight (sun 12° below horizon). Moon % at local midnight starting each date. Times are approximate (±2 min sun, ±5 min moon).</p>`;
      lastIllum = rows.map((r) => `${r.day.toISOString().slice(0, 10)}: BMNT ${fmtTime(r.sun.bmnt)}, SR ${fmtTime(r.sun.sunrise)}, SS ${fmtTime(r.sun.sunset)}, EENT ${fmtTime(r.sun.eent)}, MR ${moonTxt(r.moon.rise, r)}, MS ${moonTxt(r.moon.set, r)}, ${Math.round(r.illum.fraction * 100)}% illum`).join('\n');
      const add = $('#il-add'); if (add) add.disabled = false;
    };
    const add = $('#il-add');
    if (add) add.onclick = () => {
      if (!lastIllum) return;
      op.s2.wx.illum = lastIllum.split('\n')[0];
      op.s2.wx.summary = (op.s2.wx.summary ? op.s2.wx.summary + '\n\n' : '') + 'Illumination (local time):\n' + lastIllum;
      op.updated = new Date().toISOString(); saveNow();
      toast('Added to Step 2 weather');
    };
  }
  function toolsClick(e) {
    const c = e.target.closest('[data-copy]'); if (c) copyText(c.dataset.copy);
    const u = e.target.closest('[data-use]');
    if (u) { const [la, lo] = u.dataset.use.split(','); $('#cv-lat').value = la; $('#cv-lon').value = lo; $('#cv-lat').dispatchEvent(new Event('input')); }
  }

  // ---------------------------------------------------------------------------
  // Guide
  // ---------------------------------------------------------------------------
  const GUIDE = {
    steps: [
      {
        summary: 'Bound the problem. Decide where to look, what matters, and what you still need to find out.',
        substeps: ['Identify the limits of the area of operations and the area of influence.', 'Identify the limits of the area of interest — wide enough to include threats and factors that could affect the mission.', 'Identify significant characteristics of the OE that need further analysis.', 'Evaluate current operations and intelligence holdings to see what is already known.', 'Identify gaps and make assumptions where needed; turn the critical gaps into PIRs.', 'Initiate collection and requests for information to fill the gaps.'],
        products: 'AO / AOI overlay, list of significant characteristics, gaps, assumptions, initial PIRs and requests for information.',
      },
      {
        summary: 'Explain how the environment helps or hinders both friendly and threat forces. The question is always "so what?" — not just a description.',
        substeps: ['Describe how the threat can affect friendly operations across the OE.', 'Analyse terrain using OAKOC and build the modified combined obstacle overlay (MCOO).', 'Analyse weather and its effects on people, equipment and operations (weather effects matrix, illumination data).', 'Analyse civil considerations with ASCOPE, cross-referenced against PMESII-PT.'],
        products: 'MCOO, terrain effects matrix, weather forecast and effects matrix, light data, civil considerations overlays and ASCOPE/PMESII-PT matrix.',
      },
      {
        summary: 'Understand the threat: what it has, how it normally fights, and what it cannot do without.',
        substeps: ['Identify threat characteristics: composition, disposition, strength, combat effectiveness, doctrine and tactics, support, recent activity.', 'Create or refine threat models: doctrinal templates showing how the threat fights when not constrained by the environment.', 'Describe the threat\'s tactics and options.', 'Identify high-value targets — assets the threat needs to accomplish its mission.'],
        products: 'Threat characteristics / order of battle, threat models and doctrinal templates, HVT list.',
      },
      {
        summary: 'Combine the threat models with the effects of the environment to predict what the threat will actually do here.',
        substeps: ['Identify likely threat objectives and desired end state.', 'Identify the full set of COAs available to the threat.', 'Evaluate and prioritise each COA; designate the most likely (MLCOA) and most dangerous (MDCOA).', 'Develop each COA in as much detail as time allows (situation templates).', 'Identify initial collection requirements: NAIs and indicators that confirm or deny each COA (event template and event matrix).'],
        products: 'Situation templates per COA, event template, event matrix, MLCOA / MDCOA statements, updated PIRs and collection plan.',
      },
    ],
    frameworks: [
      { t: 'OAKOC — military aspects of terrain', items: OAKOC.map((o) => `<b>${o.name}:</b> ${o.hint}`) },
      { t: 'ASCOPE — civil considerations', items: ['<b>Areas:</b> key localities and how they matter to the population and the threat (districts, safe havens, enclaves).', '<b>Structures:</b> existing structures with significance: bridges, hospitals, places of worship, power plants, cell towers.', '<b>Capabilities:</b> the ability of local authorities and organisations to provide key services (power, water, health, security).', '<b>Organizations:</b> groups that are not part of the threat or friendly force: tribes, NGOs, businesses, unions, criminal groups.', '<b>People:</b> population groups, key leaders and communicators, attitudes and perceptions.', '<b>Events:</b> routine, cyclical, planned or spontaneous: elections, holidays, harvests, protests, disasters.'] },
      { t: 'PMESII-PT — operational variables', items: ['<b>Political</b>', '<b>Military</b>', '<b>Economic</b>', '<b>Social</b>', '<b>Information</b>', '<b>Infrastructure</b>', '<b>Physical environment</b>', '<b>Time</b>'] },
      { t: 'METT-TC — mission variables', items: ['<b>M</b>ission', '<b>E</b>nemy', '<b>T</b>errain and weather', '<b>T</b>roops and support available', '<b>T</b>ime available', '<b>C</b>ivil considerations'] },
      { t: 'Weather factors', items: ['<b>Visibility:</b> fog, haze, dust, smoke — affects observation, target acquisition, aviation and UAS.', '<b>Wind:</b> affects aviation, UAS, parachute operations, smoke and obscurants, CBRN hazards and long-range fires.', '<b>Precipitation:</b> affects trafficability, visibility, sensors and soldier effectiveness.', '<b>Cloud cover / ceiling:</b> affects aviation, close air support, UAS altitude and illumination.', '<b>Temperature & humidity:</b> affect personnel, equipment performance, density altitude and thermal sights (thermal crossover).', '<b>Illumination:</b> BMNT, sunrise, sunset, EENT, moonrise/moonset and lunar illumination affect night operations and NVG performance.', 'Set thresholds from your own systems\' operating limits — e.g. each UAS has its own wind and precipitation limits.'] },
    ],
    glossary: [
      ['AO', 'Area of operations: the area assigned to a commander, with authority and responsibility for it.'],
      ['AOI', 'Area of interest: the area of concern to the commander, including areas occupied by threat forces who could jeopardise the mission.'],
      ['Area of influence', 'The area in which a commander can directly influence operations by maneuver or fires.'],
      ['BMNT / EENT', 'Begin morning nautical twilight / end evening nautical twilight — sun 12° below the horizon.'],
      ['CCIR', "Commander's critical information requirements: PIRs plus friendly force information requirements (FFIRs)."],
      ['COA', 'Course of action.'],
      ['Decision point', 'A point in space and time where the commander anticipates making a key decision.'],
      ['DST', 'Decision support template: combines the event template with decision points and TAIs.'],
      ['Event template', 'A guide for collection showing the NAIs where activity, or lack of it, will indicate which COA the threat has adopted.'],
      ['Event matrix', 'A table that adds detail to the event template: NAIs, indicators and when to expect them (NET/NLT).'],
      ['HVT', 'High-value target: an asset the threat needs to accomplish its mission.'],
      ['HPT', 'High-payoff target: an HVT whose loss to the threat significantly contributes to the success of the friendly COA.'],
      ['Indicator', 'An item of information that reflects the intention or capability of a threat to adopt or reject a COA.'],
      ['IPB / IPOE', 'Intelligence preparation of the battlefield / of the operational environment: a systematic process of analysing the threat and environment in a specific area.'],
      ['LTIOV', 'Latest time information is of value.'],
      ['MCOO', 'Modified combined obstacle overlay: shows terrain as unrestricted, restricted or severely restricted, with mobility corridors and avenues of approach.'],
      ['MDCOA', 'Most dangerous course of action: the threat COA that would most harm the friendly mission.'],
      ['MLCOA', 'Most likely course of action: the threat COA judged most probable.'],
      ['NAI', 'Named area of interest: where information that satisfies a requirement is expected to be collected.'],
      ['NET / NLT', 'No earlier than / no later than.'],
      ['OE', 'Operational environment: the conditions, circumstances and influences that affect the employment of capabilities and the commander\'s decisions.'],
      ['PIR', 'Priority intelligence requirement: information the commander needs about the threat and the environment, prioritised for collection.'],
      ['SITTEMP', 'Situation template: a depiction of assumed threat dispositions for a specific COA, based on doctrine and the effects of the environment.'],
      ['TAI', 'Target area of interest: where friendly forces can engage and defeat threat forces or systems.'],
    ],
  };

  function renderGuide() {
    setTitle('Guide');
    view.innerHTML = `
      <div class="card">
        <p><b>IPOE</b> — intelligence preparation of the operational environment — is a systematic, continuous process for analysing the threat and the environment in a specific area, to support the commander's decisions. It is done in four steps and refined throughout the operation as new information arrives.</p>
      </div>
      <h2>The four steps</h2>
      ${GUIDE.steps.map((g, i) => `<details class="card section"${i === 0 ? ' open' : ''}>
        <summary><span><span class="step-num">${i + 1}</span>${esc(STEPS[i].title)}</span></summary>
        <p>${g.summary}</p><ol>${g.substeps.map((s) => `<li>${s}</li>`).join('')}</ol>
        <p class="muted small"><b>Products:</b> ${g.products}</p></details>`).join('')}
      <h2>Frameworks</h2>
      ${GUIDE.frameworks.map((f) => `<details class="card section"><summary><span>${esc(f.t)}</span></summary><ul>${f.items.map((i) => `<li>${i}</li>`).join('')}</ul></details>`).join('')}
      <h2>Glossary</h2>
      <div class="card"><input type="search" id="gl-q" placeholder="Search terms" aria-label="Search glossary">
        <dl class="glossary">${GUIDE.glossary.map(([t, d]) => `<div data-g="${esc((t + ' ' + d).toLowerCase())}"><dt>${esc(t)}</dt><dd>${esc(d)}</dd></div>`).join('')}</dl></div>
      <p class="muted small center">Summarised from publicly available doctrine on IPB/IPOE. Follow your organisation's current doctrine and SOPs.</p>`;
    $('#gl-q').oninput = (e) => {
      const q = e.target.value.trim().toLowerCase();
      $$('.glossary > div', view).forEach((d) => { d.hidden = q && !d.dataset.g.includes(q); });
    };
  }

  // ---------------------------------------------------------------------------
  // Training example (entirely fictional)
  // ---------------------------------------------------------------------------
  function exampleOp() {
    const op = blankOp('EXERCISE IRON VALLEY');
    const ids = { c1: uid(), c2: uid(), c3: uid(), p1: uid(), p2: uid() };
    Object.assign(op.meta, {
      unit: '1st Battalion (fictional training unit)', analyst: 'Bn S2',
      mission: 'NLT 140600 1st Bn seizes OBJ FALCON (the Harlow Ridge crossings) to secure the brigade\'s northern flank.',
      intent: 'Retain the bridges intact. Prevent enemy reinforcement from the north before the brigade main effort crosses.',
      lat: '47.1', lon: '9.5',
    });
    Object.assign(op.s1, {
      ao: 'Bounded west by the Marn River, east by Route BLUE, south by PL COPPER, north by PL GOLD (approx. 12 × 18 km).',
      aoinf: 'AO plus 8 km north of PL GOLD (range of battalion mortars and attached UAS).',
      aoi: 'AO plus the Kessel Valley up to the town of Ostra, 30 km north — the route enemy reserves would use.',
      characteristics: 'Wooded ridgelines running N–S, two bridges over the Marn, one paved MSR (Route BLUE), mixed farmland. Population ~20,000 mostly in Harlow town. Seasonal fog in the valley in the morning.',
      holdings: 'Brigade IPOE annex, 1:50k maps, imagery 5 days old, patrol reports from the screen line.',
      gaps: 'Location of the enemy reserve company\nWhether the bridges are prepared for demolition\nCondition of the ford at Kestrel Bend after rain',
      assumptions: 'Enemy will defend the bridges rather than destroy them before H-hour\nCivilian traffic will use Route BLUE until H-12',
    });
    op.s1.pirs = [
      { id: ids.p1, question: 'Will the enemy reserve company move south of Ostra before H+6?', ltiov: 'H+4', decision: 'Commit Company C to block at PL GOLD', indicators: 'Vehicle movement on Route BLUE north of PL GOLD\nIncreased radio traffic at Ostra\nEngineer activity at the Ostra bridge', nais: '', status: 'Open', answer: '' },
      { id: ids.p2, question: 'Are the Harlow bridges prepared for demolition?', ltiov: 'H-6', decision: 'Bridge assault method', indicators: 'Engineer vehicles at bridges\nCivilian traffic stopped on bridges', nais: '', status: 'Open', answer: '' },
    ];
    const t = op.s2.terrain;
    t.obs = { desc: 'Harlow Ridge dominates the valley with fields of fire up to 2,500 m eastward. Woods on the west bank limit observation to under 300 m.', friendly: 'Overwatch from Hill 412 covers both bridges.', threat: 'Enemy on Harlow Ridge can observe our approach from the south for ~4 km.' };
    t.aa = { desc: 'AA1: Route BLUE, company-sized, unrestricted. AA2: farm tracks along the east bank, platoon-sized, restricted when wet.', friendly: 'AA1 fastest to OBJ FALCON but exposed.', threat: 'Enemy reserve would use AA1 from Ostra.' };
    t.kt = { desc: 'Hill 412; the north bridge; the Route BLUE / Harlow junction.', friendly: 'Hill 412 is key for overwatch.', threat: 'The junction controls reinforcement.' };
    t.obst = { desc: 'Marn River (fordable only at Kestrel Bend in dry conditions); steep wooded slopes on Harlow Ridge (severely restricted for vehicles).', friendly: 'Crossing limited to the bridges or the ford.', threat: 'River protects the enemy western flank.' };
    t.cc = { desc: 'Dense woods west of the river give good concealment; little cover in the farmland east.', friendly: 'Assembly areas in the western woods.', threat: 'Enemy positions in the treeline are hard to detect from the air.' };
    op.s2.terrainSummary = 'Two mobility corridors run N–S: Route BLUE (unrestricted) and the east-bank tracks (restricted). Harlow Ridge is severely restricted for vehicles.';
    Object.assign(op.s2.wx, { period: 'Next 72 hours', vis: 'Morning valley fog, < 800 m until ~0900', wind: 'W 8–12 kt, gusts 20 kt on ridges', precip: 'Showers possible day 2', cloud: 'Broken, 2,500 ft', temp: '2 to 11 °C', hum: 'High in the mornings', illum: 'Low lunar illumination', summary: 'Morning fog favours concealment of a dawn approach but degrades UAS and optics until mid-morning. Ridge gusts are marginal for small UAS.' });
    op.s2.wxfx = { 'vis|dis': 'F', 'vis|uas': 'U', 'vis|isr': 'U', 'vis|rw': 'M', 'wind|uas': 'M', 'wind|rw': 'M', 'precip|mtd': 'M', 'illum|dis': 'F', 'illum|isr': 'M', 'cloud|rw': 'M' };
    op.s2.ascope = {
      'A|S': 'Harlow old town — dense population, narrow streets.',
      'S|I2': 'Two road bridges; the Harlow power substation feeds the valley.',
      'O|P': 'Town council cooperates with authorities; a local militia is sympathetic to the enemy.',
      'P|S': 'Population largely wants to stay neutral; expect displaced persons on Route BLUE.',
      'E|T': 'Weekly market on Saturday brings heavy civilian traffic into Harlow.',
    };
    op.s2.civilSummary = 'Avoid fires in Harlow old town. Expect civilian traffic on Route BLUE; plan for displaced persons control.';
    op.s2.threatEffects = 'Enemy artillery north of PL GOLD can range the bridges. Enemy small UAS observe Route BLUE.';
    op.s3.situation = 'An enemy motorized company (-) defends the Harlow bridges, with a reserve company believed to be near Ostra. Morale assessed as moderate.';
    op.s3.threats = [
      { id: uid(), name: '2nd Motorized Company (-)', type: 'Conventional', echelon: 'Company', strength: '~90 pax, 8 wheeled APCs', location: 'Harlow bridges and the ridge', composition: '2 motorized platoons, 1 AT section, mortar section', activity: 'Digging in on the ridge for the past 48 h', capabilities: 'Defend the bridges for 6–8 hours; call indirect fire; limited counter-attack', vulnerabilities: 'Thin on the western bank; depends on a single resupply route (Route BLUE)', ttps: 'Defends from reverse slopes; uses obstacles to channel attackers into engagement areas', confidence: 'Moderate' },
      { id: uid(), name: 'Reserve company', type: 'Conventional', echelon: 'Company', strength: '~110 pax', location: 'Vicinity Ostra (unconfirmed)', composition: 'Motorized infantry with 2 IFVs', activity: 'Not observed in 24 h', capabilities: 'Reinforce the bridges within ~3 h via Route BLUE', vulnerabilities: 'Must move on Route BLUE through a narrow defile', ttps: '', confidence: 'Low' },
    ];
    op.s3.models = 'Doctrinally defends with two platoons forward, one in depth, AT section covering the main avenue. Reserve commits when the forward position is penetrated.';
    op.s3.hvts = [
      { id: uid(), name: 'Company CP', category: 'Command & control', unit: '2nd Motorized Company', priority: '1', why: 'Coordinates the defence and calls for the reserve.', location: 'Likely in the farm compound behind the ridge' },
      { id: uid(), name: 'Mortar section', category: 'Fires', unit: '2nd Motorized Company', priority: '2', why: 'Only organic indirect fire covering the bridges.', location: 'Reverse slope of the ridge' },
      { id: uid(), name: 'Engineer demolition team', category: 'Engineer', unit: '2nd Motorized Company', priority: '1', why: 'Can deny the bridges.', location: 'At or near the bridges' },
    ];
    op.s4.objectives = 'Hold the Harlow crossings to keep the valley open for a later counter-offensive.';
    op.s4.coas = [
      { id: ids.c1, name: 'COA 1 — Defend the bridges, reinforce from Ostra', designation: 'MLCOA', objective: 'Retain the crossings', description: 'The company defends forward on the ridge and at the bridges. On contact it requests the reserve, which moves south on Route BLUE and arrives about H+3.', phases: 'H-12: screen; H-hour: defend; H+1–H+3: reserve moves; H+4: counter-attack if the bridges are threatened', indicators: 'Reserve vehicles move south of Ostra\nCounter-reconnaissance on Route BLUE\nIncreased indirect fire on the southern approach', strengths: 'Good observation from the ridge', weaknesses: 'Reserve exposed in the defile', likelihood: '4', danger: '3' },
      { id: ids.c2, name: 'COA 2 — Destroy the bridges and withdraw', designation: 'MDCOA', objective: 'Deny the crossings', description: 'On contact the enemy blows both bridges and withdraws north to Ostra, stalling the brigade advance.', phases: 'H-hour: delay; H+1: demolition; H+2: withdraw', indicators: 'Engineer activity at the bridges\nCivilian traffic stopped on the bridges\nWithdrawal of the mortar section', strengths: 'Achieves the delay at low cost', weaknesses: 'Gives up the crossings permanently', likelihood: '2', danger: '5' },
      { id: ids.c3, name: 'COA 3 — Spoiling attack south', designation: 'Other', objective: 'Disrupt our assembly', description: 'Reserve attacks south along the east bank before H-hour to disrupt the assembly area.', phases: '', indicators: 'Reserve moves early (before H-hour)', strengths: '', weaknesses: 'Leaves the bridges weak', likelihood: '1', danger: '4' },
    ];
    op.s4.nais = [
      { id: uid(), code: 'NAI 1', location: 'Route BLUE defile north of PL GOLD', coa: ids.c1, description: 'Reserve movement south', indicators: 'Company-size column southbound\nIFVs on Route BLUE', net: 'H-6', nlt: 'H+4', pir: ids.p1, assets: 'UAS, OP North' },
      { id: uid(), code: 'NAI 2', location: 'Harlow north bridge', coa: ids.c2, description: 'Demolition preparation', indicators: 'Engineer vehicles\nWork on bridge piers', net: 'H-24', nlt: 'H-6', pir: ids.p2, assets: 'Scout section' },
      { id: uid(), code: 'NAI 3', location: 'East-bank farm tracks', coa: ids.c3, description: 'Early reserve movement', indicators: 'Vehicles on the farm tracks before H-hour', net: 'H-12', nlt: 'H-hour', pir: '', assets: 'OP East' },
    ];
    op.s4.decisionPoints = 'DP 1: If NAI 1 shows the reserve moving south before H+2, commit Company C to block at PL GOLD.\nDP 2: If NAI 2 shows demolition preparation, switch to a rapid bridge seizure with the scout section leading.';
    return op;
  }

  // ---------------------------------------------------------------------------
  // Install & service worker
  // ---------------------------------------------------------------------------
  let deferredInstall = null;
  function promptInstall() {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    deferredInstall.userChoice.finally(() => { deferredInstall = null; const b = $('#install'); if (b) b.hidden = true; });
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); deferredInstall = e;
    const b = $('#install'); if (b) { b.hidden = false; b.onclick = promptInstall; }
  });

  const updateOnline = () => { $('#offline-badge').hidden = navigator.onLine; };
  window.addEventListener('online', updateOnline);
  window.addEventListener('offline', updateOnline);
  updateOnline();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').then((reg) => {
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          nw && nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) toast('Updated — reopen the app to use the new version');
          });
        });
      }).catch((e) => console.warn('Service worker registration failed', e));
    });
  }

  route();
})();
