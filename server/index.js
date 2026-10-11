import express from 'express';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { Game, MAP_SIZES, CHEATS } from './game.js';
import { R, PLAYER_COLORS, SPEEDS } from '../shared/rules.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const MAX_MEMBERS = 12;
const PING_MS = 2000; // jak často měříme odezvu hráčů

const app = express();
app.use(express.static(path.join(root, '../public')));
app.use('/shared', express.static(path.join(root, '../shared')));
app.use('/vendor/three', express.static(path.join(root, '../node_modules/three/build')));
app.get('/health', (_req, res) => res.send('ok'));

const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

// ------------------------------------------------------------------ nastavení

const DEFAULT_SETTINGS = {
  mapSize: 'medium', mapType: 'continents', bots: 4, botLevel: 'normal',
  speed: 'normal', winPct: 80, timeLimit: 0, nukes: 'off',
};
const CHOICES = {
  mapSize: Object.keys(MAP_SIZES),
  mapType: ['continents', 'pangea', 'islands', 'world'],
  botLevel: ['easy', 'normal', 'hard', 'extreme'],
  speed: Object.keys(SPEEDS),
  nukes: ['off', 'on'],
};
const clampInt = (v, lo, hi, def) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
};

const WIN_PCTS = [50, 60, 70, 80, 90, 100];

function sanitizeSettings(input, prev) {
  const s = { ...prev };
  for (const [k, list] of Object.entries(CHOICES)) if (list.includes(input[k])) s[k] = input[k];
  if ('bots' in input) s.bots = clampInt(input.bots, 0, 10, prev.bots);
  if (WIN_PCTS.includes(Number(input.winPct))) s.winPct = Number(input.winPct);
  if ('timeLimit' in input) s.timeLimit = clampInt(input.timeLimit, 0, 90, prev.timeLimit);
  return s;
}

const cleanName = (n) => String(n || '').replace(/[<>]/g, '').trim().slice(0, 16) || 'Hráč';

// ------------------------------------------------------------------ místnosti

const rooms = new Map();
let nextPubId = 1;

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do code = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
  while (rooms.has(code));
  return code;
}

class Room {
  constructor(code) {
    this.code = code;
    this.members = [];
    this.hostId = null;
    this.settings = { ...DEFAULT_SETTINGS };
    this.chatLog = []; // posledních pár zpráv z chatu v lobby, pro nově příchozí
    this.cheats = false; // záměrně mimo settings: stav posíláme jen hostiteli
    this.solo = false; // hra pro jednoho hráče: nikdo další se nepřipojí
    this.game = null;
    this.timer = null;
    this.cleanup = null;
  }

  send(m, msg) {
    if (m.ws && m.ws.readyState === 1) m.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  broadcast(msg) {
    const s = JSON.stringify(msg);
    for (const m of this.members) this.send(m, s);
  }

  freeColor(want, except) {
    const taken = new Set(this.members.filter((m) => m !== except).map((m) => m.color));
    if (PLAYER_COLORS.includes(want) && !taken.has(want)) return want;
    return PLAYER_COLORS.find((c) => !taken.has(c)) || PLAYER_COLORS[0];
  }

  broadcastRoom() {
    const base = {
      t: 'room',
      code: this.code,
      settings: this.settings,
      inGame: !!this.game,
      solo: this.solo,
      host: this.hostId,
      members: this.members.map((m) => ({ id: m.pubId, name: m.name, color: m.color, connected: m.connected, playing: m.pid >= 0 })),
    };
    for (const m of this.members) {
      this.send(m, { ...base, you: m.pubId, cheats: this.cheats });
    }
  }

  emit(pid, msg) {
    if (pid === null) this.broadcast(msg);
    else for (const m of this.members) if (m.pid === pid) this.send(m, msg);
  }

  start() {
    this.chatLog = [];
    const humans = this.members.filter((m) => m.connected);
    for (const m of this.members) m.pid = -1;
    humans.forEach((m, i) => { m.pid = i; });
    this.game = new Game(this.settings, humans.map((m) => ({ name: m.name, color: m.color })), (pid, msg) => this.emit(pid, msg));
    for (const m of this.members) this.send(m, this.game.initState(m.pid));
    this.timer = setInterval(() => this.game.tick(), R.TICK_MS);
    this.broadcastRoom();
  }

  backToLobby() {
    clearInterval(this.timer);
    this.timer = null;
    this.game = null;
    for (const m of this.members) m.pid = -1;
    this.broadcastRoom();
  }

  onLeave(member) {
    // Hráč hrající sám proti botům po odpojení nepřijde o hru
    if (this.game && member.pid >= 0) { this.game.setPaused(true); this.game.setAway(member.pid, true); }
    if (this.hostId === member.pubId) {
      const next = this.members.find((m) => m.connected);
      if (next) this.hostId = next.pubId;
    }
    // V lobby odpojené hráče rovnou odebereme, ve hře zůstávají (mohou se vrátit)
    if (!this.game) this.members = this.members.filter((m) => m.connected);
    if (!this.members.length) {
      clearInterval(this.timer);
      rooms.delete(this.code);
      return;
    }
    if (!this.members.some((m) => m.connected)) {
      this.cleanup = setTimeout(() => {
        clearInterval(this.timer);
        rooms.delete(this.code);
      }, 5 * 60 * 1000);
    }
    this.broadcastRoom();
  }
}

// ------------------------------------------------------------------ spojení

wss.on('connection', (ws) => {
  let room = null;
  let member = null;
  const reply = (msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));

  ws.on('message', (data) => {
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m.t !== 'string') return;

    if (m.t === 'hello') {
      if (member) return;
      const token = String(m.token || '').slice(0, 64);
      if (token.length < 8) return reply({ t: 'error', text: 'Neplatné připojení.' });
      if (m.create) {
        room = new Room(newCode());
        room.solo = !!m.solo;
        rooms.set(room.code, room);
      } else {
        room = rooms.get(String(m.room || '').toUpperCase().trim());
        if (!room) return reply({ t: 'error', text: 'Místnost s tímto kódem neexistuje.', fatal: true });
      }
      clearTimeout(room.cleanup);
      member = room.members.find((x) => x.token === token);
      if (member) {
        if (member.ws && member.ws !== ws) member.ws.close();
        member.ws = ws;
        member.connected = true;
        member.rtt = -1; // nové spojení → odezvu měříme znovu
      } else {
        if (room.solo && room.members.length) return reply({ t: 'error', text: 'Tohle je hra pro jednoho hráče.', fatal: true });
        if (room.members.length >= MAX_MEMBERS) return reply({ t: 'error', text: 'Místnost je plná.', fatal: true });
        member = { token, pubId: nextPubId++, name: cleanName(m.name), color: null, ws, connected: true, pid: -1, rtt: -1 };
        member.color = room.freeColor(m.color, member);
        room.members.push(member);
      }
      if (!room.hostId || !room.members.some((x) => x.pubId === room.hostId && x.connected)) room.hostId = member.pubId;
      room.broadcastRoom();
      if (!room.game) room.send(member, { t: 'chatlog', list: room.chatLog });
      if (room.game) {
        if (member.pid >= 0) room.game.setAway(member.pid, false);
        room.send(member, room.game.initState(member.pid));
      }
      return;
    }

    if (!member || !room) return;
    const isHost = room.hostId === member.pubId;

    switch (m.t) {
      case 'profile':
        if (room.game) return;
        member.name = cleanName(m.name ?? member.name);
        member.color = room.freeColor(m.color ?? member.color, member);
        return room.broadcastRoom();
      case 'settings':
        if (!isHost || room.game) return;
        room.settings = sanitizeSettings(m.settings || {}, room.settings);
        return room.broadcastRoom();
      case 'start':
        if (!isHost || room.game) return;
        return room.start();
      case 'lobby':
        if (!isHost || !room.game) return;
        return room.backToLobby();
      case 'pause':
        if (room.game && member.pid >= 0) room.game.setPaused(m.on);
        return;
      case 'leave': {
        // Odchod natrvalo: člen z místnosti zmizí, jeho země ve hře zůstane bez vládce
        const left = member;
        room.members = room.members.filter((x) => x !== left);
        left.connected = false;
        left.ws = null;
        member = null;
        room.onLeave(left);
        room = null;
        return;
      }
      case 'cheats':
        if (!isHost || room.game) return;
        room.cheats = !!m.on;
        return room.broadcastRoom();
      case 'chat': {
        const text = String(m.text || '').replace(/[<>]/g, '').trim().slice(0, 200);
        // Cheat se při zapnutých cheatech do chatu nedostane; odpověď vidí jen ten, kdo ho zadal.
        // Při vypnutých je to obyčejná zpráva.
        const code = text.startsWith('/') ? text.slice(1).trim().toLowerCase() : '';
        if (room.cheats && CHEATS.includes(code)) {
          // ukazatel FPS je čistě klientský, takže funguje i divákům
          if (code === 'fps') return reply({ t: 'event', text: '🧪 Cheat: ukazatel FPS přepnut.', kind: 'cheat', fps: true });
          const res = room.game && member.pid >= 0 ? room.game.cheat(member.pid, code) : 'Cheaty fungují jen pro hráče v běžící hře.';
          return reply({ t: 'event', text: res, kind: 'cheat' });
        }
        if (text) {
          const msg = { t: 'chat', name: member.name, color: member.color, text };
          if (!room.game) room.chatLog = [...room.chatLog, msg].slice(-40);
          room.broadcast(msg);
        }
        return;
      }
      default:
        if (room.game && member.pid >= 0) room.game.command(member.pid, m);
    }
  });

  // odpověď prohlížeče na ping (posílá ji sám, klient nic dělat nemusí) → odezva, vyhlazená
  ws.on('pong', () => {
    if (!member || member.ws !== ws || !member.pingAt) return;
    const ms = performance.now() - member.pingAt;
    member.pingAt = 0;
    member.rtt = Math.round(member.rtt < 0 ? ms : member.rtt * 0.6 + ms * 0.4);
  });

  ws.on('close', () => {
    if (member && member.ws === ws) {
      member.connected = false;
      member.ws = null;
      room.onLeave(member);
    }
  });
});

// Odezva hráčů ve hře (seznam hráčů na Tab): ping na úrovni WebSocketu, výsledky dostanou všichni jako [pid, ms, …]
setInterval(() => {
  for (const room of rooms.values()) {
    if (!room.game) continue;
    const list = [];
    for (const m of room.members) if (m.pid >= 0 && m.connected && m.rtt >= 0) list.push(m.pid, m.rtt);
    room.broadcast({ t: 'ping', list });
    for (const m of room.members) {
      if (m.ws?.readyState !== 1) continue;
      m.pingAt = performance.now();
      m.ws.ping();
    }
  }
}, PING_MS);

server.listen(PORT, () => {
  console.log(`\n  Hexania běží na http://localhost:${PORT}\n`);
});
