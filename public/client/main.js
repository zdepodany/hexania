import { Net } from './net.js';
import { Renderer, fmt } from './render.js';
import { iconHTML } from './map-icons.js';
import { GLRenderer } from './render-gl.js';
import { Minimap } from './minimap.js';
import {
  GLYPH, T, TERRAIN, BUILDINGS, BUILDING_BY_ID, SITES, SITE_BY_ID, R, PLAYER_COLORS, SPEEDS, PERSONALITIES, buildCost, sellValue, goldRate, troopRate, defTarget, hexCost, buildError, buildingAnchor, CITY_WALLED_ID, isCapitalId, CAPITAL_WALLED_ID, fortCovered, fortMult, frontPriority, frontSegments, nearestSegment, regionSegments, attackAnchor, attackHome, computeRegions, boatCapacity, landingMult, inAxis, axisPriority, axisCostMult, landReachable, boatRoute,
} from '/shared/rules.js';
import { buildNeighbors, hexesWithin, hexDist } from '/shared/hex.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num1 = (n) => (Math.round(n * 10) / 10).toLocaleString('cs-CZ');
const pctOf = (a, b) => (b ? (a / b) * 100 : 0);
const rIcon = (k) => `<svg class="ri ri-${k}" aria-hidden="true"><use href="#r-${k}"/></svg>`; // SVG ikona zdroje z index.html
const chip = (k, v) => `<span class="chip chip-${k}">${rIcon(k)}${v}</span>`; // hodnota vojáků/zlata v barevné pilulce
// Bonusy vojáků a zlata v popisech budov a míst (texty jsou v shared/rules.js) převede na pilulky
const resChips = (s) => s
  .replace(/([+−-]?[\d,]+(?: %)?) k maximu vojáků/g, (_, v) => chip('troops', `${v} max`))
  .replace(/([+−-]?[\d,]+) voj(?:áka?|áků|áci)\/s/g, (_, v) => chip('troops', `${v}/s`))
  .replace(/([+−-]?[\d,]+) zlat[ao]\/s/g, (_, v) => chip('gold', `${v}/s`));
const bIcon = (k) => `<svg class="bi" aria-hidden="true"><use href="#b-${k}"/></svg>`; // SVG ikona budovy z index.html
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* soukromé okno */ } },
};

let token = store.get('hx_token', '');
if (token.length < 8) {
  token = Array.from({ length: 24 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
  store.set('hx_token', token);
}
const profile = {
  name: store.get('hx_name', ''),
  color: store.get('hx_color', PLAYER_COLORS[Math.floor(Math.random() * 8)]),
};

// ------------------------------------------------------------------ stav hry na klientu

const G = {
  w: 0, h: 0, terrain: null, nb: null, owner: null, building: null, site: null, siteList: [], coastal: null, cut: null, landTotal: 0,
  pockets: [], // odříznuté kapsy ze serveru: { o, h: hexy, to: obkličovatel | -1, end: čas kapitulace }
  players: [], pid: -1, attacks: [], boats: [], phase: '', paused: false, canPause: false, time: 0, startIn: -1, settings: {},
  buildingList: [], hover: -1, hoverAttack: -1, mode: 'select', pct: 0.4, selected: -1, result: null,
  split: { army: 70, eco: 20, def: 10 },
  laterReqs: new Set(), // nabídky odložené tlačítkem „Později“, klíč `ally:id` / `pact:id`
  myBorder: new Set(),
  ownerVer: 0, // roste s každou změnou vlastníků (klíč pro cache v reachable)
  buildVer: 0, // roste s každou změnou budov (klíč pro cache trasy lodi)
  ping: new Map(), // pid → odezva v ms (server ji měří každé 2 s)
  hoverRoute: null, // trasa lodi, kterou by vyslal klik (náhled na mapě), nastaví ji updateTooltip
  // oblasti (souvislé kusy území hráče, každá s vlastní posádkou): id hexu → oblast, velikost a vojáci oblastí ze serveru (`rg`)
  region: null, regSize: new Map(), regTroops: new Map(),
  preview: null, previewOn: false, // odhad dobytého území pro hex pod myší
  port: -1, // vybraný vlastní přístav, ze kterého pluje příští loď (-1 = nejbližší)
  hoverSend: -1, // kolik vojáků by poslal klik na hex pod myší (-1 = nic, HUD pak ukáže hlavní oblast)
  hoverAct: null, // co udělá klik v režimu útoku: 'attack' | 'boat' | 'bad' (ikona u kurzoru)
  axis: -1, // začátek právě tažené osy útoku (hex), -1 = netáhne se
  hexesAround(i, r) { return hexesWithin(i, r, this.nb); },
  spawnOk(i) {
    if (i < 0 || this.terrain[i] === T.WATER || this.site[i]) return false;
    const o = this.owner[i];
    if (o >= 0 && o !== this.pid) return false;
    return !this.players.some((p) => p.id !== this.pid && p.sp >= 0 && hexDist(i, p.sp, this.w) < R.SPAWN_MIN_DIST);
  },
};
let room = null;
let screen = 'menu';

// ------------------------------------------------------------------ nastavení grafiky (uložené v prohlížeči)

const GFX_PRESETS = {
  high: { scale: 'native', fps: 60, front: 'glow', fx: 'full' },
  medium: { scale: '1', fps: 60, front: 'glow', fx: 'full' },
  low: { scale: '0.75', fps: 30, front: 'lines', fx: 'reduced' },
};
const GFX_NAMES = { high: 'Vysoká', medium: 'Střední', low: 'Nízká' };
const gfx = (() => {
  let saved = {};
  try { saved = JSON.parse(store.get('hx_gfx', '{}')) || {}; } catch { /* poškozený záznam → výchozí */ }
  const g = { preset: 'high', ...GFX_PRESETS.high, frontPrev: 'glow', renderer: 'gl', auto: true, tips: 'compact', ...saved };
  if (!saved.front && store.get('hx_front', 'on') === 'off') g.front = 'off'; // dřívější přepínač klávesou B
  return g;
})();

// Plocha mapy ve WebGL2; bez něj (nebo s ?gl=0 v adrese, nebo s 2D v nastavení) původní 2D vykreslování.
function makeRenderer(canvas) {
  if (gfx.renderer !== '2d' && new URLSearchParams(location.search).get('gl') !== '0') {
    try { return new GLRenderer(canvas); } catch (e) { console.warn('WebGL nejde použít, kreslím ve 2D:', e); }
  }
  return new Renderer(canvas);
}
const renderer = makeRenderer($('#map'));
// pokus: pevnosti, města a hradby ve skutečném 3D přes three.js (jen nad WebGL vykreslováním);
// ?three=1 / ?three=0 v adrese volbu přepne a uloží, jinak platí uložená (adresa se při vstupu do místnosti mění)
const threeParam = new URLSearchParams(location.search).get('three');
if (threeParam === '1' || threeParam === '0') store.set('hx_three', threeParam);
const threeOn = store.get('hx_three', '0') === '1';
$('#logo-3d').hidden = !threeOn;
$('#three-toggle span').textContent = threeOn ? 'Zpět na klasickou verzi' : 'Vyzkoušet 3D verzi';
$('#three-toggle').onclick = () => { location.href = `/?three=${threeOn ? 0 : 1}`; };
if (renderer instanceof GLRenderer && threeOn) {
  import('./render-3d.js').then((m) => { renderer.s3d = new m.Scene3D(renderer); })
    .catch((e) => console.warn('3D vrstvu nejde použít:', e));
}
const minimap = new Minimap($('#minimap'), renderer);
const net = new Net(onMessage, onStatus);

function me() { return G.players[G.pid]; }
function relation(q) {
  const m = me();
  if (!m || !q) return {};
  return {
    ally: m.al?.includes(q.id),
    theyAsked: m.rq?.includes(q.id),
    iAsked: q.rq?.includes(m.id),
    truce: m.tc?.[q.id] || 0,
    pact: m.pa?.[q.id] !== undefined,
    pactEnd: m.pa?.[q.id] || 0, // 0 = platí, jinak za kolik sekund skončí (vypovězen)
    pactTheyAsked: m.pq?.includes(q.id),
    pactIAsked: q.pq?.includes(m.id),
    allyWait: m.oc?.[`ally:${q.id}`] || 0, // po odmítnutí: za kolik s smím nabídnout znovu
    pactWait: m.oc?.[`pact:${q.id}`] || 0,
  };
}

/** Nabídky aliance i paktu čekající na mě, nejstarší první. */
function myRequests(m) {
  return [...m.rq.map((id) => ({ k: 'ally', id })), ...(m.pq || []).map((id) => ({ k: 'pact', id }))];
}
const reqKey = (r) => `${r.k}:${r.id}`;

// ------------------------------------------------------------------ obrazovky

function showScreen(name) {
  screen = name;
  for (const id of ['menu', 'lobby', 'game']) $('#' + id).classList.toggle('hidden', id !== name);
  if (name !== 'game') $('#tooltip').classList.add('hidden');
}

function toast(text, kind = 'info') {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = emo(esc(text));
  box.appendChild(el);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => el.remove(), 3500);
}

function addLog(html, kind = 'info') {
  const log = $('#log');
  const li = document.createElement('li');
  li.className = kind;
  li.innerHTML = html;
  log.appendChild(li);
  while (log.children.length > 30) log.firstChild.remove();
  setTimeout(() => li.classList.add('fade'), 15000);
}

function addLobbyChat(m) {
  const log = $('#lobby-log');
  const li = document.createElement('li');
  li.innerHTML = `<span class="who" style="color:${m.color}">${esc(m.name)}:</span> ${esc(m.text)}`;
  log.appendChild(li);
  while (log.children.length > 30) log.firstChild.remove();
}
$('#lobby-chat-input').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const text = e.target.value.trim();
  if (text) net.send({ t: 'chat', text });
  e.target.value = '';
});

function setHTML(el, html) {
  if (el._html !== html) { el._html = html; el.innerHTML = html; }
}

// ------------------------------------------------------------------ menu

function renderSwatches(el, selected, taken = new Set(), onPick) {
  el.innerHTML = PLAYER_COLORS.slice(0, 12)
    .map((c) => `<button type="button" class="swatch${c === selected ? ' selected' : ''}${taken.has(c) ? ' taken' : ''}" data-color="${c}" style="background:${c}" title="${c}"></button>`)
    .join('');
  el.onclick = (e) => {
    const c = e.target.dataset?.color;
    if (c && !taken.has(c)) onPick(c);
  };
}


function hello(extra) {
  const name = $('#name').value.trim();
  if (!name) { $('#name').focus(); return toast('Nejdřív zadej jméno.', 'error'); }
  profile.name = name;
  store.set('hx_name', name);
  net.connect({ t: 'hello', token, name, color: profile.color, ...extra });
}

$('#name').value = profile.name;
$('#create').onclick = () => hello({ create: true });
$('#mode-solo').onclick = () => hello({ create: true, solo: true });
function showMpView(on) {
  $('#modes').classList.toggle('hidden', on);
  $('#mp').classList.toggle('hidden', !on);
}
$('#mode-mp').onclick = () => showMpView(true);
$('#mp-back').onclick = () => showMpView(false);
$('#join').onclick = () => {
  const code = $('#code').value.trim().toUpperCase();
  if (code.length !== 4) return toast('Kód místnosti má 4 písmena.', 'error');
  hello({ room: code });
};
$('#code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#join').click(); });
$('#name').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if ($('#code').value) $('#join').click();
  else if (!$('#mp').classList.contains('hidden')) $('#create').click();
});

const urlParams = new URLSearchParams(location.search);
const urlCode = urlParams.get('r');
if (urlCode) {
  $('#code').value = urlCode.toUpperCase();
  if (profile.name) hello({ room: urlCode.toUpperCase() });
  else { $('#name').focus(); toast('Zadej jméno a stiskni Enter – připojíš se ke hře.'); }
}

// ------------------------------------------------------------------ lobby

function isHost() { return room && room.host === room.you; }

function renderLobby() {
  $('#room-code').textContent = room.solo ? 'Trénink' : room.code;
  $('#room-code-label').textContent = room.solo ? 'Singleplayer' : 'Kód místnosti';
  $('#copy-link').classList.toggle('hidden', !!room.solo);
  const meM = room.members.find((m) => m.id === room.you);
  $('#members').innerHTML = room.members
    .map((m) => `<li class="${m.connected ? '' : 'off'}${m.id === room.you ? ' me' : ''}"><span class="avatar" style="background:${m.color}">${esc([...m.name][0] || '?').toUpperCase()}</span>
      <span class="mname">${esc(m.name)}${m.id === room.you ? ' <span class="muted">(ty)</span>' : ''}</span>
      <span class="mtags">${m.id === room.host ? '<span class="tag host" title="Hostitel"><svg class="ri" aria-hidden="true"><use href="#h-crown"/></svg> host</span>' : ''}${m.connected ? '' : '<span class="tag off">odpojen</span>'}</span></li>`)
    .join('');
  $('#lobby-log-wrap').classList.toggle('hidden', !!room.solo);
  const nBots = Number(room.settings.bots) || 0;
  $('#member-count').textContent = `${room.members.length} ${room.members.length === 1 ? 'člověk' : room.members.length < 5 ? 'lidé' : 'lidí'}${nBots ? ` + ${nBots} ${nBots === 1 ? 'bot' : nBots < 5 ? 'boti' : 'botů'}` : ''}`;
  const taken = new Set(room.members.filter((m) => m.id !== room.you).map((m) => m.color));
  renderSwatches($('#lobby-colors'), meM?.color, taken, (c) => {
    profile.color = c;
    store.set('hx_color', c);
    net.send({ t: 'profile', color: c });
  });
  const form = $('#settings');
  for (const el of form.elements) {
    if (el.name) el.value = String(room.settings[el.name]);
    el.disabled = !isHost();
  }
  syncChips();
  for (const name of Object.keys(SLIDERS)) if (!$(`[data-slider=${name}]`).dataset.drag) setSlider(name, room.settings[name]);
  $('#host-note').textContent = isHost() ? '' : '(nastavuje hostitel)';
  // Stav cheatů vidí všichni, přepínat smí jen hostitel
  $('#cheats').checked = !!room.cheats;
  $('#cheats').disabled = !isHost();
  $('#nukes').checked = room.settings.nukes === 'on';
  $('#nukes').disabled = !isHost();
  const start = $('#start');
  start.disabled = !isHost();
  start.textContent = isHost() ? 'Spustit hru' : 'Čeká se na hostitele…';
}

// Emoji ve zprávách (i ze serveru) se vykreslí jako vlastní SVG ikony z index.html
const EMO = {
  '👑': 'h-crown', '⛓': 'h-cut', '🔒': 'h-lock', '🏳': 'h-flag', '🚩': 'h-flag', '🏁': 'h-flag', '☠': 'd-hard',
  '⚔': 'b-attack', '⚠': 'e-warn', '⛵': 'h-boat', '🤝': 'h-diplo', '💔': 'e-unally', '🗡': 'h-dagger', '📜': 'g-rules',
  '💰': 'r-gold', '🪖': 'r-troops', '🧪': 'i-flask', '💥': 'e-clash', '⏸': 'i-pause', '👁': 'e-eye', '🏆': 'e-trophy',
  '🎯': 'h-target', [GLYPH.nuke]: 'i-nuke', [GLYPH.anti]: 'i-anti', '🤖': 'g-bot', '👥': 'e-players', '🏗': 'p-builder', '🕊': 'h-diplo',
};
const ic = (id) => `<svg class="ri ei ei-${id}" aria-hidden="true"><use href="#${id}"/></svg>`;
// Budovy a místa mají barevné obrázky z map-icons.js; delší klíče musí být v regexu dřív
const PIC = [...Object.values(BUILDINGS), ...Object.values(SITES)].map((x) => x.icon);
const EMO_RE = new RegExp(`(${[...PIC, ...Object.keys(EMO)].sort((a, b) => b.length - a.length).join('|')})\uFE0F?`, 'gu');
/** Nahradí známá emoji v (už escapovaném) HTML ikonami */
const emo = (html) => html.replace(EMO_RE, (m, e) => (EMO[e] ? ic(EMO[e]) : iconHTML(e)));

// Vlastní ikony povah botů (symboly v index.html); neznámá povaha = robot
const PERS_ICONS = { aggressor: 'b-attack', builder: 'p-builder', diplomat: 'h-diplo' };
const persIcon = (k) => `<svg class="ri ri-pers" aria-hidden="true"><use href="#${PERS_ICONS[k] || 'g-bot'}"/></svg>`;

// Nastavení s pevnými stupni jako posuvníky s ikonou u každého stupně
const SLIDERS = {
  mapSize: [
    { v: 'small', icon: '⬢', size: 0.6, name: 'Malá', hint: '~1 000 hexů' },
    { v: 'medium', icon: '⬢', size: 0.8, name: 'Střední', hint: '~1 900 hexů' },
    { v: 'large', icon: '⬢', size: 1, name: 'Velká', hint: '~3 300 hexů' },
    { v: 'huge', icon: '⬢', size: 1.2, name: 'Obrovská', hint: '~5 600 hexů' },
    { v: 'extreme', icon: '⬢', size: 1.4, name: 'Extrémní', hint: '~11 200 hexů' },
  ],
  botLevel: [
    { v: 'easy', svg: 'd-easy', name: 'Lehká', color: 'var(--good)' },
    { v: 'normal', svg: 'd-normal', name: 'Normální', color: 'var(--accent)' },
    { v: 'hard', svg: 'd-hard', name: 'Těžká', color: 'var(--danger)' },
    { v: 'extreme', svg: 'd-extreme', name: 'Extrémní', color: '#c36bff' },
  ],
  speed: [
    { v: 'slow', svg: 't-slow', name: 'Pomalé' },
    { v: 'normal', svg: 't-normal', name: 'Normální' },
    { v: 'fast', svg: 't-fast', name: 'Rychlejší' },
  ],
};

for (const [name, steps] of Object.entries(SLIDERS)) {
  const box = $(`[data-slider=${name}]`);
  box.insertAdjacentHTML('beforeend', `<b class="ss-value"></b>
    <input type="range" min="0" max="${steps.length - 1}" step="1" aria-label="${box.textContent.trim()}">
    <div class="ss-steps">${steps.map((s, k) => `<button type="button" data-k="${k}" title="${s.hint ? `${s.name} (${s.hint})` : s.name}"
      style="${s.size ? `font-size:${s.size}em` : ''}">${s.svg ? `<svg class="ss-icon" aria-hidden="true"><use href="#${s.svg}"/></svg>` : s.icon}</button>`).join('')}</div>`);
  const range = box.querySelector('input');
  const send = (k) => {
    setSlider(name, steps[k].v);
    if (room?.settings[name] !== steps[k].v) net.send({ t: 'settings', settings: { [name]: steps[k].v } });
  };
  range.addEventListener('input', () => setSlider(name, steps[range.value].v));
  range.addEventListener('change', (e) => { e.stopPropagation(); send(Number(range.value)); });
  // Během tažení nesmí příchozí stav místnosti vrátit jezdec zpět
  range.addEventListener('pointerdown', () => { box.dataset.drag = '1'; });
  range.addEventListener('pointerup', () => { delete box.dataset.drag; });
  range.addEventListener('lostpointercapture', () => { delete box.dataset.drag; });
  box.querySelector('.ss-steps').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && isHost()) send(Number(b.dataset.k));
  });
}

/** Nastaví posuvník na hodnotu `v`: pozici, popisek, zvýrazněnou ikonu a barvu stupně. */
function setSlider(name, v) {
  const steps = SLIDERS[name];
  const k = Math.max(0, steps.findIndex((s) => s.v === v));
  const s = steps[k];
  const box = $(`[data-slider=${name}]`);
  box.querySelector('input').value = k;
  const val = box.querySelector('.ss-value');
  val.textContent = s.name;
  val.title = s.hint || '';
  box.style.setProperty('--c', s.color || 'var(--accent-2)');
  box.style.setProperty('--fill', `${(k / (steps.length - 1)) * 100}%`);
  box.querySelectorAll('.ss-steps button').forEach((b, j) => {
    b.classList.toggle('on', j === k);
    b.disabled = !isHost();
  });
}

// Selecty v nastavení nahradí řada tlačítek; select zůstává skrytý jako zdroj hodnoty
for (const sel of $('#settings').querySelectorAll('select')) {
  const chips = document.createElement('div');
  chips.className = 'chips';
  chips.innerHTML = [...sel.options]
    .map((o) => `<button type="button" data-v="${esc(o.value)}" title="${esc(o.textContent)}">${esc(o.dataset.short || o.textContent)}</button>`)
    .join('');
  chips.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !isHost() || sel.value === b.dataset.v) return;
    sel.value = b.dataset.v;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    syncChips();
  });
  sel.classList.add('hidden');
  sel.after(chips);
}

function syncChips() {
  for (const sel of $('#settings').querySelectorAll('select')) {
    sel.nextElementSibling.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('on', b.dataset.v === sel.value);
      b.disabled = !isHost();
    });
  }
}

$('#settings').addEventListener('change', (e) => {
  const el = e.target;
  if (!el.name) return;
  const numeric = ['bots', 'winPct', 'timeLimit'].includes(el.name);
  net.send({ t: 'settings', settings: { [el.name]: numeric ? Number(el.value) : el.value } });
});
$('#cheats').addEventListener('change', (e) => net.send({ t: 'cheats', on: e.target.checked }));
$('#nukes').addEventListener('change', (e) => net.send({ t: 'settings', settings: { nukes: e.target.checked ? 'on' : 'off' } }));
$('#start').onclick = () => net.send({ t: 'start' });
function leaveRoom() {
  net.send({ t: 'leave' });
  net.disconnect();
  room = null;
  history.replaceState(null, '', '/');
  for (const id of ['#game-menu', '#over', '#help']) $(id).classList.add('hidden');
  showScreen('menu');
}
$('#leave').onclick = leaveRoom;
$('#copy-link').onclick = async () => {
  const link = `${location.origin}/?r=${room.code}`;
  try {
    await navigator.clipboard.writeText(link);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = link;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast('Odkaz zkopírován – pošli ho kamarádům.');
};

// ------------------------------------------------------------------ zprávy ze serveru

function onStatus(s) {
  if (s === 'offline' && screen !== 'menu') toast('Spojení ztraceno, připojuji znovu…', 'error');
}

function onMessage(m) {
  switch (m.t) {
    case 'error':
      toast(m.text, 'error');
      if (m.fatal) {
        net.disconnect();
        history.replaceState(null, '', '/');
        showScreen('menu');
      }
      break;
    case 'room':
      room = m;
      net.rejoinAs(m.code);
      if (new URLSearchParams(location.search).get('r') !== m.code) history.replaceState(null, '', `/?r=${m.code}`);
      if (!m.inGame) {
        $('#over').classList.add('hidden');
        if (screen !== 'lobby') showScreen('lobby');
      }
      renderLobby();
      break;
    case 'init': onInit(m); break;
    case 'tick':
      if (G.owner) {
        const t0 = performance.now();
        applyTick(m, false);
        perf.tick += performance.now() - t0;
        perf.ticks++;
      }
      break;
    case 'event':
      if (m.fps) toggleFps();
      if (m.kind === 'error') toast(m.text, 'error');
      else {
        addLog(emo(esc(m.text)), m.kind);
      }
      break;
    case 'ping':
      G.ping = new Map();
      for (let k = 0; k < m.list.length; k += 2) G.ping.set(m.list[k], m.list[k + 1]);
      if (sbVisible()) renderScoreboard();
      break;
    case 'clash': onClash(m); break;
    case 'boom': if (G.owner) renderer.boom(m.i, m.r); break;
    case 'chatlog':
      $('#lobby-log').innerHTML = '';
      for (const c of m.list) addLobbyChat(c);
      break;
    case 'chat':
      if (!room?.inGame) addLobbyChat(m);
      addLog(`<span class="who" style="color:${m.color}">${esc(m.name)}:</span> ${esc(m.text)}`, 'chat');
      break;
    case 'over':
      G.result = m;
      showOver();
      break;
  }
}

// Střet útoku s protiútokem: efekt na mapě pro všechny, zpráva jen pro zúčastněné.
function onClash(m) {
  if (!G.owner) return;
  renderer.clash(m);
  if (G.pid !== m.p && G.pid !== m.q) return;
  const foe = G.players[G.pid === m.p ? m.q : m.p].name;
  const slow = m.sl > 0 ? ` a je na chvíli zpomalen o ${Math.round(m.sl * 100)} %` : '';
  let text, kind;
  if (m.s < 0) {
    text = `💥 Střet s armádou hráče ${foe}: oba útoky se navzájem zničily (−${m.n} vojáků).`;
    kind = 'info';
  } else if (m.s === G.pid) {
    text = `💥 Střet s armádou hráče ${foe}: ztratil jsi ${m.n} vojáků. Tvůj útok pokračuje${slow}.`;
    kind = 'danger';
  } else {
    text = `💥 Střet s armádou hráče ${foe}: zničil jsi mu ${m.n} vojáků. Jeho útok pokračuje${slow}.`;
    kind = 'good';
  }
  addLog(emo(esc(text)), kind);
}

function onInit(m) {
  G.w = m.w; G.h = m.h;
  G.terrain = Uint8Array.from(m.terrain);
  G.rivers = m.rivers || [];
  G.nb = buildNeighbors(m.w, m.h);
  G.owner = Int16Array.from(m.owner);
  G.building = Uint8Array.from(m.building);
  G.site = new Uint8Array(m.w * m.h);
  G.siteList = [];
  const sl = m.sites || [];
  for (let k = 0; k < sl.length; k += 2) { G.site[sl[k]] = sl[k + 1]; G.siteList.push({ i: sl[k], s: sl[k + 1] }); }
  G.cut = new Uint8Array(m.w * m.h);
  G.pockets = [];
  G.coastal = new Uint8Array(m.w * m.h);
  for (let i = 0; i < G.coastal.length; i++) {
    if (G.terrain[i] === T.WATER) continue;
    for (let d = 0; d < 6; d++) {
      const n = G.nb[i * 6 + d];
      if (n >= 0 && G.terrain[n] === T.WATER) { G.coastal[i] = 1; break; }
    }
  }
  G.landTotal = m.landTotal;
  G.pid = m.you;
  G.settings = m.settings;
  G.canPause = m.canPause;
  G.players = m.players.map((p) => ({ ...p, alive: true, tr: 0, mx: 0, g: 0, l: 0, d: 0, pr: 0, c: { city: 0, fort: 0, port: 0, factory: 0, silo: 0 }, ms: 0, st: { mine: 0, shrine: 0, pass: 0 }, mn: 0, fa: 0, ba: 0, ci: 0, po: 0, al: [], rq: [], tc: {}, pa: {}, pq: [], bt: 0, tu: 0, sp: -1, cap: -1, cl: 0 }));
  G.result = m.result;
  G.selected = -1;
  G.selHex = -1;
  G.sellArm = -1;
  G.nukes = [];
  G.ping = new Map();
  G.phase = '';
  G.hover = -1;
  setMode('select');
  rebuildBuildingList();
  renderer.setMap(G);
  minimap.setMap(G);
  G.laterReqs.clear();
  $('#log').innerHTML = '';
  $('#over').classList.add('hidden');
  $('#game-menu').classList.add('hidden');
  showScreen('game');
  applyTick(m.state, true);
  // Pozastavenou hru (např. po odpojení) nabídneme rovnou k pokračování
  if (G.paused && me()) openMenu();
  if (me()) { G.split = { ...me().s }; syncSplitUI(); }
  if (G.phase === 'play' && me()?.alive) focusMe();
  if (m.result) showOver();
  if (G.phase === 'spawn') addLog('Vyber si startovní pozici kliknutím na mapu. Hledej řeky a pláně, hory tě ochrání.', 'big');
}

function applyTick(m, initial) {
  const ch = m.ch;
  const watch = !initial && m.phase === 'play' && G.pid >= 0;
  for (let k = 0; k < ch.length; k += 2) {
    const i = ch[k], o = ch[k + 1];
    // ztracený hex → varování o útoku (na minimapě a u okraje obrazovky)
    if (watch && G.owner[i] === G.pid && o >= 0 && o !== G.pid) {
      const [x, y] = renderer.center(i);
      renderer.alert(x, y, o, 'land');
    }
    G.owner[i] = o;
    if (!initial) renderer.markOwner(i);
    if (!initial && m.phase !== 'spawn') renderer.flash(i);
  }
  if (initial) renderer.ownersDirty = true;
  if (ch.length || initial) G.ownerVer++;
  if (m.bch.length) {
    for (let k = 0; k < m.bch.length; k += 2) G.building[m.bch[k]] = m.bch[k + 1];
    rebuildBuildingList();
  }
  if (m.tch?.length) {
    for (let k = 0; k < m.tch.length; k += 2) G.terrain[m.tch[k]] = m.tch[k + 1];
    renderer.refreshTerrain();
  }
  G.nukes = m.nk || [];
  if (G.port >= 0 && (G.owner[G.port] !== G.pid || G.building[G.port] !== BUILDINGS.port.id)) G.port = -1;
  if (m.pk) {
    G.pockets = m.pk;
    G.cut.fill(0);
    for (const pk of m.pk) for (const i of pk.h) G.cut[i] = 1;
    renderer.pocketsDirty = true;
  }
  const prevReqs = new Set(me() ? myRequests(me()).map(reqKey) : []);
  for (const p of m.pl) Object.assign(G.players[p.id], p);
  refreshRegions(ch.length > 0 || initial);
  const reqs = me() ? myRequests(me()) : [];
  if (!initial && me()?.alive) {
    for (const r of reqs) if (!prevReqs.has(reqKey(r))) notifyRequest(r);
  }
  const live = new Set(reqs.map(reqKey));
  for (const k of G.laterReqs) if (!live.has(k)) G.laterReqs.delete(k);
  G.attacks = m.at;
  G.boats = m.bo;
  renderer.frontDirty = true; // vojáci se mění každý tick → přebarvit hranici
  renderer.updateBoats(m.bo);
  // lodě mířící na mé území hlásíme už během plavby, v místě přistání
  if (watch) {
    for (const b of m.bo) {
      if (b.t !== G.pid) continue;
      const [x, y] = renderer.center(b.tg);
      const key = 'b' + b.id;
      renderer.alert(x, y, b.o, 'boat', key, !renderer.alerts.some((a) => a.key === key));
    }
  }
  const prevPhase = G.phase;
  G.phase = m.phase;
  G.paused = !!m.paused;
  G.time = m.time;
  G.startIn = m.startIn;
  if (ch.length || initial) computeBorder();
  if (prevPhase === 'spawn' && m.phase === 'play' && me()?.alive) {
    // Po odstartování přiblížíme vlastní území (štítky se přepočítají v nejbližším snímku)
    requestAnimationFrame(() => requestAnimationFrame(focusMe));
  }
  updateHud();
  if (G.hover >= 0) updateTooltip();
}

/** Oblasti se přepočítají z vlastnictví stejně jako na serveru (computeRegions); posádky přicházejí každý tick v `rg`. */
function refreshRegions(owners) {
  if (owners || !G.region) {
    G.region = computeRegions(G.owner, G.nb);
    G.regSize = new Map();
    for (const id of G.region) if (id >= 0) G.regSize.set(id, (G.regSize.get(id) || 0) + 1);
  }
  G.regTroops = new Map();
  for (const p of G.players) {
    const rg = p.rg || [];
    for (let k = 0; k < rg.length; k += 2) G.regTroops.set(rg[k], rg[k + 1]);
  }
}

/** Dá se na vlastní hex i převézt vojáky lodí? Potřebuje přístav v jiné oblasti (vybraný, nebo kterýkoli). */
function canMove(i) {
  if (G.owner[i] !== G.pid) return false;
  if (G.port >= 0) return G.region[G.port] !== G.region[i];
  return boatPort(i) >= 0;
}

/** Posádka oblasti, do které patří hex i. */
function regionTroops(i) { return i >= 0 ? G.regTroops.get(G.region[i]) || 0 : 0; }

/** Vojáků na hex v oblasti hexu i (podle toho se počítá cena jeho dobytí). */
function regionDensity(i) { return regionTroops(i) / Math.max(1, G.regSize.get(G.region[i]) || 1); }

/** Hlavní oblast hráče: ta s hlavním městem, jinak největší. */
function mainRegion(p) {
  if (p.cap >= 0 && G.owner[p.cap] === p.id) return G.region[p.cap];
  let best = -1, bs = 0;
  const rg = p.rg || [];
  for (let k = 0; k < rg.length; k += 2) { const n = G.regSize.get(rg[k]) || 0; if (n > bs) { bs = n; best = rg[k]; } }
  return best;
}

// boatRoute je BFS po moři, tooltip se ale překresluje každý tick → výsledek si pamatujeme
const routeCache = { key: '', r: null };
/** Trasa lodi na pobřežní hex `i` přesně jako na serveru (z vybraného přístavu, jinak nejkratší plavba); null = nedopluje. */
function boatPath(i) {
  const key = `${i}|${G.port}|${G.ownerVer}|${G.buildVer}`;
  if (routeCache.key !== key) {
    routeCache.key = key;
    routeCache.r = G.coastal[i] && me()?.c.port > 0 ? boatRoute(G.pid, i, G.port, G.owner, G.terrain, G.building, G.nb, G.region) : null;
  }
  return routeCache.r;
}

/** Přístav, ze kterého by vyplula loď na hex `i`; -1 = žádný. */
function boatPort(i) { return boatPath(i)?.home ?? -1; }

/** Kolik vojáků odpluje z přístavu `port` při poslání podílu G.pct: podíl posádky jeho oblasti, nejvýš kapacita lodi. */
function boatSend(port) {
  if (port < 0) return { send: 0, cap: 0, full: false };
  const id = G.region[port];
  let ports = 0;
  for (const { i: b, b: bid } of G.buildingList) if (bid === BUILDINGS.port.id && G.region[b] === id && !G.cut[b]) ports++;
  const want = Math.floor(regionTroops(port) * G.pct), cap = boatCapacity(ports);
  return { send: Math.min(want, cap), cap, full: want > cap };
}

function rebuildBuildingList() {
  G.buildVer++;
  G.buildingList = [];
  for (let i = 0; i < G.building.length; i++) if (G.building[i]) G.buildingList.push({ i, b: G.building[i] });
}

function computeBorder() {
  const s = new Set();
  const { owner, nb, terrain, pid } = G;
  for (let i = 0; i < owner.length; i++) {
    if (owner[i] !== pid) continue;
    for (let d = 0; d < 6; d++) {
      const n = nb[i * 6 + d];
      if (n >= 0 && owner[n] !== pid && terrain[n] !== T.WATER) s.add(owner[n]);
    }
  }
  G.myBorder = s;
}

function focusMe() {
  const l = renderer.labels.find((x) => x.o === G.pid);
  if (l) renderer.focus(l.x, l.y, Math.max(renderer.cam.z, 1.5));
  else renderer.fit();
}

// ------------------------------------------------------------------ HUD

function rates(p) {
  const s = G.split;
  const tot = s.army + s.eco + s.def || 1;
  const spd = G.phase === 'play' ? SPEEDS[G.settings.speed] || 1 : 0;
  const full = G.phase === 'play' && p.tr >= p.mx;
  return {
    army: full ? 0 : troopRate(p.pr * s.army / tot, p.fa, p.ba, p.tr) * spd,
    gold: goldRate(p.pr * s.eco / tot, p.mn, p.fa, p.ci, p.po) * spd,
    def: Math.round(defTarget(s.def / tot) * 100), // cílový bonus obrany v %
    full,
  };
}

function banner(text, dark = false) {
  const b = $('#banner');
  b.classList.toggle('hidden', !text);
  b.classList.toggle('dark', dark);
  if (text) setHTML(b, emo(esc(text)));
}

function updateHud() {
  const p = me();
  const alive = p && p.alive;
  if (G.paused) banner('⏸️ Hra je pozastavena', true);
  else if (G.phase === 'spawn' && G.startIn >= 0) banner(`⚔️ Hra začíná za ${G.startIn} s`);
  else if (G.phase === 'spawn') banner(!p ? 'Hráči vybírají start' : p.sp < 0 ? '🚩 Klikni na mapu a vyber si start'
    : p.rd ? 'Čekáme, až budou připraveni ostatní…' : '🚩 Start vybrán – můžeš ho ještě změnit, nebo potvrď připravenost');
  else if (G.phase === 'over') banner('Hra skončila', true);
  else if (!p) banner('👁️ Sleduješ hru jako divák', true);
  else if (!alive) banner('☠️ Byl jsi vyřazen – sleduješ zbytek hry', true);
  else banner('');

  // Při výběru startu zůstává jen mapa, minimapa a chat
  const spawning = G.phase === 'spawn';
  for (const id of ['#economy', '#actionbar']) $(id).classList.toggle('hidden', !alive || spawning);
  $('#topbar').classList.toggle('hidden', !p || spawning);
  $('#topbar').classList.toggle('time-only', !!p && !alive);
  for (const id of ['#attacks-h', '#attacks']) $(id).classList.toggle('hidden', !alive);
  $('#side').classList.toggle('hidden', spawning);
  renderReady(p, spawning);

  if (p) {
    const r = rates(p);
    $('#v-troops').textContent = fmt(p.tr);
    $('#v-max').textContent = fmt(p.mx);
    $('#bar-troops').style.width = Math.min(100, pctOf(p.tr, p.mx)) + '%';
    $('#st-troops').classList.toggle('full', r.full);
    $('#st-troops').classList.toggle('near', !r.full && p.tr >= p.mx * 0.9);
    $('#v-gold').textContent = fmt(p.g);
    $('#v-gold-inc').textContent = `+${num1(r.gold)}/s`;
    $('#v-def').textContent = `+${p.d} %`;
    $('#v-def-to').textContent = p.d !== r.def ? `→ +${r.def} %` : '';
    $('#bar-def').style.width = pctOf(p.d, R.DEF_MAX_BONUS * 100) + '%';
    const land = pctOf(p.l, G.landTotal);
    $('#v-land').textContent = `${num1(land)} %`;
    $('#bar-land').style.width = Math.min(100, pctOf(land, G.settings.winPct)) + '%';
    $('#v-land-goal').textContent = ` / ${G.settings.winPct} %`;
    // Bez časového limitu ukazujeme uplynulý čas
    const limit = G.settings.timeLimit * 60;
    $('#v-time').textContent = clock(limit ? Math.max(0, limit - G.time) : G.time);
    $('#st-time').title = limit ? 'Zbývající čas do konce hry' : 'Uplynulý čas (hra nemá časový limit)';

    if (alive) {
      $('#v-prod').textContent = `· ${num1(p.pr * (SPEEDS[G.settings.speed] || 1))}/s`;
      setHTML($('.split[data-key=army] [data-sub]'), r.full ? 'armáda je plná' : `${chip('troops', `+${num1(r.army)}/s`)} nových vojáků`);
      setHTML($('.split[data-key=eco] [data-sub]'), `${chip('gold', `+${num1(r.gold)}/s`)} na stavby`);
      setHTML($('.split[data-key=def] [data-sub]'), `útoky na tebe ${chip('def', `+${p.d} %`)}`
        + (p.d < r.def ? `, roste na +${r.def} %` : p.d > r.def ? `, klesá na +${r.def} %` : r.def >= R.DEF_MAX_BONUS * 100 ? ' (maximum)' : ''));
      const wc = $('#warn-capital');
      wc.classList.toggle('hidden', !p.cl);
      if (p.cl) setHTML(wc, `${ic('h-crown')} Hlavní město je v cizích rukou – produkce je poloviční, dokud ho nedobudeš zpět.`);
      let cutN = 0, siege = null;
      for (const pk of G.pockets) {
        if (pk.o !== G.pid) continue;
        cutN += pk.h.length;
        if (pk.to >= 0 && (!siege || pk.end < siege.end)) siege = pk;
      }
      const wcut = $('#warn-cut');
      wcut.classList.toggle('hidden', !cutN);
      if (cutN) {
        setHTML(wcut, `${ic('h-cut')} ${cutN} polí je odříznutých.`
          + (siege ? ` Obklíčenou kapsu (${siege.h.length} hexů) převezme ${esc(G.players[siege.to].name)} za ${Math.max(0, Math.ceil(siege.end - G.time))} s!` : ''));
      }

      for (const type of Object.keys(BUILDINGS)) {
        if (BUILDINGS[type].upgrade || BUILDINGS[type].fixed) continue;
        const cost = buildCost(type, p.c[type]);
        setHTML($(`[data-cost=${type}]`), chip('gold', cost));
        const btn = $(`.mode[data-mode=${type}]`);
        btn.classList.toggle('cant', p.g < cost);
        btn.classList.toggle('can', p.g >= cost);
        const cnt = $(`[data-count=${type}]`);
        cnt.textContent = p.c[type] ? `×${p.c[type]}` : '';
      }
      $('#v-pct').textContent = `${Math.round(G.pct * 100)} %`;
      // z oblasti pod kurzorem, jinak z hlavní oblasti
      const send = G.hoverSend >= 0 ? G.hoverSend : Math.floor((G.regTroops.get(mainRegion(p)) || 0) * G.pct);
      setHTML($('#v-send'), `= ${chip('troops', fmt(send))}`);
    }
  }
  if (btipMode) showModeTip(btipMode, $(`.mode[data-mode=${btipMode}]`));
  renderSide();
  renderAllyPopup();
  if (menuOpen()) renderMenu();
}

// Tooltip nad tlačítky akcí: popis, cena a počet postavených budov.
const MODE_KEYS = { attack: 'E', city: '+', fort: 'ě', port: 'š', factory: 'č' };
function modeTipHtml(mode) {
  const key = `<span class="tt-key">${MODE_KEYS[mode]}</span>`;
  if (mode === 'attack') {
    return `<div class="tt-title">${ic('b-attack')} Útok ${key}</div>
      <div class="tt-row">Klik na sousední území = útok směrem ke kliknutí. Pak se režim útoku sám vypne (se <b>Shiftem</b> zůstane zapnutý).</div>
      <div class="tt-row">Klik na <b>svůj přístav</b> = odtud poplují lodě přes moře.</div>
      <div class="tt-row">Tažení = posun mapy, kolečko = zoom.</div>
      <div class="tt-cost tt-row">Síla útoku: <b>Shift + 1–0</b> (5–0 i bez Shiftu)</div>`;
  }
  const b = BUILDINGS[mode], p = me();
  const n = p ? p.c[mode] : 0, cost = buildCost(mode, n);
  const step = Math.round(b.baseCost * b.grow);
  const gold = p ? p.g : 0;
  return `<div class="tt-title">${iconHTML(b.icon)} ${b.name} ${key}</div>
    <div class="tt-row">${resChips(b.desc)}</div>
    <div class="tt-cost tt-row">Cena: ${chip('gold', cost)} · každá další +${step}</div>
    <div class="tt-row">Postaveno: <b>${n}</b></div>
    <div class="tt-action ${gold >= cost ? 'ok' : 'bad'}">${gold >= cost ? 'Klik = vybrat a stavět na svém území' : `Chybí ti ${chip('gold', Math.ceil(cost - gold))}`}</div>`;
}
let btipMode = null;
function showModeTip(mode, btn) {
  btipMode = mode;
  const tt = $('#btip');
  tt.innerHTML = modeTipHtml(mode);
  tt.classList.remove('hidden');
  const r = tt.getBoundingClientRect(), br = btn.getBoundingClientRect();
  tt.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, br.left + br.width / 2 - r.width / 2)) + 'px';
  tt.style.top = Math.max(8, br.top - r.height - 10) + 'px';
}
function hideModeTip() { btipMode = null; $('#btip').classList.add('hidden'); }
for (const b of $$('.mode')) {
  b.addEventListener('mouseenter', () => showModeTip(b.dataset.mode, b));
  b.addEventListener('mouseleave', hideModeTip);
}

// Rychlé menu diplomacie nad lištou akcí – otevře ho klik na hráče (mapa i žebříček)
function renderQuickDiplo(q, m) {
  const el = $('#qdiplo');
  if (!q || q.id === G.pid || G.phase !== 'play') return setHTML(el, '');
  const rel = relation(q);
  let btns = '';
  if (m?.alive && q.alive) {
    if (rel.ally) {
      btns = `<button class="btn sm res-troops" data-act="donate" data-k="troops" data-p="${q.id}">${rIcon('troops')} Poslat 25 % vojáků</button>
        <button class="btn sm res-gold" data-act="donate" data-k="gold" data-p="${q.id}">${rIcon('gold')} Poslat 25 % zlata</button>
        <button class="btn sm danger" data-act="unally" data-p="${q.id}">${ic('e-unally')} Zrušit alianci</button>`;
    } else if (rel.theyAsked) {
      btns = `<button class="btn sm primary" data-act="ally" data-p="${q.id}">${ic('h-diplo')} Přijmout alianci</button>
        <button class="btn sm" data-act="decline" data-p="${q.id}">Odmítnout</button>`;
    } else if (rel.iAsked) {
      btns = '<span class="muted small">Nabídka aliance čeká na odpověď…</span>';
    } else if (rel.allyWait) {
      btns = `<button class="btn sm" disabled title="Hráč tvou nabídku odmítl">${ic('h-diplo')} Nabídnout alianci (za ${rel.allyWait} s)</button>`;
    } else {
      btns = `<button class="btn sm primary" data-act="ally" data-p="${q.id}">${ic('h-diplo')} Nabídnout alianci</button>`;
    }
    if (!rel.ally) {
      if (rel.pactTheyAsked) {
        btns += `<button class="btn sm primary" data-act="pact" data-p="${q.id}">${ic('g-rules')} Přijmout pakt</button>
          <button class="btn sm" data-act="pactDecline" data-p="${q.id}">Odmítnout pakt</button>`;
      } else if (rel.pact && rel.pactEnd) {
        btns += `<span class="muted small">${ic('g-rules')} Vypovězený pakt skončí za ${rel.pactEnd} s.</span>`;
      } else if (rel.pact) {
        btns += `<button class="btn sm danger" data-act="unpact" data-p="${q.id}" title="Pakt platí ještě ${R.PACT_NOTICE_S} s po vypovězení">${ic('g-rules')} Vypovědět pakt</button>`;
      } else if (rel.pactIAsked) {
        btns += '<span class="muted small">Nabídka paktu čeká na odpověď…</span>';
      } else if (rel.pactWait) {
        btns += `<button class="btn sm" disabled title="Hráč tvou nabídku odmítl">${ic('g-rules')} Nabídnout pakt (za ${rel.pactWait} s)</button>`;
      } else {
        btns += `<button class="btn sm" data-act="pact" data-p="${q.id}" title="Nesmíte na sebe útočit. Vypovězení platí až po ${R.PACT_NOTICE_S} s.">${ic('g-rules')} Nabídnout pakt o neútočení</button>`;
      }
    }
  }
  const st = rel.ally ? '<span class="badge ally">spojenec</span>'
    : rel.pact ? '<span class="badge pact">pakt</span>'
    : rel.truce ? `<span class="badge truce">příměří ${rel.truce} s</span>` : '';
  setHTML(el, `<div class="qd-tab"><span class="dot" style="background:${q.color}"></span>
      <b>${q.bot ? `${ic('g-bot')} ` : ''}${esc(q.name)}</b>${q.alive ? st : ' <span class="muted small">(vyřazen)</span>'}
      <button class="qd-x" data-act="sel" data-p="${q.id}" title="Zavřít (Esc)">✕</button></div>
    <div class="qd-body"><div class="qd-btns">${btns}</div>
      <button class="btn qd-focus" data-act="focus" data-p="${q.id}" title="Ukázat na mapě">${ic('h-target')}</button></div>`);
}

// Akce nad vlastním hexem: každou stavbu jde prodat; s atomovkami navíc základna → silo, silo → atomovka, kráter → vyčistit
const nukesOn = () => G.settings.nukes === 'on';
/** Hex stavby, na kterou hex i patří: sám hex, nebo kotva (hlavního) města, jehož vedlejší hex to je (jinak i). */
function buildingHex(i) {
  if (i < 0 || G.building[i]) return i;
  const a = buildingAnchor(i, G.nb, G.building, G.terrain, G.site);
  return a >= 0 ? a : i;
}
function selectableHex(i) {
  if (i < 0 || G.owner[i] !== G.pid) return false;
  return G.building[i] > 0 || (nukesOn() && G.terrain[i] === T.CRATER);
}
/** Vykreslí panel akcí vybraného hexu do #qdiplo; vrací false, když žádný hex vybraný není. */
function renderHexAct() {
  const i = G.selHex, p = me();
  if (i >= 0 && !(p?.alive && G.phase === 'play' && selectableHex(i))) G.selHex = -1;
  if (G.selHex < 0) return false;
  const gold = (cost) => `<span class="${p.g >= cost ? '' : 'short'}">${chip('gold', cost)}</span>`;
  const btn = (act, label, cost, hint = '', extra = '') => `<button class="btn sm${p.g >= cost ? '' : ' cant'}" data-act="${act}" data-i="${i}" ${extra} title="${hint}">${label} ${gold(cost)}</button>`;
  let title, body = '';
  const type = BUILDING_BY_ID[G.building[i]];
  if (G.terrain[i] === T.CRATER) {
    title = `${ic('i-nuke')} Kráter`;
    body = `${btn('clean', 'Vyčistit hex', R.CLEAN_COST, 'Z kráteru bude zase pláň')}${btn('cleanAll', 'Vyčistit souvislé', R.CLEAN_COST, 'Vyčistí všechny sousedící krátery na tvém území, dokud stačí zlato. Cena je za každý hex.')}`;
  } else if (type === 'silo') {
    title = `${iconHTML(BUILDINGS.silo.icon)} ${BUILDINGS.silo.name}`;
    const cut = G.cut[i] === 1;
    const incoming = G.nukes.filter((n) => n.o !== G.pid && hexDist(i, n.i, G.w) <= R.NUKE_RANGE);
    body = cut ? '<span class="muted small">Silo je odříznuté od hlavního města – nemůže střílet.</span>'
      : p.ms === 1 ? `<button class="btn sm danger" data-act="aim" data-i="${i}">${ic('i-nuke')} Odpálit – vybrat cíl</button>
          <span class="muted small">dosah ${R.NUKE_RANGE} hexů · poloměr výbuchu ${R.NUKE_RADIUS} · let ${R.NUKE_FLIGHT_S} s · zničíš-li naváděcí silo, raketa se zřítí</span>`
      : p.ms === 2 ? (incoming.length
          ? incoming.map((n) => `<button class="btn sm danger" data-act="intercept" data-id="${n.id}">${ic('i-anti')} Sestřelit raketu hráče ${esc(G.players[n.o].name)} (${n.e} s, ${Math.round(R.ANTI_CHANCE * 100)} %)</button>`).join('')
          : `<span class="muted small">${ic('i-anti')} Protiraketa čeká. Žádná cizí raketa v dosahu ${R.NUKE_RANGE} hexů.</span>`)
      : `${btn('arm', `${ic('i-nuke')} Koupit atomovku`, R.NUKE_COST, 'V zásobě je jen jedna věc: atomovka, nebo protiraketa')}${btn('arm', `${ic('i-anti')} Koupit protiraketu`, R.ANTI_COST, `Sestřelí cizí atomovku mířící do dosahu ${R.NUKE_RANGE} hexů, šance ${Math.round(R.ANTI_CHANCE * 100)} %`, 'data-k="anti"')}`;
  } else {
    title = `${iconHTML(BUILDINGS[type].icon)} ${BUILDINGS[type].name}`;
    if (G.building[i] === CAPITAL_WALLED_ID) body = '<span class="muted small">Hlavní město obklopují hradby: všechny jeho hexy se brání jako kryté základnou.</span>';
    else if (type === 'capital') body = btn('walls', 'Koupit hradby', R.CAPITAL_WALL_COST, 'Obehnají všechny hexy hlavního města hradbami (obrana jako od vojenské základny).');
    else if (G.building[i] === CITY_WALLED_ID) body = '<span class="muted small">Město obklopují hradby: jeho 3 hexy se brání jako kryté základnou.</span>';
    else if (type === 'city') body = btn('walls', 'Koupit hradby', R.CITY_WALL_COST, 'Obehnají všechna 3 hexy města hradbami (obrana jako od vojenské základny). Dotýkají-li se hradeb základny, napojí se na ně a rozšíří je.');
    if (type === 'fort' && nukesOn()) body = btn('silo', `${iconHTML(BUILDINGS.silo.icon)} Vylepšit na raketové silo`, R.NUKE_UPGRADE_COST, 'Základna přestane vyrábět vojáky a bránit okolí, ale umožní atomovku');
  }
  if (type && !BUILDINGS[type].fixed) {
    // prodej: první klik tlačítko „nabije“, prodá se až druhým
    const value = sellValue(type, p.c, G.building[i] === CITY_WALLED_ID);
    const armed = G.sellArm === i;
    body += `<button class="btn sm${armed ? ' danger' : ''}" data-act="sell" data-i="${i}" title="Vrátí ${Math.round(R.SELL_SHARE * 100)} % ceny, za kterou bys ji teď postavil znovu">${armed ? 'Opravdu prodat za' : 'Prodat za'} ${chip('gold', value)}</button>`;
  }
  setHTML($('#qdiplo'), `<div class="qd-tab"><b>${title}</b>
      <button class="qd-x" data-act="hexclose" title="Zavřít (Esc)">✕</button></div>
    <div class="qd-body"><div class="qd-btns">${body}</div></div>`);
  return true;
}

/** Tooltip v režimu zaměřování atomovky: dosah od nejbližšího zásobovaného sila. */
function nukeTip(i) {
  let h = '';
  const silos = G.buildingList.filter((b) => b.b === BUILDINGS.silo.id && G.owner[b.i] === G.pid && G.cut[b.i] !== 1);
  const d = Math.min(Infinity, ...silos.map((b) => hexDist(b.i, i, G.w)));
  if (G.terrain[i] === T.WATER) h = '<div class="tt-action bad">Cílem musí být pevnina.</div>';
  else if (!silos.length) h = '<div class="tt-action bad">Žádné tvé silo není zásobované.</div>';
  else if (d > R.NUKE_RANGE) h = `<div class="tt-action bad">Mimo dosah (${d} z ${R.NUKE_RANGE} hexů od sila).</div>`;
  else h = `<div class="tt-action ok">Klik = odpálit atomovku. Zničí území a budovy v okruhu ${R.NUKE_RADIUS} hexů a dopadne za ${R.NUKE_FLIGHT_S} s.</div>`;
  if (!h.includes('ok')) G.hoverAct = 'bad';
  return h;
}

function playerName(o) {
  return o < 0 ? 'Neutrální země' : esc(G.players[o].name);
}

// Aliance v seznamu hráčů: každý spojenecký pár spojí oblouk v levém okraji.
// Oblouky se rozdělí do drah tak, aby se nepřekrývaly; navazující páry (A–B, B–C)
// sdílí dráhu a vytvoří jednu souvislou závorku.
const LANE_W = 7;
function renderAllyLinks(sorted) {
  const ul = $('#leaderboard'), svg = $('#lb-links');
  const row = new Map(sorted.map((q, k) => [q.id, k]));
  const edges = [];
  for (const q of sorted) {
    if (!q.alive) continue;
    for (const id of q.al || []) {
      if (id <= q.id || !G.players[id]?.alive) continue;
      const a = row.get(q.id), b = row.get(id);
      edges.push({ lo: Math.min(a, b), hi: Math.max(a, b) });
    }
  }
  edges.sort((x, y) => (x.hi - x.lo) - (y.hi - y.lo) || x.lo - y.lo);
  const lanes = [];
  for (const e of edges) {
    let l = 0;
    while (lanes[l]?.some((f) => e.lo < f.hi && f.lo < e.hi)) l++;
    (lanes[l] ||= []).push(e);
    e.lane = l;
  }
  const gutter = lanes.length ? 6 + lanes.length * LANE_W : 0;
  ul.style.paddingLeft = gutter + 'px';
  const lis = ul.children;
  const y = (k) => Math.round(lis[k].offsetTop + lis[k].offsetHeight / 2);
  const xEnd = gutter + 4;
  let h = '';
  for (const e of edges) {
    const qa = sorted[e.lo], qb = sorted[e.hi];
    const x = gutter - 4 - e.lane * LANE_W, y1 = y(e.lo), y2 = y(e.hi), r = Math.min(5, (y2 - y1) / 2);
    const gid = `lg${qa.id}-${qb.id}`;
    const mine = qa.id === G.pid || qb.id === G.pid;
    h += `<g class="${mine ? 'mine' : ''}"><title>${esc(qa.name)} ⇄ ${esc(qb.name)}</title>
      <linearGradient id="${gid}" gradientUnits="userSpaceOnUse" x1="0" y1="${y1}" x2="0" y2="${y2}">
        <stop offset="0" stop-color="${qa.color}"/><stop offset="1" stop-color="${qb.color}"/></linearGradient>
      <path stroke="url(#${gid})" d="M${xEnd} ${y1}H${x + r}Q${x} ${y1} ${x} ${y1 + r}V${y2 - r}Q${x} ${y2} ${x + r} ${y2}H${xEnd}"/>
      <circle cx="${xEnd}" cy="${y1}" r="3" fill="${qa.color}"/><circle cx="${xEnd}" cy="${y2}" r="3" fill="${qb.color}"/></g>`;
  }
  setHTML(svg, h);
}

// Seznam hráčů: viditelný, dokud se drží Tab, nebo připnutý tlačítkem Hráči
const sb = { held: false, pinned: false };
const sbVisible = () => (sb.held || sb.pinned) && screen === 'game';
function showScoreboard() {
  const on = sbVisible();
  $('#scoreboard').classList.toggle('hidden', !on);
  $('#btn-players').classList.toggle('on', sb.pinned);
  if (on) renderScoreboard(); // oblouky aliancí potřebují rozměry viditelných řádků
}

/** Odezva hráče jako v Minecraftu: 5 čárek signálu (víc = lepší) a ms; boti a odpojení hráči bez čísla. */
function pingCell(q) {
  if (q.bot) return '<span class="ping muted" title="Bot běží přímo na serveru">bot</span>';
  if (q.aw) return '<span class="ping off" title="Hráč je odpojený">odpojen</span>';
  const ms = G.ping.get(q.id);
  if (ms == null) return '<span class="ping muted" title="Odezva se ještě měří">…</span>';
  const lv = ms < 50 ? 5 : ms < 100 ? 4 : ms < 180 ? 3 : ms < 300 ? 2 : 1;
  return `<span class="ping q${lv}" title="Odezva ${ms} ms (doba cesty zprávy na server a zpět)">${ms} ms<span class="bars">${'<i></i>'.repeat(5)}</span></span>`;
}

function renderScoreboard() {
  const sorted = G.players.slice().sort((a, b) => (b.alive - a.alive) || (b.l - a.l));
  let rank = 0;
  const maxLand = Math.max(1, ...G.players.map((q) => q.l));
  const alive = G.players.filter((q) => q.alive).length;
  setHTML($('#sb-info'), `${alive} ve hře z ${G.players.length}`);
  setHTML($('#leaderboard'), sorted.map((q) => {
    const rel = relation(q);
    const badges = [
      q.id === G.pid ? '<span class="badge truce">ty</span>' : '',
      q.nu ? `<span class="badge traitor" title="Odpálil atomovku – ještě ${q.nu} s s ním boti neuzavřou alianci ani pakt">${ic('i-nuke')} atomový útočník</span>` : '',
      q.tu ? `<span class="badge traitor" title="Zrádce – nedávno zrušil alianci a hned zaútočil (zrad celkem: ${q.bt})">${ic('h-dagger')} zrádce</span>` : '',
      rel.ally ? '<span class="badge ally">spojenec</span>' : '',
      rel.pact ? `<span class="badge pact">${rel.pactEnd ? `pakt končí ${rel.pactEnd}s` : 'pakt'}</span>` : '',
      rel.truce ? `<span class="badge truce">příměří ${rel.truce}s</span>` : '',
      rel.theyAsked || rel.pactTheyAsked ? '<span class="badge req">nabídka!</span>' : '',
      rel.iAsked || rel.pactIAsked ? '<span class="badge truce">čeká</span>' : '',
    ].join('');
    const cls = [q.id === G.pid ? 'me' : '', q.alive ? '' : 'dead', G.selected === q.id ? 'sel' : ''].join(' ');
    return `<li class="${cls}" data-act="sel" data-p="${q.id}">
      <span class="rank">${q.alive ? ++rank : ic('d-hard')}</span>
      <span class="dot" style="background:${q.color}"></span>
      <span class="who"><span class="nm"${PERSONALITIES[q.pe] ? ` title="${PERSONALITIES[q.pe].name}"` : ''}>${q.bot ? `${persIcon(q.pe)} ` : ''}${esc(q.name)}</span>${badges ? `<span class="bd">${badges}</span>` : ''}</span>
      <span class="num land">${chip('land', `${num1(pctOf(q.l, G.landTotal))} %`)}${q.alive ? `<span class="lbar"><i style="width:${Math.max(2, Math.round(q.l / maxLand * 100))}%;background:${q.color}"></i></span>` : ''}</span>
      <span class="num">${chip('troops', fmt(q.tr))}</span>
      <span class="num">${q.alive ? chip('def', `+${q.d} %`) : ''}</span>
      <span class="num">${pingCell(q)}</span></li>`;
  }).join(''));
  renderAllyLinks(sorted);
}

function renderSide() {
  const m = me();
  if (sbVisible()) renderScoreboard(); // skrytý seznam se nepřekresluje

  // nabídky aliance
  setHTML($('#requests'), (m?.alive ? myRequests(m) : []).map(({ k, id }) => {
    const q = G.players[id];
    const pact = k === 'pact';
    return `<div class="request">${ic(pact ? 'g-rules' : 'h-diplo')} <b style="color:${q.color}">${esc(q.name)}</b> ti nabízí ${pact ? 'pakt o neútočení' : 'alianci'}.
      <div class="row"><button class="btn sm primary" data-act="${pact ? 'pact' : 'ally'}" data-p="${id}">Přijmout</button>
      <button class="btn sm" data-act="${pact ? 'pactDecline' : 'decline'}" data-p="${id}">Odmítnout</button></div></div>`;
  }).join(''));

  // detail vybraného hráče
  const q = G.players[G.selected];
  if (!q || q.id === G.pid) setHTML($('#diplo'), '');
  else {
    const dens = q.tr / Math.max(1, q.l);
    const sites = Object.entries(SITES).filter(([k]) => q.st[k]).map(([k, x]) => `<span title="${x.name}">${iconHTML(x.icon)} <b>${q.st[k]}</b></span>`).join(' · ');
    const tile = (label, val, title = '', cls = '') => `<div class="dt ${cls}"${title ? ` title="${title}"` : ''}><span>${label}</span><b>${val}</b></div>`;
    const rep = q.tu || q.bt
      ? `<div class="diplo-rep ${q.tu ? 'bad' : ''}">${q.tu ? `${ic('h-dagger')} Zrádce ještě ${q.tu} s` : ''}${q.tu && q.bt ? ' · ' : ''}${q.bt ? `Pověst: zrad ${q.bt}` : ''}</div>` : '';
    setHTML($('#diplo'), `<div class="diplo-head"><span class="dot" style="background:${q.color}"></span>
        <div class="dh-txt"><div class="dh-name">${q.bot ? `${ic('g-bot')} ` : ''}${esc(q.name)}${q.alive ? '' : ' <span class="muted small">(vyřazen)</span>'}</div>
        ${PERSONALITIES[q.pe] ? `<div class="muted small" title="${PERSONALITIES[q.pe].desc}">${persIcon(q.pe)} ${PERSONALITIES[q.pe].name}</div>` : ''}</div></div>
      ${rep}
      <div class="diplo-tiles">
        ${tile(`${rIcon('land')} Území`, `${num1(pctOf(q.l, G.landTotal))} %`, '', 'land')}${tile(`${rIcon('troops')} Vojáci`, fmt(q.tr), '', 'troops')}
        ${tile('Na hex', num1(dens))}${tile(`${rIcon('def')} Obrana`, `+${q.d} %`, 'O kolik dráž stojí útok na jeho území', 'def')}
      </div>
      <div class="diplo-blds">
        <span title="Města">${bIcon('city')} <b>${q.c.city}</b></span><span title="Vojenské základny">${bIcon('fort')} <b>${q.c.fort}</b></span>
        <span title="Přístavy">${bIcon('port')} <b>${q.c.port}</b></span><span title="Továrny">${bIcon('factory')} <b>${q.c.factory}</b></span>
        ${sites ? `<span class="sites">${sites}</span>` : ''}
      </div>`);
  }
  if (!renderHexAct()) renderQuickDiplo(q, m);

  // útoky a lodě
  const rows = [];
  for (const at of G.attacks) {
    if (at.a === G.pid) {
      rows.push(`<li class="out"><span>${ic('b-attack')}</span><span class="grow">→ ${playerName(at.t)}${at.ax != null ? ' <small>(osa)</small>' : ''}</span>${chip('troops', fmt(at.tr))}
        <button class="x" data-act="cancel" data-id="${at.id}" title="Stáhnout útok (vojáci se vrátí)">✕</button></li>`);
    } else if (at.t === G.pid) {
      rows.push(`<li class="in"><span>${rIcon('def')}</span><span class="grow">← ${playerName(at.a)}</span>${chip('troops', fmt(at.tr))}</li>`);
    }
  }
  for (const b of G.boats) {
    if (b.o === G.pid) rows.push(`<li class="out"><span>${ic('h-boat')}</span><span class="grow">→ ${playerName(b.t)}</span>${chip('troops', fmt(b.tr))}</li>`);
    else if (b.t === G.pid) rows.push(`<li class="in"><span>${ic('h-boat')}</span><span class="grow">← ${playerName(b.o)}</span>${chip('troops', fmt(b.tr))}</li>`);
  }
  setHTML($('#attacks'), rows.join('') || '<li class="empty">Žádné útoky</li>');
  $('#side').classList.toggle('idle', !rows.length);
}

// ------------------------------------------------------------------ nabídka aliance

let audioCtx = null;
function chime() {
  try {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
    const t0 = audioCtx.currentTime;
    for (const [k, freq] of [[0, 660], [1, 880], [2, 1175]]) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const t = t0 + k * 0.12;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.12, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.4);
    }
  } catch { /* prohlížeč nepovolil zvuk */ }
}

let titleTimer = null;
function flashTitle(text) {
  if (!document.hidden || titleTimer) return;
  let on = false;
  titleTimer = setInterval(() => { document.title = (on = !on) ? text : 'Hexania'; }, 900);
  const stop = () => {
    clearInterval(titleTimer);
    titleTimer = null;
    document.title = 'Hexania';
    removeEventListener('focus', stop);
  };
  addEventListener('focus', stop);
}

function notifyRequest(r) {
  G.laterReqs.delete(reqKey(r));
  chime();
  flashTitle(r.k === 'pact' ? `📜 ${G.players[r.id].name} nabízí pakt!` : `🤝 ${G.players[r.id].name} nabízí alianci!`);
}

function renderAllyPopup() {
  const m = me();
  const pending = m?.alive && G.phase === 'play' ? myRequests(m).filter((r) => !G.laterReqs.has(reqKey(r))) : [];
  const box = $('#ally-popup');
  box.classList.toggle('hidden', !pending.length);
  if (!pending.length) {
    box._key = null;
    box.innerHTML = '';
    return;
  }
  const req = pending[pending.length - 1];
  const q = G.players[req.id];
  const pact = req.k === 'pact';
  const facts = [
    chip('land', `${num1(pctOf(q.l, G.landTotal))} %`),
    chip('troops', fmt(q.tr)),
    G.myBorder.has(q.id) ? '<b>tvůj soused</b>' : 'nesousedíte',
  ].join(' · ');
  // Kartu stavíme jen při změně nabídek, jinak by se animace otevření spouštěla každý tick
  const key = pending.map(reqKey).join(',');
  if (box._key === key) {
    setHTML(box.querySelector('.ally-meta'), facts);
    return;
  }
  box._key = key;
  const more = pending.length - 1;
  const traitor = q.tu ? `<div class="ally-note warnc">${ic('h-dagger')} Pozor: ${esc(q.name)} je zrádce – nedávno zrušil alianci a hned zaútočil.</div>` : '';
  box.innerHTML = `<div class="ally-card" style="--pc:${q.color}">
    <div class="ally-icon">${ic(pact ? 'g-rules' : 'h-diplo')}</div>
    <div class="ally-kicker">${pact ? 'PAKT O NEÚTOČENÍ' : 'NABÍDKA ALIANCE'}</div>
    <div><div class="ally-title"><span style="color:${q.color}">${q.bot ? `${ic('g-bot')} ` : ''}${esc(q.name)}</span> ti nabízí ${pact ? 'pakt o neútočení' : 'alianci'}</div>
      <div class="ally-meta">${facts}</div></div>
    <div class="ally-note">${pact
    ? `Nesmíte na sebe útočit, ale jinak zůstáváte samostatní (žádné posílání, žádná společná výhra). Vypovězený pakt platí ještě ${R.PACT_NOTICE_S} s.`
    : `Spojenci na sebe nemohou útočit a mohou si posílat vojáky i zlato. Zrušení aliance spustí ${R.TRUCE_S} s příměří. Kdo po něm hned zaútočí, je zrádce.`}</div>
    ${traitor}
    <div class="ally-actions">
      <button class="btn primary" data-act="${pact ? 'pact' : 'ally'}" data-p="${q.id}">${ic(pact ? 'g-rules' : 'h-diplo')} Přijmout</button>
      <button class="btn" data-act="${pact ? 'pactDecline' : 'decline'}" data-p="${q.id}">Odmítnout</button>
      <button class="btn" data-act="later" data-k="${req.k}" data-p="${q.id}" title="Nabídka zůstane v panelu hráčů">Později</button>
    </div>
    ${more > 0 ? `<div class="ally-more">+ ${more} ${more === 1 ? 'další nabídka' : 'další nabídky'} čeká</div>` : ''}
  </div>`;
}

// ------------------------------------------------------------------ tooltip

function tooltipHtml(i) {
  const t = G.terrain[i];
  const tr = TERRAIN[t];
  const p = me();
  const o = G.owner[i];
  let h = `<div class="tt-title">${tr.name}</div><div class="tt-row">${tr.desc}</div>`;
  if (t === T.WATER) return h;
  h += `<div class="tt-row">Příjem <b>${num1(tr.income)}</b> · Náročnost dobytí <b>×${num1(tr.cost)}</b></div>`;
  const q = o >= 0 ? G.players[o] : null;
  h += `<div class="tt-row">Vlastník: ${q ? `<b style="color:${q.color}">${esc(q.name)}</b>${o === G.pid ? ' (ty)' : relation(q).ally ? ' · spojenec' : relation(q).pact ? ' · pakt' : ''}` : '<b>neobsazeno</b>'}</div>`;
  const bid = G.building[buildingHex(i)];
  const site = G.site[i] ? SITES[SITE_BY_ID[G.site[i]]] : null;
  const fort = fortCovered(i, G.owner, G.building, G.nb, G.site);
  const forts = fort - (fort && G.site[i] === SITES.pass.id ? 1 : 0); // obsazený průsmyk se brání jako základna, ale není to budova
  if (site) h += `<div class="tt-row">${iconHTML(site.icon)} <b>${site.name}</b> – ${resChips(site.desc)}</div>`;
  if (isCapitalId(bid)) {
    const cp = G.players.find((x) => x.cap === buildingHex(i));
    h += `<div class="tt-row">${iconHTML('👑')} <b>Hlavní město${cp ? ` hráče <span style="color:${cp.color}">${esc(cp.name)}</span>` : ''}</b> – zůstává na místě i po dobytí; dokud ho majitel nedobyde zpět, má poloviční produkci. Kolem něj se nedá stavět.</div>`;
    if (bid === CAPITAL_WALLED_ID) h += `<div class="tt-row">${iconHTML(BUILDINGS.fort.icon)} Hradby: brání se jako krytý základnou</div>`;
  } else if (bid) {
    const b = BUILDINGS[BUILDING_BY_ID[bid]];
    h += `<div class="tt-row">Budova: <b>${iconHTML(b.icon)} ${b.name}</b></div>`;
  } else if (forts) {
    h += `<div class="tt-row">${iconHTML(BUILDINGS.fort.icon)} Chráněno ${forts > 1 ? `${forts} vojenskými základnami` : 'vojenskou základnou'}</div>`;
  }
  const cut = G.cut[i] === 1;
  if (cut) {
    const pk = G.pockets.find((x) => x.h.includes(i));
    h += '<div class="tt-row warnc">' + ic('h-cut') + ' Odříznuto od hlavního města – nevynáší, bez obrany a základen</div>';
    if (pk && pk.to >= 0) h += `<div class="tt-row warnc">Obklíčeno hráčem ${esc(G.players[pk.to].name)} – vzdá se za ${Math.max(0, Math.ceil(pk.end - G.time))} s</div>`;
  }

  if (o >= 0 && G.phase === 'play') {
    const n = G.regSize.get(G.region[i]) || 0;
    const parts = q?.rg?.length > 2 ? ` (oblast ${fmt(n)} hexů z ${fmt(q.l)})` : '';
    h += `<div class="tt-row">${rIcon('troops')} Posádka: ${chip('troops', fmt(regionTroops(i)))}${parts}</div>`;
  }
  if (G.phase === 'spawn') {
    if (p?.rd) return h + '<div class="tt-action">Start změníš po zrušení připravenosti</div>';
    return h + (p ? `<div class="tt-action ${G.spawnOk(i) ? 'ok">Klik = začít tady' : `bad">Tady začít nejde – ${G.site[i] ? 'na zajímavém místě hlavní město stát nemůže' : 'příliš blízko jiného hráče'}`}</div>` : '');
  }
  if (G.phase !== 'play' || !p?.alive) return h;
  const hat = G.axis < 0 && G.hoverAttack >= 0 && G.attacks.find((a) => a.id === G.hoverAttack);
  if (hat) return h + `<div class="tt-action warnc">Klik na zaměřovač = zrušit útok (vrátí se ${chip('troops', fmt(hat.tr))})</div>`;

  if (G.mode === 'nuke') return h + nukeTip(i);
  if (o === G.pid) {
    const cost = hexCost(t, false, regionDensity(i), p.d / 100, fort, cut);
    h += `<div class="tt-cost">Nepřítele stojí dobytí ${chip('troops', `~${fmt(cost)}`)}</div>`;
    if (G.axis >= 0) {
      G.hoverAct = 'bad';
      h += '<div class="tt-action">Táhni šipku na cizí území</div>';
    } else if (G.mode === 'select') {
      if (selectableHex(i)) h += '<div class="tt-action ok">Klik = otevřít akce</div>';
      else if (bid === BUILDINGS.port.id) h += '<div class="tt-action ok">Klik = vybrat přístav, odkud poplují lodě</div>';
    } else if (G.mode !== 'attack') {
      const err = buildError(G.mode, i, G.pid, G.owner, G.building, G.terrain, G.nb, p.g, p.c[G.mode], G.site);
      const b = BUILDINGS[G.mode];
      h += err ? `<div class="tt-action bad">${err}</div>`
        : `<div class="tt-action ok">Klik = postavit ${b.acc || b.name.toLowerCase()} za ${chip('gold', buildCost(G.mode, p.c[G.mode]))}</div>`;
    } else if (bid === BUILDINGS.port.id && (G.port < 0 || G.port === i || G.region[G.port] === G.region[i])) {
      h += `<div class="tt-action ok">${G.port === i ? 'Klik = zrušit výběr přístavu' : 'Klik = vybrat přístav, odkud poplují lodě'}</div>`;
    } else if (G.coastal[i] && canMove(i)) {
      // vlastní pobřeží jiné oblasti → přesun vojáků lodí
      const bs = boatSend(boatPort(i));
      if (!boatPath(i)) {
        G.hoverAct = 'bad';
        return h + '<div class="tt-action bad">Z tohoto přístavu sem vojáky nepřevezeš.</div>';
      }
      G.hoverAct = 'boat';
      G.hoverSend = bs.send;
      h += `<div class="tt-action ok">Klik = přesunout sem lodí ${chip('troops', fmt(bs.send))}${G.port >= 0 ? ' z vybraného přístavu' : ''}</div>`;
      if (bs.full) h += `<div class="tt-row small">Loď uveze nejvýš ${fmt(bs.cap)} vojáků (víc přístavů v oblasti = větší lodě)</div>`;
    } else if (G.port >= 0) {
      h += '<div class="tt-action ok">Klik = zrušit výběr přístavu</div>';
    } else {
      G.hoverAct = 'bad'; // vlastní území v režimu útoku → přeškrtnutý meč
    }
    return h;
  }

  let cost, mods = [];
  if (!q) {
    cost = hexCost(t, true);
    mods.push(`neutrální území ×${num1(R.NEUTRAL_MULT)}`);
  } else {
    const dens = regionDensity(i);
    cost = hexCost(t, false, dens, q.d / 100, fort, cut);
    mods.push(`${chip('troops', num1(dens))} na hex`);
    if (cut) mods.push('odříznuto – bez obrany a základen');
    else if (q.d) mods.push(`obrana ${chip('def', `+${q.d} %`)}`);
    if (fort && !cut) {
      const what = [fort > forts ? 'průsmyk' : '', forts > 1 ? `${forts} základny` : forts ? 'základna' : ''].filter(Boolean).join(' + ');
      mods.push(`${what} ×${num1(fortMult(fort))}`);
    }
  }
  if (tr.cost !== 1) mods.unshift(`terén ×${num1(tr.cost)}`);
  if (G.axis >= 0 && q) {
    cost *= axisCostMult(true, false);
    mods.push(`osa – soustředěný úder ×${num1(R.AXIS_COST)}`);
  }
  // stejné rozhodnutí jako launchAttack na serveru: s přístavem jde na ostrov loď, i když s vlastníkem sousedíme jinde
  const byLand = G.port < 0 && G.myBorder.has(o) && (p.c.port === 0 || reachable(i));
  if (q && !byLand && G.mode === 'attack' && G.axis < 0 && p.c.port > 0 && G.coastal[i]) {
    const lm = landingMult(i, i, false, cut ? 0 : fort, G.w);
    cost *= lm;
    mods.push(`${fort && !cut ? 'pobřežní obrana – vylodění' : 'vylodění'} ×${num1(lm)}`);
  }
  h += `<div class="tt-cost">Cena dobytí: ${chip('troops', `~${fmt(cost)}`)} za hex${mods.length ? `<div class="tt-row small">${mods.join(' · ')}</div>` : ''}</div>`;

  if (G.mode === 'select') return h + (q ? `<div class="tt-action">Klik = vybrat hráče · útok: <b>E</b></div>` : '');
  if (G.mode !== 'attack') return h + '<div class="tt-action bad">Stavět můžeš jen na svém území.</div>';
  const rel = relation(q);
  const peace = rel.ally || rel.truce || rel.pact;
  const canBoat = !peace && p.c.port > 0 && G.coastal[i];
  const noRoute = canBoat && !byLand && !boatPath(i); // přístavy jsou, ale po moři se k cíli nedá doplout
  // vojáci jdou z posádky oblasti, odkud útok vychází (osa: její začátek, loď: oblast přístavu)
  const boat = byLand ? null : boatSend(boatPort(i));
  const home = byLand ? (G.axis >= 0 ? G.axis : attackHome(G.pid, i, frontSegments(G.pid, o, G.owner, G.terrain, G.nb), G.owner, G.nb, G.region, G.w)) : -1;
  const send = byLand ? Math.floor(regionTroops(home) * G.pct) : boat.send;
  G.hoverSend = send;
  const fromTxt = byLand && (me().rg?.length || 0) > 2 ? ' z této oblasti' : '';
  const capTxt = boat?.full ? `<div class="tt-row small">Loď uveze nejvýš ${fmt(boat.cap)} vojáků (víc přístavů v oblasti = větší lodě)</div>` : '';
  G.hoverAct = peace ? 'bad' : byLand ? 'attack' : canBoat && !noRoute ? 'boat' : 'bad';
  if (q && rel.ally) h += '<div class="tt-action bad">Spojenec – útok není možný.</div>';
  else if (q && rel.pact) h += `<div class="tt-action ${rel.pactEnd ? 'warnc' : 'bad'}">${rel.pactEnd ? `Vypovězený pakt o neútočení platí ještě ${rel.pactEnd} s.` : 'Pakt o neútočení – útok není možný.'}</div>`;
  else if (q && rel.truce) h += `<div class="tt-action warnc">Příměří ještě ${rel.truce} s.</div>`;
  else if (G.axis >= 0) {
    if (byLand) {
      G.previewOn = true;
      h += `<div class="tt-action ok">Pusť = osa útoku s ${chip('troops', fmt(send))}${fromTxt} (≈ ${fmt(updatePreview(o, send, G.axis))} hexů v pruhu, u cíle se rozšíří)</div>`;
    } else {
      G.hoverAct = 'bad';
      h += '<div class="tt-action bad">Osa útoku vede jen po souši k sousedovi.</div>';
    }
  }
  else if (noRoute) h += `<div class="tt-action bad">${G.port >= 0 ? 'Z tohoto přístavu' : 'Z tvých přístavů'} se tam po moři nedostaneš.</div>`;
  else if (G.port >= 0) {
    h += canBoat ? `<div class="tt-action ok">Klik = vyslat loď z vybraného přístavu s ${chip('troops', fmt(send))}</div>${capTxt}`
      : '<div class="tt-action bad">Loď může přistát jen na pobřeží.</div>';
  }
  else if (byLand) {
    G.previewOn = true;
    h += `<div class="tt-action ok">Klik = útok s ${chip('troops', fmt(send))}${fromTxt} (≈ ${fmt(updatePreview(o, send))} hexů)</div>`;
    h += '<div class="tt-row small">Tažením z vlastního území = osa útoku</div>';
  }
  else if (p.c.port > 0 && G.coastal[i]) h += `<div class="tt-action ok">Klik = vyslat loď s ${chip('troops', fmt(send))}</div>${capTxt}`;
  else if (G.coastal[i]) h += `<div class="tt-action bad">Nesousedí s tebou. Postav ${iconHTML(BUILDINGS.port.icon)} přístav a pošli sem loď.</div>`;
  else h += '<div class="tt-action bad">Nesousedí s tvým územím.</div>';
  return h;
}

/**
 * Odhad hexů, které útok s `troops` vojáky na vlastníka `o` dobude, když míří na hex `tg`
 * (s `from` ≥ 0 jen v pruhu osy útoku z `from`).
 * Napodobuje processAttack na serveru (pořadí podle frontPriority, cena podle hexCost),
 * jen bez náhody a bez růstu vojáků během útoku – je to tedy jen přibližný náhled.
 */
/** `seeds` = hexy fronty, ze kterých útok vychází (jeho úsek, u osy celá fronta). */
function estimateConquest(o, tg, troops, seeds, from = -1) {
  const { owner, terrain, nb, w } = G;
  const q = o >= 0 ? G.players[o] : null;
  // obránce: posádka oblasti cílového hexu (útok se drží svého úseku, takže bere hlavně z ní)
  let defTr = q ? regionTroops(tg) : 0, defLand = q ? G.regSize.get(G.region[tg]) || 0 : 0;
  const queued = new Uint8Array(owner.length);
  const heap = []; // [priorita, hex], min-halda
  const push = (i) => {
    queued[i] = 1;
    const e = [from >= 0 ? axisPriority(i, from, tg, w, terrain[i]) : frontPriority(hexDist(i, tg, w), terrain[i]), i];
    let k = heap.push(e) - 1;
    while (k > 0) {
      const up = (k - 1) >> 1;
      if (heap[up][0] <= e[0]) break;
      heap[k] = heap[up]; k = up;
    }
    heap[k] = e;
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[c][0] >= last[0]) break;
        heap[k] = heap[c]; k = c;
      }
      heap[k] = last;
    }
    return top;
  };
  const target = (n) => n >= 0 && !queued[n] && owner[n] === o && terrain[n] !== T.WATER && (from < 0 || inAxis(n, from, tg, w));
  for (const i of seeds) if (target(i)) push(i);
  const out = [];
  const mult = axisCostMult(from >= 0, !q);
  while (heap.length) {
    const i = pop()[1];
    const cost = mult * (q
      ? hexCost(terrain[i], false, defTr / Math.max(1, defLand), q.d / 100, fortCovered(i, owner, G.building, nb, G.site), G.cut[i] === 1)
      : hexCost(terrain[i], true));
    if (troops < cost) break;
    troops -= cost;
    out.push(i);
    if (q) { defTr = Math.max(0, defTr - (defTr / Math.max(1, defLand)) * R.DEF_LOSS); defLand--; }
    for (let d = 0; d < 6; d++) { const n = nb[i * 6 + d]; if (target(n)) push(n); }
  }
  return out;
}

/** Náhled dobytí pro hex pod myší; přepočítává se nejvýš jednou za tick. */
function updatePreview(o, send, from = -1) {
  const key = `${G.hover}|${send}|${G.time}|${from}`;
  if (G.preview?.key !== key) {
    const { owner, terrain, nb, w, pid } = G;
    const fs = frontSegments(pid, o, owner, terrain, nb);
    const seg = nearestSegment(fs, G.hover, w);
    // server nový široký útok sloučí s běžícím na stejném úseku fronty
    const mine = from < 0 && G.attacks.find((a) => a.a === pid && a.t === o && a.ax == null
      && nearestSegment(fs, attackAnchor(a.fx, -1, a.tg, owner, pid), w,
        a.fx >= 0 && owner[a.fx] === pid ? regionSegments(fs, G.region[a.fx], G.region, nb) : null) === seg);
    const seeds = from < 0 ? fs.parts[seg] || [] : fs.hexes;
    G.preview = { key, hexes: estimateConquest(o, G.hover, send + (mine ? mine.tr : 0), seeds, from) };
  }
  return G.preview.hexes.length;
}

let mouse = { x: 0, y: 0 };
/** Kurzor nad mapou podle G.hoverAct: meč (útok), loď, přeškrtnutý meč (nejde) – styly v `#map[data-act]`. */
function setCursorAct() {
  const map = $('#map'), act = G.hoverAct || '';
  if (map.dataset.act !== act) map.dataset.act = act;
}
function updateTooltip() {
  const tt = $('#tooltip');
  G.previewOn = false; // zapne ho tooltipHtml, pokud je klik útokem po souši
  G.hoverAct = null; // nastaví ho tooltipHtml
  G.hoverSend = -1; // kolik vojáků by klik poslal (HUD „= X“), nastaví ho tooltipHtml
  G.hoverRoute = null;
  if (G.hover < 0 || screen !== 'game') { setCursorAct(); return tt.classList.add('hidden'); }
  const html = tooltipHtml(G.hover); // počítá se vždy, nastavuje kurzor, náhled útoku a G.hoverSend
  G.hoverRoute = G.hoverAct === 'boat' ? boatPath(G.hover) : null;
  setCursorAct();
  // kompaktní popisek: u kurzoru jen počet vojáků, které klik vyšle
  const compact = gfx.tips === 'compact';
  if (compact) {
    if (G.hoverSend < 0 || (G.hoverAct !== 'attack' && G.hoverAct !== 'boat')) return tt.classList.add('hidden');
    tt.innerHTML = chip('troops', fmt(G.hoverSend));
  } else if (gfx.tips === 'on') tt.innerHTML = html;
  else return tt.classList.add('hidden');
  tt.classList.toggle('compact', compact);
  tt.classList.remove('hidden');
  const r = tt.getBoundingClientRect();
  let x = mouse.x + 18, y = mouse.y + 18;
  if (x + r.width > innerWidth - 8) x = mouse.x - r.width - 14;
  if (y + r.height > innerHeight - 8) y = mouse.y - r.height - 14;
  tt.style.left = x + 'px';
  tt.style.top = y + 'px';
}

// ------------------------------------------------------------------ ovládání

function setMode(mode) {
  G.mode = mode;
  G.port = -1;
  for (const b of $$('.mode')) b.classList.toggle('active', b.dataset.mode === mode);
  if (G.hover >= 0) updateTooltip();
}

function setPct(p) {
  G.pct = Math.max(0.05, Math.min(1, p));
  $('#pct').value = Math.round(G.pct * 100);
  if (G.hover >= 0) updateTooltip(); // nový počet vojáků u kurzoru i v HUD hned, ne až s dalším tickem
  updateHud();
}

// landReachable je BFS přes celý kus pevniny, tooltip se ale překresluje každý tick → výsledek si pamatujeme
const reachCache = { i: -1, ver: -1, ok: false };
function reachable(i) {
  if (reachCache.i !== i || reachCache.ver !== G.ownerVer) {
    reachCache.i = i;
    reachCache.ver = G.ownerVer;
    reachCache.ok = landReachable(i, G.pid, G.owner, G.terrain, G.nb);
  }
  return reachCache.ok;
}

function selectPort(i) {
  G.port = i;
  if (G.hover >= 0) updateTooltip();
}

function renderReady(p, spawning) {
  $('#ready-bar').classList.toggle('hidden', !spawning || !p);
  if (!spawning || !p) return;
  const humans = G.players.filter((q) => !q.bot && !q.aw);
  $('#ready-info').textContent = humans.length > 1 ? `Připraveno ${humans.filter((q) => q.rd).length}/${humans.length}` : '';
  const btn = $('#ready-btn');
  btn.textContent = p.rd ? '✖ Nepřipraven' : '✔ Připraven';
  btn.classList.toggle('is-ready', !!p.rd);
  btn.disabled = p.sp < 0;
  btn.title = p.sp < 0 ? 'Nejdřív si vyber start kliknutím na mapu' : '';
}

$('#ready-btn').onclick = () => { const p = me(); if (p) net.send({ t: 'ready', on: !p.rd }); };

function clickHex(i, shift, at) {
  if (at && G.phase === 'play' && (G.mode === 'select' || G.mode === 'attack')) return net.send({ t: 'cancel', id: at.id });
  if (i < 0 || !me()) return;
  if (G.phase === 'spawn') return net.send({ t: 'spawn', i });
  if (G.phase !== 'play') return;
  if (G.mode === 'select') {
    // výchozí režim: klik jen vybere hráče, útočí se až v režimu útoku
    // vlastní přístav → rovnou režim útoku s vybraným přístavem, další klik pošle loď; panel přístavu nabídne prodej
    if (me().alive && G.owner[i] === G.pid && G.building[i] === BUILDINGS.port.id) { G.selHex = i; G.sellArm = -1; G.selected = -1; setMode('attack'); return selectPort(i); }
    const bi = buildingHex(i);
    if (selectableHex(bi)) { G.selHex = G.selHex === bi ? -1 : bi; G.sellArm = -1; G.selected = -1; return updateHud(); }
    G.selHex = -1;
    const o = G.terrain[i] === T.WATER ? -1 : G.owner[i];
    G.selected = o >= 0 && o !== G.pid && G.selected !== o ? o : -1;
    return updateHud();
  }
  if (!me().alive) return;
  if (G.mode === 'nuke') {
    net.send({ t: 'nuke', i });
    if (!shift) setMode('select');
    return;
  }
  if (G.mode === 'attack' && G.owner[i] === G.pid && G.terrain[i] !== T.WATER) {
    const move = G.coastal[i] && canMove(i); // vlastní pobřeží jiné oblasti → přesun lodí
    if (G.building[i] === BUILDINGS.port.id && (G.port < 0 || G.port === i || G.region[G.port] === G.region[i])) return selectPort(G.port === i ? -1 : i);
    if (!move) return G.port >= 0 ? selectPort(-1) : undefined;
  }
  if (G.mode === 'attack') net.send({ t: 'attack', i, pct: G.pct, ...(G.port >= 0 && { port: G.port }) });
  else net.send({ t: 'build', b: G.mode, i });
  // po akci zpět do výchozího režimu myši; se Shiftem lze pokračovat
  if (!shift) setMode('select');
}

const canvas = $('#map');
const pointers = new Map();
let drag = null, pinch = null;

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, moved: false, button: e.button, axis: axisStart(e) };
  else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) };
    drag = null;
    G.axis = -1;
  }
});
canvas.addEventListener('pointermove', (e) => {
  mouse = { x: e.clientX, y: e.clientY };
  const prev = pointers.get(e.pointerId);
  if (prev) {
    if (pinch && pointers.size === 2) {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      renderer.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinch.d);
      pinch.d = d;
      return;
    }
    if (drag) {
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) {
        drag.moved = true;
        if (drag.axis >= 0) G.axis = drag.axis;
        else canvas.classList.add('dragging');
      }
      if (drag.moved && drag.axis < 0) renderer.pan(e.clientX - prev.x, e.clientY - prev.y);
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
  updateHover(e);
});
canvas.addEventListener('pointerup', (e) => {
  pointers.delete(e.pointerId);
  canvas.classList.remove('dragging');
  if (pointers.size < 2) pinch = null;
  if (drag && drag.moved && drag.axis >= 0) {
    const i = renderer.hexAt(e.clientX, e.clientY);
    updateHover(e); // G.hoverAct podle cíle pod kurzorem
    if (i >= 0 && G.hoverAct === 'attack') {
      net.send({ t: 'attack', i, pct: G.pct, from: drag.axis });
      if (!e.shiftKey) setMode('select');
    }
    G.axis = -1;
    updateHover(e);
  } else if (drag && !drag.moved) {
    if (drag.button === 0) clickHex(renderer.hexAt(e.clientX, e.clientY), e.shiftKey, renderer.attackAt(e.clientX, e.clientY));
    else if (drag.button === 2) {
      if (G.port >= 0) selectPort(-1);
      else if (G.mode !== 'select') setMode('select');
      else if (G.selHex >= 0) { G.selHex = -1; updateHud(); }
      else if (G.selected >= 0) { G.selected = -1; updateHud(); }
    }
  }
  drag = null;
});
canvas.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); drag = null; pinch = null; G.axis = -1; });

/** Tažení levým tlačítkem z vlastního území v režimu útoku kreslí osu útoku (jinak posouvá mapu). Vrací počáteční hex nebo -1. */
function axisStart(e) {
  if (e.button !== 0 || G.phase !== 'play' || G.mode !== 'attack' || G.port >= 0 || !me()?.alive) return -1;
  if (renderer.attackAt(e.clientX, e.clientY)) return -1;
  const i = renderer.hexAt(e.clientX, e.clientY);
  return i >= 0 && G.owner[i] === G.pid && G.terrain[i] !== T.WATER ? i : -1;
}
canvas.addEventListener('pointerleave', () => { if (!pointers.size) { G.hover = -1; G.hoverAttack = -1; updateTooltip(); } });

function updateHover(e) {
  G.hover = renderer.hexAt(e.clientX, e.clientY);
  const at = G.mode === 'attack' || G.mode === 'select' ? renderer.attackAt(e.clientX, e.clientY) : null;
  G.hoverAttack = at ? at.id : -1;
  canvas.classList.toggle('over-target', !!at);
  updateTooltip();
}
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  renderer.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
  updateHover(e);
}, { passive: false });

// Akce v panelech: pointerdown, protože panely se překreslují každý tick
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const p = Number(el.dataset.p);
  switch (el.dataset.act) {
    case 'sel': G.selected = G.selected === p ? -1 : p; updateHud(); break;
    case 'ally': net.send({ t: 'ally', p }); break;
    case 'decline': net.send({ t: 'decline', p }); break;
    case 'later': G.laterReqs.add(reqKey({ k: el.dataset.k, id: p })); renderAllyPopup(); break;
    case 'unally': net.send({ t: 'unally', p }); break;
    case 'pact': net.send({ t: 'pact', p }); break;
    case 'pactDecline': net.send({ t: 'pactDecline', p }); break;
    case 'unpact': net.send({ t: 'unpact', p }); break;
    case 'donate': net.send({ t: 'donate', p, k: el.dataset.k, pct: 0.25 }); break;
    case 'cancel': net.send({ t: 'cancel', id: Number(el.dataset.id) }); break;
    case 'silo': net.send({ t: 'silo', i: Number(el.dataset.i) }); break;
    case 'walls': net.send({ t: 'walls', i: Number(el.dataset.i) }); break;
    case 'sell': {
      const i = Number(el.dataset.i);
      if (G.sellArm !== i) { G.sellArm = i; updateHud(); break; }
      G.sellArm = -1;
      G.selHex = -1;
      net.send({ t: 'sell', i });
      updateHud();
      break;
    }
    case 'arm': net.send({ t: 'arm', k: el.dataset.k }); break;
    case 'intercept': net.send({ t: 'intercept', id: Number(el.dataset.id) }); break;
    case 'aim': setMode('nuke'); toast('Vyber cíl na mapě (Esc nebo pravé tlačítko = zrušit).', 'info'); break;
    case 'clean': net.send({ t: 'clean', i: Number(el.dataset.i) }); break;
    case 'cleanAll': net.send({ t: 'clean', i: Number(el.dataset.i), all: true }); break;
    case 'hexclose': G.selHex = -1; updateHud(); break;
    case 'focus': {
      const l = renderer.labels.find((x) => x.o === p);
      if (l) renderer.focus(l.x, l.y, Math.max(renderer.cam.z, 1.3));
      break;
    }
  }
});

for (const b of $$('.mode')) b.onclick = () => setMode(G.mode === b.dataset.mode ? 'select' : b.dataset.mode);
$('#pct').addEventListener('input', (e) => setPct(Number(e.target.value) / 100));

function toggleMinimap() {
  const off = $('#game').classList.toggle('mm-off');
  $('#mm-toggle').textContent = off ? '+' : '–';
  store.set('hx_minimap', off ? 'off' : 'on');
}
$('#mm-toggle').onclick = toggleMinimap;
if (store.get('hx_minimap', 'on') === 'off') toggleMinimap();

function applyGfx() {
  renderer.setPixelRatio(gfx.scale === 'native' ? Infinity : Number(gfx.scale));
  renderer.setFront(gfx.front);
  renderer.fx = gfx.fx === 'full';
  if (renderer.smoothWater !== renderer.fx) {
    renderer.smoothWater = renderer.fx;
    if (renderer.terrainLayer && G.terrain) renderer.refreshTerrain();
  }
  frameMinMs = 1000 / gfx.fps - 1;
}

function matchPreset() {
  return Object.keys(GFX_PRESETS).find((p) => Object.entries(GFX_PRESETS[p]).every(([k, v]) => gfx[k] === v)) ?? 'custom';
}

function setGfx(changes) {
  Object.assign(gfx, changes);
  if (gfx.front !== 'off') gfx.frontPrev = gfx.front;
  gfx.preset = matchPreset();
  store.set('hx_gfx', JSON.stringify(gfx));
  applyGfx();
  renderGfx();
  if (G.hover >= 0) updateTooltip();
}

function renderGfx() {
  for (const seg of $$('#gfx [data-gfx-key]')) {
    const v = String(gfx[seg.dataset.gfxKey]);
    for (const b of seg.children) b.classList.toggle('on', b.dataset.v === v);
  }
  $('#gfx-auto').checked = gfx.auto;
  $('#gfx-custom').classList.toggle('hidden', gfx.preset !== 'custom');
  const dpr = window.devicePixelRatio || 1;
  $('#gfx-scale-hint').textContent = dpr > 1
    ? `Plné je ${String(Math.round(dpr * 100) / 100).replace('.', ',')}× ostřejší, ale kreslí až ${Math.round(dpr * dpr)}× víc pixelů. Snížení pomůže nejvíc.`
    : 'Na tvém displeji vypadá Plné stejně jako Standardní. Úsporné je mírně rozmazané.';
  const glNow = !!renderer.gl;
  const glBtn = $('#gfx [data-gfx-key="renderer"] [data-v="gl"]');
  const glMissing = !glNow && gfx.renderer === 'gl';
  glBtn.disabled = glMissing;
  const needReload = !glMissing && (gfx.renderer === 'gl') !== glNow;
  const rHint = $('#gfx-renderer-hint');
  rHint.classList.toggle('warn', needReload);
  rHint.textContent = glMissing ? 'Tvůj prohlížeč WebGL2 nepodporuje, kreslí se ve 2D.'
    : needReload ? 'Projeví se po obnovení stránky (F5). Rozehraná hra se znovu připojí.'
    : 'WebGL je rychlejší. 2D je záloha, když WebGL dělá potíže.';
}

function openGfx() {
  renderGfx();
  $('#gfx').classList.remove('hidden');
}
for (const b of $$('[data-gfx]')) b.onclick = openGfx;
$('#gfx').addEventListener('click', (e) => {
  const b = e.target.closest('[data-gfx-key] button');
  if (!b || b.disabled) return;
  const key = b.parentElement.dataset.gfxKey, v = b.dataset.v;
  if (key === 'preset') setGfx(GFX_PRESETS[v]);
  else setGfx({ [key]: key === 'fps' ? Number(v) : v });
});
$('#gfx-auto').onchange = (e) => setGfx({ auto: e.target.checked });

function toggleFront() {
  setGfx({ front: gfx.front === 'off' ? gfx.frontPrev : 'off' });
  toast(`Síla na hranici: ${{ glow: 'záře', lines: 'čáry', off: 'vypnuto' }[gfx.front]}`);
}

// Rozdělení příjmu: posun jednoho posuvníku poměrně upraví ostatní, součet je vždy 100 %
let splitTimer = null;
function syncSplitUI() {
  for (const el of $$('.split')) {
    const v = G.split[el.dataset.key];
    el.querySelector('input').value = v;
    el.querySelector('[data-pct]').textContent = `${v} %`;
  }
}
function sendSplit() {
  clearTimeout(splitTimer);
  splitTimer = setTimeout(() => net.send({ t: 'split', ...G.split }), 120);
}
function setSplitValue(key, v) {
  const s = G.split;
  const others = Object.keys(s).filter((k) => k !== key);
  const rest = 100 - v;
  const sumO = others.reduce((a, k) => a + s[k], 0);
  for (const k of others) s[k] = sumO === 0 ? rest / others.length : (s[k] / sumO) * rest;
  s[key] = v;
  for (const k of others) s[k] = Math.round(s[k]);
  const diff = 100 - (s.army + s.eco + s.def);
  s[others[0]] += diff;
  syncSplitUI();
  sendSplit();
  updateHud();
}
for (const el of $$('.split')) {
  el.querySelector('input').addEventListener('input', (e) => setSplitValue(el.dataset.key, Number(e.target.value)));
}

// Chat
const chat = $('#chat');
chat.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') {
    const text = chat.value.trim();
    if (text) net.send({ t: 'chat', text });
    chat.value = '';
    chat.blur();
  } else if (e.key === 'Escape') chat.blur();
});

// Klávesnice
// Posun mapy WASD / šipkami – podle fyzické klávesy (e.code), aby fungoval i na QWERTZ.
const PAN_KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};
const panHeld = new Set();
addEventListener('keyup', (e) => {
  panHeld.delete(e.code);
  if (e.code === 'Tab' && sb.held) { sb.held = false; showScoreboard(); }
});
addEventListener('blur', () => {
  panHeld.clear();
  if (sb.held) { sb.held = false; showScoreboard(); } // Alt+Tab apod.: keyup nedorazí
});
$('#btn-players').onclick = () => { sb.pinned = !sb.pinned; showScoreboard(); };
addEventListener('keydown', (e) => {
  if (e.target.matches('input, select, textarea')) return;
  if (PAN_KEYS[e.code] && screen === 'game' && !menuOpen() && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    panHeld.add(e.code);
    return;
  }
  if (e.code === 'Tab' && screen === 'game' && !menuOpen()) {
    e.preventDefault(); // místo přeskakování fokusu mezi tlačítky
    if (!sb.held) { sb.held = true; showScoreboard(); }
    return;
  }
  const k = e.key.toLowerCase();
  if (k === 'h' || k === '?') return toggleHelp();
  if (k === 'escape' && !$('#help').classList.contains('hidden')) return toggleHelp(false);
  if (k === 'escape' && !$('#gfx').classList.contains('hidden')) return $('#gfx').classList.add('hidden');
  if (screen !== 'game') return;
  if (k === 'escape') {
    if (menuOpen()) return closeMenu();
    if (!$('#over').classList.contains('hidden')) return $('#over').classList.add('hidden');
    if (sb.pinned) { sb.pinned = false; return showScoreboard(); }
    if (G.port >= 0) return selectPort(-1);
    if (G.mode !== 'select') return setMode('select');
    if (G.selHex >= 0) { G.selHex = -1; return updateHud(); }
    if (G.selected >= 0) { G.selected = -1; return updateHud(); }
    return openMenu();
  }
  if (menuOpen()) return;
  if (k === 'enter') { e.preventDefault(); chat.focus(); return; }
  // Zkratky podle fyzické klávesy (e.code), aby fungovaly na každém rozložení.
  // Řada čísel: 1–4 = stavby, se Shiftem (a 5–0 vždy) = síla útoku.
  const BUILD_KEYS = { Digit1: 'city', Digit2: 'fort', Digit3: 'port', Digit4: 'factory' };
  if (!e.ctrlKey && !e.metaKey && !e.altKey) {
    const dm = /^Digit([0-9])$/.exec(e.code);
    if (dm && BUILD_KEYS[e.code] && !e.shiftKey) return setMode(BUILD_KEYS[e.code]);
    if (dm) return setPct(dm[1] === '0' ? 1 : Number(dm[1]) / 10);
    if (e.code === 'KeyE') return setMode(G.mode === 'attack' ? 'select' : 'attack');
    if (e.code === 'KeyF') return focusMe();
  }
  if (k === 'm') return toggleMinimap();
  if (k === 'b') return toggleFront();
});

// ------------------------------------------------------------------ nápověda a konec hry

function toggleHelp(force) {
  const el = $('#help');
  el.classList.toggle('hidden', force === undefined ? !el.classList.contains('hidden') : !force);
}
for (const b of $$('[data-help]')) b.onclick = () => toggleHelp(true);
$('#help-nav').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  for (const x of $$('#help-nav button')) x.classList.toggle('active', x === b);
  for (const p of $$('#help [data-panel]')) p.hidden = p.dataset.panel !== b.dataset.tab;
  $('#help .help-body').scrollTop = 0;
});
for (const modal of $$('.modal')) {
  modal.addEventListener('click', (e) => {
    if (e.target !== modal && !e.target.closest('[data-close]')) return;
    if (modal.id === 'game-menu') closeMenu();
    else modal.classList.add('hidden');
  });
}

// ------------------------------------------------------------------ menu ve hře (Esc)

function menuOpen() { return !$('#game-menu').classList.contains('hidden'); }

function renderMenu() {
  const pausable = G.canPause && me() && G.phase !== 'over';
  setHTML($('#gm-title'), G.paused ? '<svg aria-hidden="true"><use href="#i-pause"/></svg>Pauza' : 'Menu');
  $('#gm-note').textContent = G.phase === 'over' ? 'Hra skončila.'
    : !me() ? 'Sleduješ hru jako divák.'
    : pausable ? ''
    : 'Hra běží dál – hraješ s dalšími lidmi.';
}

function openMenu() {
  $('#tooltip').classList.add('hidden');
  $('#gm-confirm').classList.add('hidden');
  if (G.canPause && me() && G.phase !== 'over') net.send({ t: 'pause', on: true });
  $('#game-menu').classList.remove('hidden');
  renderMenu();
}

function closeMenu() {
  cancelLeaveHold();
  $('#game-menu').classList.add('hidden');
  // Posíláme i bez potvrzené pauzy – menu mohlo zavřít dřív, než přišla odpověď
  if (G.canPause && me()) net.send({ t: 'pause', on: false });
}

$('#btn-menu').onclick = openMenu;
// Divák ani hráč po konci hry nic neztrácí, ostatní musí odchod potvrdit:
// na mobilu dalším tlačítkem, na desktopu podržením tlačítka po dobu LEAVE_HOLD_MS
const LEAVE_HOLD_MS = 1500;
const mobileLayout = matchMedia('(max-width: 720px)');
const leaveNeedsConfirm = () => me()?.alive && G.phase !== 'over';
const leaveWarning = () => (G.canPause
  ? 'Rozehraná hra skončí a nepůjde se k ní vrátit.'
  : 'Tvoje říše zůstane bez vládce. Do hry se už vrátíš jen jako divák.');
const leaveBtn = $('#gm-leave');
leaveBtn.style.setProperty('--hold', `${LEAVE_HOLD_MS}ms`);
let leaveTimer = 0;

function startLeaveHold() {
  if (leaveTimer || !leaveNeedsConfirm() || mobileLayout.matches) return;
  leaveBtn.classList.add('holding');
  leaveTimer = setTimeout(() => { cancelLeaveHold(); leaveRoom(); }, LEAVE_HOLD_MS);
}

function cancelLeaveHold() {
  clearTimeout(leaveTimer);
  leaveTimer = 0;
  leaveBtn.classList.remove('holding');
}

leaveBtn.addEventListener('pointerdown', (e) => { if (e.button === 0) startLeaveHold(); });
leaveBtn.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) startLeaveHold();
});
for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'keyup', 'blur']) leaveBtn.addEventListener(ev, cancelLeaveHold);
leaveBtn.onclick = () => {
  if (!leaveNeedsConfirm()) return leaveRoom();
  if (!mobileLayout.matches) return; // desktop řeší podržení
  $('#gm-confirm-text').textContent = leaveWarning();
  $('#gm-confirm').classList.remove('hidden');
};
$('#gm-confirm-no').onclick = () => $('#gm-confirm').classList.add('hidden');
$('#gm-confirm-yes').onclick = leaveRoom;
$('#terrain-table').innerHTML = TERRAIN.map((t) => `<tr><td><span class="sw" style="background:${t.color}"></span></td>
  <td><b>${t.name}</b></td><td>${t.cost ? `×${num1(t.cost)}` : '–'}</td><td class="muted">${t.cost ? `příjem ${num1(t.income)}` : 'jen lodí'}</td></tr>`).join('')
  + '<tr><td></td><td colspan="3" class="muted small">×N = kolikrát dražší je dobytí, příjem = kolik hex vydělává</td></tr>';
$('#building-list').innerHTML = Object.values(BUILDINGS).filter((b) => !b.fixed)
  .map((b) => `<li><b>${iconHTML(b.icon)} ${b.name}</b> (${b.upgrade ? `vylepšení základny za ${chip('gold', R.NUKE_UPGRADE_COST)}, jen s atomovkami` : `od ${chip('gold', b.baseCost)}`}) – ${resChips(b.desc)}</li>`).join('')
  + '<li class="muted">Každá další budova stejného typu je dražší.</li>';
$('#site-list').innerHTML = Object.values(SITES).map((x) => `<li><b>${iconHTML(x.icon)} ${x.name}</b> – ${resChips(x.desc)}</li>`).join('');
$('#personality-list').innerHTML = Object.entries(PERSONALITIES).map(([k, x]) => `<li><b>${persIcon(k)} ${x.name}</b> – ${x.desc}</li>`).join('');

function showOver() {
  const r = G.result;
  if (!r) return;
  const winners = r.winners.map((id) => G.players[id]);
  const iWon = r.winners.includes(G.pid);
  $('#over-title').innerHTML = iWon ? `${ic('e-trophy')} Vítězství!`
    : winners.length ? `${ic('h-flag')} Vítěz: ${winners.map((p) => `<span style="color:${p.color}">${esc(p.name)}</span>`).join(', ')}` : `${ic('h-flag')} Konec hry`;
  $('#over-reason').textContent = `${r.reason} Hra trvala ${clock(r.time)}.`;
  const rows = r.stats.slice().sort((a, b) => (r.winners.includes(b.id) - r.winners.includes(a.id)) || (b.land - a.land) || (b.survived - a.survived));
  $('#over-table').innerHTML = '<tr><th>Hráč</th><th>Území</th><th>Maximum</th><th>Vyřadil</th><th>Přežil</th></tr>'
    + rows.map((s) => {
      const p = G.players[s.id];
      return `<tr class="${r.winners.includes(s.id) ? 'win' : ''}" data-p="${s.id}"><td><span class="dot" style="display:inline-block;background:${p.color};vertical-align:-2px"></span>
        ${p.bot ? `${ic('g-bot')} ` : ''}${esc(p.name)}</td><td>${num1(pctOf(s.land, G.landTotal))} %</td><td>${num1(pctOf(s.peak, G.landTotal))} %</td>
        <td>${s.kills}</td><td>${s.alive ? '✔' : clock(s.survived)}</td></tr>`;
    }).join('');
  renderOverChart();
  $('#to-lobby').classList.toggle('hidden', !isHost());
  $('#over-wait').classList.toggle('hidden', isHost());
  $('#over').classList.remove('hidden');
}
$('#to-lobby').onclick = () => net.send({ t: 'lobby' });

// ------------------------------------------------------------------ graf průběhu hry

const CHART_METRICS = {
  land: { get: (s, k) => pctOf(s.l[k], G.landTotal), fmt: (v) => `${num1(v)} %` },
  prod: { get: (s, k) => s.pr[k], fmt: (v) => `${num1(v)}/s` },
  troops: { get: (s, k) => s.tr[k], fmt: (v) => fmt(v) },
};
let chartMetric = 'land';
let chartFocus = -1; // zvýrazněný hráč (najetí na řádek tabulky)

/** „Hezký“ krok osy: 1, 2 nebo 5 × 10^n, aby vyšlo zhruba `count` dílků. */
function niceStep(max, count) {
  const raw = max / count, pow = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 5, 10].map((k) => k * pow).find((s) => s >= raw);
}

function renderOverChart() {
  const r = G.result, h = r?.history, box = $('#over-chart');
  const show = !!h && h.t.length > 1;
  $('.over-chart-head').classList.toggle('hidden', !show);
  if (!show) { box.innerHTML = ''; return; }
  const W = 680, H = 250, L = 42, RM = 96, T = 8, B = 22;
  const pw = W - L - RM, ph = H - T - B;
  const n = h.t.length, tMax = h.t[n - 1] || 1;
  const m = CHART_METRICS[chartMetric];
  // Vyřazeného hráče kreslíme jen do okamžiku vyřazení (první nulové území)
  const series = r.stats.map((st) => {
    const s = h.p[st.id];
    let last = n - 1;
    if (!st.alive) { const z = s.l.findIndex((v, k) => k > 0 && v === 0); if (z > 0) last = z; }
    return { p: G.players[st.id], s, last, dead: !st.alive };
  });
  let yMax = 0;
  for (const se of series) for (let k = 0; k <= se.last; k++) yMax = Math.max(yMax, m.get(se.s, k));
  const yStep = niceStep(yMax || 1, 4);
  yMax = Math.ceil((yMax || 1) / yStep) * yStep;
  const X = (k) => L + (h.t[k] / tMax) * pw;
  const Y = (v) => T + ph - (v / yMax) * ph;

  let grid = '', axis = '';
  for (let v = 0; v <= yMax + 1e-9; v += yStep) {
    grid += `<line x1="${L}" x2="${L + pw}" y1="${Y(v)}" y2="${Y(v)}"/>`;
    axis += `<text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${m.fmt(v)}</text>`;
  }
  const xStep = [1, 2, 5, 10, 15].find((s) => tMax / 60 / s <= 8) * 60;
  for (let t = 0; t <= tMax; t += xStep) axis += `<text x="${L + (t / tMax) * pw}" y="${H - 4}" text-anchor="middle">${t / 60} min</text>`;

  // já kreslený naposled, ať je nahoře
  const order = series.slice().sort((a, b) => (a.p.id === G.pid) - (b.p.id === G.pid));
  let lines = '';
  for (const se of order) {
    let d = '';
    for (let k = 0; k <= se.last; k++) d += `${k ? 'L' : 'M'}${X(k).toFixed(1)} ${Y(m.get(se.s, k)).toFixed(1)}`;
    const me = se.p.id === G.pid ? ' me' : '';
    lines += `<g data-s="${se.p.id}"><path class="halo" d="${d}"/><path class="line${me}" stroke="${se.p.color}" d="${d}"/></g>`;
    if (se.dead) { // značka vyřazení: kroužek v barvě hráče s křížkem
      lines += `<g class="dead" data-s="${se.p.id}" transform="translate(${X(se.last).toFixed(1)} ${Y(m.get(se.s, se.last)).toFixed(1)})">
        <title>${esc(se.p.name)} vyřazen v ${clock(h.t[se.last])}</title>
        <circle r="5" stroke="${se.p.color}"/><path d="M-2 -2L2 2M2 -2L-2 2"/></g>`;
    }
  }

  // Popisky na konci čar: první tři přeživší + já, rozestrčené, aby se nepřekrývaly
  const finals = series.filter((se) => !se.dead).sort((a, b) => m.get(b.s, n - 1) - m.get(a.s, n - 1));
  const labeled = finals.slice(0, 3);
  const mine = finals.find((se) => se.p.id === G.pid);
  if (mine && !labeled.includes(mine)) labeled.push(mine);
  const lab = labeled.map((se) => ({ se, y: Y(m.get(se.s, n - 1)) })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < lab.length; k++) lab[k].y = Math.max(lab[k].y, lab[k - 1].y + 13);
  let ends = '';
  for (const { se, y } of lab) {
    const nm = se.p.name.length > 12 ? se.p.name.slice(0, 11) + '…' : se.p.name;
    ends += `<line x1="${L + pw + 4}" x2="${L + pw + 12}" y1="${y}" y2="${y}" stroke="${se.p.color}" stroke-width="3" stroke-linecap="round"/>
      <text class="${se.p.id === G.pid ? 'me' : ''}" x="${L + pw + 16}" y="${y + 4}">${esc(nm)}</text>`;
  }

  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Graf průběhu hry">
    <g class="grid">${grid}</g><g class="axis">${axis}</g>${lines}<g class="end">${ends}</g>
    <g class="hov"></g><rect class="hit" x="${L}" y="0" width="${pw}" height="${H}" fill="transparent"/></svg>
    <div class="chart-tip hidden"></div>`;
  box.classList.toggle('focus', chartFocus >= 0);
  if (chartFocus >= 0) for (const el of box.querySelectorAll(`[data-s="${chartFocus}"]`)) el.classList.add('hot');

  const svg = box.querySelector('svg'), hov = svg.querySelector('.hov'), tip = box.querySelector('.chart-tip');
  const hide = () => { hov.innerHTML = ''; tip.classList.add('hidden'); };
  svg.querySelector('.hit').addEventListener('pointerleave', hide);
  svg.querySelector('.hit').addEventListener('pointermove', (e) => {
    const rect = svg.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, ((e.clientX - rect.left) * (W / rect.width) - L) / pw)) * tMax;
    let k = 0;
    for (let j = 1; j < n; j++) if (Math.abs(h.t[j] - t) < Math.abs(h.t[k] - t)) k = j;
    const live = series.filter((se) => k <= se.last).sort((a, b) => m.get(b.s, k) - m.get(a.s, k));
    hov.innerHTML = `<line class="cross" x1="${X(k)}" x2="${X(k)}" y1="${T}" y2="${T + ph}"/>`
      + live.map((se) => `<circle cx="${X(k)}" cy="${Y(m.get(se.s, k))}" r="4" fill="${se.p.color}"/>`).join('');
    const top = live.slice(0, 8);
    const meRow = live.find((se) => se.p.id === G.pid);
    if (meRow && !top.includes(meRow)) top.push(meRow);
    tip.innerHTML = `<div class="tt-h">${clock(h.t[k])}</div>` + top.map((se) => `<div${se.p.id === G.pid ? ' style="font-weight:600"' : ''}>
      <span style="background:${se.p.color}"></span>${esc(se.p.name)}<b>${m.fmt(m.get(se.s, k))}</b></div>`).join('');
    tip.classList.remove('hidden');
    const px = (X(k) / W) * rect.width;
    tip.style.left = `${px + tip.offsetWidth + 16 > rect.width ? px - tip.offsetWidth - 12 : px + 12}px`;
  });
}

for (const b of $$('#chart-tabs button')) {
  b.onclick = () => {
    chartMetric = b.dataset.metric;
    for (const x of $$('#chart-tabs button')) x.classList.toggle('active', x === b);
    renderOverChart();
  };
}
// Najetí na řádek tabulky zvýrazní čáru hráče v grafu (tabulka slouží i jako legenda)
$('#over-table').addEventListener('pointerover', (e) => {
  const id = Number(e.target.closest('tr[data-p]')?.dataset.p ?? -1);
  if (id === chartFocus) return;
  chartFocus = id;
  renderOverChart();
});
$('#over-table').addEventListener('pointerleave', () => { chartFocus = -1; renderOverChart(); });

// ------------------------------------------------------------------ smyčka vykreslování

// Šipky u okraje obrazovky ukazující na útoky mimo výhled; klik na šipku přesune pohled.
const alertLayer = $('#alert-layer');
const alertEls = new Map(); // id varování -> element
alertLayer.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('[data-alert]');
  const a = el && renderer.alerts.find((q) => q.id === Number(el.dataset.alert));
  if (a) { e.preventDefault(); renderer.focus(a.x, a.y, Math.max(renderer.cam.z, 1.5)); }
});
function renderAlertArrows() {
  const now = performance.now();
  const seen = new Set();
  const M = 34; // odsazení šipek od okraje
  const cx = renderer.vw / 2, cy = renderer.vh / 2;
  for (const a of renderer.alerts) {
    if (renderer.onScreen(a.x, a.y, 20)) continue;
    seen.add(a.id);
    let el = alertEls.get(a.id);
    const q = G.players[a.o];
    if (!el) {
      el = document.createElement('button');
      el.className = 'atk-arrow';
      el.dataset.alert = a.id;
      el.innerHTML = `<span class="aa-dir"></span><span class="aa-ic">${ic(a.kind === 'boat' ? 'h-boat' : 'b-attack')}</span><span class="aa-n"></span>`;
      el.title = `${a.kind === 'boat' ? 'Vylodění' : 'Útok'}: ${q?.name ?? ''} – klikni pro přesun pohledu`;
      el.style.setProperty('--pc', q?.color ?? '#fff');
      alertLayer.appendChild(el);
      alertEls.set(a.id, el);
    }
    const [sx, sy] = renderer.toScreen(a.x, a.y);
    const dx = sx - cx, dy = sy - cy;
    const t = Math.min(Math.abs((cx - M) / (dx || 1e-6)), Math.abs((cy - M) / (dy || 1e-6)));
    el.style.transform = `translate(${cx + dx * t}px, ${cy + dy * t}px)`;
    el.firstChild.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
    el.classList.toggle('hot', now - a.tHit < 1400);
    const troops = a.kind === 'boat'
      ? G.boats.find((b) => 'b' + b.id === a.key)?.tr
      : G.attacks.filter((at) => at.a === a.o && at.t === G.pid).reduce((sum, at) => sum + at.tr, 0);
    setHTML(el.lastChild, troops ? fmt(troops) : '');
  }
  for (const [id, el] of alertEls) if (!seen.has(id)) { el.remove(); alertEls.delete(id); }
}

const PAN_SPEED = 900; // px obrazovky za sekundu, Shift = dvojnásobek
let lastFrame = performance.now();
function keyPan(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  if (!panHeld.size) return;
  if (menuOpen() || document.activeElement?.matches('input, select, textarea')) return panHeld.clear();
  let dx = 0, dy = 0;
  for (const c of panHeld) { dx += PAN_KEYS[c][0]; dy += PAN_KEYS[c][1]; }
  const len = Math.hypot(dx, dy);
  if (!len) return;
  const v = PAN_SPEED * (keyShift ? 2 : 1) * dt / len;
  renderer.pan(-dx * v, -dy * v);
}
let keyShift = false;
addEventListener('keydown', (e) => { keyShift = e.shiftKey; });
addEventListener('keyup', (e) => { keyShift = e.shiftKey; });

// ------------------------------------------------------------------ ukazatel FPS (cheat „fps“)

const perf = { on: false, el: null, t0: 0, frames: 0, work: 0, max: 0, tick: 0, ticks: 0 };

function toggleFps() {
  perf.on = !perf.on;
  if (!perf.el) {
    perf.el = document.createElement('div');
    perf.el.id = 'fps';
    $('#game').append(perf.el);
  }
  perf.el.classList.toggle('hidden', !perf.on);
  resetPerf(performance.now());
}

function resetPerf(now) {
  Object.assign(perf, { t0: now, frames: 0, work: 0, max: 0, tick: 0, ticks: 0 });
  Object.assign(renderer.stats, { owner: 0, ownerN: 0, tiles: 0, front: 0, frontN: 0 });
}

// Časy jsou jen práce JavaScriptu na hlavním vlákně; kompozici na GPU nezachytí.
function updatePerf(now, ms) {
  perf.frames++;
  perf.work += ms;
  perf.max = Math.max(perf.max, ms);
  const dt = now - perf.t0;
  if (dt < 1000) return;
  const st = renderer.stats;
  const avg = (sum, n) => (n ? sum / n : 0).toFixed(1);
  perf.el.innerHTML = `<b>${Math.round((perf.frames * 1000) / dt)} FPS</b> ${renderer.gl ? 'WebGL' : '2D'}`
    + ` · snímek ${avg(perf.work, perf.frames)} ms (max ${perf.max.toFixed(1)})`
    + `<br>tick ${avg(perf.tick, perf.ticks)} ms · území ${avg(st.owner, st.ownerN)} ms (${st.ownerN}×, ${st.tiles} dlaždic)`
    + ` · hranice ${avg(st.front, st.frontN)} ms (${st.frontN}×)`;
  resetPerf(now);
}

// Automatické snížení kvality: když hra 10 s v kuse nestíhá ani dvě třetiny nastavených snímků,
// sníží se předvolba o stupeň. Okna s dlouhou mezerou (karta na pozadí, škrcení prohlížečem) se nepočítají.
const autoQ = { t0: 0, last: 0, n: 0, gap: false, strikes: 0 };
function autoQuality(now) {
  const q = autoQ;
  if (now - q.last > 1000) q.gap = true;
  q.last = now;
  q.n++;
  const dt = now - q.t0;
  if (dt < 5000) return;
  const slow = gfx.auto && !q.gap && G.phase === 'play' && document.visibilityState === 'visible' && (q.n * 1000) / dt < gfx.fps * 0.66;
  Object.assign(q, { t0: now, n: 0, gap: false });
  if (!slow) { q.strikes = 0; return; }
  if (++q.strikes < 2) return;
  q.strikes = 0;
  const next = gfx.preset === 'high' ? 'medium' : gfx.preset !== 'low' ? 'low' : null;
  if (!next) return;
  setGfx(GFX_PRESETS[next]);
  toast(`Hra se trhá, grafika snížena na „${GFX_NAMES[next]}“. Změníš v Menu → Grafika.`);
}

// Na 120Hz displejích (ProMotion) by se kreslilo dvakrát častěji, než je potřeba → strop 60 FPS (nebo 30 podle nastavení).
let frameMinMs = 1000 / 60 - 1;
applyGfx();
let lastDraw = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (now - lastDraw < frameMinMs) return;
  lastDraw = now;
  if (screen === 'game') {
    const t0 = performance.now();
    keyPan(now);
    renderer.draw();
    renderAlertArrows();
    if (!$('#game').classList.contains('mm-off')) minimap.draw();
    if (perf.on) updatePerf(now, performance.now() - t0);
    autoQuality(now);
  }
  else lastFrame = now;
}
requestAnimationFrame(frame);
