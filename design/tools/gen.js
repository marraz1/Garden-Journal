// Generates the Garden Journal "current designs" canvas from the app's real markup/copy.
const fs = require('fs');
const path = require('path');
const ROOT = __dirname;
const OUT = path.join(ROOT, 'project');
const CSS = '/_blob/5bcaf86256e782ecbc7c2b2cafe2aeda';
const m = require(path.resolve(process.argv[2]));
fs.mkdirSync(OUT, { recursive: true });

// ---------- icons (lucide paths) ----------
const r = (x, y, w, h, rx = 2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`;
const c = (cx, cy, rr) => `<circle cx="${cx}" cy="${cy}" r="${rr}"/>`;
const P = {
  sprout: ['M7 20h10', 'M10 20c5.5-2.5.8-6.4 3-10', 'M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z', 'M14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2z'],
  updown: ['m7 15 5 5 5-5', 'm7 9 5-5 5 5'],
  grid: [r(3, 3, 7, 7, 1), r(14, 3, 7, 7, 1), r(14, 14, 7, 7, 1), r(3, 14, 7, 7, 1)],
  map: ['M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z', 'M15 5.764v15', 'M9 3.236v15'],
  calcheck: ['M8 2v4', 'M16 2v4', r(3, 4, 18, 18), 'M3 10h18', 'm9 16 2 2 4-4'],
  images: ['M18 22H4a2 2 0 0 1-2-2V6', 'm22 13-1.296-1.296a2.41 2.41 0 0 0-3.408 0L11 18', c(12, 8, 2), r(6, 2, 16, 16)],
  plus: ['M5 12h14', 'M12 5v14'],
  sun: [c(12, 12, 4), 'M12 2v2', 'M12 20v2', 'm4.93 4.93 1.41 1.41', 'm17.66 17.66 1.41 1.41', 'M2 12h2', 'M20 12h2', 'm6.34 17.66-1.41 1.41', 'm19.07 4.93-1.41 1.41'],
  trash: ['M3 6h18', 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6', 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2'],
  pencil: ['M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z', 'm15 5 4 4'],
  left: ['m12 19-7-7 7-7', 'M19 12H5'], right: ['M5 12h14', 'm12 5 7 7-7 7'],
  search: [c(11, 11, 8), 'm21 21-4.3-4.3'],
  camera: ['M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z', c(12, 13, 3)],
  imgplus: ['M16 5h6', 'M19 2v6', 'M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5', 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21', c(9, 9, 2)],
  x: ['M18 6 6 18', 'm6 6 12 12'],
  cl: ['m15 18-6-6 6-6'], cr: ['m9 18 6-6-6-6'], cd: ['m6 9 6 6 6-6'],
  repeat: ['m17 2 4 4-4 4', 'M3 11v-1a4 4 0 0 1 4-4h14', 'm7 22-4-4 4-4', 'M21 13v1a4 4 0 0 1-4 4H3'],
  list: ['M3 12h.01', 'M3 18h.01', 'M3 6h.01', 'M8 12h13', 'M8 18h13', 'M8 6h13'],
  caldays: ['M8 2v4', 'M16 2v4', r(3, 4, 18, 18), 'M3 10h18', 'M8 14h.01', 'M12 14h.01', 'M16 14h.01', 'M8 18h.01', 'M12 18h.01', 'M16 18h.01'],
  eye: ['M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0', c(12, 12, 3)],
  mailcheck: ['M22 13V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h8', 'm22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7', 'm16 19 2 2 4-4'],
  checkc: [c(12, 12, 10), 'm9 12 2 2 4-4'],
  link: ['M9 17H7A5 5 0 0 1 7 7h2', 'M15 7h2a5 5 0 1 1 0 10h-2', 'M8 12h8'],
  copy: [r(8, 8, 14, 14), 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2'],
  gear: [c(12, 12, 3), 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z'],
  leaf: ['M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z', 'M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12'],
  check: ['M20 6 9 17l-5-5'],
  moon: ['M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z'],
  monitor: [r(2, 3, 20, 14), 'M8 21h8', 'M12 17v4'],
  lang: ['m5 8 6 6', 'm4 14 6-6 2-3', 'M2 5h12', 'M7 2h1', 'm22 22-5-10-5 10', 'M14 18h6'],
  logout: ['m16 17 5-5-5-5', 'M21 12H9', 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4'],
  alert: [c(12, 12, 10), 'M12 8v4', 'M12 16h.01'],
};
const I = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n].map((d) => (d.startsWith('<') ? d : `<path d="${d}"/>`)).join('')}</svg>`;

// ---------- copy ----------
const t = (k) => k.split('.').reduce((o, p) => o[p], m);
const cm = m.common;

// ---------- page wrapper ----------
const files = {};
function page(file, title, h, body, { w = 390, fluid = false } = {}) {
  const root = fluid
    ? `<div class="{{cls}}" style="width: 100%; min-height: ${h}px; display: flex">`
    : `<div class="{{cls}}" style="width: ${w}px; height: ${h}px">`;
  files[file] = `<!doctype html>
<html lang="lt">
<head>
<meta charset="utf-8">
<title>${title}</title>
<script src="./support.js"></script>
<link rel="stylesheet" href="${CSS}">
</head>
<body>
<x-dc>
<helmet>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&amp;display=swap" rel="stylesheet">
<style>
body{margin:0}
a{color:inherit}a:hover{color:inherit}
</style>
</helmet>
${root}
${body}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"dark":{"editor":"boolean","default":false},"$preview":{"width":${w},"height":${h}}}'>
class Component extends DCLogic {
renderVals() {
return { cls: this.props.dark ? 'gj dark' : 'gj' };
}
}
</script>
</body>
</html>
`;
}

// ---------- shared shell ----------
const NAV = [['Dashboard', 'grid', 'dashboard'], ['Plan', 'map', 'plan'], ['Tasks', 'calcheck', 'tasks'], ['Progress', 'images', 'progress']];
const href = (k) => ({ Dashboard: 'home-Dashboard.dc.html', Plan: 'plan-Plan.dc.html', Tasks: 'tasks-List.dc.html', Progress: 'progress-Timeline.dc.html' }[k]);
const top = (garden = 'Sodyba Molėtuose') => `<header class="top">
<button class="switcher btn ghost" aria-label="${m.garden.switchGarden}" style="padding: 0 8px">${I('sprout', 'prim')}<span class="trunc fw6">${garden}</span>${I('updown', 's4 muted')}</button>
<button class="btn icon" aria-label="${m.nav.profile}"><span class="avatar">M</span></button>
</header>`;
const tab = ([k, ic, lk], active) => `<a href="${href(k)}" class="tab${active === k ? ' on' : ''}">${I(ic, 's6')}<span>${m.nav[lk]}</span></a>`;
const bnav = (active) => `<nav class="bnav" aria-label="${m.nav.dashboard}">
${tab(NAV[0], active)}${tab(NAV[1], active)}
<a href="home-QuickAdd.dc.html" class="fab" aria-label="${m.nav.add}">${I('plus', 's6')}</a>
${tab(NAV[2], active)}${tab(NAV[3], active)}
</nav>`;
const app = (content, active, overlay = '', garden) => `${top(garden)}
<main class="main col" style="gap: 16px">
${content}
</main>
${bnav(active)}
${overlay}`;
const heading = (title, btn) => `<div class="row" style="justify-content: space-between; gap: 8px"><h1 class="h1">${title}</h1>${btn ? `<button class="btn">${I('plus', 's4')}${btn}</button>` : ''}</div>`;
const field = (label, val = '', opts = {}) => `<div class="field"><label class="label">${label}</label><div class="input${opts.ph ? ' ph' : ''}">${val}${opts.select ? I('cd', 's4 muted') : ''}${opts.eye ? I('eye', 's4 muted') : ''}</div>${opts.hint ? `<p class="xs muted">${opts.hint}</p>` : ''}</div>`;
const dialog = (title, inner, topPx = 120) => `<div class="scrim"></div>
<div class="dialog" role="dialog" style="top: ${topPx}px">
<h2 class="h2" style="font-size: 16px; line-height: 24px">${title}</h2>
<span class="close">${I('x', 's4')}</span>
${inner}
</div>`;
const footer = (label) => `<div class="row" style="justify-content: flex-end; margin: 0 -16px -16px; padding: 12px 16px; border-top: 1px solid var(--border); background: var(--muted); border-radius: 0 0 20px 20px"><button class="btn">${label}</button></div>`;

// ---------- data ----------
const FAM = { leafy: 'var(--leafy)', night: 'var(--night)', root: 'var(--root)', legume: 'var(--legume)', herb: 'var(--herb)', berry: 'var(--berry)', allium: 'var(--allium)', brass: 'var(--brass)', cucur: 'var(--cucur)' };
const BEDS = [
  ['Šiltnamis', 'Pomidorai, Agurkai', 'night', 0, 0, 5, 3],
  ['Morkos', 'Morkos, Burokėliai', 'root', 6, 0, 3, 2],
  ['Salotos', 'Salotos, Špinatai', 'leafy', 9, 0, 3, 4],
  ['Pupelės', 'Pupelės', 'legume', 0, 4, 2, 5],
  ['Svogūnai', 'Svogūnai, Česnakai', 'allium', 3, 4, 4, 2],
  ['Prieskoniai', 'Krapai, Bazilikai', 'herb', 3, 7, 3, 2],
  ['Braškės', 'Braškės', 'berry', 7, 6, 5, 3],
  ['Kopūstai', 'Kopūstai', 'brass', 0, 10, 4, 2],
];
const CELL = 358 / 12;
const planGrid = (beds = BEDS, hint = true) => `${hint ? `<p class="sm muted">${m.beds.dragHint}</p>` : ''}
<div class="plan" style="width: 358px; height: 358px; background-size: ${CELL.toFixed(2)}px ${CELL.toFixed(2)}px">
${beds.map(([n, p, f, x, y, w, h]) => `<button class="bed" aria-label="${m.beds.openBed}: ${n}" style="left: ${(x * CELL).toFixed(1)}px; top: ${(y * CELL).toFixed(1)}px; width: ${(w * CELL).toFixed(1)}px; height: ${(h * CELL).toFixed(1)}px; border-color: ${FAM[f]}; background: color-mix(in oklab, ${FAM[f]} 22%, var(--card)); text-align: left; font: inherit; color: inherit"><b>${n}</b><span>${p}</span></button>`).join('\n')}
</div>`;
const TASKS = [
  ['Palaistyti pomidorus', 'Šiltnamis', 'Laistymas', '16 gruod.', 'Kas 2 d.'],
  ['Išravėti morkas', 'Morkos', 'Ravėjimas', '16 gruod.', null],
  ['Patręšti braškes', 'Braškės', 'Tręšimas', '16 gruod.', null],
];
const pic = (hue, extra = '') => `<div class="photo" style="background: linear-gradient(160deg, oklch(0.78 0.09 ${hue}), oklch(0.55 0.1 ${hue + 20})); ${extra}"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" style="position: absolute; inset: 0; width: 100%; height: 100%"><path d="M0 72 Q25 60 50 70 T100 66 V100 H0Z" fill="oklch(0.42 0.08 140 / .55)"/><circle cx="76" cy="26" r="9" fill="oklch(0.95 0.06 90 / .7)"/></svg></div>`;

// ===================== 1 · AUTH =====================
const shellAuth = (title, sub, inner, foot = '') => `<main class="col" style="height: 100%; justify-content: center; padding: 48px 24px">
<div class="col" style="gap: 24px">
<div class="col" style="align-items: center; gap: 16px; text-align: center">
<span class="logo">${I('sprout', 's8')}</span>
<h1 class="h1">${title}</h1>
${sub ? `<p class="muted">${sub}</p>` : ''}
</div>
${inner}
${foot ? `<div class="sm" style="text-align: center">${foot}</div>` : ''}
</div>
</main>`;
const A = m.auth;
page('Main.dc.html', 'Prisijungimas', 844, shellAuth(A.signInTitle, A.signInSubtitle, `<form class="col" style="gap: 16px">
${field(A.email, 'vardenis@pastas.lt')}
<div class="field"><div class="row" style="justify-content: space-between"><label class="label">${A.password}</label><a href="auth-Forgot.dc.html" class="sm link">${A.forgotPassword}</a></div><div class="input">••••••••${I('eye', 's4 muted')}</div></div>
<button class="btn w" style="margin-top: 8px">${A.signIn}</button>
</form>
<div class="row" style="gap: 12px"><span class="sep" style="flex: 1"></span><span class="xs muted" style="text-transform: uppercase">${A.orContinueWith}</span><span class="sep" style="flex: 1"></span></div>
<button class="btn out w"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.3-4.8 3.3-8z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.1a11 11 0 0 0 0 9.8z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7.1l3.7 2.8C6.7 7.3 9.1 5.4 12 5.4z"/></svg>${A.signInWithGoogle}</button>`,
  `${A.noAccount} <a href="auth-SignUp.dc.html" class="link">${A.signUp}</a>`));

page('auth-SignUp.dc.html', 'Registracija', 844, shellAuth(A.signUpTitle, A.signUpSubtitle, `<form class="col" style="gap: 16px">
${field(`${A.name} (${cm.optional})`, 'Vardenis')}
${field(A.email, 'vardenis@pastas.lt')}
${field(A.password, '••••••••', { eye: true, hint: A.passwordHint.replace('{min}', '8') })}
<button class="btn w" style="margin-top: 8px">${A.signUp}</button>
</form>`, `${A.haveAccount} <a href="Main.dc.html" class="link">${A.signIn}</a>`));

page('auth-SignInError.dc.html', 'Prisijungimas — klaida', 844, shellAuth(A.signInTitle, A.signInSubtitle, `<form class="col" style="gap: 16px">
<div class="err row" role="alert" style="gap: 8px">${I('alert', 's4')}${m.errors.invalidCredentials}</div>
${field(A.email, 'vardenis@pastas.lt')}
<div class="field"><div class="row" style="justify-content: space-between"><label class="label">${A.password}</label><a href="auth-Forgot.dc.html" class="sm link">${A.forgotPassword}</a></div><div class="input">••••${I('eye', 's4 muted')}</div></div>
<button class="btn w" style="margin-top: 8px; opacity: .6">…</button>
</form>`, `${A.noAccount} <a href="auth-SignUp.dc.html" class="link">${A.signUp}</a>`));

page('auth-Forgot.dc.html', 'Slaptažodžio priminimas', 844, shellAuth(A.forgotTitle, A.forgotSubtitle, `<form class="col" style="gap: 16px">
${field(A.email, 'vardenis@pastas.lt')}
<a href="auth-ForgotSent.dc.html" class="btn w" style="margin-top: 8px">${A.sendResetLink}</a>
</form>`, `<a href="Main.dc.html" class="link">${A.signIn}</a>`));

page('auth-ForgotSent.dc.html', 'Nuoroda išsiųsta', 844, shellAuth(A.forgotTitle, A.forgotSubtitle, `<div class="card col" style="align-items: center; gap: 12px; padding: 24px; text-align: center">
<span class="prim">${I('mailcheck', 's8')}</span>
<p class="fw5">${A.resetSentTitle}</p>
<p class="sm muted">${A.resetSentBody}</p>
</div>`, `<a href="Main.dc.html" class="link">${A.signIn}</a>`));

page('auth-Reset.dc.html', 'Naujas slaptažodis', 844, shellAuth(A.resetTitle, A.resetSubtitle, `<form class="col" style="gap: 16px">
${field(A.newPassword, '••••••••', { eye: true, hint: A.passwordHint.replace('{min}', '8') })}
<a href="auth-ResetDone.dc.html" class="btn w" style="margin-top: 8px">${A.resetSubmit}</a>
<a href="Main.dc.html" class="sm muted" style="text-align: center">${A.backToSignIn}</a>
</form>`));

page('auth-ResetDone.dc.html', 'Slaptažodis pakeistas', 844, shellAuth(A.resetTitle, A.resetSubtitle, `<div class="card col" style="align-items: center; gap: 16px; padding: 24px; text-align: center">
<span class="prim">${I('checkc', 's8')}</span>
<p>${A.resetDone}</p>
<a href="Main.dc.html" class="btn w">${A.signIn}</a>
</div>`));

// ===================== 2 · JOIN =====================
const M = m.members;
const joinShell = (inner) => `<main class="col" style="height: 100%; align-items: center; justify-content: center; gap: 20px; padding: 0 24px; text-align: center">
<span class="logo">${I('sprout', 's8')}</span>
${inner}
</main>`;
const joinTitle = M.joinTitle.replace('{garden}', 'Sodyba Molėtuose');
const joinBody = 'Prisijungę galėsite tvarkyti šio sodo planą, darbus ir progresą.';
page('join-SignedOut.dc.html', 'Kvietimas — neprisijungęs', 844, joinShell(`<h1 class="h1s">${joinTitle}</h1>
<p class="muted">${joinBody}</p>
<div class="col" style="gap: 8px; width: 224px"><a href="Main.dc.html" class="btn">${A.signIn}</a><a href="auth-SignUp.dc.html" class="btn out">${A.signUp}</a></div>`));
page('join-SignedIn.dc.html', 'Kvietimas — prisijungęs', 844, joinShell(`<h1 class="h1s">${joinTitle}</h1>
<p class="muted">${joinBody}</p>
<a href="home-Dashboard.dc.html" class="btn">${M.join}</a>`));
page('join-Invalid.dc.html', 'Kvietimas negalioja', 844, joinShell(`<h1 class="h1s">${m.errors.notFound}</h1>
<p class="muted">${M.inviteExpired}</p>`));

// ===================== 3 · ONBOARDING =====================
const D = m.dashboard;
const emptyGarden = `<section class="col" style="align-items: center; gap: 20px; padding: 64px 16px; text-align: center">
<span class="logo">${I('sprout', 's8')}</span>
<h1 class="h1s">${D.emptyTitle}</h1>
<p class="muted">${D.emptyBody}</p>
<a href="garden-New.dc.html" class="btn">${D.createGarden}</a>
</section>`;
page('garden-Empty.dc.html', 'Pradžia — dar nėra sodo', 844, app(emptyGarden, 'Dashboard', '', m.garden.noGardens));
const G = m.garden;
const gardenForm = (vals) => `<form class="col" style="gap: 20px">
${field(G.name, vals ? 'Sodyba Molėtuose' : G.namePlaceholder, { ph: !vals })}
${field(`${G.location} (${cm.optional})`, vals ? 'Pavyzdžių k.' : '')}
${field(`${G.sizeM2} (${cm.optional})`, vals ? '600' : '')}
<fieldset style="border: 0; margin: 0; padding: 0"><legend class="sm fw5" style="margin-bottom: 8px">${G.gridSize}</legend>
<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">${field(G.gridCols, '12')}${field(G.gridRows, '12')}</div></fieldset>
<div class="row" style="gap: 12px; padding-top: 8px"><button class="btn" style="flex: 1">${cm.save}</button><button class="btn ghost">${cm.cancel}</button></div>
</form>`;
page('garden-New.dc.html', 'Naujas sodas', 844, app(`<h1 class="h1" style="padding-top: 8px">${G.create}</h1>${gardenForm(false)}`, null, '', G.noGardens));
const dashBase = `<div class="tile"><span class="muted">${I('calcheck', 's4')}</span><h2 class="cap">${D.todayTasks}</h2><p class="sm muted">…</p></div>`;
page('garden-Switcher.dc.html', 'Sodo perjungiklis', 844, app(dashBase, 'Dashboard', `<div class="menu" style="left: 8px; top: 58px; min-width: 224px">
<div class="mi">${I('check', 's4')}Sodyba Molėtuose</div>
<div class="mi"><span style="width: 16px"></span>Balkonas Vilniuje</div>
<div class="msep"></div>
<div class="mi">${I('plus', 's4')}${G.create}</div>
</div>`));
page('garden-Profile.dc.html', 'Profilio meniu', 844, app(dashBase, 'Dashboard', `<div class="menu" style="right: 8px; top: 58px; width: 240px">
<div class="ml col" style="color: var(--fg)"><span class="sm fw5">Martynas</span><span class="xs muted">vardenis@pastas.lt</span></div>
<div class="msep"></div>
<div class="mi">${I('gear', 's4')}${m.nav.settings}</div>
<div class="msep"></div>
<div class="ml">${cm.theme}</div>
<div class="mi">${I('sun', 's4')}${cm.themeLight}</div>
<div class="mi">${I('moon', 's4')}${cm.themeDark}</div>
<div class="mi">${I('monitor', 's4')}${cm.themeSystem}<span class="xs prim" style="margin-left: auto">●</span></div>
<div class="msep"></div>
<div class="ml">${cm.language}</div>
<div class="mi">${I('lang', 's4')}Lietuvių<span class="xs prim" style="margin-left: auto">●</span></div>
<div class="mi">${I('lang', 's4')}English</div>
<div class="msep"></div>
<div class="mi">${I('logout', 's4')}${A.signOut}</div>
</div>`));

// ===================== 4 · DASHBOARD =====================
const T = m.tasks;
const dashGrid = (cols = 2) => `<div style="display: grid; grid-template-columns: repeat(${cols}, minmax(0, 1fr)); gap: 12px">
<a href="tasks-List.dc.html" class="tile" style="grid-column: span ${cols}"><span class="muted">${I('calcheck', 's4')}</span><h2 class="cap">${D.todayTasks}</h2>
<ul class="col" style="margin: 0 -4px">${TASKS.map(([n, b], i) => `<li class="row" style="gap: 12px; padding: 10px 4px;${i ? ' border-top: 1px solid color-mix(in oklab, var(--border) 70%, transparent)' : ''}"><span class="chk"></span><span class="col" style="min-width: 0; flex: 1"><span class="md fw5 trunc">${n}</span><span class="xs muted trunc">${b}${i === 2 ? ` · ${T.overdue}` : ''}</span></span></li>`).join('')}</ul></a>
<a href="tasks-List.dc.html" class="tile"><span class="muted">${I('calcheck', 's4')}</span><h2 class="cap">${D.weekTasks}</h2><span style="font-size: 30px; line-height: 36px; font-weight: 600">7</span><span class="xs fw5 destr">${T.overdue}: 2</span></a>
<a href="plan-Plan.dc.html" class="tile"><span class="muted">${I('leaf', 's4')}</span><h2 class="cap">${D.upcomingHarvest}</h2>
<ul class="col" style="gap: 6px">${[['Salotos', '20 gruod.'], ['Ridikėliai', '28 gruod.'], ['Krapai', '3 saus.']].map(([n, d]) => `<li class="row sm" style="justify-content: space-between; gap: 8px"><span class="fw5 trunc">${n}</span><span class="xs fw6 harv" style="flex-shrink: 0">${d}</span></li>`).join('')}</ul></a>
<a href="progress-Timeline.dc.html" class="tile"><span class="muted">${I('images', 's4')}</span><h2 class="cap">${D.latestPhoto}</h2>${pic(140, 'aspect-ratio: 1; margin-top: 4px')}</a>
<a href="plan-Plan.dc.html" class="tile" style="grid-column: span ${cols === 2 ? 1 : 1}"><span class="muted">${I('map', 's4')}</span><h2 class="cap">${D.gardenSummary}</h2><p class="sm fw5">8 lysvės</p><p class="sm muted">14 augalų</p></a>
</div>`;
page('home-Dashboard.dc.html', 'Pradžia', 844, app(`<section class="col" style="gap: 16px; padding: 8px 0">${dashGrid()}</section>`, 'Dashboard'));
page('home-Loading.dc.html', 'Pradžia — kraunama', 844, app(`<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; padding: 8px 0">
<div class="skel" style="grid-column: span 2; height: 176px"></div><div class="skel" style="height: 112px"></div><div class="skel" style="height: 112px"></div><div class="skel" style="height: 112px"></div></div>`, 'Dashboard'));
const qa = [['calcheck', T.add, 'tasks-Form.dc.html'], ['camera', m.progress.add, 'progress-Form.dc.html'], ['sprout', m.beds.add, 'plan-BedForm.dc.html']];
page('home-QuickAdd.dc.html', 'Greitas pridėjimas (FAB)', 844, app(`<section class="col" style="padding: 8px 0">${dashGrid()}</section>`, 'Dashboard', `<div class="scrim"></div>
<div class="sheet" role="dialog"><span class="close">${I('x', 's4')}</span>
<h2 class="fw6" style="padding: 0 16px">${m.nav.add}</h2>
<div class="col" style="gap: 8px; padding: 0 16px">${qa.map(([ic, l, h]) => `<a href="${h}" class="row fw5" style="gap: 12px; padding: 16px; border-radius: 25px">${`<span class="ico11">${I(ic)}</span>`}${l}</a>`).join('')}</div>
</div>`));
// desktop
page('home-Desktop.dc.html', 'Pradžia — kompiuteryje', 800, `<aside class="col" style="width: 240px; flex-shrink: 0; gap: 24px; padding: 24px 16px; background: var(--sidebar); border-right: 1px solid color-mix(in oklab, var(--border) 70%, transparent)">
<a href="home-Desktop.dc.html" class="row" style="gap: 8px; padding: 0 8px"><span class="ico11" style="width: 36px; height: 36px; border-radius: 20px">${I('sprout')}</span><span class="fw6">${cm.appName}</span></a>
<a href="home-QuickAdd.dc.html" class="btn" style="justify-content: flex-start">${I('plus')}${m.nav.add}</a>
<nav aria-label="${m.nav.dashboard}"><ul class="col" style="gap: 4px">${NAV.map(([k, ic, lk], i) => `<li><a href="${href(k)}" class="row fw5" style="gap: 12px; min-height: 44px; padding: 8px 12px; border-radius: 20px; font-size: 15.2px;${i === 0 ? ' background: var(--accent)' : ' color: var(--mfg)'}">${I(ic)}${m.nav[lk]}</a></li>`).join('')}</ul></nav>
<a href="settings-Settings.dc.html" class="row fw5 muted" style="margin-top: auto; gap: 12px; min-height: 44px; padding: 8px 12px; font-size: 15.2px">${I('gear')}${m.nav.settings}</a>
</aside>
<div class="col" style="flex: 1; min-width: 0">
${top().replace('class="top"', 'class="top" style="padding: 0 16px"')}
<main style="width: 100%; max-width: 1024px; margin: 0 auto; padding: 24px">${dashGrid(4)}</main>
</div>`, { w: 1280, fluid: true });

// ===================== 5 · PLAN =====================
const B = m.beds, PL = m.plants;
page('plan-Empty.dc.html', 'Planas — tuščias', 844, app(`${heading(B.title, B.add)}<p class="muted" style="padding: 40px 0; text-align: center">${B.empty}</p>`, 'Plan'));
page('plan-Plan.dc.html', 'Planas (lysvių tinklelis)', 844, app(`${heading(B.title, B.add)}${planGrid()}`, 'Plan'));
const plantRow = (n, f, st) => `<li class="row" style="gap: 8px; padding: 8px; border: 1px solid color-mix(in oklab, var(--border) 70%, transparent); border-radius: 20px"><span class="dot s" style="background: ${FAM[f]}"></span><span class="sm fw5 trunc" style="flex: 1">${n}</span><span class="input sm" style="width: 128px; height: 36px">${st}${I('cd', 's4 muted')}</span><button class="btn icon" aria-label="${cm.delete}">${I('trash', 's4')}</button></li>`;
page('plan-BedSheet.dc.html', 'Lysvės peržiūra (bottom sheet)', 844, app(`${heading(B.title, B.add)}${planGrid()}`, 'Plan', `<div class="scrim"></div>
<div class="sheet" role="dialog"><span class="close">${I('x', 's4')}</span>
<div class="col" style="gap: 4px; padding: 0 16px"><h2 class="row fw6" style="gap: 8px"><span class="dot" style="background: var(--night)"></span>Šiltnamis</h2>
<p class="row sm muted" style="gap: 8px">5 × 3<span class="row" style="gap: 4px">${I('sun', 's3')}${B.sunFull}</span>Priemolis</p></div>
<div class="col" style="gap: 16px; padding: 0 16px">
<p class="sm muted">Laistyti ryte, vėdinti karštą dieną.</p>
<section class="col" style="gap: 8px"><h3 class="sm fw6">${PL.title}</h3><ul class="col" style="gap: 8px">${plantRow('Pomidorai', 'night', PL.statusPlanted)}${plantRow('Agurkai', 'cucur', PL.statusHarvesting)}</ul></section>
<a href="plan-BedDetail.dc.html" class="btn out" style="align-self: flex-start">${I('right', 's4')}${B.openBed}</a>
<div class="row" style="gap: 8px; flex-wrap: wrap"><a href="plan-AddPlant.dc.html" class="btn">${I('plus', 's4')}${PL.add}</a><a href="plan-BedForm.dc.html" class="btn out">${I('pencil', 's4')}${cm.edit}</a><button class="btn dz">${I('trash', 's4')}${cm.delete}</button></div>
</div></div>`.replace('var(--cucur)', 'var(--cucur)')));
// fix missing cucur fam
FAM.cucur = 'var(--cucur)';
files['plan-BedSheet.dc.html'] = files['plan-BedSheet.dc.html'].replace(/background: undefined/g, 'background: var(--cucur)');
page('plan-BedForm.dc.html', 'Nauja lysvė (dialogas)', 844, app(`${heading(B.title, B.add)}${planGrid()}`, 'Plan', dialog(B.add, `<form class="col" style="gap: 16px">
${field(B.name, B.namePlaceholder, { ph: true })}
${field(B.sunExposure, cm.none, { select: true })}
<div class="field"><label class="label">${B.color}</label><div class="input">${cm.none}${I('cd', 's4 muted')}</div></div>
${field(`${B.soilType} (${cm.optional})`)}
<div class="field"><label class="label">${B.notes} (${cm.optional})</label><div class="textarea"></div></div>
${footer(cm.save)}
</form>`, 96)));
const catalog = [['Pomidoras', 'Solanum lycopersicum', 'night', 75], ['Paprika', 'Capsicum annuum', 'night', 70], ['Bulvė', 'Solanum tuberosum', 'night', 90], ['Baklažanas', 'Solanum melongena', 'night', 80]];
const tabs = (a, b, on) => `<div class="seg" role="tablist"><button class="btn sm${on === 0 ? ' on' : ''}" style="flex: 1">${a}</button><button class="btn sm${on === 1 ? ' on' : ''}" style="flex: 1">${b}</button></div>`;
const plantDetails = `<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">${field(`${PL.variety} (${cm.optional})`)}${field(PL.plantedDate, '2026-12-16')}</div>`;
page('plan-AddPlant.dc.html', 'Pridėti augalą — iš katalogo', 844, app(`${heading(B.title, B.add)}${planGrid()}`, 'Plan', dialog(PL.add, `${tabs(PL.fromCatalog, PL.freeform, 0)}
<div class="input" style="justify-content: flex-start; gap: 8px">${I('search', 's4 muted')}<span>Sol</span></div>
<ul class="col" style="margin: 0 -4px">${catalog.map(([n, l, f, d], i) => `<li><button class="row" style="width: 100%; gap: 12px; min-height: 44px; padding: 8px 12px; border: 0; border-radius: 20px; font: inherit; color: inherit; text-align: left; background: ${i === 0 ? 'var(--accent)' : 'transparent'}"><span class="dot" style="background: ${FAM[f]}"></span><span class="col" style="flex: 1; min-width: 0"><span class="md fw5">${n}</span><span class="xs muted" style="font-style: italic">${l}</span></span><span class="xs muted">${d} d.</span></button></li>`).join('')}</ul>
<p class="sm muted" style="background: color-mix(in oklab, var(--muted) 60%, transparent); border-radius: 20px; padding: 12px">Mėgsta šilumą ir saulę. Laistyti prie šaknų, pririšti prie atramų.</p>
${plantDetails}
${footer(cm.add)}`, 40)));
page('plan-AddPlantFree.dc.html', 'Pridėti augalą — savas', 844, app(`${heading(B.title, B.add)}${planGrid()}`, 'Plan', dialog(PL.add, `${tabs(PL.fromCatalog, PL.freeform, 1)}
${field(PL.freeform, 'Topinambas')}
${plantDetails}
${footer(cm.add)}`, 200)));
// bed detail (tall)
const plantCard = (n, v, f, st, lat, planted, harvest, fam, sp, dtm, care) => `<li class="card col" style="gap: 8px; padding: 16px">
<div class="row" style="gap: 8px"><span class="dot" style="background: ${FAM[f]}"></span><span class="fw5" style="flex: 1">${n}<span class="muted" style="font-weight: 400"> · ${v}</span></span><span class="badge">${st}</span></div>
<p class="xs muted" style="font-style: italic">${lat}</p>
<dl class="xs muted" style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 16px"><div class="col"><dt style="text-transform: uppercase">${PL.plantedDate}</dt><dd class="fw5" style="color: var(--fg)">${planted}</dd></div><div class="col"><dt style="text-transform: uppercase">${PL.expectedHarvest}</dt><dd class="fw6 harv">${harvest}</dd></div></dl>
<p class="xs muted row" style="flex-wrap: wrap; gap: 4px 12px"><span>${fam}</span><span>${PL.spacing.replace('{cm}', sp)}</span><span>${PL.daysToMaturity.replace('{days}', dtm)}</span></p>
<p class="sm" style="background: color-mix(in oklab, var(--muted) 60%, transparent); border-radius: 20px; padding: 12px">${care}</p>
</li>`;
page('plan-BedDetail.dc.html', 'Lysvės puslapis', 1400, app(`<article class="col" style="gap: 24px; padding: 8px 0">
<header class="col" style="gap: 12px"><a href="plan-Plan.dc.html" class="btn ghost sm" style="align-self: flex-start">${I('left', 's4')}${cm.back}</a>
<h1 class="h1">Šiltnamis</h1>
<p class="row sm muted" style="gap: 12px; flex-wrap: wrap"><span>5 × 3</span><span class="row" style="gap: 4px">${I('sun', 's4')}${B.sunFull}</span><span>Priemolis</span></p>
<p class="sm">Laistyti ryte, vėdinti karštą dieną.</p></header>
<div class="sep"></div>
<section class="col" style="gap: 12px"><h2 class="h2">${PL.title}</h2><ul class="col" style="gap: 12px">
${plantCard('Pomidorai', 'Vilina', 'night', PL.statusPlanted, 'Solanum lycopersicum', '12 geg.', '25 rugp.', PL.familyNightshade, '50', '75', 'Mėgsta šilumą ir saulę. Laistyti prie šaknų, pririšti prie atramų.')}
${plantCard('Agurkai', 'Kmitas', 'cucur', PL.statusHarvesting, 'Cucumis sativus', '20 geg.', '15 liep.', PL.familyCucurbit, '40', '55', 'Laistyti drungnu vandeniu, nuolat skinti vaisius.')}
</ul></section>
<section class="col" style="gap: 12px"><h2 class="h2">${T.title}</h2><ul class="col" style="gap: 8px">${['Palaistyti pomidorus|16 gruod.', 'Pririšti agurkus|18 gruod.'].map((s) => s.split('|')).map(([n, d]) => `<li class="rowcard"><span class="chk"></span><span class="md trunc" style="flex: 1">${n}</span><span class="xs muted">${d}</span></li>`).join('')}</ul></section>
<section class="col" style="gap: 12px"><h2 class="h2">${m.progress.title}</h2><ul style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">${[[150, '14 gruod.', 'Pirmieji pomidorai parausta.'], [110, '2 gruod.', 'Agurkai jau siekia viršų.']].map(([h, d, n]) => `<li class="card" style="overflow: hidden">${pic(h, 'aspect-ratio: 1; border-radius: 0')}<div class="col" style="gap: 4px; padding: 12px"><span class="xs muted">${d}</span><p class="sm">${n}</p></div></li>`).join('')}</ul></section>
</article>`, 'Plan'));

// ===================== 6 · TASKS =====================
const R = T.recurrence;
const taskRow = ([n, b, ty, d, rec], done = false) => `<li class="rowcard"><span class="chk${done ? ' on' : ''}">${done ? I('check', 's3') : ''}</span><div class="col" style="flex: 1; min-width: 0"><p class="md fw5 trunc"${done ? ' style="color: var(--mfg); text-decoration: line-through"' : ''}>${n}</p><p class="xs muted row" style="flex-wrap: wrap; column-gap: 8px"><span>${d}</span><span>·</span><span>${ty}</span>${b ? `<span>·</span><span>${b}</span>` : ''}${rec ? `<span class="row fw5 prim" style="gap: 4px">${I('repeat', 's3')}${rec}</span>` : ''}</p></div><div class="row"><button class="btn icon" aria-label="${cm.edit}">${I('pencil', 's4')}</button><button class="btn icon" aria-label="${cm.delete}">${I('trash', 's4')}</button></div></li>`;
const taskHeader = (view) => `<div class="row" style="justify-content: space-between; gap: 8px; flex-wrap: wrap"><h1 class="h1">${T.title}</h1><div class="row" style="gap: 8px"><div class="seg" role="tablist"><a href="tasks-List.dc.html" class="btn sm${view === 0 ? ' on' : ''}">${I('list', 's4')}${T.listView}</a><a href="tasks-Calendar.dc.html" class="btn sm${view === 1 ? ' on' : ''}">${I('caldays', 's4')}${T.calendarView}</a></div><a href="tasks-Form.dc.html" class="btn">${I('plus', 's4')}${T.add}</a></div></div>`;
const bucket = (name, rows, red) => `<section class="col" style="gap: 8px"><h2 class="cap"${red ? ' style="color: var(--destr)"' : ''}>${name}</h2><ul class="col" style="gap: 8px">${rows.join('')}</ul></section>`;
page('tasks-List.dc.html', 'Darbai — sąrašas', 920, app(`${taskHeader(0)}<div class="col" style="gap: 24px">
${bucket(T.overdue, [taskRow(['Patręšti braškes', 'Braškės', T.typeFertilizing, '14 gruod.', null])], true)}
${bucket(T.today, [taskRow(TASKS[0]), taskRow(TASKS[1])])}
${bucket(T.thisWeek, [taskRow(['Pasėti ridikėlius', 'Salotos', T.typeSowing, '19 gruod.', null]), taskRow(['Apžiūrėti šiltnamį', null, T.typeOther, '20 gruod.', R.weeklyOnDays.replace('{days}', 'Pr, Kt')])])}
${bucket(T.later, [taskRow(['Genėti obelis', null, T.typePruning, '15 kov.', null])])}
</div>`, 'Tasks'));
const calDays = () => {
  const out = []; const first = 1; // Dec 2026 starts Tuesday → offset 1
  for (let i = 0; i < first; i++) out.push('<span></span>');
  const dots = [14, 16, 19, 20, 23, 27];
  for (let d = 1; d <= 31; d++) {
    const sel = d === 16;
    out.push(`<button class="col" style="align-items: center; justify-content: center; gap: 4px; min-height: 44px; padding: 6px 0; border: 0; border-radius: 20px; font: 14px Geist, sans-serif; ${sel ? 'background: var(--primary); color: var(--pfg); font-weight: 600' : 'background: transparent; color: var(--fg)'}"><span>${d}</span><span style="width: 6px; height: 6px; border-radius: 9px; background: ${dots.includes(d) ? 'var(--leafy)' : 'transparent'}"></span></button>`);
  }
  return out.join('');
};
page('tasks-Calendar.dc.html', 'Darbai — kalendorius', 820, app(`${taskHeader(1)}<div class="col" style="gap: 20px">
<div class="col" style="gap: 12px"><div class="row" style="justify-content: space-between"><button class="btn icon" aria-label="Ankstesnis mėnuo">${I('cl')}</button><span class="fw6">gruodis 2026 m.</span><button class="btn icon" aria-label="Kitas mėnuo">${I('cr')}</button></div>
<div style="display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px">${['P', 'A', 'T', 'K', 'P', 'Š', 'S'].map((d) => `<span class="xs fw5 muted" style="text-align: center; padding: 4px 0">${d}</span>`).join('')}${calDays()}</div></div>
<ul class="col" style="gap: 8px">${taskRow(TASKS[0])}${taskRow(TASKS[1], true)}</ul>
</div>`, 'Tasks'));
const taskFormBase = `${taskHeader(0)}${bucket(T.today, [taskRow(TASKS[0])])}`;
page('tasks-Form.dc.html', 'Naujas darbas (dialogas)', 844, app(taskFormBase, 'Tasks', dialog(T.add, `<form class="col" style="gap: 16px">
${field(T.titleField, '')}
${field(T.dueDate, '2026-12-16')}
<a href="tasks-FormMore.dc.html" class="row sm fw5 muted" style="gap: 4px">${I('cd', 's4')}${cm.more}</a>
${footer(cm.save)}
</form>`, 220)));
page('tasks-FormMore.dc.html', 'Naujas darbas — išplėstas', 1040, app(taskFormBase, 'Tasks', dialog(T.add, `<form class="col" style="gap: 16px">
${field(T.titleField, 'Palaistyti pomidorus')}
${field(T.dueDate, '2026-12-16')}
<a href="tasks-Form.dc.html" class="row sm fw5 muted" style="gap: 4px">${I('cd', 's4')}${cm.less}</a>
${field(T.type, T.typeWatering, { select: true })}
${field(T.linkToBed, 'Šiltnamis', { select: true })}
${field(T.linkToPlant, 'Pomidorai', { select: true })}
<fieldset class="col" style="gap: 12px; border: 0; margin: 0; padding: 0"><legend class="sm fw5" style="margin-bottom: 4px">${R.label}</legend>
<div class="input">${R.weekly}${I('cd', 's4 muted')}</div>
<div class="row" style="gap: 8px"><label class="sm fw5">${R.interval}</label><div class="input" style="width: 96px">1</div></div>
<div class="row" style="gap: 6px">${['P', 'A', 'T', 'K', 'P', 'Š', 'S'].map((d, i) => `<button style="width: 44px; height: 44px; border-radius: 14px; font: 500 14px Geist, sans-serif; ${[0, 3].includes(i) ? 'background: var(--primary); color: var(--pfg); border: 1px solid transparent' : 'background: transparent; color: var(--fg); border: 1px solid var(--border)'}">${d}</button>`).join('')}</div>
</fieldset>
<div class="field"><label class="label">${T.notes} (${cm.optional})</label><div class="textarea"></div></div>
${footer(cm.save)}
</form>`, 32)));

// ===================== 7 · PROGRESS =====================
const PR = m.progress;
const entry = (who, when, photos, note, badges) => `<li class="card col" style="gap: 12px; padding: 16px">
<header class="row" style="gap: 12px"><span class="avatar" style="width: 32px; height: 32px">${who[0]}</span><div class="col" style="flex: 1; min-width: 0"><p class="sm fw5 trunc">${PR.by.replace('{name}', who)}</p><p class="xs muted">${when}</p></div><button class="btn icon" aria-label="${cm.delete}">${I('trash', 's4')}</button></header>
${photos.length ? `<ul style="display: grid; grid-template-columns: repeat(${photos.length > 1 ? 2 : 1}, minmax(0, 1fr)); gap: 6px">${photos.map((h) => `<li><a href="progress-Lightbox.dc.html" style="display: block">${pic(h, `aspect-ratio: ${photos.length > 1 ? '1' : '4 / 3'}`)}</a></li>`).join('')}</ul>` : ''}
<p class="md">${note}</p>
<footer class="row" style="gap: 8px; flex-wrap: wrap">${badges}</footer>
</li>`;
page('progress-Timeline.dc.html', 'Progresas — laiko juosta', 1000, app(`${heading(PR.title, PR.add).replace('<button class="btn">', '<a href="progress-Form.dc.html" class="btn">').replace(`${PR.add}</button>`, `${PR.add}</a>`)}<ol class="col" style="gap: 16px">
${entry('Martynas', '2026-12-14 18:20', [150], 'Pirmieji pomidorai parausta, skynėme pirmą derlių.', `<span class="badge">Šiltnamis</span><span class="badge">Pomidorai</span><span class="badge h">${PR.metricHarvestKg}: 1.2</span>`)}
${entry('Rūta', '2026-12-02 09:05', [110, 125], 'Agurkai jau siekia šiltnamio viršų.', `<span class="badge">Šiltnamis</span><span class="badge">${PR.metricHeightCm}: 180</span>`)}
</ol>`, 'Progress'));
page('progress-Empty.dc.html', 'Progresas — tuščias', 844, app(`${heading(PR.title, PR.add)}<p class="muted" style="padding: 40px 0; text-align: center">${PR.empty}</p>`, 'Progress'));
page('progress-Form.dc.html', 'Naujas įrašas su nuotraukomis', 1000, app(`${heading(PR.title, PR.add)}`, 'Progress', dialog(PR.add, `<form class="col" style="gap: 16px">
<div class="col" style="gap: 12px"><div class="row" style="gap: 8px; flex-wrap: wrap"><button class="btn out">${I('camera')}${PR.takePhoto}</button><button class="btn out">${I('imgplus')}${PR.chooseFiles}</button></div>
<ul style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px">
<li style="position: relative">${pic(150, 'aspect-ratio: 1')}<span style="position: absolute; top: 4px; right: 4px; width: 28px; height: 28px; border-radius: 99px; background: rgba(0,0,0,.6); color: #fff; display: flex; align-items: center; justify-content: center">${I('x', 's4')}</span></li>
<li style="position: relative">${pic(110, 'aspect-ratio: 1')}<div style="position: absolute; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,.6); padding: 4px 6px; border-radius: 0 0 20px 20px"><div style="height: 4px; border-radius: 9px; background: rgba(255,255,255,.3)"><div style="height: 4px; width: 62%; border-radius: 9px; background: var(--primary)"></div></div><span style="display: block; margin-top: 2px; font-size: 10.4px; color: #fff">${PR.uploading.replace('{percent}', '62')}</span></div></li>
<li style="position: relative">${pic(60, 'aspect-ratio: 1')}<div style="position: absolute; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,.6); padding: 4px 6px; border-radius: 0 0 20px 20px"><span style="font-size: 10.4px; color: #fff">${PR.compressing}</span></div></li>
</ul><p class="xs muted">${cm.more}: 10</p></div>
<div class="field"><label class="label">${PR.note}</label><div class="textarea">${PR.notePlaceholder}</div></div>
<span class="row sm fw5 muted" style="gap: 4px">${I('cd', 's4')}${cm.less}</span>
${field(cm.today, '2026-12-16')}
${field(PR.linkToBed, 'Šiltnamis', { select: true })}
${field(PR.linkToPlant, 'Pomidorai', { select: true })}
<fieldset style="border: 0; margin: 0; padding: 0"><legend class="sm fw5" style="margin-bottom: 8px">${PR.metrics}</legend><div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">${field(PR.metricHarvestKg, '1.2')}${field(PR.metricHeightCm)}</div></fieldset>
${footer(cm.save)}
</form>`, 24)));
page('progress-Lightbox.dc.html', 'Nuotraukų peržiūra', 844, `<div style="position: absolute; inset: 0; background: rgba(0,0,0,.95); display: flex; align-items: center; justify-content: center">
${pic(150, 'width: 390px; height: 292px; border-radius: 0')}
<a href="progress-Timeline.dc.html" aria-label="${cm.close}" style="position: absolute; top: 16px; right: 16px; width: 44px; height: 44px; border-radius: 99px; background: rgba(255,255,255,.15); color: #fff; display: flex; align-items: center; justify-content: center">${I('x', 's6')}</a>
<button aria-label="${cm.back}" style="position: absolute; left: 8px; width: 44px; height: 44px; border: 0; border-radius: 99px; background: rgba(255,255,255,.15); color: #fff; display: flex; align-items: center; justify-content: center">${I('cl', 's6')}</button>
<button aria-label="${cm.more}" style="position: absolute; right: 8px; width: 44px; height: 44px; border: 0; border-radius: 99px; background: rgba(255,255,255,.15); color: #fff; display: flex; align-items: center; justify-content: center">${I('cr', 's6')}</button>
<span style="position: absolute; bottom: 24px; padding: 4px 12px; border-radius: 99px; background: rgba(255,255,255,.15); color: #fff; font-size: 14px">1 / 2</span>
</div>`);

// ===================== 8 · SETTINGS =====================
const member = (n, e, role, owner) => `<li class="rowcard"><span class="avatar" style="width: 40px; height: 40px">${n[0]}</span><div class="col" style="flex: 1; min-width: 0"><p class="sm fw5 trunc">${n}</p><p class="xs muted trunc">${e}</p></div>${owner ? `<span class="badge">${role}</span>` : `<span class="input sm" style="width: 128px; height: 36px">${role}${I('cd', 's4 muted')}</span><button class="btn icon" aria-label="${M.removeMember}">${I('trash', 's4')}</button>`}</li>`;
const settingsBody = `<section class="col" style="gap: 32px; padding: 8px 0">
<h1 class="h1">${G.settings}</h1>
${gardenForm(true)}
<div class="sep"></div>
<section class="col" style="gap: 12px"><h2 class="h2">${M.title}</h2><ul class="col" style="gap: 8px">${member('Martynas', 'vardenis@pastas.lt', M.roleOwner, true)}${member('Rūta', 'ruta@pastas.lt', M.roleEditor)}${member('Jonas', 'jonas@pastas.lt', M.roleViewer)}</ul></section>
<section class="col" style="gap: 12px"><h2 class="h2">${M.inviteLink}</h2><p class="sm muted">${M.linkHint.replace('{days}', '7')}</p>
<div class="row" style="gap: 8px; flex-wrap: wrap"><button class="btn out">${I('link', 's4')}${M.generateLink} · ${M.roleEditor}</button><button class="btn out">${I('link', 's4')}${M.generateLink} · ${M.roleViewer}</button></div>
<ul class="col" style="gap: 8px"><li class="rowcard" style="flex-wrap: wrap; gap: 8px"><span class="badge">${M.roleEditor}</span><span class="xs muted">${M.expiresAt.replace('{date}', '2026-12-23')} · ${M.usesLeft.replace('{count}', '9')}</span><div class="row" style="margin-left: auto; gap: 4px"><button class="btn icon" aria-label="${cm.copy}">${I('copy', 's4')}</button><button class="btn icon" aria-label="${M.revoke}">${I('trash', 's4')}</button></div></li></ul></section>
<div class="sep"></div>
<a href="settings-Delete.dc.html" class="btn dz" style="align-self: flex-start">${I('trash', 's4')}${cm.delete}</a>
</section>`;
page('settings-Settings.dc.html', 'Sodo nustatymai', 1500, app(settingsBody, null));
page('settings-Delete.dc.html', 'Ištrinti sodą (patvirtinimas)', 844, app(`<h1 class="h1" style="padding-top: 8px">${G.settings}</h1>`, null, dialog(cm.delete, `<p class="sm muted">${G.deleteConfirm}</p>
<div class="row" style="justify-content: flex-end; gap: 8px; margin: 0 -16px -16px; padding: 12px 16px; border-top: 1px solid var(--border); background: var(--muted); border-radius: 0 0 20px 20px"><a href="settings-Settings.dc.html" class="btn ghost">${cm.cancel}</a><button class="btn dz">${cm.confirm}</button></div>`, 300)));

const V2ROWS = require('./v2b.js')({ page, I, P, r, c, cm, top, bnav, field, files, pic, footer, planGridV1: () => planGrid() }).ROWS;
// ===================== CANVAS INDEX =====================
const ROWS = [
  ['auth', '1 · Prisijungimas ir paskyra', ['Main', 'auth-SignUp', 'auth-SignInError', 'auth-Forgot', 'auth-ForgotSent', 'auth-Reset', 'auth-ResetDone'],
    'Maršrutai: /sign-in, /sign-up, /forgot-password, /reset-password/[token]. Komponentas: AuthShell (centruota kortelė be top bar).\n\nPastebėjimai:\n• Nėra app pavadinimo / brand — tik daigo ikona.\n• Laukimo būsena mygtukuose rodo „…“ vietoj teksto.\n• Google mygtukas rodomas tik kai sukonfigūruotas.'],
  ['join', '2 · Kvietimas į sodą', ['join-SignedOut', 'join-SignedIn', 'join-Invalid'],
    'Maršrutas: /join/[token]. Neprisijungęs → per prisijungimą/registraciją grįžta atgal.\n\nPastebėjimai:\n• Negaliojančio kvietimo antraštė bendra („Nerasta“).\n• Nerodoma, kas pakvietė ir kokia rolė suteikiama.'],
  ['onb', '3 · Pirmas sodas ir viršutinė juosta', ['garden-Empty', 'garden-New', 'garden-Switcher', 'garden-Profile'],
    'Maršrutai: / (be sodo), /gardens/new. Top bar: sodo perjungiklis + profilio meniu (tema, kalba, atsijungti).\n\nPastebėjimai:\n• „Plano tinklelis / Stulpeliai / Eilutės“ — techniniai terminai pradedančiajam.\n• Naujo sodo formoje bottom nav aktyvus be pažymėto skirtuko.'],
  ['home', '4 · Pradžia (dashboard) ir greitas pridėjimas', ['home-Dashboard', 'home-Loading', 'home-QuickAdd', 'home-Desktop'],
    'Maršrutas: /. Plytelių tinklelis 2 stulp. (mobile) / 4 stulp. (desktop). FAB atidaro bottom sheet su 3 veiksmais.\n\nPastebėjimai:\n• Tuščios plytelės rodo tik „—“.\n• Visos plytelės vienodo svorio — nėra aiškios hierarchijos.\n• Desktop: šoninis meniu + tas pats top bar.'],
  ['plan', '5 · Planas, lysvės ir augalai', ['plan-Empty', 'plan-Plan', 'plan-BedSheet', 'plan-BedForm', 'plan-AddPlant', 'plan-AddPlantFree', 'plan-BedDetail'],
    'Maršrutai: /plan, /beds/[bedId]. CSS tinklelis + dnd-kit; lysvės spalva = augalų šeima.\n\nPastebėjimai:\n• Lysvės trynimas per naršyklės window.confirm.\n• Dydžio rankenėlė matoma tik hover — telefone jos nematyti.\n• Stebėtojui augalo statusas rodomas neišverstas („planted“).\n• Bottom sheet ir lysvės puslapis dubliuoja informaciją.'],
  ['tasks', '6 · Darbai', ['tasks-List', 'tasks-Calendar', 'tasks-Form', 'tasks-FormMore'],
    'Maršrutas: /tasks. Sąrašas grupuojamas: Pavėluoti / Šiandien / Šią savaitę / Vėliau. Kalendorius — mėnuo su taškais.\n\nPastebėjimai:\n• Antraštės eilutė (segmentai + mygtukas) telefone vos telpa / lūžta.\n• Kalendoriaus rodyklių aria-label klaidingi („Sąrašas“/„Kalendorius“).\n• Tipas, lysvė ir kartojimas paslėpti po „Daugiau“.'],
  ['prog', '7 · Progresas (žurnalas su nuotraukomis)', ['progress-Timeline', 'progress-Empty', 'progress-Form', 'progress-Lightbox'],
    'Maršrutas: /progress. Įrašai su nuotraukomis (glaudinamos naršyklėje → Vercel Blob), matavimais ir žymomis.\n\nPastebėjimai:\n• Datos laukas pavadintas „Šiandien“, ne „Data“.\n• Nuotraukų limitas rodomas kaip „Daugiau: 10“.\n• Lightbox rodyklės „Kitas“ aria-label = „Daugiau“.'],
  ['set', '8 · Nustatymai ir nariai', ['settings-Settings', 'settings-Delete'],
    'Maršrutas: /settings. Vienas ilgas puslapis: sodo forma, nariai, pakvietimo nuorodos, trynimas.\n\nPastebėjimai:\n• Redaguojant sodą rodomas pranešimas „Sodas sukurtas“.\n• Trynimo mygtukas be „pavojingos zonos“ konteksto.\n• Nėra paskyros nustatymų (vardas, slaptažodis).'],
];
const boards = {}; const order = []; const notes = {};
const sizeOf = (f) => { const mm = files[f].match(/"\$preview":\{"width":(\d+),"height":(\d+)\}/); return [+mm[1], +mm[2]]; };
let y = 0;
ROWS.forEach(([id, title, list, sticky], ri) => {
  let x = 0; let rowH = 0;
  const fy = y + 260;
  list.forEach((stem) => {
    const f = `${stem}.dc.html`; const [w, h] = sizeOf(f);
    const title2 = files[f].match(/<title>(.*?)<\/title>/)[1];
    boards[f] = { x, y: fy, w, h, title: title2, is_interactive: true };
    if (w > 390) boards[f].expand = 'fill';
    order.push(f); x += w + 80; rowH = Math.max(rowH, h);
  });
  notes[`t-${id}`] = { x: 0, y, text: title, kind: 'title1', maxW: Math.max(x - 80, 1200) };
  notes[`s-${id}`] = { x: -440, y: fy, text: sticky, w: 360, fill: ['green', 'teal', 'blue', 'orange', 'purple', 'pink', 'yellow', 'gray'][ri] === 'yellow' ? 'orange' : ['green', 'teal', 'blue', 'orange', 'purple', 'pink', 'red', 'gray'][ri] };
  y = fy + rowH + 200;
});
notes.intro = { x: -440, y: -320, text: 'Garden Journal — dabartiniai dizainai\n\nKiekvienas ekranas atkurtas iš esamo kodo (src/app, src/components) su tikrais tekstais iš messages/lt.json ir spalvomis iš globals.css. Eilutės = funkcionalumo flow. Kairėje — maršrutai ir pastebėjimai taisymui. Tweaks → „dark“ įjungia tamsią temą.', w: 420, fill: 'gray', size: 'm' };
const canvas = { v: 3, createdOnFiles: { v: 1, at: new Date().toISOString().replace(/\.\d+Z$/, 'Z') }, title: 'Garden Journal — dabartiniai dizainai pagal flow', launch: { view: 'canvas' }, pages: [], boards, order, notes, designSystems: [] };
fs.writeFileSync(path.join(OUT, 'canvas.json'), JSON.stringify(canvas, null, 1));
// V2 additions, merged later into the live index
const v2 = { boards: {}, order: [], notes: {} };
let y2 = 0;
V2ROWS.forEach(([id, title, list, sticky], ri) => {
  let x = 0; let rowH = 0; const fy = y2 + 260;
  list.forEach((stem) => {
    const f = `${stem}.dc.html`; const [w, h] = sizeOf(f);
    v2.boards[f] = { x, y: fy, w, h, title: files[f].match(/<title>(.*?)<\/title>/)[1], is_interactive: true, page: 'v2' };
    v2.order.push(f); x += w + 80; rowH = Math.max(rowH, h);
  });
  v2.notes[`t-${id}`] = { x: 0, y: y2, text: title, kind: 'title1', maxW: Math.max(x - 80, 1200), page: 'v2' };
  v2.notes[`s-${id}`] = { x: -440, y: fy, text: sticky, w: 360, fill: ['green', 'teal', 'blue'][ri], page: 'v2' };
  y2 = fy + rowH + 200;
});
v2.notes.intro2 = { x: -440, y: -340, text: 'V2 — sodo planas ant žemėlapio (perdaryta)\n\nPavyzdžiui naudota jūsų pateikta palydovinė nuotrauka. Google žemėlapis naudojamas tik kaip fonas: sklypo ribas ir visus objektus žymi pats naudotojas. Kontūrai maketuose apytiksliai.', w: 420, fill: 'gray', size: 'm', page: 'v2' };
fs.writeFileSync(path.join(ROOT, 'v2-index.json'), JSON.stringify(v2, null, 1));
for (const [f, s] of Object.entries(files)) fs.writeFileSync(path.join(OUT, f), s);
console.log(Object.keys(files).length, 'artboards', order.length, 'ordered');
for (const f of Object.keys(files)) if (!order.includes(f)) console.log('UNLISTED', f);
for (const [f, s] of Object.entries(files)) { if (/undefined/.test(s)) console.log('UNDEF in', f); console.log(f, s.length); }
