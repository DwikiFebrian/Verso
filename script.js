'use strict';
const SEED = 'verso-fixed-seed-v1';
const STATUSES = ['public_domain','licensed','permission_granted','original','unknown'];

/* ---------- dates (calendar days, computed in UTC to avoid DST drift) ---------- */
const getDateKey = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const toDay = k => Date.parse(k + 'T00:00:00Z') / 864e5;
const fromDay = n => new Date(n * 864e5).toISOString().slice(0,10);
const getDayOfYear = k => toDay(k) - toDay(k.slice(0,4) + '-01-01') + 1;

/* ---------- selection engine ---------- */
function generateSeededShuffle(ids, seed) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const rand = () => {               // mulberry32
    let t = h += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  const a = [...ids].sort();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* A cycle never crosses New Year. Least-used poems go first. Existing cycles are never edited. */
function getNextCycle(cycles, poems, start) {
  const year = start.slice(0,4);
  const number = cycles.filter(c => c.start.startsWith(year)).length + 1;
  const used = {};
  cycles.forEach(c => c.order.forEach(id => used[id] = (used[id] || 0) + 1));
  const pool = poems.filter(p => p.active !== false).map(p => p.id);
  if (!pool.length) throw new Error('No active poems.');
  const order = generateSeededShuffle(pool, `${SEED}|${year}|${number}`)
    .sort((a,b) => (used[a] || 0) - (used[b] || 0))
    .slice(0, toDay(year + '-12-31') - toDay(start) + 1);
  const last = cycles.at(-1)?.order.at(-1);
  if (order.length > 1 && order[0] === last) [order[0], order[1]] = [order[1], order[0]];
  return { cycle: number, start, order };
}
const endDay = c => toDay(c.start) + c.order.length - 1;

/* Appends cycles until the horizon is covered. */
function extendManifest(manifest, poems, horizon) {
  const cycles = [...manifest.cycles];
  while (!cycles.length || endDay(cycles.at(-1)) < toDay(horizon)) {
    const start = cycles.length ? fromDay(endDay(cycles.at(-1)) + 1) : manifest.launch;
    cycles.push(getNextCycle(cycles, poems, start));
  }
  const scheduled = new Set(cycles.flatMap(c => c.order));
  return { ...manifest, collectionVersion: manifest.collectionVersion + 1, cycles,
    pending: poems.filter(p => p.active !== false && !scheduled.has(p.id)).map(p => p.id) };
}

/* Returns {id, provisional} or null. Never writes anything. */
function getPoemForDate(key, manifest, poems) {
  if (key < manifest.launch) return null;
  const find = m => m.cycles.find(c => toDay(key) >= toDay(c.start) && toDay(key) <= endDay(c));
  let cycle = find(manifest), provisional = false;
  if (!cycle) { cycle = find(extendManifest(manifest, poems, key)); provisional = true; }
  return { id: cycle.order[toDay(key) - toDay(cycle.start)], provisional };
}

/* ---------- validation ---------- */
function validatePoems(poems, manifest) {
  const errors = [], ids = new Set();
  if (!Array.isArray(poems)) return ['poems.json must be a list.'];
  poems.forEach((p,i) => {
    const name = p.id || `poem #${i+1}`;
    for (const f of ['id','title','author','language','text'])
      if (typeof p[f] !== 'string' || !p[f].trim()) errors.push(`${name}: missing or empty "${f}".`);
    if (ids.has(p.id)) errors.push(`${name}: duplicate ID.`);
    ids.add(p.id);
    if (p.year != null && !Number.isInteger(p.year)) errors.push(`${name}: year must be a whole number.`);
    if (p.copyright_status && !STATUSES.includes(p.copyright_status)) errors.push(`${name}: unsupported copyright status.`);
  });
  if (!manifest || !Array.isArray(manifest.cycles) || !manifest.launch) return [...errors, 'manifest.json needs "launch" and "cycles".'];
  let previousEnd = null;
  manifest.cycles.forEach(c => {
    if (new Set(c.order).size !== c.order.length) errors.push(`Cycle from ${c.start}: a poem appears twice.`);
    c.order.filter(id => !ids.has(id)).forEach(id => errors.push(`Manifest refers to missing poem "${id}".`));
    if (previousEnd !== null && toDay(c.start) !== previousEnd + 1) errors.push(`Cycle from ${c.start}: gap or overlap.`);
    previousEnd = endDay(c);
  });
  return errors;
}

/* ---------- UI ---------- */
function startApp() {
  const main = document.getElementById('main');
  let poems, manifest;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const byId = id => poems.find(p => p.id === id);
  const active = () => poems.filter(p => p.active !== false);
  const today = () => getDateKey(new Date());
  const longDate = k => new Date(k + 'T00:00:00Z').toLocaleDateString('en-GB', {weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
  const loadJSON = async file => {
    const r = await fetch('./' + file, {cache:'no-cache'});
    if (!r.ok) throw new Error(`${file} could not be loaded.`);
    try { return await r.json(); } catch { throw new Error(`${file} is not valid JSON.`); }
  };

  const poemHTML = p => `<article class="center"><h2>${esc(p.title)}</h2>
    <p>${esc(p.author)}</p><p class="meta">${[p.year, p.language].filter(Boolean).map(esc).join(', ')}</p>
    <div class="poem" style="text-align:left">${esc(p.text)}</div>
    ${p.translation ? `<p class="meta">Translation: ${esc(p.translation)}</p>` : ''}
    ${p.source ? `<p class="meta">Source: ${/^https?:/.test(p.source_url) ? `<a href="${esc(p.source_url)}">${esc(p.source)}</a>` : esc(p.source)}</p>` : ''}</article>`;

  function renderDailyPoem(key) {
    if (!/^\d{4}-\d\d-\d\d$/.test(key) || isNaN(toDay(key)) || key > today()) key = today();
    const pick = getPoemForDate(key, manifest, poems);
    const prev = fromDay(toDay(key) - 1), next = fromDay(toDay(key) + 1);
    main.innerHTML = `<div class="center"><p class="meta">${longDate(key)}</p><p class="meta">Poem of the day</p>
      <h1>${key === today() ? 'A poem for today.' : 'A poem for that day.'}</h1></div>
      ${pick ? poemHTML(byId(pick.id)) : '<p class="center">The journal had not begun on this date.</p>'}
      ${pick?.provisional ? '<p class="meta center">Provisional selection: the schedule has not been published this far.</p>' : ''}
      <nav class="pager" aria-label="Days">${prev >= manifest.launch ? `<a href="#/day/${prev}">Previous day</a>` : '<span></span>'}
      <a href="#/archive">Explore the archive</a>${next <= today() ? `<a href="#/day/${next}">Next day</a>` : '<span></span>'}</nav>
      <p class="center meta"><a href="#/random">Discover a poem</a></p>`;
  }

  function renderArchive() {
    const options = (label, values) => `<select aria-label="${label}"><option value="">${label}</option>${[...new Set(values)].filter(Boolean).sort().map(v => `<option>${esc(v)}</option>`).join('')}</select>`;
    const list = active();
    main.innerHTML = `<h1>Archive</h1><div class="filters">
      <input type="search" aria-label="Search title" placeholder="Search title">
      <input type="search" aria-label="Search author" placeholder="Search author">
      ${options('All languages', list.map(p => p.language))}${options('All years', list.map(p => p.year))}${options('All tags', list.flatMap(p => p.tags || []))}
      <select aria-label="Sort by"><option value="title">Sort by title</option><option value="author">Sort by author</option></select></div>
      <ul class="list" aria-live="polite"></ul><p><a href="#/random">Discover a poem</a></p>`;
    const controls = [...main.querySelectorAll('.filters > *')];
    const update = () => {
      const [title, author, language, year, tag, sort] = controls.map(c => c.value);
      const has = (a,b) => a.toLowerCase().includes(b.trim().toLowerCase());
      const found = list.filter(p => has(p.title,title) && has(p.author,author) && (!language || p.language === language)
        && (!year || String(p.year) === year) && (!tag || p.tags?.includes(tag))).sort((a,b) => a[sort].localeCompare(b[sort]));
      main.querySelector('.list').innerHTML = found.map(p => `<li><a href="#/poem/${encodeURIComponent(p.id)}">${esc(p.title)}</a>
        <span class="meta">${[p.author, p.year, p.language].filter(Boolean).map(esc).join(', ')}</span></li>`).join('')
        || '<li>No poems match. Try a shorter search or clear a filter.</li>';
    };
    controls.forEach(c => c.addEventListener('input', update));
    update();
  }

  let shownMonth = today().slice(0,7);
  function renderCalendar() {
    const [y,m] = shownMonth.split('-').map(Number);
    const first = new Date(Date.UTC(y, m-1, 1)), length = new Date(Date.UTC(y, m, 0)).getUTCDate();
    let cells = ['Mo','Tu','We','Th','Fr','Sa','Su'].map(d => `<b>${d}</b>`).join('') + '<span></span>'.repeat((first.getUTCDay() + 6) % 7);
    for (let d = 1; d <= length; d++) {
      const key = `${shownMonth}-${String(d).padStart(2,'0')}`;
      const cls = key === today() ? 'today' : '';
      cells += key >= manifest.launch && key <= today()
        ? `<a class="${cls}" href="#/day/${key}" aria-label="Poem for ${longDate(key)}">${d}</a>` : `<span class="${cls}">${d}</span>`;
    }
    main.innerHTML = `<h1>Calendar</h1><div class="month"><button data-step="-1" aria-label="Previous month">Previous</button>
      <h2>${first.toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'})}</h2>
      <button data-step="1" aria-label="Next month">Next</button></div><div class="cal">${cells}</div>
      <p class="meta">Shaded dates have a poem.</p>`;
    main.querySelectorAll('button').forEach(b => b.onclick = () => {
      shownMonth = new Date(Date.UTC(y, m - 1 + Number(b.dataset.step), 1)).toISOString().slice(0,7);
      renderCalendar();
      main.querySelector(`[data-step="${b.dataset.step}"]`).focus();
    });
  }

  function renderStatistics() {
    const year = today().slice(0,4), featured = new Set();
    for (let d = Math.max(toDay(manifest.launch), toDay(year + '-01-01')); d <= toDay(today()); d++)
      featured.add(getPoemForDate(fromDay(d), manifest, poems).id);
    const c = manifest.cycles.find(c => toDay(today()) >= toDay(c.start) && toDay(today()) <= endDay(c));
    const rows = { 'Poems': poems.length, 'Active poems': active().length,
      'Authors': new Set(poems.map(p => p.author)).size, 'Languages': new Set(poems.map(p => p.language)).size,
      'Featured this year': featured.size, 'Left in this cycle': c ? endDay(c) - toDay(today()) : 'Not published' };
    return `<dl>${Object.entries(rows).map(([k,v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  }

  function renderAbout() {
    main.innerHTML = `<h1>About</h1><p>Verso. is a small digital poetry journal dedicated to the quiet experience of reading.</p>
      <p>Each day, a poem is selected from a growing collection of poetry across languages, generations, and traditions.</p>
      <p>Some poems are familiar. Others are waiting to be discovered.</p><p>One day. One poem. A moment to read.</p>
      <h2>The collection</h2><p>Poems are chosen by hand. Each one carries its source and copyright status.</p>${renderStatistics()}`;
  }

  /* Owner tool at #/maintain: builds a new manifest to commit. Saves nothing itself. */
  function renderMaintain() {
    const next = extendManifest(manifest, poems, fromDay(toDay(today()) + 30));
    main.innerHTML = `<h1>Update the schedule</h1><p>Replace manifest.json with this text, then commit. Past and published dates stay as they are.</p>
      <textarea readonly aria-label="New manifest">${esc(JSON.stringify(next, null, 1))}</textarea><button>Copy</button>`;
    main.querySelector('button').onclick = e => navigator.clipboard.writeText(main.querySelector('textarea').value).then(() => e.target.textContent = 'Copied');
  }

  function route() {
    const [page = '', arg = ''] = location.hash.slice(2).split('/');
    if (page === 'random') {
      const list = active(), pick = list[Math.floor(Math.random() * list.length)];
      location.replace('#/poem/' + encodeURIComponent(pick.id));
      return;
    }
    const views = { archive: renderArchive, calendar: renderCalendar, about: renderAbout, maintain: renderMaintain,
      day: () => renderDailyPoem(arg),
      poem: () => { const p = byId(decodeURIComponent(arg));
        main.innerHTML = (p ? poemHTML(p) : '<p>That poem is not in the collection.</p>') +
          '<nav class="pager"><a href="#/archive">Back to the archive</a><a href="#/random">Discover another</a></nav>'; } };
    (views[page] || (() => renderDailyPoem(today())))();
    document.querySelectorAll('header nav a').forEach(a =>
      a.getAttribute('href') === '#/' + page ? a.setAttribute('aria-current','page') : a.removeAttribute('aria-current'));
    scrollTo(0,0);
  }

  (async () => {
    document.getElementById('yr').textContent = new Date().getFullYear();
    try {
      [poems, manifest] = await Promise.all([loadJSON('poems.json'), loadJSON('manifest.json')]);
      const errors = validatePoems(poems, manifest);
      if (errors.length) throw new Error(errors.join(' '));
      addEventListener('hashchange', route);
      route();
    } catch (e) {
      main.innerHTML = `<h1>The journal can't open</h1><p>${esc(e.message)}</p>`;
    }
  })();
}

if (typeof document !== 'undefined') startApp();
else module.exports = { extendManifest, validatePoems };
