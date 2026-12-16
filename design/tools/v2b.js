// V2 — garden plan on top of a satellite map. Called from gen.js with shared helpers.
module.exports = function v2(ctx) {
  const { page, I, P, r, c, cm, top, bnav, field, files } = ctx;
  const SAT = '/_blob/4541204cac687256e6ca58131b65f099';
  Object.assign(P, {
    tree: ['M8 19a4 4 0 0 1-2.24-7.32A3.5 3.5 0 0 1 9 6.03V6a3 3 0 1 1 6 0v.04a3.5 3.5 0 0 1 3.24 5.65A4 4 0 0 1 16 19Z', 'M12 19v3'],
    shrub: ['M12 22v-7l-2-2', 'M17 8v.8A6 6 0 0 1 13.8 20H10A6.5 6.5 0 0 1 7 8a5 5 0 0 1 10 0Z', 'm14 14-2 2'],
    greenhouse: ['M18 21V10a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1v11', 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 1.132-1.803l7.95-3.974a2 2 0 0 1 1.837 0l7.948 3.974A2 2 0 0 1 22 8z', 'M6 13h12', 'M6 17h12'],
    house: ['M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8', 'M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
    plot: ['m12 8 6-3-6-3v10', 'm8 11.99-5.5 3.14a1 1 0 0 0 0 1.74l8.5 4.86a2 2 0 0 0 2 0l8.5-4.86a1 1 0 0 0 0-1.74L16 12', 'm6.49 12.85 11.02 6.3', 'M17.51 12.85 6.5 19.15'],
    layers: ['M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z', 'M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12', 'M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17'],
    fence: ['M4 3 2 5v15c0 .6.4 1 1 1h2c.6 0 1-.4 1-1V5Z', 'M6 8h4', 'M6 18h4', 'm12 3-2 2v15c0 .6.4 1 1 1h2c.6 0 1-.4 1-1V5Z', 'M14 8h4', 'M14 18h4', 'm20 3-2 2v15c0 .6.4 1 1 1h2c.6 0 1-.4 1-1V5Z'],
    waves: ['M2 6c.6.5 1.2 1 2.5 1C7 7 7 5 9.5 5c2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1', 'M2 12c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1', 'M2 18c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1'],
    route: [c(6, 19, 3), 'M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15', c(18, 5, 3)],
    undo: ['M9 14 4 9l5-5', 'M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11'],
    locate: ['M2 12h3', 'M19 12h3', 'M12 2v3', 'M12 19v3', c(12, 12, 7)],
    wand: ['m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72', 'm14 7 3 3', 'M5 6v4', 'M19 14v4', 'M10 2v2', 'M7 8H3', 'M21 16h-4', 'M11 3H9'],
    eyeoff: ['M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49', 'M14.084 14.158a3 3 0 0 1-4.242-4.242', 'M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143', 'm2 2 20 20'],
    info: [c(12, 12, 10), 'M12 16v-4', 'M12 8h.01'],
    pin: ['M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0', c(12, 10, 3)],
    box: ['M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z', 'm3.3 7 8.7 5 8.7-5', 'M12 22V12'],
    move: ['M12 2v20', 'm15 19-3 3-3-3', 'm19 9 3 3-3 3', 'M2 12h20', 'm5 9-3 3 3 3', 'm9 5 3-3 3 3'],
    minus: ['M5 12h14'],
  });

  // ---------- unified object catalog (requirement 7) ----------
  const O = {
    bed: { n: 'Lysvė', pl: 'Lysvės', ic: 'sprout', col: 'oklch(0.66 0.13 55)', geo: 'Plotas (stačiakampis)', det: true, f: 'Pavadinimas, augalai, saulė, dirvožemis' },
    patch: { n: 'Daržas', pl: 'Daržai', ic: 'plot', col: 'oklch(0.72 0.11 85)', geo: 'Plotas (daugiakampis)', det: true, f: 'Pavadinimas, lysvės viduje' },
    tree: { n: 'Medis', pl: 'Medžiai', ic: 'tree', col: 'oklch(0.48 0.1 150)', geo: 'Taškas + lajos Ø', det: true, f: 'Rūšis, veislė, lajos Ø, sodinimo metai' },
    bush: { n: 'Krūmas', pl: 'Krūmai', ic: 'shrub', col: 'oklch(0.68 0.13 125)', geo: 'Taškas + Ø', det: true, f: 'Rūšis, veislė, Ø' },
    plant: { n: 'Augalas', pl: 'Pavieniai augalai', ic: 'leaf', col: 'oklch(0.58 0.14 350)', geo: 'Taškas', det: false, f: 'Iš katalogo arba savas' },
    greenhouse: { n: 'Šiltnamis', pl: 'Šiltnamiai', ic: 'greenhouse', col: 'oklch(0.62 0.09 200)', geo: 'Plotas (stačiakampis)', det: true, f: 'Matmenys, medžiaga, lysvės viduje' },
    lawn: { n: 'Veja', pl: 'Veja', ic: 'plot', col: 'oklch(0.8 0.13 135)', geo: 'Plotas (automatinis)', det: true, f: 'Plotas skaičiuojamas automatiškai' },
    building: { n: 'Pastatas', pl: 'Pastatai', ic: 'house', col: 'oklch(0.6 0.02 110)', geo: 'Plotas', det: true, f: 'Pavadinimas (namas, ūkinis)' },
    hedge: { n: 'Gyvatvorė / tvora', pl: 'Gyvatvorės', ic: 'fence', col: 'oklch(0.52 0.08 165)', geo: 'Linija', det: true, f: 'Tipas, ilgis (auto)' },
    path: { n: 'Takas', pl: 'Takai', ic: 'route', col: 'oklch(0.76 0.04 80)', geo: 'Linija', det: true, f: 'Danga, plotis' },
    water: { n: 'Tvenkinys', pl: 'Vanduo', ic: 'waves', col: 'oklch(0.6 0.09 240)', geo: 'Plotas', det: true, f: 'Pavadinimas' },
    other: { n: 'Kita', pl: 'Kita', ic: 'box', col: 'oklch(0.55 0.06 60)', geo: 'Taškas arba plotas', det: false, f: 'Kompostas, statinė, suolas…' },
  };

  // ---------- sample geometry, % of the satellite image ----------
  const BOUND = [[34, 14], [88, 16], [97, 36], [80, 97], [8, 78], [14, 50], [30, 42]];
  const TREES = [[24, 50, 7], [33, 58, 6], [42, 52, 5], [50, 62, 6], [58, 56, 5], [28, 70, 6], [40, 72, 5], [55, 74, 6], [66, 66, 5], [20, 62, 5], [46, 85, 5], [62, 85, 5], [34, 84, 5], [72, 78, 4]];
  const BUSHES = [[86, 42, 3], [84, 53, 3], [80, 64, 3], [76, 76, 3], [90, 30, 3], [72, 89, 3]];
  const BEDS = [[52, 22, 12, 4], [52, 29, 12, 4], [66, 22, 12, 4], [66, 29, 12, 4], [52, 36, 12, 4], [66, 36, 12, 4]];
  const ALL = ['lawn', 'hedge', 'patch', 'bed', 'greenhouse', 'building', 'tree', 'bush', 'plant'];
  const poly = (pts) => pts.map((p) => p.join(',')).join(' ');

  function stage({ sw, left = 0, topPx = 0, fade = false, show = ALL, boundary = true, handles = false, sat = true, extra = '', dim = [], bp = BOUND, boundColor = 'oklch(0.49 0.078 148)' }) {
    const sh = Math.round(sw / 1.4);
    const on = (k) => show.includes(k);
    const op = (k) => (dim.includes(k) ? 0.25 : 1);
    const circ = (k, [x, y, d]) => `<span style="position: absolute; left: ${x}%; top: ${y}%; width: ${d}%; aspect-ratio: 1; transform: translate(-50%, -50%); border-radius: 50%; background: color-mix(in oklab, ${O[k].col} 62%, transparent); border: 1.5px solid ${O[k].col}; opacity: ${op(k)}"></span>`;
    const rect = (k, [x, y, w, h], extraCss = '') => `<span style="position: absolute; left: ${x}%; top: ${y}%; width: ${w}%; height: ${h}%; border-radius: 4px; background: color-mix(in oklab, ${O[k].col} 55%, transparent); border: 1.5px solid ${O[k].col}; opacity: ${op(k)}; ${extraCss}"></span>`;
    return `<div style="position: absolute; left: ${left}px; top: ${topPx}px; width: ${sw}px; height: ${sh}px">
${sat ? `<img src="${SAT}" alt="" style="position: absolute; inset: 0; width: 100%; height: 100%; ">${fade ? '<span style="position: absolute; inset: 0; background: var(--bg); opacity: .55"></span>' : ''}` : ''}
<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" style="position: absolute; inset: 0; width: 100%; height: 100%">
${on('lawn') ? `<polygon points="${poly(bp)}" fill="${O.lawn.col}" fill-opacity="${fade ? 0.35 : 0.22}" opacity="${op('lawn')}"/>` : ''}
${boundary ? `<polygon points="${poly(bp)}" fill="none" stroke="#fff" stroke-width="2.5" vector-effect="non-scaling-stroke"/><polygon points="${poly(bp)}" fill="none" stroke="${boundColor}" stroke-width="2" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/>` : ''}
${on('hedge') ? `<polyline points="88,16 97,36 80,97" fill="none" stroke="${O.hedge.col}" stroke-width="4" stroke-linecap="round" vector-effect="non-scaling-stroke" opacity="${op('hedge')}"/>` : ''}
</svg>
${on('patch') ? rect('patch', [50, 19, 31, 24], 'background: transparent; border-style: dashed; border-width: 2px') : ''}
${on('bed') ? BEDS.map((b) => rect('bed', b)).join('') : ''}
${on('greenhouse') ? rect('greenhouse', [37, 17, 10, 8]) : ''}
${on('building') ? rect('building', [26, 33, 9, 10]) : ''}
${on('tree') ? TREES.map((t) => circ('tree', t)).join('') : ''}
${on('bush') ? BUSHES.map((t) => circ('bush', t)).join('') : ''}
${handles ? bp.map(([x, y]) => `<span style="position: absolute; left: ${x}%; top: ${y}%; width: 18px; height: 18px; transform: translate(-50%, -50%); border-radius: 50%; background: #fff; border: 3px solid oklch(0.49 0.078 148); box-shadow: 0 1px 4px rgba(0,0,0,.3)"></span>`).join('') : ''}
${extra}
</div>`;
  }
  const attrib = (pos = 'right: 8px; bottom: 6px') => `<span style="position: absolute; ${pos}; z-index: 2; font: 700 11px/1 Arial, sans-serif; color: #fff; text-shadow: 0 0 3px rgba(0,0,0,.8)">Google <span style="font-weight: 400">· Žemėlapio duomenys ©2026</span></span>`;
  const glassBtn = (ic, label) => `<button aria-label="${label}" style="width: 44px; height: 44px; border-radius: 14px; border: 1px solid color-mix(in oklab, var(--border) 70%, transparent); background: color-mix(in oklab, var(--card) 85%, transparent); backdrop-filter: blur(12px); color: var(--fg); display: flex; align-items: center; justify-content: center">${I(ic)}</button>`;
  const mapCtrls = (topPx = 12) => `<div class="col" style="position: absolute; right: 12px; top: ${topPx}px; gap: 8px">${glassBtn('plus', 'Priartinti')}${glassBtn('minus', 'Nutolinti')}${glassBtn('locate', 'Mano vieta')}</div>`;
  const scale = (b = 12) => `<div class="col" style="position: absolute; left: 12px; bottom: ${b}px; gap: 2px; padding: 4px 8px; border-radius: 10px; background: color-mix(in oklab, var(--card) 80%, transparent)"><span class="xs fw5">10 m</span><span style="width: 48px; height: 4px; border: 2px solid var(--fg); border-top: 0"></span></div>`;
  const wizardTop = (step, title, back) => `<header class="top" style="padding: 0 4px; position: relative; z-index: 2">
<a href="${back}" class="btn icon" aria-label="${cm.back}">${I('left')}</a>
<div class="col" style="flex: 1; align-items: center"><span class="fw6">Naujas sodas</span><span class="xs muted">${step} / 3 · ${title}</span></div>
<span style="width: 44px"></span>
</header>
<div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; padding: 8px 16px 0; position: relative; z-index: 2">${[1, 2, 3].map((i) => `<span style="height: 4px; border-radius: 9px; background: ${i <= step ? 'var(--primary)' : 'var(--border)'}"></span>`).join('')}</div>`;
  const toggle = (on) => `<span role="switch" aria-checked="${on}" style="width: 40px; height: 24px; border-radius: 99px; padding: 2px; flex-shrink: 0; display: flex; background: ${on ? 'var(--primary)' : 'var(--border)'}; justify-content: ${on ? 'flex-end' : 'flex-start'}"><span style="width: 20px; height: 20px; border-radius: 99px; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.2)"></span></span>`;
  const swatch = (k, size = 32) => `<span style="width: ${size}px; height: ${size}px; border-radius: ${size / 2.4}px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; background: color-mix(in oklab, ${O[k].col} 22%, var(--card)); color: ${O[k].col}">${I(k === 'lawn' ? 'plot' : O[k].ic, 's4')}</span>`;
  const chip = (label, on, k) => `<button class="row" style="flex-shrink: 0; gap: 6px; height: 36px; padding: 0 12px; border-radius: 99px; font: 500 14px Geist, sans-serif; white-space: nowrap; ${on ? 'background: var(--fg); color: var(--bg); border: 1px solid var(--fg)' : 'background: var(--card); color: var(--fg); border: 1px solid var(--border)'}">${k ? `<span class="dot s" style="background: ${O[k].col}"></span>` : ''}${label}</button>`;
  const areaCard = (inner) => `<div class="card col" style="position: absolute; left: 12px; right: 12px; bottom: 16px; gap: 12px; padding: 16px; z-index: 3; box-shadow: 0 10px 30px rgba(0,0,0,.18)">${inner}</div>`;

  // ================= V2 (revised) =================
  const { pic, planGridV1, footer } = ctx;
  const RECT = [[10, 12], [96, 12], [96, 96], [10, 96]];
  const BOWTIE = [[34, 14], [88, 16], [30, 80], [80, 97], [8, 78]];
  const MAIN = ['bed', 'tree', 'bush', 'greenhouse', 'building', 'other'];
  const MORE = ['patch', 'plant', 'path', 'hedge', 'water'];
  const COUNTS = { bed: 6, tree: 14, bush: 6, greenhouse: 1, building: 1 };

  const blurBg = (fade = true) => `<img src="${SAT}" alt="" style="position: absolute; inset: -40px; width: calc(100% + 80px); height: calc(100% + 80px); object-fit: cover; filter: blur(14px) saturate(.8)"><span style="position: absolute; inset: 0; background: var(--bg); opacity: ${fade ? 0.72 : 0.35}"></span>`;
  const fullMap = (opts = {}, { sw = 600, topPx = 170, left = -117, sat = true } = {}) => `<div style="position: absolute; inset: 0; overflow: hidden; background: var(--muted)">
${sat ? blurBg(opts.fade !== false) : ''}
${stage({ sw, left, topPx, fade: true, sat, ...opts })}
</div>`;
  const glass = 'background: color-mix(in oklab, var(--card) 86%, transparent); backdrop-filter: blur(12px); border: 1px solid color-mix(in oklab, var(--border) 70%, transparent)';
  const hint = (text, topPx = 76, ic = 'info') => `<div class="row sm fw5" style="position: absolute; left: 12px; right: 12px; top: ${topPx}px; gap: 8px; padding: 10px 12px; border-radius: 14px; z-index: 3; ${glass}">${I(ic, 's4 prim')}<span>${text}</span></div>`;
  const nav2 = (active, fab = 'v2-plan-Add.dc.html', noFab = false) => {
    let n = bnav(active).replace('home-QuickAdd.dc.html', fab).replace(/href="plan-Plan\.dc\.html"/g, 'href="v2-plan-Map.dc.html"').replace(/href="home-Dashboard\.dc\.html"/g, 'href="v2-home-Dashboard.dc.html"').replace(/href="tasks-List\.dc\.html"/g, 'href="v2-tasks-List.dc.html"');
    if (noFab) n = n.replace(/<a href="[^"]*" class="fab"[^>]*>[\s\S]*?<\/a>/, '<span></span>');
    return n.replace('<nav class="bnav"', '<nav class="bnav" style="z-index: 4"');
  };
  const floatTop = (garden = 'Sodyba prie kelio') => top(garden).replace('<header class="top">', '<header class="top" style="position: absolute; top: 0; left: 0; right: 0; z-index: 4">');
  const seg2 = (on) => `<div class="seg" role="tablist" style="${glass}; padding: 3px"><a href="v2-plan-Map.dc.html" class="btn sm${on === 0 ? ' on' : ''}" style="height: 36px">${I('map', 's4')}Žemėlapis</a><a href="v2-plan-List.dc.html" class="btn sm${on === 1 ? ' on' : ''}" style="height: 36px">${I('list', 's4')}Sąrašas</a></div>`;
  const fchip = (k, on) => `<button class="row" aria-pressed="${on}" style="flex-shrink: 0; gap: 6px; height: 36px; padding: 0 12px; border-radius: 99px; font: 500 14px Geist, sans-serif; white-space: nowrap; ${on ? `background: color-mix(in oklab, ${O[k].col} 22%, var(--card)); border: 1.5px solid ${O[k].col}; color: var(--fg)` : `${glass}; color: var(--mfg)`}"><span class="dot s" style="background: ${on ? O[k].col : 'var(--border)'}"></span>${O[k].pl} ${COUNTS[k] ?? ''}</button>`;
  const planBar = (view, onKeys = Object.keys(COUNTS), extraRight = '') => `<div class="row" style="position: absolute; left: 12px; right: 12px; top: 72px; gap: 8px; z-index: 3; justify-content: space-between">${seg2(view)}<a href="v2-plan-Filters.dc.html" aria-label="Fonas ir rodymas" style="width: 44px; height: 44px; border-radius: 14px; display: flex; align-items: center; justify-content: center; color: var(--fg); ${glass}">${I('layers')}</a>${extraRight}</div>
<div class="row" style="position: absolute; left: 0; right: 0; top: 124px; gap: 8px; padding: 0 12px; overflow: hidden; z-index: 3">${Object.keys(COUNTS).map((k) => fchip(k, onKeys.includes(k))).join('')}</div>`;
  const ctrls = (topPx = 176) => mapCtrls(topPx).replace('class="col" style="position: absolute;', 'class="col" style="z-index: 3; position: absolute;');
  const mapFoot = `${scale(100).replace('position: absolute;', 'position: absolute; z-index: 3;')}${attrib('right: 10px; bottom: 96px')}`;
  const sheetClose = `<span class="close">${I('x', 's4')}</span>`;
  const bottomCard = (inner, b = 16) => `<div class="card col" style="position: absolute; left: 12px; right: 12px; bottom: ${b}px; gap: 12px; padding: 16px; z-index: 4; box-shadow: 0 10px 30px rgba(0,0,0,.18)">${inner}</div>`;
  const steps2 = (n) => `<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; width: 64px">${[1, 2].map((i) => `<span style="height: 4px; border-radius: 9px; background: ${i <= n ? 'var(--primary)' : 'var(--border)'}"></span>`).join('')}</div>`;
  const wizTop = (n, back, search = true, q = 'Sodų g. 12, Pavyzdžių k.') => `<div class="row" style="position: absolute; left: 12px; right: 12px; top: 12px; gap: 8px; z-index: 4">
<a href="${back}" aria-label="${cm.back}" style="width: 44px; height: 44px; border-radius: 14px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; color: var(--fg); ${glass}">${I('left')}</a>
${search ? `<div class="row" style="flex: 1; gap: 8px; height: 44px; padding: 0 12px; border-radius: 14px; ${glass}">${I('search', 's4 muted')}<span class="trunc">${q}</span></div>` : '<span style="flex: 1"></span>'}
</div>`;
  const handlesAt = (pts, color = 'oklch(0.49 0.078 148)') => pts.map(([x, y]) => `<span style="position: absolute; left: ${x}%; top: ${y}%; width: 22px; height: 22px; transform: translate(-50%, -50%); border-radius: 50%; background: #fff; border: 3px solid ${color}; box-shadow: 0 1px 4px rgba(0,0,0,.3)"></span>`).join('');
  const midsAt = (pts) => pts.map((p, i) => { const q = pts[(i + 1) % pts.length]; return `<span style="position: absolute; left: ${(p[0] + q[0]) / 2}%; top: ${(p[1] + q[1]) / 2}%; width: 18px; height: 18px; transform: translate(-50%, -50%); border-radius: 50%; background: color-mix(in oklab, var(--card) 85%, transparent); border: 1.5px dashed oklch(0.49 0.078 148); display: flex; align-items: center; justify-content: center; color: oklch(0.49 0.078 148); font: 700 13px/1 Geist, sans-serif">+</span>`; }).join('');
  const stepper = (v) => `<div class="row" style="border: 1px solid var(--border); border-radius: 14px; overflow: hidden"><button class="btn icon" aria-label="Mažiau">${I('minus', 's4')}</button><span class="fw5" style="width: 48px; text-align: center">${v}</span><button class="btn icon" aria-label="Daugiau">${I('plus', 's4')}</button></div>`;
  const objChip = (k, name) => `<span class="row xs fw5" style="gap: 4px; padding: 2px 8px 2px 4px; border-radius: 99px; background: color-mix(in oklab, ${O[k].col} 16%, var(--card)); color: var(--fg)"><span style="color: ${O[k].col}">${I(O[k].ic, 's3')}</span>${name}</span>`;
  const OUT = [];
  const P2 = (file, title, h, body, opt) => { page(file, title, h, body, opt); OUT.push(file); };

  // ---------- 1 · new garden: 2 steps ----------
  P2('v2-new-Locate.dc.html', 'V2 · Naujas sodas — 1. Pažymėkite sklypą', 844, `${fullMap({ show: [], bp: RECT, fade: false }, { sw: 560, topPx: 150, left: -125 })}
${wizTop(1, 'garden-Empty.dc.html')}
${hint('Suraskite sklypą ir patempkite stačiakampio kampus. „+“ kraštinėje prideda kampą.', 66)}
<div style="position: absolute; left: -125px; top: 150px; width: 560px; height: 400px; z-index: 2">${handlesAt(RECT)}${midsAt(RECT)}</div>
${ctrls(200)}${attrib('right: 10px; top: 560px')}
${bottomCard(`<div class="row" style="justify-content: space-between"><span class="cap">Žingsnis 1 iš 2</span>${steps2(1)}</div>
<div class="col"><span class="cap">Plotas · skaičiuojamas automatiškai</span><span style="font-size: 28px; line-height: 34px; font-weight: 600">≈ 3 650 m²</span><span class="sm muted">36,5 a · perimetras 242 m · 4 kampai</span></div>
<div class="row" style="gap: 8px"><button class="btn out" aria-label="Atšaukti" style="width: 44px; padding: 0">${I('undo', 's4')}</button><a href="v2-new-Name.dc.html" class="btn" style="flex: 1">Toliau</a></div>`)}`);

  const loupe = `<span style="position: absolute; left: 60px; top: 300px; width: 112px; height: 112px; border-radius: 50%; border: 3px solid #fff; box-shadow: 0 6px 20px rgba(0,0,0,.35); overflow: hidden; z-index: 3; background: url(${SAT}) no-repeat; background-size: 1400px 1000px; background-position: -60px -720px"><span style="position: absolute; left: 50%; top: 50%; width: 14px; height: 14px; transform: translate(-50%, -50%); border-radius: 50%; border: 3px solid oklch(0.49 0.078 148); background: #fff"></span></span>`;
  P2('v2-new-Adjust.dc.html', 'V2 · Naujas sodas — kampo tikslinimas su lupa', 844, `${fullMap({ show: [], fade: false }, { sw: 560, topPx: 150, left: -125 })}
${wizTop(1, 'v2-new-Locate.dc.html')}
<div style="position: absolute; left: -125px; top: 150px; width: 560px; height: 400px; z-index: 2">${handlesAt(BOUND)}${midsAt(BOUND)}</div>
${loupe}
${ctrls(200)}${attrib('right: 10px; top: 560px')}
${bottomCard(`<div class="row" style="justify-content: space-between"><span class="cap">Žingsnis 1 iš 2</span>${steps2(1)}</div>
<div class="col"><span class="cap">Plotas</span><span style="font-size: 28px; line-height: 34px; font-weight: 600">≈ 3 420 m²</span><span class="sm muted">34,2 a · perimetras 248 m · 7 kampai</span></div>
<div class="row" style="gap: 8px"><button class="btn out" aria-label="Atšaukti" style="width: 44px; padding: 0">${I('undo', 's4')}</button><a href="v2-new-Name.dc.html" class="btn" style="flex: 1">Toliau</a></div>`)}`);

  P2('v2-new-Name.dc.html', 'V2 · Naujas sodas — 2. Pavadinimas', 844, `<header class="top" style="padding: 0 4px"><a href="v2-new-Adjust.dc.html" class="btn icon" aria-label="${cm.back}">${I('left')}</a><span class="fw6">Naujas sodas</span>${steps2(2)}<span style="width: 8px"></span></header>
<main class="col" style="gap: 20px; padding: 16px">
<div style="position: relative; height: 220px; border-radius: 25px; overflow: hidden; background: var(--muted)">${stage({ sw: 330, left: 8, topPx: -10, show: ['lawn'], fade: false })}${attrib('right: 10px; bottom: 8px')}</div>
<div class="row" style="gap: 8px; flex-wrap: wrap"><span class="badge">3 420 m²</span><span class="badge">34,2 a</span><span class="badge">Sodų g. 12, Pavyzdžių k.</span></div>
${field('Pavadinimas', 'Sodas Sodų gatvėje', { hint: 'Pasiūlyta pagal adresą — galite pakeisti.' })}
<a href="v2-plan-FirstRun.dc.html" class="btn w">Sukurti sodą</a>
<p class="sm muted" style="text-align: center">Medžius, lysves ir šiltnamį pažymėsite plane — tai užtruks kelias minutes.</p>
</main>`);

  P2('v2-new-SearchError.dc.html', 'V2 · Būsena: vieta neleista, adresas nerastas', 844, `${fullMap({ show: [], boundary: false, fade: false }, { sw: 560, topPx: 150, left: -125 })}
${wizTop(1, 'garden-Empty.dc.html', true, 'Sodų g. 1200')}
<div class="card col" style="position: absolute; left: 64px; right: 12px; top: 62px; z-index: 4; padding: 12px; gap: 6px; box-shadow: 0 10px 30px rgba(0,0,0,.14); border-radius: 20px"><p class="sm fw5">Nieko nerasta</p><p class="sm muted">Pabandykite gyvenvietės pavadinimą arba pastumkite žemėlapį ranka.</p></div>
${bottomCard(`<div class="row" style="gap: 10px; align-items: flex-start">${I('locate', 'prim')}<div class="col" style="gap: 2px"><p class="sm fw5">Vietos nustatymas išjungtas</p><p class="sm muted">Įjunkite jį naršyklės nustatymuose arba ieškokite adreso.</p></div></div>
<button class="btn out w">Bandyti dar kartą</button>`)}`);

  P2('v2-new-BoundaryError.dc.html', 'V2 · Būsena: ribos kertasi', 844, `${fullMap({ show: [], bp: BOWTIE, boundColor: 'oklch(0.55 0.19 27)', fade: false }, { sw: 560, topPx: 150, left: -125 })}
${wizTop(1, 'v2-new-Locate.dc.html')}
<div style="position: absolute; left: -125px; top: 150px; width: 560px; height: 400px; z-index: 2">${handlesAt(BOWTIE, 'oklch(0.55 0.19 27)')}</div>
${ctrls(200)}${attrib('right: 10px; top: 560px')}
${bottomCard(`<div class="err row" role="alert" style="gap: 8px; align-items: flex-start">${I('alert', 's4')}<span>Ribos kertasi. Pastumkite pažymėtą kampą arba atšaukite paskutinį veiksmą.</span></div>
<div class="row" style="gap: 8px"><button class="btn out" style="flex: 1">${I('undo', 's4')}Atšaukti</button><button class="btn" style="flex: 1; opacity: .5" disabled>Toliau</button></div>`)}`);

  // ---------- 2 · full-screen plan ----------
  const coach = `<div class="col" style="position: absolute; left: 50%; bottom: 112px; transform: translateX(-50%); width: 300px; z-index: 5; gap: 8px; padding: 14px 16px; border-radius: 20px; background: var(--fg); color: var(--bg); box-shadow: 0 10px 30px rgba(0,0,0,.25)"><p class="fw6">Sodas sukurtas!</p><p class="sm" style="opacity: .85">Bakstelėkite +, kad pažymėtumėte medžius, lysves ir šiltnamį.</p><span style="position: absolute; left: 50%; bottom: -8px; width: 16px; height: 16px; transform: translateX(-50%) rotate(45deg); background: var(--fg)"></span></div>`;
  P2('v2-plan-FirstRun.dc.html', 'V2 · Planas — pirmas apsilankymas', 844, `${fullMap({ show: ['lawn'] })}
${floatTop('Sodas Sodų gatvėje')}
<div class="row" style="position: absolute; left: 12px; right: 12px; top: 72px; gap: 8px; z-index: 3">${seg2(0)}</div>
${ctrls(124)}${mapFoot}
${coach}
${nav2('Plan')}`);

  P2('v2-plan-Map.dc.html', 'V2 · Planas per visą ekraną', 844, `${fullMap({})}
${floatTop()}
${planBar(0)}
${ctrls()}${mapFoot}
<a href="v2-plan-Object.dc.html" aria-label="Medis: Obelis" style="position: absolute; left: 160px; top: 380px; width: 40px; height: 40px; border-radius: 50%; z-index: 3"></a>
${nav2('Plan')}`);

  const addTile = (k) => `<a href="${['bed', 'greenhouse', 'building'].includes(k) ? 'v2-plan-DrawArea.dc.html' : 'v2-plan-Mark.dc.html'}" class="col" style="align-items: center; gap: 8px; padding: 10px 4px; border-radius: 20px; text-align: center">${swatch(k, 48)}<span class="sm fw5" style="line-height: 18px">${O[k].n}</span></a>`;
  P2('v2-plan-Add.dc.html', 'V2 · Pridėti objektą (FAB plane)', 844, `${fullMap({})}
${floatTop()}${planBar(0)}
<div class="scrim" style="z-index: 5"></div>
<div class="sheet" role="dialog" style="z-index: 6">${sheetClose}
<div class="col" style="gap: 2px; padding: 0 16px"><h2 class="fw6">Ką pažymėti?</h2><p class="sm muted">Pasirinkite tipą ir bakstelėkite žemėlapyje.</p></div>
<div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; padding: 0 12px">${MAIN.map(addTile).join('')}</div>
<details style="padding: 0 16px"><summary class="row sm fw5 muted" style="gap: 4px; min-height: 44px; cursor: pointer">${I('cd', 's4')}Daugiau tipų: ${MORE.map((k) => O[k].n.toLowerCase()).join(', ')}</summary></details>
<div class="sep" style="margin: 0 16px"></div>
<div class="col" style="padding: 0 16px; gap: 4px"><a href="v2-tasks-Form.dc.html" class="row fw5" style="gap: 12px; min-height: 48px">${I('calcheck', 'muted')}Naujas darbas</a><a href="v2-progress-Form.dc.html" class="row fw5" style="gap: 12px; min-height: 48px">${I('camera', 'muted')}Naujas įrašas</a></div>
</div>`);

  const typeBtn = (k, on) => `<button class="row" style="flex-shrink: 0; gap: 6px; height: 44px; padding: 0 12px; border-radius: 14px; font: 500 15px Geist, sans-serif; ${on ? `background: color-mix(in oklab, ${O[k].col} 18%, var(--card)); border: 2px solid ${O[k].col}; color: var(--fg)` : 'background: var(--card); border: 1px solid var(--border); color: var(--fg)'}">${I(O[k].ic, 's4')}${O[k].n}</button>`;
  const lastTree = `<span style="position: absolute; left: 58%; top: 56%; width: 7%; aspect-ratio: 1; transform: translate(-50%, -50%); border-radius: 50%; border: 3px solid #fff; box-shadow: 0 0 0 3px ${O.tree.col}, 0 0 0 10px color-mix(in oklab, ${O.tree.col} 30%, transparent)"></span>`;
  P2('v2-plan-Mark.dc.html', 'V2 · Greitas žymėjimas (medžiai)', 844, `${fullMap({ show: ['lawn', 'bed', 'greenhouse', 'tree'], extra: lastTree })}
<div class="row" style="position: absolute; left: 12px; right: 12px; top: 12px; gap: 8px; z-index: 4; padding: 6px 6px 6px 12px; border-radius: 18px; ${glass}">${swatch('tree', 32)}<div class="col" style="flex: 1; min-width: 0"><span class="fw6">Žymite medžius</span><span class="xs muted">Pažymėta 14 · rūšį galėsite įrašyti vėliau</span></div><button class="btn out" aria-label="Atšaukti paskutinį" style="width: 44px; padding: 0">${I('undo', 's4')}</button><a href="v2-plan-Map.dc.html" class="btn">Baigti</a></div>
${hint('Bakstelėkite kiekvieną medį. Tempkite, kad pataisytumėte.', 76, 'pin')}
${ctrls(136)}${scale(112).replace('position: absolute;', 'position: absolute; z-index: 3;')}${attrib('right: 10px; bottom: 108px')}
<div class="row" style="position: absolute; left: 0; right: 0; bottom: 0; z-index: 4; gap: 8px; padding: 12px 12px 28px; overflow: hidden; ${glass}; border-radius: 25px 25px 0 0">${typeBtn('tree', true)}${typeBtn('bush')}${typeBtn('bed')}${typeBtn('greenhouse')}${typeBtn('building')}</div>`);

  const ghRect = `<span style="position: absolute; left: 96px; top: 300px; width: 168px; height: 84px; z-index: 2; background: color-mix(in oklab, ${O.greenhouse.col} 40%, transparent); border: 2px solid ${O.greenhouse.col}; border-radius: 4px"></span>${[[96, 300], [264, 300], [264, 384], [96, 384]].map(([x, y]) => `<span style="position: absolute; z-index: 3; left: ${x}px; top: ${y}px; width: 22px; height: 22px; transform: translate(-50%, -50%); border-radius: 50%; background: #fff; border: 3px solid ${O.greenhouse.col}"></span>`).join('')}<span class="xs fw6" style="position: absolute; z-index: 3; left: 180px; top: 282px; transform: translate(-50%, -50%); padding: 2px 8px; border-radius: 99px; background: var(--card)">6 m</span><span class="xs fw6" style="position: absolute; z-index: 3; left: 290px; top: 342px; transform: translate(-50%, -50%); padding: 2px 8px; border-radius: 99px; background: var(--card)">3 m</span>`;
  P2('v2-plan-DrawArea.dc.html', 'V2 · Brėžti plotą (šiltnamis)', 844, `${fullMap({}, { sw: 1000, topPx: -90, left: -470 })}
${ghRect}
<div class="row" style="position: absolute; left: 12px; right: 12px; top: 12px; gap: 8px; z-index: 4; padding: 6px 6px 6px 12px; border-radius: 18px; ${glass}">${swatch('greenhouse', 32)}<div class="col" style="flex: 1"><span class="fw6">Naujas šiltnamis</span><span class="xs muted">Tempkite kampus</span></div><a href="v2-plan-Map.dc.html" class="btn ghost">${cm.cancel}</a></div>
${ctrls(76)}${attrib('right: 10px; top: 236px')}
<div class="sheet" style="z-index: 4; gap: 14px; padding: 16px 16px 32px">
<div class="row" style="justify-content: space-between"><span class="fw6">Matmenys</span><span class="sm muted">Plotas 18 m²</span></div>
<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px"><div class="field"><label class="label">Ilgis, m</label>${stepper('6')}</div><div class="field"><label class="label">Plotis, m</label>${stepper('3')}</div></div>
${field('Pavadinimas (neprivaloma)', 'Šiltnamis')}
<a href="v2-plan-Map.dc.html" class="btn w">Išsaugoti</a>
</div>`);

  const sliderRow = (label, pct) => `<div class="row" style="gap: 12px"><span class="sm muted" style="width: 104px">${label}</span><span style="flex: 1; height: 6px; border-radius: 9px; background: linear-gradient(to right, var(--primary) ${pct}%, var(--border) ${pct}%); position: relative"><span style="position: absolute; left: ${pct}%; top: 50%; width: 22px; height: 22px; transform: translate(-50%, -50%); border-radius: 50%; background: #fff; border: 1px solid var(--border); box-shadow: 0 1px 3px rgba(0,0,0,.25)"></span></span></div>`;
  P2('v2-plan-Filters.dc.html', 'V2 · Filtrai ir fono ryškumas', 844, `${fullMap({ show: ['bed', 'greenhouse'] })}
${floatTop()}${planBar(0, ['bed', 'greenhouse'])}
<div class="menu" style="right: 12px; top: 120px; width: 272px; padding: 12px; gap: 12px; z-index: 6; border-radius: 20px">
<div class="row" style="gap: 12px; min-height: 44px"><span style="width: 32px; height: 32px; border-radius: 13px; overflow: hidden; flex-shrink: 0"><img src="${SAT}" alt="" style="width: 100%; height: 100%; object-fit: cover"></span><span class="md fw5" style="flex: 1">Žemėlapio fonas</span>${toggle(true)}</div>
${sliderRow('Ryškumas 45 %', 45)}
<div class="row" style="gap: 12px; min-height: 44px"><span class="md fw5" style="flex: 1">Rodyti pavadinimus</span>${toggle(false)}</div>
<div class="sep"></div>
<p class="xs muted">Filtrai viršuje įjungia ir išjungia tipus — galima kelis iš karto.</p>
</div>
${ctrls()}${mapFoot}${nav2('Plan')}`);

  const listRow = (k, name, meta) => `<li><a href="v2-object-Page.dc.html" class="rowcard">${swatch(k, 36)}<span class="col" style="flex: 1; min-width: 0"><span class="md fw5 trunc">${name}</span><span class="xs muted trunc">${meta}</span></span>${I('cr', 's4 muted')}</a></li>`;
  P2('v2-plan-List.dc.html', 'V2 · Planas — sąrašo vaizdas', 1000, `${top('Sodyba prie kelio')}
<main class="main col" style="gap: 16px">
<div class="row" style="justify-content: space-between">${seg2(1)}</div>
<div class="input" style="justify-content: flex-start; gap: 8px">${I('search', 's4 muted')}<span class="muted">Ieškoti objekto…</span></div>
<div class="row" style="gap: 8px; flex-wrap: wrap"><span class="badge">3 420 m²</span><span class="badge">Veja 2 150 m²</span><span class="badge">28 objektai</span></div>
<section class="col" style="gap: 8px"><h2 class="cap">Medžiai · 14</h2><ul class="col" style="gap: 8px">${listRow('tree', 'Obelis · Antaninis', 'Lajos Ø 5 m · 2 darbai')}${listRow('tree', 'Kriaušė', 'Lajos Ø 4 m')}${listRow('tree', 'Medis', 'Rūšis neįrašyta')}</ul><a href="#" class="sm link" style="padding: 4px 0">Rodyti visus 14</a></section>
<section class="col" style="gap: 8px"><h2 class="cap">Lysvės · 6</h2><ul class="col" style="gap: 8px">${listRow('bed', 'Morkos', '3 × 1 m · 2 augalai')}${listRow('bed', 'Salotos', '3 × 1 m · 1 augalas')}</ul></section>
<section class="col" style="gap: 8px"><h2 class="cap">Šiltnamiai · 1</h2><ul class="col" style="gap: 8px">${listRow('greenhouse', 'Šiltnamis', '6 × 3 m · Pomidorai, Agurkai')}</ul></section>
</main>
${nav2('Plan')}`);

  P2('v2-plan-Object.dc.html', 'V2 · Objekto peržiūra (pusė lapo)', 844, `${fullMap({ dim: ['bush', 'bed', 'patch', 'greenhouse', 'building'], extra: `<span style="position: absolute; left: 42%; top: 52%; width: 7%; aspect-ratio: 1; transform: translate(-50%, -50%); border-radius: 50%; border: 3px solid #fff; box-shadow: 0 0 0 3px ${O.tree.col}"></span>` })}
${floatTop()}${planBar(0)}
<div class="sheet" role="dialog" style="z-index: 6">
<span style="width: 40px; height: 5px; border-radius: 9px; background: var(--border); align-self: center; margin-top: -6px"></span>${sheetClose}
<div class="row" style="gap: 12px; padding: 0 16px">${swatch('tree', 44)}<div class="col" style="flex: 1; min-width: 0"><h2 class="fw6">Obelis · Antaninis</h2><p class="sm muted">Medis · lajos Ø 5 m · sodinta 2012</p></div></div>
<div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding: 0 16px">${[['Darbai', '2'], ['Įrašai', '5'], ['Derlius 2026', '38 kg']].map(([a, b]) => `<div class="card col" style="padding: 10px 12px; gap: 2px; border-radius: 20px"><span class="xs muted">${a}</span><span class="fw6">${b}</span></div>`).join('')}</div>
<div class="row" style="gap: 8px; padding: 0 16px"><a href="v2-object-Page.dc.html" class="btn" style="flex: 1">Atidaryti</a><a href="v2-object-Edit.dc.html" class="btn out" aria-label="${cm.edit}" style="width: 44px; padding: 0">${I('pencil', 's4')}</a><button class="btn out" aria-label="Perkelti" style="width: 44px; padding: 0">${I('move', 's4')}</button></div>
<p class="xs muted" style="padding: 0 16px; text-align: center">Patraukite aukštyn — visa informacija</p>
</div>`);

  // ---------- 3 · object page ----------
  const taskLine = (n, d, k, name) => `<li class="rowcard"><span class="chk"></span><span class="col" style="flex: 1; min-width: 0"><span class="md fw5 trunc">${n}</span><span class="row xs muted" style="gap: 6px">${d}${k ? ` · ${objChip(k, name)}` : ''}</span></span></li>`;
  P2('v2-object-Page.dc.html', 'V2 · Objekto puslapis (medis)', 1460, `${top('Sodyba prie kelio')}
<main class="main col" style="gap: 24px">
<header class="col" style="gap: 12px"><a href="v2-plan-Map.dc.html" class="btn ghost sm" style="align-self: flex-start">${I('left', 's4')}Planas</a>
<div class="row" style="gap: 12px">${swatch('tree', 48)}<div class="col"><h1 class="h1">Obelis · Antaninis</h1><p class="sm muted">Medis · Malus domestica</p></div></div>
<div style="position: relative; height: 150px; border-radius: 25px; overflow: hidden; background: var(--muted)">${stage({ sw: 700, left: -110, topPx: -300, fade: true, dim: ['bush', 'bed', 'patch', 'greenhouse', 'building'], extra: `<span style="position: absolute; left: 42%; top: 52%; width: 5%; aspect-ratio: 1; transform: translate(-50%, -50%); border-radius: 50%; border: 3px solid #fff; box-shadow: 0 0 0 3px ${O.tree.col}"></span>` })}${attrib('right: 10px; bottom: 8px')}</div>
<div class="row" style="gap: 8px"><a href="v2-object-Edit.dc.html" class="btn out" style="flex: 1">${I('pencil', 's4')}${cm.edit}</a><a href="v2-plan-Map.dc.html" class="btn out" style="flex: 1">${I('map', 's4')}Rodyti plane</a></div></header>
<dl class="card" style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 16px; padding: 16px">${[['Sodinta', '2012'], ['Lajos Ø', '5 m'], ['Derlius', 'rugpj.–rugs.'], ['Genėti', 'kovas']].map(([a, b]) => `<div class="col"><dt class="xs muted" style="text-transform: uppercase">${a}</dt><dd class="fw5">${b}</dd></div>`).join('')}</dl>
<section class="col" style="gap: 12px"><div class="row" style="justify-content: space-between"><h2 class="h2">Darbai</h2><a href="v2-tasks-Form.dc.html" class="btn ghost sm">${I('plus', 's4')}Naujas</a></div><ul class="col" style="gap: 8px">${taskLine('Nugenėti obelį', '3 kov.')}${taskLine('Nupurkšti nuo rauplių', '20 bal.')}</ul></section>
<section class="col" style="gap: 12px"><h2 class="h2">Derlius</h2><div class="card col" style="gap: 10px; padding: 16px">${[['2026', 38], ['2025', 31], ['2024', 12]].map(([y, kg]) => `<div class="row" style="gap: 12px"><span class="sm muted" style="width: 40px">${y}</span><span style="height: 10px; border-radius: 9px; background: var(--harvest); width: ${kg * 6}px"></span><span class="sm fw6">${kg} kg</span></div>`).join('')}</div></section>
<section class="col" style="gap: 12px"><h2 class="h2">Įrašai</h2><ul style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">${[[95, '28 rugs.', 'Pirmasis derlius — 12 kg.'], [130, '5 geg.', 'Pilnai pražydo.']].map(([h, d, n]) => `<li class="card" style="overflow: hidden">${pic(h, 'aspect-ratio: 1; border-radius: 0')}<div class="col" style="gap: 4px; padding: 12px"><span class="xs muted">${d}</span><p class="sm">${n}</p></div></li>`).join('')}</ul></section>
</main>
${nav2('Plan')}`);

  const cat = [['Obelis', 'Malus domestica', true], ['Kriaušė', 'Pyrus communis'], ['Slyva', 'Prunus domestica'], ['Vyšnia', 'Prunus cerasus']];
  P2('v2-object-Edit.dc.html', 'V2 · Redaguoti medį (rūšis iš katalogo)', 900, `${top('Sodyba prie kelio')}
<div class="scrim"></div>
<div class="dialog" role="dialog" style="top: 40px">
<h2 class="h2" style="font-size: 16px; line-height: 24px">Redaguoti medį</h2><span class="close">${I('x', 's4')}</span>
<div class="field"><label class="label">Rūšis</label><div class="input" style="justify-content: flex-start; gap: 8px">${I('search', 's4 muted')}<span>Ob</span></div></div>
<ul class="col" style="margin: -8px -4px 0">${cat.map(([n, l, on]) => `<li><button class="row" style="width: 100%; gap: 12px; min-height: 44px; padding: 6px 12px; border: 0; border-radius: 20px; font: inherit; color: inherit; text-align: left; background: ${on ? 'var(--accent)' : 'transparent'}">${swatch('tree', 28)}<span class="col" style="flex: 1"><span class="md fw5">${n}</span><span class="xs muted" style="font-style: italic">${l}</span></span>${on ? I('check', 's4 prim') : ''}</button></li>`).join('')}</ul>
<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">${field('Veislė', 'Antaninis')}${field('Sodinimo metai', '2012')}</div>
<div class="field"><label class="label">Lajos Ø, m</label>${stepper('5')}</div>
<div class="field"><label class="label">Tipas</label><div class="input">${I('tree', 's4')}<span style="flex: 1; margin-left: 8px">Medis</span>${I('cd', 's4 muted')}</div></div>
${footer(cm.save)}
</div>`);

  // ---------- 4 · related screens ----------
  const dash = `<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">
<a href="v2-tasks-List.dc.html" class="tile" style="grid-column: span 2"><span class="muted">${I('calcheck', 's4')}</span><h2 class="cap">Šiandienos darbai</h2>
<ul class="col" style="margin: 0 -4px">${[['Palaistyti pomidorus', 'greenhouse', 'Šiltnamis'], ['Nugenėti obelį', 'tree', 'Obelis'], ['Išravėti morkas', 'bed', 'Morkos']].map(([n, k, o], i) => `<li class="row" style="gap: 12px; padding: 10px 4px;${i ? ' border-top: 1px solid color-mix(in oklab, var(--border) 70%, transparent)' : ''}"><span class="chk"></span><span class="col" style="min-width: 0; flex: 1; gap: 2px"><span class="md fw5 trunc">${n}</span>${objChip(k, o)}</span></li>`).join('')}</ul></a>
<a href="v2-tasks-List.dc.html" class="tile"><span class="muted">${I('calcheck', 's4')}</span><h2 class="cap">Šią savaitę</h2><span style="font-size: 30px; line-height: 36px; font-weight: 600">7</span><span class="xs fw5 destr">Pavėluoti: 2</span></a>
<a href="v2-object-Page.dc.html" class="tile"><span class="muted">${I('leaf', 's4')}</span><h2 class="cap">Artimiausias derlius</h2><ul class="col" style="gap: 6px">${[['Salotos', '20 gruod.'], ['Obelis', 'rugpj.'], ['Serbentai', 'liep.']].map(([n, d]) => `<li class="row sm" style="justify-content: space-between; gap: 8px"><span class="fw5 trunc">${n}</span><span class="xs fw6 harv">${d}</span></li>`).join('')}</ul></a>
<a href="v2-plan-Map.dc.html" class="tile" style="grid-column: span 2; padding: 0; overflow: hidden; gap: 0"><div style="position: relative; height: 140px; background: var(--muted)">${stage({ sw: 360, left: -2, topPx: -60, fade: true })}${attrib('right: 10px; bottom: 6px')}</div><div class="col" style="gap: 2px; padding: 12px 16px 16px"><h2 class="cap">Sodo apžvalga</h2><p class="sm fw5">3 420 m² · 14 medžių · 6 krūmai · 6 lysvės</p><p class="sm muted">Veja 2 150 m² · 1 šiltnamis</p></div></a>
</div>`;
  P2('v2-home-Dashboard.dc.html', 'V2 · Pradžia', 980, `${top('Sodyba prie kelio')}<main class="main col" style="gap: 16px">${dash}</main>${nav2('Dashboard', 'v2-home-QuickAdd.dc.html')}`);

  const qa = [['calcheck', 'Naujas darbas', 'v2-tasks-Form.dc.html'], ['camera', 'Naujas įrašas', 'v2-progress-Form.dc.html'], ['pin', 'Naujas objektas plane', 'v2-plan-Add.dc.html']];
  P2('v2-home-QuickAdd.dc.html', 'V2 · „+“ meniu (ne plane)', 844, `${top('Sodyba prie kelio')}<main class="main col" style="gap: 16px">${dash}</main>${nav2('Dashboard', 'v2-home-QuickAdd.dc.html')}
<div class="scrim" style="z-index: 5"></div>
<div class="sheet" role="dialog" style="z-index: 6">${sheetClose}<h2 class="fw6" style="padding: 0 16px">Pridėti</h2>
<div class="col" style="gap: 8px; padding: 0 16px">${qa.map(([ic, l, h]) => `<a href="${h}" class="row fw5" style="gap: 12px; padding: 12px 16px; border-radius: 25px"><span class="ico11">${I(ic)}</span>${l}</a>`).join('')}</div></div>`);

  const tRow = (n, d, ty, k, o, rec) => `<li class="rowcard"><span class="chk"></span><div class="col" style="flex: 1; min-width: 0; gap: 4px"><p class="md fw5 trunc">${n}</p><p class="xs muted row" style="flex-wrap: wrap; gap: 4px 8px"><span>${d}</span><span>·</span><span>${ty}</span>${k ? objChip(k, o) : ''}${rec ? `<span class="row fw5 prim" style="gap: 4px">${I('repeat', 's3')}${rec}</span>` : ''}</p></div><button class="btn icon" aria-label="Daugiau veiksmų">${I('cd', 's4')}</button></li>`;
  P2('v2-tasks-List.dc.html', 'V2 · Darbai (pataisyta antraštė, objektai)', 940, `${top('Sodyba prie kelio')}<main class="main col" style="gap: 16px">
<div class="row" style="justify-content: space-between"><h1 class="h1">Darbai</h1><a href="v2-tasks-Form.dc.html" class="btn">${I('plus', 's4')}Naujas</a></div>
<div class="seg" role="tablist" style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr))"><a href="v2-tasks-List.dc.html" class="btn sm on" style="height: 36px">${I('list', 's4')}Sąrašas</a><a href="tasks-Calendar.dc.html" class="btn sm" style="height: 36px">${I('caldays', 's4')}Kalendorius</a></div>
<section class="col" style="gap: 8px"><h2 class="cap" style="color: var(--destr)">Pavėluoti</h2><ul class="col" style="gap: 8px">${tRow('Patręšti braškes', '14 gruod.', 'Tręšimas', 'bed', 'Braškės')}</ul></section>
<section class="col" style="gap: 8px"><h2 class="cap">Šiandien</h2><ul class="col" style="gap: 8px">${tRow('Palaistyti pomidorus', '16 gruod.', 'Laistymas', 'greenhouse', 'Šiltnamis', 'Kas 2 d.')}${tRow('Nugenėti obelį', '16 gruod.', 'Genėjimas', 'tree', 'Obelis')}</ul></section>
<section class="col" style="gap: 8px"><h2 class="cap">Šią savaitę</h2><ul class="col" style="gap: 8px">${tRow('Apžiūrėti serbentus', '19 gruod.', 'Kita', 'bush', 'Serbentai')}${tRow('Užsakyti sėklas', '20 gruod.', 'Kita')}</ul></section>
</main>${nav2('Tasks', 'v2-home-QuickAdd.dc.html')}`);

  const pickRow = (k, n, on) => `<li class="row" style="gap: 10px; min-height: 40px; padding: 4px 8px; border-radius: 12px; ${on ? 'background: var(--accent)' : ''}"><span style="color: ${O[k].col}">${I(O[k].ic, 's4')}</span><span class="sm" style="flex: 1">${n}</span>${on ? I('check', 's4 prim') : ''}</li>`;
  P2('v2-tasks-Form.dc.html', 'V2 · Naujas darbas — susieti su objektu', 900, `${top('Sodyba prie kelio')}
<div class="scrim"></div>
<div class="dialog" role="dialog" style="top: 40px">
<h2 class="h2" style="font-size: 16px; line-height: 24px">Naujas darbas</h2><span class="close">${I('x', 's4')}</span>
${field('Ką reikia padaryti?', 'Nugenėti obelį')}
<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">${field('Data', '2026-12-16')}${field('Tipas', 'Genėjimas', { select: true })}</div>
<div class="field"><label class="label">Objektas (neprivaloma)</label><div class="input" style="justify-content: flex-start; gap: 8px; border-color: var(--primary)">${I('search', 's4 muted')}<span>Ob</span></div>
<div class="card col" style="padding: 6px; border-radius: 16px; box-shadow: 0 10px 30px rgba(0,0,0,.12)"><span class="xs muted" style="padding: 4px 8px">Medžiai</span><ul class="col">${pickRow('tree', 'Obelis · Antaninis', true)}${pickRow('tree', 'Obelis · Paprastasis antaninis')}</ul><span class="xs muted" style="padding: 4px 8px">Arba pasirinkite plane</span><a href="v2-plan-Map.dc.html" class="row sm fw5 prim" style="gap: 8px; min-height: 40px; padding: 4px 8px">${I('map', 's4')}Pasirinkti žemėlapyje</a></div></div>
<span class="row sm fw5 muted" style="gap: 4px">${I('cd', 's4')}Pasikartojimas, pastabos</span>
${footer(cm.save)}
</div>`);

  P2('v2-progress-Form.dc.html', 'V2 · Naujas įrašas — objektas ir derlius', 900, `${top('Sodyba prie kelio')}
<div class="scrim"></div>
<div class="dialog" role="dialog" style="top: 40px">
<h2 class="h2" style="font-size: 16px; line-height: 24px">Naujas įrašas</h2><span class="close">${I('x', 's4')}</span>
<div class="row" style="gap: 8px"><button class="btn out" style="flex: 1">${I('camera')}Fotografuoti</button><button class="btn out" style="flex: 1">${I('imgplus')}Galerija</button></div>
<ul style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px"><li>${pic(95, 'aspect-ratio: 1')}</li><li>${pic(70, 'aspect-ratio: 1')}</li></ul>
<div class="field"><label class="label">Pastaba</label><div class="textarea" style="color: var(--fg)">Pirmasis derlius nuo obels.</div></div>
<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">${field('Data', '2026-09-28')}<div class="field"><label class="label">Objektas</label><div class="input" style="justify-content: flex-start; gap: 6px"><span style="color: ${O.tree.col}">${I('tree', 's4')}</span><span class="trunc" style="flex: 1">Obelis</span>${I('cd', 's4 muted')}</div></div></div>
<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">${field('Derlius, kg', '12')}${field('Aukštis, cm')}</div>
<p class="xs muted">Limitas — 10 nuotraukų.</p>
${footer(cm.save)}
</div>`);

  const member = (n, role, owner) => `<li class="rowcard"><span class="avatar" style="width: 40px; height: 40px">${n[0]}</span><div class="col" style="flex: 1; min-width: 0"><p class="sm fw5 trunc">${n}</p><p class="xs muted">${role}</p></div>${owner ? '' : `<button class="btn icon" aria-label="Keisti">${I('cd', 's4')}</button>`}</li>`;
  P2('v2-settings.dc.html', 'V2 · Sodo nustatymai', 1440, `${top('Sodyba prie kelio')}<main class="main col" style="gap: 28px">
<h1 class="h1">Sodo nustatymai</h1>
<section class="col" style="gap: 12px"><h2 class="h2">Sklypas</h2>
<div style="position: relative; height: 180px; border-radius: 25px; overflow: hidden; background: var(--muted)">${stage({ sw: 360, left: -2, topPx: -40, show: ['lawn'], fade: false })}${attrib('right: 10px; bottom: 8px')}</div>
<div class="row" style="gap: 8px; flex-wrap: wrap"><span class="badge">3 420 m²</span><span class="badge">34,2 a</span><span class="badge">perimetras 248 m</span></div>
<div class="row" style="gap: 8px"><a href="v2-new-Adjust.dc.html" class="btn out" style="flex: 1">${I('pencil', 's4')}Redaguoti ribas</a><button class="btn out" style="flex: 1">${I('repeat', 's4')}Pasukti planą</button></div></section>
<section class="col" style="gap: 16px"><h2 class="h2">Bendra</h2>${field('Pavadinimas', 'Sodyba prie kelio')}${field('Adresas', 'Sodų g. 12, Pavyzdžių k.')}
<div class="col" style="gap: 8px"><span class="label">Žemėlapio fono ryškumas</span>${sliderRow('45 %', 45)}</div>
<button class="btn" style="align-self: flex-start">Išsaugoti</button></section>
<section class="col" style="gap: 12px"><div class="row" style="justify-content: space-between"><h2 class="h2">Nariai</h2><button class="btn ghost sm">${I('link', 's4')}Pakviesti</button></div><ul class="col" style="gap: 8px">${member('Martynas', 'Savininkas', true)}${member('Rūta', 'Redaktorius')}${member('Jonas', 'Stebėtojas')}</ul></section>
<section class="col" style="gap: 12px; padding: 16px; border-radius: 25px; border: 1px solid color-mix(in oklab, var(--destr) 40%, transparent)"><h2 class="h2 destr">Pavojinga zona</h2><p class="sm muted">Ištrynus sodą dings visi objektai, darbai ir įrašai. To atšaukti negalima.</p><a href="settings-Delete.dc.html" class="btn dz" style="align-self: flex-start">${I('trash', 's4')}Ištrinti sodą</a></section>
</main>${nav2(null, 'v2-home-QuickAdd.dc.html')}`);

  P2('v2-home-Empty.dc.html', 'V2 · Pradžia — dar nėra sodo', 844, `${top('Sodų dar nėra')}<main class="main"><section class="col" style="align-items: center; gap: 20px; padding: 40px 8px; text-align: center">
<div style="position: relative; width: 240px; height: 160px; border-radius: 25px; overflow: hidden">${stage({ sw: 240, show: ['lawn'], fade: false })}</div>
<h1 class="h1s">Pradėkime nuo sklypo</h1>
<p class="muted">Pažymėkite savo sklypą žemėlapyje — plotą apskaičiuosime patys. Tada sudėsite medžius, lysves ir šiltnamį.</p>
<a href="v2-new-Locate.dc.html" class="btn">${I('map', 's4')}Pažymėti sklypą</a>
<a href="join-SignedOut.dc.html" class="sm link">Turiu kvietimą į sodą</a>
</section></main>${nav2('Dashboard', 'v2-home-QuickAdd.dc.html', true)}`);

  // ---------- 5 · roles, states, desktop ----------
  P2('v2-plan-Viewer.dc.html', 'V2 · Planas stebėtojui (tik peržiūra)', 844, `${fullMap({})}
${floatTop()}${planBar(0)}
<span class="row xs fw5" style="position: absolute; left: 50%; bottom: 100px; transform: translateX(-50%); z-index: 3; gap: 6px; padding: 8px 12px; border-radius: 99px; ${glass}">${I('eye', 's3')}Stebėtojas · tik peržiūra</span>
${ctrls()}${attrib('right: 10px; bottom: 140px')}
${nav2('Plan', '#', true)}`);

  P2('v2-plan-NoMap.dc.html', 'V2 · Būsena: žemėlapis neprieinamas', 844, `${fullMap({}, { sat: false })}
${floatTop()}${planBar(0)}
${hint('Žemėlapio fonas šiuo metu neprieinamas. Planas veikia ir be jo.', 176, 'alert')}
${scale(100).replace('position: absolute;', 'position: absolute; z-index: 3;')}
${nav2('Plan')}`);

  P2('v2-plan-Dark.dc.html', 'V2 · Planas tamsioje temoje', 844, `${fullMap({})}
${floatTop()}${planBar(0)}
${ctrls()}${mapFoot}${nav2('Plan')}`);

  P2('v2-plan-Desktop.dc.html', 'V2 · Planas kompiuteryje', 800, `<aside class="col" style="width: 240px; flex-shrink: 0; gap: 24px; padding: 24px 16px; background: var(--sidebar); border-right: 1px solid color-mix(in oklab, var(--border) 70%, transparent)">
<a href="v2-home-Dashboard.dc.html" class="row" style="gap: 8px; padding: 0 8px"><span class="ico11" style="width: 36px; height: 36px">${I('sprout')}</span><span class="fw6">Sodo žurnalas</span></a>
<a href="v2-plan-Add.dc.html" class="btn" style="justify-content: flex-start">${I('plus')}Pridėti</a>
<nav aria-label="Pagrindinis"><ul class="col" style="gap: 4px">${[['grid', 'Pradžia'], ['map', 'Planas'], ['calcheck', 'Darbai'], ['images', 'Progresas']].map(([ic, l], i) => `<li><a href="#" class="row fw5" style="gap: 12px; min-height: 44px; padding: 8px 12px; border-radius: 20px;${i === 1 ? ' background: var(--accent)' : ' color: var(--mfg)'}">${I(ic)}${l}</a></li>`).join('')}</ul></nav>
</aside>
<div style="flex: 1; min-width: 0; position: relative; min-height: 800px; overflow: hidden; background: var(--muted)">
${blurBg()}
${stage({ sw: 760, left: 20, topPx: 150, fade: true, extra: `<span style="position: absolute; left: 42%; top: 52%; width: 7%; aspect-ratio: 1; transform: translate(-50%, -50%); border-radius: 50%; border: 3px solid #fff; box-shadow: 0 0 0 3px ${O.tree.col}"></span>` })}
<div class="row" style="position: absolute; left: 16px; top: 16px; right: 16px; gap: 8px; flex-wrap: wrap; z-index: 3">${seg2(0)}${Object.keys(COUNTS).map((k) => fchip(k, true)).join('')}</div>
${attrib('left: 16px; bottom: 12px')}
</div>
<aside class="col" style="width: 360px; flex-shrink: 0; gap: 16px; padding: 24px; background: var(--card); border-left: 1px solid var(--border)">
<div class="row" style="gap: 12px">${swatch('tree', 44)}<div class="col" style="flex: 1"><h2 class="h2">Obelis · Antaninis</h2><p class="sm muted">Medis · lajos Ø 5 m</p></div><button class="btn icon" aria-label="${cm.close}">${I('x', 's4')}</button></div>
<div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px">${[['Darbai', '2'], ['Įrašai', '5'], ['Derlius', '38 kg']].map(([a, b]) => `<div class="card col" style="padding: 10px 12px; gap: 2px; border-radius: 20px"><span class="xs muted">${a}</span><span class="fw6">${b}</span></div>`).join('')}</div>
<h3 class="sm fw6">Artimiausi darbai</h3><ul class="col" style="gap: 8px">${taskLine('Nugenėti obelį', '3 kov.')}</ul>
<div class="row" style="gap: 8px; margin-top: auto"><a href="v2-object-Page.dc.html" class="btn" style="flex: 1">Atidaryti</a><button class="btn out">${I('pencil', 's4')}${cm.edit}</button></div>
</aside>`, { w: 1280, fluid: true });

  // ---------- 6 · V1 migration ----------
  P2('v2-migrate-Banner.dc.html', 'V2 · V1 sodas — kvietimas susieti', 844, `${top('Sodyba Molėtuose')}<main class="main col" style="gap: 16px">
<div class="row" style="justify-content: space-between"><h1 class="h1">Planas</h1></div>
<div class="card col" style="gap: 10px; padding: 16px; background: color-mix(in oklab, var(--primary) 8%, var(--card)); border-color: color-mix(in oklab, var(--primary) 30%, transparent)"><div class="row" style="gap: 10px">${I('map', 'prim')}<span class="fw6">Naujiena: planas ant žemėlapio</span></div><p class="sm muted">Pažymėkite sklypą — jūsų 8 lysvės bus perkeltos, jas galėsite pastumti į tikrą vietą.</p><div class="row" style="gap: 8px"><a href="v2-migrate-Place.dc.html" class="btn">Susieti</a><button class="btn ghost">Vėliau</button></div></div>
${planGridV1()}
</main>${nav2('Plan')}`);

  const v1Overlay = `<div style="position: absolute; left: 70px; top: 230px; width: 250px; height: 250px; transform: rotate(-8deg); z-index: 2; border: 2px solid #fff; border-radius: 8px; background-color: rgba(255,255,255,.12); background-image: linear-gradient(to right, rgba(255,255,255,.55) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,.55) 1px, transparent 1px); background-size: 20.8px 20.8px">
${[[0, 0, 5, 3, 'oklch(0.58 0.15 25)'], [6, 0, 3, 2, 'oklch(0.66 0.13 55)'], [9, 0, 3, 4, 'oklch(0.62 0.11 145)'], [0, 4, 2, 5, 'oklch(0.62 0.09 190)'], [3, 4, 4, 2, 'oklch(0.72 0.11 85)'], [7, 6, 5, 3, 'oklch(0.55 0.13 350)']].map(([x, y, w, h, col]) => `<span style="position: absolute; left: ${x * 20.8}px; top: ${y * 20.8}px; width: ${w * 20.8}px; height: ${h * 20.8}px; border: 2px solid ${col}; background: color-mix(in oklab, ${col} 45%, transparent); border-radius: 6px"></span>`).join('')}
<span style="position: absolute; right: -11px; bottom: -11px; width: 22px; height: 22px; border-radius: 50%; background: #fff; border: 3px solid oklch(0.49 0.078 148)"></span>
<span style="position: absolute; left: 50%; top: -34px; width: 28px; height: 28px; transform: translateX(-50%); border-radius: 50%; background: #fff; border: 3px solid oklch(0.49 0.078 148); display: flex; align-items: center; justify-content: center; color: oklch(0.49 0.078 148)">${I('repeat', 's3')}</span>
</div>`;
  P2('v2-migrate-Place.dc.html', 'V2 · V1 lysvių uždėjimas ant žemėlapio', 844, `${fullMap({ show: ['lawn'] })}
${v1Overlay}
<div class="row" style="position: absolute; left: 12px; right: 12px; top: 12px; gap: 8px; z-index: 4; padding: 6px 6px 6px 12px; border-radius: 18px; ${glass}"><div class="col" style="flex: 1"><span class="fw6">Uždėkite seną planą</span><span class="xs muted">Tempkite, sukite, keiskite dydį</span></div><a href="v2-migrate-Banner.dc.html" class="btn ghost">${cm.cancel}</a></div>
${attrib('right: 10px; top: 76px')}
<div class="sheet" style="z-index: 4; gap: 14px; padding: 16px 16px 32px">
<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px"><div class="field"><label class="label">Langelio dydis, m</label>${stepper('1,0')}</div><div class="field"><label class="label">Pasukimas</label>${stepper('−8°')}</div></div>
<p class="sm muted">Planas 12 × 12 m · 8 lysvės. Po to kiekvieną lysvę galėsite pastumti atskirai.</p>
<a href="v2-plan-Map.dc.html" class="btn w">Išsaugoti</a>
</div>`);

  // ---------- 7 · catalog ----------
  const HOW = { 'Taškas + lajos Ø': 'Bakstelėti', 'Taškas + Ø': 'Bakstelėti', 'Taškas': 'Bakstelėti', 'Linija': 'Brėžti liniją', 'Plotas (automatinis)': 'Automatiškai', 'Taškas arba plotas': 'Bakstelėti arba brėžti' };
  const card = (k, more) => { const o = O[k]; return `<li class="card col" style="gap: 10px; padding: 16px${more ? '; opacity: .85' : ''}"><div class="row" style="gap: 12px">${swatch(k, 44)}<div class="col" style="flex: 1"><span class="fw6">${o.n}</span><span class="xs muted">${o.geo}</span></div></div>
<div class="row" style="gap: 6px; flex-wrap: wrap"><span class="badge" style="background: color-mix(in oklab, var(--primary) 14%, transparent); color: var(--primary)">${HOW[o.geo] || 'Brėžti kampais'}</span>${more ? '<span class="badge">Po „Daugiau“</span>' : ''}</div>
<p class="sm muted">${o.f}</p></li>`; };
  P2('v2-Catalog.dc.html', 'V2 · Bendras objektų katalogas', 1060, `<div class="col" style="gap: 24px; padding: 40px">
<div class="col" style="gap: 8px"><h1 class="h1" style="font-size: 32px; line-height: 40px">Sodo objektų katalogas</h1><p class="muted" style="max-width: 680px">Vienas tipų sąrašas: pridėjimo lapas, greito žymėjimo juosta, filtrai, sąrašo grupės ir susiejimas su darbais bei įrašais. Pagrindiniai 6 tipai rodomi iš karto, likę — po „Daugiau“. Veja skaičiuojama automatiškai.</p></div>
<h2 class="cap">Pagrindiniai</h2>
<ul style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px">${MAIN.map((k) => card(k)).join('')}</ul>
<h2 class="cap">Daugiau</h2>
<ul style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px">${[...MORE, 'lawn'].map((k) => card(k, true)).join('')}</ul>
</div>`, { w: 1120 });

  // dark variant: default dark on, lighter veil
  files['v2-plan-Dark.dc.html'] = files['v2-plan-Dark.dc.html'].replace('"dark":{"editor":"boolean","default":false}', '"dark":{"editor":"boolean","default":true}').replace("this.props.dark ? 'gj dark' : 'gj'", "(this.props.dark ?? true) ? 'gj dark' : 'gj'").replace(/background: var\(--bg\); opacity: \.55/g, 'background: var(--bg); opacity: .35');

  return { OUT, ROWS: [
    ['v2a', 'V2 · 1 — Naujas sodas: 2 žingsniai', ['v2-new-Locate', 'v2-new-Adjust', 'v2-new-Name', 'v2-new-SearchError', 'v2-new-BoundaryError'],
      'Paieška ir ribos viename žemėlapyje; pradžioje stačiakampis, „+“ kraštinėje prideda kampą, lupa tikslina tašką. Plotas — automatiškai.\n\n2 žingsnis: pavadinimas pasiūlomas iš adreso.\n\nObjektų žymėjimas iš vedlio išimtas — jis vyksta plane (viena sąsaja).\n\nBūsenos: vieta neleista, adresas nerastas, ribos kertasi.'],
    ['v2b', 'V2 · 2 — Planas per visą ekraną', ['v2-plan-FirstRun', 'v2-plan-Map', 'v2-plan-Add', 'v2-plan-Mark', 'v2-plan-DrawArea', 'v2-plan-Filters', 'v2-plan-List', 'v2-plan-Object'],
      'Žemėlapis per visą ekraną, valdikliai plaukia virš jo (stiklas).\n\n• Plano ekrane „+“ = pridėti objektą (dubliuojantis mygtukas pašalintas).\n• Greitas žymėjimas: įrankis lieka aktyvus — bakst, bakst, bakst; rūšis vėliau.\n• Vienas filtrų modelis: kelių pasirinkimų filtrai + mažas fono meniu.\n• Sąrašo vaizdas: paieška, prieinamumas.\n• Pusės lapo kortelė → pilnas objekto puslapis.'],
    ['v2c', 'V2 · 3 — Objekto puslapis', ['v2-object-Page', 'v2-object-Edit'],
      'Bendras puslapis bet kuriam objektui (pakeičia /beds/[id]): mini žemėlapis, faktai, darbai, derlius pagal metus, įrašai.\n\nRūšis — iš katalogo; kataloge reikia vaismedžių (obelis, kriaušė, slyva, vyšnia…).'],
    ['v2d', 'V2 · 4 — Susiję ekranai', ['v2-home-Dashboard', 'v2-home-QuickAdd', 'v2-tasks-List', 'v2-tasks-Form', 'v2-progress-Form', 'v2-settings', 'v2-home-Empty'],
      'Ką V2 paliečia už plano ribų:\n• Pradžia: sodo apžvalga su mini žemėlapiu.\n• Darbai ir įrašai siejami su bet kuriuo objektu (medžiu, šiltnamiu), ne tik lysve.\n• Darbų antraštė pataisyta (V1 netilpo).\n• Nustatymai: sklypas + „Redaguoti ribas“, pavojinga zona.\n• Tuščia pradžia veda į žemėlapį.'],
    ['v2e', 'V2 · 5 — Rolės, būsenos, kompiuteris', ['v2-plan-Viewer', 'v2-plan-NoMap', 'v2-plan-Dark', 'v2-plan-Desktop'],
      '• Stebėtojas: be „+“, be rankenėlių.\n• Be žemėlapio: planas veikia ant neutralaus fono.\n• Tamsi tema: blankinimas silpnesnis (35 %).\n• Kompiuteryje: objekto informacija šoniniame skydelyje.'],
    ['v2f', 'V2 · 6 — V1 sodų perkėlimas', ['v2-migrate-Banner', 'v2-migrate-Place'],
      'Esami sodai veikia kaip anksčiau, kol savininkas nepaspaudžia „Susieti“. Tada senas tinklelis uždedamas ant žemėlapio: tempti, sukti, nustatyti langelio dydį.'],
    ['v2g', 'V2 · 7 — Objektų katalogas', ['v2-Catalog'],
      'Reikalavimas 7. Detalūs reikalavimai kodui: app_requirements/sodo-app-v2-zemelapio-planas.md'],
  ] };
};
