// Hledání her v místní síti. Prohlížeč síť prohledat nemůže, takže to dělají servery:
// každý server Hexovie jednou za chvíli rozešle UDP broadcast se seznamem svých místností
// a zároveň poslouchá broadcasty ostatních. Klient se pak jen zeptá svého serveru (/api/lan).
import dgram from 'node:dgram';
import { networkInterfaces, hostname } from 'node:os';
import { randomBytes } from 'node:crypto';

const LAN_PORT = Number(process.env.LAN_PORT) || 41234;
const BEACON_MS = 2000;
const PEER_TTL = 7000;
const MAX_ROOMS = 12; // ať se beacon vejde do jednoho datagramu

/** Jméno počítače, jak ho uvidí ostatní v přehledu serverů. */
export const SERVER_NAME = hostname().replace(/\.(local|lan|home)$/i, '').slice(0, 32) || 'Hexovia';

/** Directed broadcast adresy všech IPv4 rozhraní (255.255.255.255 jde na macOS jen přes výchozí rozhraní). */
function broadcastAddrs() {
  const out = new Set();
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const ip = a.address.split('.').map(Number);
      const mask = a.netmask.split('.').map(Number);
      out.add(ip.map((b, k) => (b | (~mask[k] & 255))).join('.'));
    }
  }
  return [...out];
}

const PRIVATE = [/^10\./, /^127\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./, /^::1$/, /^f[cd]/i, /^fe80:/i];

/**
 * Seznam vidí jen klienti přímo z místní sítě. Požadavek přes proxy nebo tunel
 * (cloudflared, nginx) přichází z localhostu, ale nese forwarded hlavičky – ten odmítneme,
 * jinak by veřejný server prozradil všechny místnosti komukoli z internetu.
 */
export function isLanRequest(req) {
  const h = req.headers;
  if (h['x-forwarded-for'] || h['x-real-ip'] || h['cf-connecting-ip'] || h.forwarded) return false;
  const ip = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  return PRIVATE.some((re) => re.test(ip));
}

/**
 * @param {number} httpPort port, na kterém běží tenhle server
 * @param {() => object[]} listRooms aktuální souhrn místností tohoto serveru
 */
export function startLan(httpPort, listRooms) {
  const id = randomBytes(6).toString('hex');
  const peers = new Map(); // `${ip}:${port}` -> { at, name, rooms }
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });

  sock.on('message', (buf, rinfo) => {
    let m;
    try { m = JSON.parse(buf); } catch { return; }
    if (!m || m.app !== 'hexovia' || m.id === id || !Array.isArray(m.rooms)) return;
    const port = Number(m.port);
    if (!(port > 0 && port < 65536)) return;
    peers.set(`${rinfo.address}:${port}`, { at: Date.now(), name: String(m.name || '').slice(0, 32), rooms: m.rooms.filter((r) => r && typeof r === 'object').slice(0, MAX_ROOMS) });
  });
  sock.on('error', (err) => {
    console.warn(`  Hledání her v síti nedostupné (UDP ${LAN_PORT}): ${err.message}`);
    sock.close();
  });

  sock.bind(LAN_PORT, () => {
    sock.setBroadcast(true);
    const beacon = () => {
      const msg = Buffer.from(JSON.stringify({ app: 'hexovia', id, name: SERVER_NAME, port: httpPort, rooms: listRooms().slice(0, MAX_ROOMS) }));
      for (const addr of broadcastAddrs()) sock.send(msg, LAN_PORT, addr, () => {});
    };
    beacon();
    setInterval(beacon, BEACON_MS).unref();
  });

  /** Ostatní servery v síti (i bez her), každý s adresou, na kterou se dá připojit. */
  return function remoteServers() {
    const now = Date.now();
    const out = [];
    for (const [addr, p] of peers) {
      if (now - p.at > PEER_TTL) { peers.delete(addr); continue; }
      out.push({
        url: `http://${addr}`,
        name: p.name,
        rooms: p.rooms.map((r) => ({
          code: String(r.code || '').slice(0, 4),
          host: String(r.host || '').slice(0, 16),
          players: Number(r.players) || 0,
          inGame: !!r.inGame,
          mapSize: String(r.mapSize || ''),
        })),
      });
    }
    return out.sort((a, b) => a.url.localeCompare(b.url));
  };
}
