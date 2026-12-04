# Hexania

**▶ Play: [hexania.zdenekpodany.cz](https://hexania.zdenekpodany.cz/)**

A multiplayer territory strategy game in the browser. Players and bots expand across a hex map,
attack their neighbours, build buildings and form alliances. It is inspired by Territorial.io, but
Hexania is slower (a match takes 15–25 minutes) and has more strategy: terrain, buildings, supply
lines, sieges, naval landings and diplomacy.

Just open the link, create a room and send the code to your friends, or play solo against bots.
Nothing to install, no registration needed. The game's UI is in Czech.

## Features

- **Real-time multiplayer** over WebSockets: rooms with 4-letter codes, lobby, chat,
  reconnecting to a running match, player ping display.
- **Bots with personalities** (aggressor, builder, diplomat…) on four difficulty levels. They use
  the same game actions as humans.
- **Procedural maps** (continents, pangea, islands) and a world map generated from real
  geographic data (Natural Earth, Miller projection).
- **Game mechanics:** terrain affects conquest cost, separate regions have their own garrisons,
  cut-off territory loses supply and surrenders after a while, attack axes and pincers, boats with
  landings and coastal defense, cities, ports, markets, forts, capturing the capital, alliances,
  non-aggression pacts and betrayal.
- **Three rendering modes:** 2D Canvas as a fallback, a default WebGL2 shader that draws the whole
  map in a single pass, and experimental 3D models of buildings and forests in three.js.

## Tech stack

| Area | Solution |
| --- | --- |
| Server | Node.js (ES modules), Express, `ws` |
| Client | plain JavaScript, no framework and no build step, Canvas 2D, WebGL2 (custom shaders), three.js |
| Network | WebSockets, authoritative server, state delta every tick |
| Hosting | Docker, self-hosted on a Hetzner VPS, HTTPS on a custom domain |

### Architecture

- **Authoritative server.** The server holds and simulates the whole game state (4 ticks per second).
  The client only sends intents (attack, build, diplomacy) and renders what the server broadcasts.
  After each tick everyone gets one message with the hex ownership changes since the last tick
  and the compact state of players, attacks and boats. The full state is sent only on start and
  on reconnect.
- **Shared rules.** All game constants and formulas live in one module (`shared/rules.js`),
  imported by both the server and the client. Tooltips and attack previews in the browser
  therefore compute exactly the same numbers as the server, and a balance change shows up in
  the UI automatically.
- **Performance.** The largest map has over 22,000 hexes; state is kept in typed arrays
  (`Int16Array`, `Int32Array`) and neighbours are precomputed. Attack fronts, regions and supply
  are computed incrementally and cached, so a tick stays short even with many bots.
- **Rendering.** Terrain is drawn once to an offscreen texture. The WebGL2 renderer keeps the state
  of each hex in small data textures (owner, fronts, flashes) and draws the whole map with one
  full-screen shader. The three.js 3D layer uses low-poly models merged into a single geometry and
  instanced trees culled outside the viewport.
- **Balance testing.** Headless simulations of whole bot-only matches measure game length,
  territory over time and the longest tick (`npm test`, `scripts/simulate.js`). Other scripts
  compare attack tactics and statistics of generated maps.

## Deployment

The game runs as a Docker container on a self-hosted Hetzner virtual server, alongside other
services in one `docker compose` stack, behind a reverse proxy with automatic HTTPS certificates.
There is no database: matches live in the memory of a single Node process.

Deployment is handled by `deploy.sh`: it checks that everything is committed and pushed, sends
the commit's contents to the server, builds a new image and restarts the container. It reads the
server address from a local `.deploy.env` file (not in the repository) or from the `DEPLOY_SERVER`
environment variable.

## Running locally

```bash
npm install
npm start          # http://localhost:3000
npm run dev        # same with automatic restart on code changes
npm test           # headless bot-only match simulation (pacing, performance)
```

More scripts:

```bash
node scripts/simulate.js 8 large hard   # [bots] [map size] [difficulty] [map type]
node scripts/axis-duel.js 7 3000 40     # attack axes compared: broad attack, axis, pincer
node scripts/mapstats.js islands medium 20  # island statistics of generated maps
```

For quick play over the internet without deploying, run `npx cloudflared tunnel --url http://localhost:3000`.

## Structure

| File | Purpose |
| --- | --- |
| `shared/rules.js` | all game constants and formulas (shared by server and client) |
| `shared/hex.js` | hex geometry |
| `server/game.js` | authoritative simulation: economy, regions, attacks, boats, supply, diplomacy |
| `server/bot.js` | bot AI |
| `server/map.js` | procedural map generator and world map |
| `server/index.js` | HTTP and WebSocket server, rooms, reconnecting, ping |
| `public/client/main.js` | client state, menu, lobby, HUD, input |
| `public/client/render*.js` | rendering: Canvas 2D, WebGL2, three.js |
| `scripts/` | simulation and analysis scripts |
