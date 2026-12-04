# Hexania

**▶ Hrát: [hexania.zdenekpodany.cz](https://hexania.zdenekpodany.cz/)**

Multiplayerová strategická hra o území v prohlížeči. Hráči a boti se rozšiřují po hexové mapě,
útočí na sousedy, staví budovy a uzavírají spojenectví. Inspirací je Territorial.io, ale Hexania
je pomalejší (zápas trvá 15–25 minut) a má víc strategie: terén, budovy, zásobování, obléhání,
námořní výsadky a diplomacii.

Stačí otevřít odkaz, založit místnost a poslat kód kamarádům, nebo hrát sám proti botům.
Nic se neinstaluje a není potřeba registrace.

## Co hra umí

- **Multiplayer v reálném čase** přes WebSockety: místnosti se 4písmenným kódem, lobby, chat,
  znovupřipojení do běžícího zápasu, zobrazení pingu hráčů.
- **Boti s osobnostmi** (agresor, stavitel, diplomat…) na čtyřech úrovních obtížnosti. Používají
  stejné herní akce jako lidé.
- **Procedurální mapy** (kontinenty, pangea, ostrovy) a mapa světa vygenerovaná ze skutečných
  geografických dat (Natural Earth, Millerova projekce).
- **Herní mechaniky:** terén ovlivňuje cenu dobytí, oddělené oblasti mají vlastní posádky,
  odříznuté území ztrácí zásobování a po čase se vzdá, útočné osy a kleště, lodě s výsadkem
  a pobřežní obranou, města, přístavy, tržiště, pevnosti, dobytí hlavního města, spojenectví,
  pakty o neútočení a zrada.
- **Tři vykreslovací režimy:** 2D Canvas jako záloha, výchozí WebGL2 shader pro celou mapu
  v jednom průchodu a experimentální 3D modely budov a lesů v three.js.

## Technologie

| Oblast | Řešení |
| --- | --- |
| Server | Node.js (ES moduly), Express, `ws` |
| Klient | čistý JavaScript bez frameworku a bez build kroku, Canvas 2D, WebGL2 (vlastní shadery), three.js |
| Síť | WebSockety, autoritativní server, delta stavu každý tick |
| Provoz | Docker, self-hosted na vlastním VPS u Hetzneru, HTTPS na vlastní doméně |

### Architektura

- **Autoritativní server.** Veškerý stav hry drží a simuluje server (4 ticky za sekundu).
  Klient posílá jen záměry (útok, stavba, diplomacie) a vykresluje to, co server rozešle.
  Po každém ticku jde všem jedna zpráva se změnami vlastnictví hexů od minulého ticku
  a kompaktním stavem hráčů, útoků a lodí. Celý stav se posílá jen při startu a znovupřipojení.
- **Sdílená pravidla.** Všechny herní konstanty a vzorce jsou v jednom modulu
  (`shared/rules.js`), který importuje server i klient. Tooltipy a náhledy útoku v prohlížeči
  proto počítají přesně stejná čísla jako server a změna balancu se do UI promítne sama.
- **Výkon.** Největší mapa má přes 22 000 hexů, stav je v typovaných polích (`Int16Array`,
  `Int32Array`) a sousedství je předpočítané. Fronta útoku, regiony a zásobování se počítají
  inkrementálně a s cache, aby tick zůstal krátký i s mnoha boty.
- **Vykreslování.** Terén se kreslí jednou do offscreen textury. WebGL2 renderer drží stav
  každého hexu v malých datových texturách (vlastník, fronty, záblesky) a celou mapu kreslí
  jedním fullscreen shaderem. 3D vrstva v three.js používá low-poly modely sloučené do jedné
  geometrie a instancované stromy s ořezem mimo výřez.
- **Testování balancu.** Headless simulace celých zápasů jen s boty měří délku hry, vývoj
  území a nejdelší tick (`npm test`, `scripts/simulate.js`). Další skripty porovnávají útočné
  taktiky a statistiky generovaných map.

## Provoz

Hra běží jako Docker kontejner na vlastním (self-hosted) virtuálním serveru u Hetzneru,
vedle dalších služeb v jednom `docker compose` stacku, za reverzní proxy s automatickým
HTTPS certifikátem. Hra nemá databázi: zápasy žijí v paměti jediného Node procesu.

Nasazení obstarává skript `deploy.sh`: ověří, že je vše commitnuté a pushnuté, pošle obsah
commitu na server, sestaví nový image a restartuje kontejner. Adresu serveru čte z lokálního
souboru `.deploy.env` (není v repozitáři) nebo z proměnné prostředí `DEPLOY_SERVER`.

## Spuštění lokálně

```bash
npm install
npm start          # http://localhost:3000
npm run dev        # totéž s automatickým restartem po změně kódu
npm test           # headless simulace zápasu jen s boty (tempo, výkon)
```

Další skripty:

```bash
node scripts/simulate.js 8 large hard   # [boti] [velikost mapy] [obtížnost] [typ mapy]
node scripts/axis-duel.js 7 3000 40     # porovnání útočných os: plošný útok, osa, kleště
node scripts/mapstats.js islands medium 20  # statistiky ostrovů na generovaných mapách
```

Pro rychlé hraní přes internet bez nasazení stačí `npx cloudflared tunnel --url http://localhost:3000`.

## Struktura

| Soubor | Účel |
| --- | --- |
| `shared/rules.js` | všechny herní konstanty a vzorce (sdílí je server i klient) |
| `shared/hex.js` | hexová geometrie |
| `server/game.js` | autoritativní simulace: ekonomika, regiony, útoky, lodě, zásobování, diplomacie |
| `server/bot.js` | AI botů |
| `server/map.js` | procedurální generátor map a mapa světa |
| `server/index.js` | HTTP a WebSocket server, místnosti, znovupřipojení, ping |
| `public/client/main.js` | stav klienta, menu, lobby, HUD, ovládání |
| `public/client/render*.js` | vykreslování: Canvas 2D, WebGL2, three.js |
| `scripts/` | simulace a analytické skripty |
