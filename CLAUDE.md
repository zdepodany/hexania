# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Hexania is a multiplayer browser strategy game inspired by Territorial.io, but slower (target match length is 15–25 min on a medium map), with a clearer UI and more strategic depth (terrain, buildings, diplomacy, income split). All UI text, comments and in-game messages are in **Czech**; keep new strings in Czech.

## Commands

```bash
npm install
npm start                                 # server + static client on http://localhost:3000 (PORT env overrides)
npm run dev                               # same with node --watch auto-restart
npm test                                  # headless bot-only match: prints land share per minute, game length, max tick time
node scripts/simulate.js 8 large hard     # args: [bots] [small|medium|large|huge] [easy|normal|hard|extreme] [continents|pangea|islands|world]
node scripts/axis-duel.js 7 3000 40       # attack axes balance: broad vs axis vs pincer, args: [seed] [troops] [seconds]
node scripts/mapstats.js islands medium 20 # island statistics of generated maps, args: [type] [size] [seeds]
node scripts/build-world-mask.js land-50m.json  # regenerates server/world-mask.js (land mask of the "world" map) from Natural Earth TopoJSON
```

There is no build step, bundler, linter or unit-test framework. Use `node --check <file>` to syntax-check both server and client modules. Balance changes should be validated by running `scripts/simulate.js` several times, because the length of a match varies a lot between runs.

## Architecture

**Server-authoritative simulation.** `server/game.js` (`Game` class) owns all state and runs at 4 ticks/s (`R.TICK_MS`). Clients only send intents and render what the server broadcasts. Game intents go through `Game.command`: `spawn`, `ready`, `attack`, `cancel`, `build`, `sell`, `split`, `ally`, `decline`, `unally`, `pact`, `pactDecline`, `unpact`, `donate`. Room-level messages are handled in `index.js`: `hello`, `profile`, `settings`, `start`, `lobby`, `pause`, `leave`, `cheats`, `chat`.

After each tick the server sends one `tick` message to everyone. It carries changes since the last tick (`ch` = flat `[hexIndex, owner, …]`, `bch` = building changes) plus the full compact state of every player, attack and boat. `init` carries the full map and state; it is sent on game start and on reconnect. Other server messages:
- From the game: `event` (log line or toast), `clash`, `over`.
- From `index.js`: `room`, `chat`, `chatlog`, `error`, `ping`.

**Phases.** `spawn` (each human clicks a start, at least `R.SPAWN_MIN_DIST` from others, then sends `ready`), then `play`, then `over`. Pause (`pause`) is allowed only when a single human plays against bots (`canPause`). A disconnected player is marked `away` (`aw` on the client).

**Shared rules are the single source of truth.** `shared/rules.js` contains every balance constant (`R`) and formula (`hexCost`, `production`, `maxTroops`, `defTarget`, `buildError`, `fortCovered`, `attackRate`). The server imports it via relative path; the client imports the same file as `/shared/rules.js`, served by Express. The client uses these functions to show exact cost and hex-count estimates in tooltips, so a formula change automatically updates the UI. Never duplicate game math in client code.

**Hex grid.** Hexes are pointy-top in odd-r offset layout, and a hex is addressed by a single integer `i = row * w + col`. Neighbours come from a precomputed `nb` Int32Array (`nb[i*6+d]`, -1 means off-map), built by `buildNeighbors` in `shared/hex.js`. The edge between a hex and its neighbour in direction `d` lies between the corners in `EDGE_CORNERS[d]`. Ownership is an `Int16Array` where -1 means neutral; water is decided by terrain, not by owner.

**Core mechanics (in `game.js`):**
- Regions (design: `docs/navrh-b-armady-oblasti.md`): every connected piece of a player's land is a region with its own garrison. `computeRegions` in rules.js gives each owned hex a region id (smallest hex index of the region), so the client gets the same ids from `owner`. The server keeps `this.region` and `this.regs` (id → `{ o, size, troops, inc, city, port, fort }`, income and buildings counted only for supplied hexes). `setOwner` updates them roughly between rebuilds. `rebuildRegions` runs at the start and end of each tick when ownership changed and keeps troops: each hex takes an equal share of its old region's garrison, so a split divides troops by size and a merge adds them up. `p.troops` is the sum of the garrisons; change garrisons only through `addTroops(r, x)`.
  - Defense: `costOf(i)` uses the density of the hex's region (`densityAt`). Defender losses (`loseDefender`: conquest, siege surrender) come out of that region only.
  - Economy: total production is computed as before. Its income part is split between regions by their share of supplied income; cities, ports and forts add to their own region; `BASE_PROD` goes to the seat region (`seatRegion`: capital or temporary seat `p.seat` from `updateSupply`). The troop cap stays empire-wide (`maxTroops`), so a single-region player gets exactly the old numbers.
  - An attack takes the slider percentage from the garrison of its source region (`attackHome` in rules.js: the region with the longest contact with the target front segment; an axis uses the region of its start; a boat uses the region of its port) and remembers `at.home`. Leftover troops stay where the attack ended (region of `at.last`, else `at.home`, else the seat region).
  - Boats carry at most `boatCapacity(supplied ports of the source region)` (`R.BOAT_CAP_BASE + R.BOAT_CAP_PORT × ports`). `attack` on an own coastal hex of another region is a troop transfer by boat; `landBoat` adds the troops to the region where they land. `donate` goes from seat region to seat region.
  - Landing penalty: a boat landing on a player's hex, and its beachhead attack (`at.beach`, sent to clients as `bh`), pay `landingMult` (rules.js) on player hexes within `R.LANDING_R` of the landing hex: ×`LANDING_MULT`, or ×`LANDING_FORT_MULT` on top of the fort cost when a military base covers the hex (coastal defense). Neutral land and cut hexes have no coastal defense. Bots prefer coasts without a base.
  - Clients get `rg` (flat `[regionId, troops, …]`) per player and compute regions themselves in `refreshRegions` (main.js). Tooltips, the conquest preview and the front-strength colors use region garrisons. The name label stands in the capital region with its garrison; other regions get their own troop label (`regLabels` in render.js).
  - Bots work per region: they attack only with the garrison of the region that touches the target, sail from the strongest region with a port, and reinforce weak coastal regions that touch an enemy.
- An attack moves troops from a region garrison into an attack object aimed at a *target owner* (a player id or -1 for neutral) and a *target hex*.
- Every tick `processAttack` recomputes the front: target-owned hexes adjacent to the attacker, split into connected segments by `frontSegments` in rules.js (front hexes within distance 2 belong to one segment, so another continent, a sea or a wider neutral gap makes a separate segment). An attack only advances on its own segment: the one nearest to `attackAnchor` (where it last advanced, else the axis start or the target), recomputed at the start of each tick into `at.seg`. Only segments touching the region where the attack stands count (`regionSegments`; region of `at.last`, else `at.home`), so an attack that has conquered everything on its continent ends there instead of moving to a front elsewhere on the map. It conquers `attackRate(segment)` hexes, ordered by distance to the target hex plus a terrain-cost weight and a fixed per-hex jitter (`frontJitter`, no randomness). Each hex costs `costOf(i)` troops. A click merges into a running broad attack only on the same segment; elsewhere it starts a new one (a boat landing therefore stays a separate beachhead attack). The client's conquest preview uses the same segment logic.
- An attack ends when it runs out of troops or front; its remaining troops stay in the region where it ended.
- Attack axes: an attack with `from >= 0` (client drags from own land in attack mode, intent `attack` with `from`) only conquers front hexes within `R.AXIS_WIDTH` of the segment `from`→`target` (`inAxis` in rules.js). Once the target hex is taken or the corridor has no front, `broadenAttack` turns it into a normal broad attack (merging into an existing one). A player can have several axes against the same owner; clicks still merge into the broad attack of that segment. Fronts are cached per (attacker, target) pair for one tick in `frontOf` and the cache is cleared after attack processing, so intents always see the current front. Inside the corridor `axisPriority` orders hexes as a wedge (flanks catch up before the tip advances), so an axis is a ~3-hex spear, not a 1-hex needle. Axis hexes of players cost `R.AXIS_COST`×. Speed comes from the length of the attack's front segment (`attackRate(local.length, n)`) and is split between the `n` attacks on the same segment, so axes direct the push but don't speed it up. `scripts/axis-duel.js [seed] [troops] [secs]` compares broad attack vs one axis vs a pincer on an identical deterministic setup.
- If two players attack each other, the attacks cancel out at creation (`createAttack`).
- `setOwner` is the only way to change ownership. It maintains `land`, `incomeSum` and building counts, triggers elimination and capital loss (`loseCapital`), and marks supply dirty.
- Supply: `updateSupply` (≤ 1×/s) BFSes from each player's capital; unreached own hexes form pockets (`this.pockets`, `this.cut`). Cut hexes give no income, no defense bonus and no military-base cover (`hexCost(..., cut)`); encircled pockets surrender after `siegeTime` in `resolveSieges`. Pockets go to clients as `pk` only when they change.
- Capital city: `claimSpawn` puts building `CAPITAL_ID` (7; `CAPITAL_WALLED_ID` 8 after `walls`, cost `R.CAPITAL_WALL_COST`) on the capital hex. It covers `capitalFootprint` (the hex and its land neighbours without sites), has no economic effect, isn't counted in `counts`, stays standing when captured (owner = owner of the centre), and can't be sold. `buildError` forbids building within distance 2 of its centre (`capitalOf`, `nearCapital`); a start can't be on a site. `buildingAnchor`/`buildingFootprint` resolve any hex of a city or capital to its anchor and hexes. Walled capitals cover their hexes in `fortCovered`. The client draws it as a 7-hex city with a palace on the centre (`PALACE`, `palaceItems` in 2D, `addPalace` in 3D); there is no crown icon on the map.
- Capital: `p.capital` never moves. If an enemy owns it (`capLost`), the owner has ×`CAPITAL_LOSS_PROD` production and zero defense until retaking it; supply is meanwhile computed from a temporary seat (`pickCapital`).
- Boats: `launchBoat` takes its route from `boatRoute` in rules.js, a BFS over water from the chosen port or from all of the player's ports (for a transfer, ports in the target's own region are skipped). It returns `{ path, home }`, or null when the target can't be reached. The client calls the same function to pick the port, show the number of troops and draw the route preview. On landing, the boat captures the landing hex and becomes a normal attack. At most `R.MAX_BOATS` boats per player can be at sea.
- Diplomacy:
  - Alliance (`ally`/`decline`/`unally`).
  - Non-aggression pact (`pact`/`pactDecline`/`unpact`). A cancelled pact still holds for `R.PACT_NOTICE_S`, and bots keep at most `R.MAX_PACTS` pacts.
  - Truce: `R.TRUCE_S` after an alliance ends.
  - `peaceReason` blocks attacks during any of these. Attacking someone soon after breaking an alliance with them is a betrayal (`checkBetrayal`): `traitorUntil`, `betrayals`, `tu`/`bt` on the client.
- Sites (`SITES` in rules.js, placed by the map generator): gold mine, shrine (troop cap).
- Bot personalities: `PERSONALITIES` (aggressor, builder, diplomat, …).

**Rooms and networking (`server/index.js`).**
- Rooms have 4-letter codes and hold members identified by a client-generated token stored in localStorage.
- Reconnecting with the same token reattaches the member to the running game, and the server re-sends `init`.
- `member.pid` maps a room member to a game player id; -1 means spectator.
- The game talks back through the `emit(pid | null, msg)` callback (`null` broadcasts to everyone). Events for bots are dropped.
- Ping: every `PING_MS` (2 s) the server sends a WebSocket-level ping to every member. Browsers answer it automatically, and the smoothed RTT is stored in `member.rtt`. For running games the server broadcasts a `ping` message (`list` = flat `[pid, ms, …]`), which the client shows in the player list.
- Test cheats (`CHEATS.md`) are typed into chat. `index.js` intercepts them when the host enabled `room.cheats` and replies only to the sender. `room.cheats` is kept out of `settings`; it is sent to all members in `room` messages, but only the host can toggle it.

**Bots (`server/bot.js`)** run in-process inside `Game.tick` and call the same public methods as humans, e.g. `launchAttack`, `build`, `proposeAlly`. Human alliance offers to a bot are answered with a delay through `pendingAlly`.

**Maps (`server/map.js`).** `generateMap` builds the map types continents, pangea, islands and world from a seeded `mulberry32`, and places sites. The world map comes from real geography:
- `server/world.js`: mountain ranges, deserts and forests.
- `server/world-mask.js`: generated land mask; do not edit by hand.
- `server/world-proj.js`: Miller projection.

**Client (`public/client/`, vanilla ES modules, no framework):**
- `main.js` holds the client state object `G`, the menu/lobby/HUD, input handling and tooltips.
- Mouse modes (`G.mode`):
  - `select` is the default: a click selects a player, or a hex with actions. A click on an own port switches to `attack` with that port selected (`G.port`).
  - `attack` (E): click or drag an axis. With a port selected, the click sends a boat from that port.
  - Build modes `city`/`fort`/`port`/`market`.
  - A click on an own building (in `select`) opens its action panel (`renderHexAct`); every building can be sold there for `sellValue` (rules.js: `R.SELL_SHARE` of the price to rebuild it right now, so sell + rebuild never profits). The sell button needs two clicks (`G.sellArm`). A click on an own port also opens the panel while switching to `attack`.
  - After an action the mode returns to `select`; holding Shift keeps it.
- Hover:
  - `tooltipHtml(i)` always runs, even when the tooltip is hidden. It sets `G.hoverAct` (cursor: `attack`/`boat`/`bad`), `G.hoverSend` (troops a click would send), `G.previewOn` (conquest preview). `updateTooltip` adds `G.hoverRoute` (boat route preview drawn by `drawRoute` in render.js).
  - The tooltip setting `gfx.tips` has three levels: `off`; `compact` (the default: only a troops chip next to the cursor in attack mode); `on` (full tooltip). Further compact variants should branch in `updateTooltip`.
- Player list (`#scoreboard`): a centered overlay shown while Tab is held (`sb.held`), or pinned with the players button (`sb.pinned`, closed by Esc). It is rendered by `renderScoreboard` only while visible. Columns: rank, name and badges, land, troops, defense, ping (`pingCell`). Alliance arcs are drawn by `renderAllyLinks`. The right panel `#side` holds only alliance requests, the selected player's detail and running attacks.
- Icons: the game UI uses custom SVG icons (`<symbol>`s in `index.html`, map icons in `map-icons.js`, building scenes in `scenes.js`), not emoji. Emoji in `rules.js` serve only as keys for these icons. Emoji are fine in server event messages and chat.
- `render.js`:
  - Terrain is drawn once to an offscreen canvas.
  - The owner overlay (fills, borders, name-label positions) is redrawn to a second offscreen canvas only when `ownersDirty` is set.
  - Each frame composites both layers and then draws flashes, buildings, boats, labels and hover previews.
  - `ownersVersion` increments on each owner redraw; `minimap.js` uses it to know when to rebuild its base image.
  - `draw()` is split into `drawMap` (the map surface) and `drawObjects` (icons, text, boats, effects, alerts).
  - Military base zones: `syncForts` computes the cover level per hex (like `fortCovered`, capped at `FORT_MAX`, 0 on cut hexes) and rebuilds the cached paths (`buildFortPaths`) only when `G.ownerVer`/`G.buildVer`/`G.pockets` change. The map layer adds a lighter tint per level and a thin line where the level rises (`drawForts` in 2D, channel `b` of `uHex` in the shader). The crenellated wall on the zone's outer edge is fake 3D drawn by `drawWalls` in `drawObjects` for both renderers: oblique prisms (top + south-facing sides in a few shades + drop shadow), flat below `WALL_3D_ZOOM`. Waving banners in the owner's color stand on the walls, at least `BANNER_GAP` hexes apart (`drawBanners`, wave via `renderer.wave()`). The fort building itself is drawn in the same style by `drawFort3D` (helpers `prism3D`, `pyramid3D`, `drawFlag`; parts sorted back to front by footprint y); below `WALL_3D_ZOOM` it falls back to the painted scene sprite. Cities use the same style (`drawCity3D`: `cityLayout`, `drawHouse3D`, church with a steeple, `drawTree3D`; roofs are tinted toward the owner's color).
  - **Fake 3D model style (2D fallback; new models are made in real 3D first, see "Real 3D model style" below):** oblique projection (world point (x, y, z) is drawn at (x, y − z), so height goes straight up on screen), light from the upper left, stone sides shaded by `sideShade`/`WALL_SIDES` (or `SIDE_LIGHT` × own color via `prism3D(..., side)`), thin `WALL_LINE` outlines, parts sorted back to front by footprint y. Rectangular parts (houses, keeps, steeples, chimneys) are rotated 45° so a corner points at the viewer and two lit faces are visible (see the fort's keep and `drawHouse3D`); hexagonal parts are pointy-top like the map. Owner color goes on roofs, banners and a ground ring. Below `WALL_3D_ZOOM` fall back to the painted sprite.
- `render-gl.js` (`GLRenderer extends Renderer`) is the default and replaces `drawMap` with one WebGL2 full-screen shader pass:
  - It sits on its own `#map-gl` canvas under `#map`, which stays a transparent 2D overlay for `drawObjects` and receives all input.
  - Per-hex state lives in small data textures (one texel = one hex): owner + flags (`uHex`), packed front-edge classes (`uFront`) and flash times (`uFlash`). The terrain is drawn once by the 2D code and uploaded as a mipmapped texture.
  - Change map visuals in both renderers, or in the shader only if the 2D path is being retired.
  - `?gl=0` in the URL, or a missing WebGL2, falls back to the 2D `Renderer`. The renderer handles WebGL context loss and restore.
- `render-3d.js` (`Scene3D`, experimental, the chosen direction for map models) draws forts, cities (including the capital's palace), markets, ports, gold mines, shrines, zone walls and banners as real 3D meshes with three.js:
  - It is opt-in. The main-menu button `#three-toggle` or `?three=1`/`?three=0` sets `hx_three` in localStorage. It works only on top of `GLRenderer` and is loaded by dynamic import, so three.js is not downloaded otherwise.
  - three.js is the npm dependency `three`, served from `node_modules/three/build` at `/vendor/three` and mapped by an importmap in `index.html`.
  - It draws on its own `#map-3d` canvas between `#map-gl` and `#map`. The camera reuses the 2D oblique projection (screen = (x, y − z) × zoom, depth grows toward the viewer), so models sit exactly where the fake 3D drew them. Three.js coordinates are X = x, Y = −y, Z = height. Lighting and shadows are real; the shadow camera covers only the viewport.
  - Geometry is merged into one mesh plus outline lines and rebuilt only when a signature of the fort levels, forts and cities changes. Banners are rebuilt every frame.
  - While it draws (`renderer.s3dOn`, zoom ≥ `WALL_3D_ZOOM`), the 2D overlay skips its walls, forts, cities, markets and ports (`IN_3D`). A port (`addPort`) turns toward the sea (`seaDir`: the water edge closest to the mean of all water edges); on a hex with a zone wall its land part shrinks like the market, and the quay is dropped when the wall runs along the sea edge.
  - The market (`addMarket`: half-timbered merchant hall on an arcade `addMarketHall`, striped stalls `addStall`, well, barrels, crates, tree) is scaled down as a whole on a hex with a zone wall (`wallScale(host, i, MARKET_PTS)`, using `wallNormals` and `WALL_LIMIT` from render.js) so it keeps clear of the wall. It gives only gold (`R.MARKET_GOLD`), no troops.
  - The gold mine site (`addMine`: low-poly rock hill and crag built with `Mesher.loft`, gold veins, stone adit with timber frame and lantern, rails with a cart full of gold, gold pile, boulders, pickaxe via `addBeam`) is drawn from `G.siteList`; the ground ring is the owner's color or `SITE_NEUTRAL`, the banner on the peak only when owned. It shrinks with `wallScale(host, i, MINE_PTS)`. The shrine site (`addShrine`: hall on a stone plinth with red posts and a hipped roof with raised eave corners in the owner's tone, paved path with a torii gate, stone lanterns, sakura and tree) lays everything out in a frame rotated 45° (`uv`), path toward the lower left; banner on the ridge only when owned; shrinks with `wallScale(host, i, SHRINE_PTS)`. The 2D overlay skips mine and shrine scenes while `s3dOn` (`SITE_3D`).
  - Forests: tree positions come from `forestTrees` in render.js (shared with the 2D painted forest). Trees are a few unit models (`treeGeometries`: 3 broadleaf, 2 pine) drawn as `InstancedMesh`es in blocks of `FOREST_CHUNK`² hexes. `buildForest` runs once per map; `placeForest` (on signature change) skips hexes of 3D buildings/sites and pushes trees away from zone walls, re-uploading only changed blocks; `cullForest` hides blocks outside the viewport, so they are not drawn into the shadow map either. While 3D draws, `GLRenderer` samples a second terrain texture without painted trees (`drawTerrain(true)`, forest floor `FOREST_FLOOR`), created lazily on the first zoom-in (`uploadFlatTerrain`, `Scene3D.flatForest`).
  - Wall footprints come from `buildFortPaths` (`fortPaths.feet`/`teeth`). City layouts come from `cityLayoutFit`, which pushes buildings away from hex edges with a wall and drops ones that then overlap; the 2D city uses it too.
  - **Real 3D model style (keep it for every new map model):**
    - Look: low-poly, flat-shaded, no textures, only vertex colors. Light and shadows come from the scene (sun from the upper left, shadows fall to the lower right), so never bake shading into colors the way the 2D `sideShade` does. Thin dark outlines come automatically from `Mesher.prism`/`pyramid`.
    - Build models with the `Mesher` helpers in `render-3d.js`, all in game coordinates (x, y) plus height:
      - `prism(footprint, base, h, top, side)` for walls, bodies and merlons.
      - `pyramid` for tower and steeple roofs.
      - `blob` for tree crowns.
      - `flat(pts, z, color)` for ground layers.
      - `poly(pts3, color, out)` for details such as windows, doors and gates. Place details 0.06 in front of the face and pass the outward hint `out`.
      - Write each model as an `addX(m, …)` function next to `addFort`/`addCity`/`addHouse`.
    - Shapes: rectangular parts (houses, keeps, steeples, chimneys) are rotated 45° so a corner points at the viewer and two faces are visible. Hexagonal parts are pointy-top like the map. Footprints must be convex.
    - Scale: hex radius `S` = 14. Walls are 3.4 high, merlons 2, houses about 3 plus a 2 roof, the keep 10.5, a steeple 9.5 plus a 5 roof. Models stay inside their hex.
    - Model size and proportions come from the 2D constants in `render.js` (export and reuse them), so the 2D fallback below `WALL_3D_ZOOM` matches.
    - Palette:
      - stone: `WALL_TOP` tops, `STONE_SIDE` sides, `MERLON_TOP` merlons and walkways
      - plaster: `CITY_PLASTER`, `#f4ecd8`
      - windows: `#3a3440`/`#2c2a33`
      - wood and poles: `#4a3a28`; doors: `#6b4426`
      - gold: `#e8c24a`
      - foliage: `#4f8a3c`/`#6aa84f`
      - paving and earth: `#d6c9a2`/`#b6a77f`/`#cdbf98`
    - Owner color:
      - Full owner color goes on tower and steeple roofs, banners and a ground ring around the building.
      - Tiled roofs are mixed 50 % with `CITY_ROOF` via `mixHex`.
    - Ground layers use small z offsets so they never z-fight: owner ring 0.02, ground 0.03, inner paving 0.05, roads 0.05+.
    - Variation is deterministic per hex (`hash(i)`, seeded layouts like `cityLayout`), never `Math.random`.
    - Buildings on a hex with a zone wall must keep clear of the wall (wall-aware layout like `cityLayoutFit`).
    - Static parts go into the merged mesh. Make sure a change to the model's inputs changes `signature()`, otherwise it is not rebuilt.
    - Animated parts (banners, later smoke) are rebuilt every frame in their own geometry. They must stand still when `renderer.fx` is off.
- Graphics settings (`gfx` in `main.js`, saved to localStorage as `hx_gfx`, modal `#gfx`):
  - Presets: high, medium, low, or custom. The individual options are:
    - render pixel-ratio cap
    - FPS cap
    - front display (`glow` / `lines` / `off`, also toggled by the B key)
    - effects (`renderer.fx`)
    - hex tooltip (`tips`: `off` / `compact` / `on`; not part of the presets)
    - WebGL vs 2D (takes effect after a reload)
  - `autoQuality` steps the preset down after 10 s below ⅔ of the FPS cap.
  - New animations should use `renderer.wave()` and respect `renderer.fx`, so that reduced effects stop them.
- HUD panels are re-rendered every tick. Use `setHTML` (string-diffed) to avoid needless DOM churn.
  - Buttons inside tick-refreshed panels use a delegated `pointerdown` handler on `[data-act]` elements. A `click` would be lost when the element gets replaced between mousedown and mouseup.
  - Anything with a CSS entry animation must not be rebuilt every tick. `renderAllyPopup` keys its rebuild on the set of pending requests and updates only the live numbers.

## Deployment notes (from README)

The game keeps all state in process memory, so it needs a single long-running Node process with WebSocket support (e.g. Render, Railway, Fly.io; start command `npm start`). For quick play over the internet, run `npx cloudflared tunnel --url http://localhost:3000`.
