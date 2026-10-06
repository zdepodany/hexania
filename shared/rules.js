// Pravidla a konstanty sdílené serverem i klientem.
// Klient z nich počítá odhady v tooltipu, takže vždy odpovídají tomu, co spočítá server.

export const T = { WATER: 0, PLAINS: 1, FOREST: 2, HILLS: 3, MOUNTAIN: 4, DESERT: 5, RIVER: 6 };

// cost = násobitel ceny dobytí, income = příspěvek k produkci
export const TERRAIN = [
  { name: 'Moře', cost: 0, income: 0, color: '#2c5f8a', desc: 'Neprůchodné. Přes moře se dostaneš jen lodí z přístavu.' },
  { name: 'Pláně', cost: 1, income: 1, color: '#a8c66c', desc: 'Snadno se dobývá, dobrý příjem.' },
  { name: 'Les', cost: 1.5, income: 0.7, color: '#5e9447', desc: 'Dobytí stojí 1,5× víc.' },
  { name: 'Kopce', cost: 2, income: 0.6, color: '#b89d68', desc: 'Dobytí stojí 2× víc.' },
  { name: 'Hory', cost: 3, income: 0.25, color: '#8f8781', desc: 'Dobytí stojí 3× víc. Přirozená hradba.' },
  { name: 'Poušť', cost: 1, income: 0.3, color: '#dccb8e', desc: 'Levná na dobytí, ale skoro nic nevynáší.' },
  { name: 'Řeka', cost: 1.8, income: 1.6, color: '#74b6c4', desc: 'Úrodná – nejvyšší příjem. Útok přes řeku je dražší.' },
];

export const BUILDINGS = {
  city: { id: 1, name: 'Město', icon: '🏘️', baseCost: 150, grow: 0.6, desc: '+6 produkce/s, +1 zlato/s a +300 k maximu vojáků.' },
  fort: { id: 2, name: 'Vojenská základna', acc: 'vojenskou základnu', icon: '🏰', baseCost: 120, grow: 0.4, desc: '+3 vojáci/s. Tvé hexy do vzdálenosti 2 se brání 2× lépe; překrývající se základny se sčítají (každá další +50 %, max 3×).' },
  port: { id: 3, name: 'Přístav', icon: '⚓', baseCost: 100, grow: 0.5, desc: '+4 produkce/s a +1 zlato/s (obchod). Na pobřeží, umožní posílat lodě s vojáky přes moře.' },
  factory: { id: 4, name: 'Továrna', acc: 'továrnu', icon: '🏭', baseCost: 170, grow: 0.7, desc: '+1,5 zlata/s a +1,5 vojáka/s navíc, nezávisle na rozdělení produkce.' },
};
export const BUILDING_BY_ID = [null, 'city', 'fort', 'port', 'factory'];

// Zajímavá místa: generují se s mapou, nedají se postavit ani zbořit a patří tomu, kdo drží jejich hex.
export const SITES = {
  mine: { id: 1, name: 'Zlatý důl', icon: '⛏️', desc: '+1,2 zlata/s navíc, nezávisle na rozdělení produkce.' },
  shrine: { id: 2, name: 'Svatyně', icon: '⛩️', desc: '+15 % k maximu vojáků.' },
  pass: { id: 3, name: 'Průsmyk', icon: '⛰️', desc: 'Jediná levná cesta přes hory. Kdo ho drží, brání ho jako vojenskou základnou (×2, sčítá se se základnami v okolí).' },
};
export const SITE_BY_ID = [null, 'mine', 'shrine', 'pass'];

// Povahy botů: server podle nich řídí chování, klient je jen zobrazuje.
export const PERSONALITIES = {
  aggressor: { name: 'Agresor', icon: '⚔️', desc: 'Útočí brzy a často, málo staví, aliance skoro nepřijímá a rád zradí.' },
  builder: { name: 'Budovatel', icon: '🏗️', desc: 'Šetří, staví města, továrny a základny a útočí, až když má převahu.' },
  diplomat: { name: 'Diplomat', icon: '🕊️', desc: 'Sám nabízí aliance, ochotně je přijímá a spojence nezradí.' },
};

export const PLAYER_COLORS = [
  '#e53935', '#1e63d6', '#fdd835', '#8e24aa', '#fb8c00', '#00bcd4',
  '#ec407a', '#2e7d32', '#6d4c41', '#eceff1', '#37474f', '#00897b',
  '#283593', '#c0ca33', '#b39ddb', '#ff8a65', '#4dd0e1', '#ad1457',
];

export const SPEEDS = { slow: 0.75, normal: 1, fast: 1.35 };

export const R = {
  TICK_MS: 250,

  // Produkce za sekundu = BASE_PROD + (součet příjmů hexů)^PROD_EXP * PROD_PER_INCOME + města * CITY_PROD + přístavy * PORT_PROD
  BASE_PROD: 3,
  PROD_PER_INCOME: 0.6,
  PROD_EXP: 0.8, // klesající výnosy velkých říší (brzdí sněhovou kouli)
  CITY_PROD: 6,
  PORT_PROD: 4,

  // Maximum vojáků
  BASE_MAX: 150,
  MAX_PER_HEX: 10,
  CITY_MAX: 300,
  CITY_GOLD: 1, // zlata za sekundu z každého zásobovaného města
  PORT_GOLD: 1, // zlata za sekundu z každého zásobovaného přístavu
  INTEREST: 0.0025, // úrok z vojáků za sekundu (odměna za šetření)

  GOLD_RATE: 0.45, // zlato za jednotku produkce
  DEF_RATE: 1, // body opevnění za jednotku produkce
  DEF_PER_HEX: 4, // kolik bodů opevnění se dá na jeden hex území nastřádat
  DEF_PER_FRONT: 12, // kolik bodů opevnění potřebuje jeden hex fronty (hranice s jiným hráčem) na plnou obranu
  DEF_BASE: 40,
  DEF_DECAY: 0.005, // opevnění se pomalu rozpadá
  DEF_MAX_BONUS: 0.8, // max +80 % k ceně útoku na tebe

  // Cena dobytí hexu
  NEUTRAL_MULT: 2.8, // obsazení neutrální země (nikdo ji nebrání, takže je levné)
  ATTACK_BASE: 5,
  DENSITY_MULT: 1.4, // jak moc zdražují útok vojáci obránce (na hex)
  DEF_LOSS: 0.9, // kolik vojáků (× hustota) obránce ztratí za každý ztracený hex
  // Vojenská základna (v kódu 'fort')
  FORT_MULT: 2, // první základna (nebo průsmyk) zdvojnásobí cenu dobytí
  FORT_STACK: 0.5, // každá další překrývající se základna přidá +50 %
  FORT_MAX: 3, // počítají se nejvýš 3 základny (tj. max ×3)
  FORT_TROOPS: 3, // vojáků za sekundu z každé zásobované základny

  START_TROOPS: 300,
  START_GOLD: 120,
  SPAWN_RADIUS: 2,
  SPAWN_MIN_DIST: 6,
  READY_COUNTDOWN: 3, // s od chvíle, kdy jsou všichni připraveni, do začátku hry

  BOAT_SPEED: 0.8, // hexů za tick
  MAX_BOATS: 3,
  TRUCE_S: 20, // příměří po zrušení aliance
  MAX_PACTS: 3, // kolik paktů o neútočení bot nejvýš uzavře
  PACT_NOTICE_S: 30, // vypovězený pakt platí ještě tak dlouho
  OFFER_COOLDOWN_S: 45, // po odmítnutí nabídky aliance/paktu ji lze témuž hráči poslat znovu až po této době
  BETRAY_WINDOW_S: 45, // útok do té doby po skončení příměří (po zrušení aliance) se počítá jako zrada
  TRAITOR_S: 180, // jak dlouho visí na zrádci označení

  HISTORY_S: 5, // jak často se ukládá vzorek pro graf na konci hry

  // Hlavní město a zásobování
  CAPITAL_LOSS_S: 60, // jak dlouho trvá postih po ztrátě hlavního města
  CAPITAL_LOSS_PROD: 0.5, // násobitel produkce během postihu
  CAPITAL_DEF_LOSS: 0.6, // jaká část bodů opevnění se při ztrátě hlavního města rozpadne
  SIEGE_S: 10, // odpočet, než se obklíčená kapsa vzdá…
  SIEGE_PER_HEX_S: 0.4, // …plus tolik za každý její hex
  SIEGE_MAX_S: 45,

  // Zajímavá místa
  MINE_GOLD: 1.2, // zlata za sekundu z každého zásobovaného dolu
  SHRINE_MAX: 0.15, // +15 % k maximu vojáků za každou svatyni

  // Továrna
  FACTORY_GOLD: 1.5, // zlata za sekundu z každé zásobované továrny
  FACTORY_TROOPS: 1.5, // vojáků za sekundu z každé zásobované továrny

  // Střet útoku s protiútokem: přeživší útok se na chvíli zpomalí
  CLASH_SLOW_MIN: 0.05, // menší ztráta (podíl síly útoku) nezpomalí nic – proti spamu drobných protiútoků
  CLASH_SLOW_PER: 2.5, // zpomalení = podíl zničené síly × tohle…
  CLASH_SLOW_MAX: 0.6, // …nejvýš o 60 %
  CLASH_SLOW_S: 3, // zpomalení během téhle doby lineárně odezní
};

/** Pořadí dobývání hexů na frontě: nižší = dřív. Útok míří k cíli a upřednostňuje levný terén. */
export function frontPriority(dist, terrain) {
  return dist + (TERRAIN[terrain].cost - 1) * 1.5;
}

/** Počáteční zpomalení útoku (0–1), který při střetu přišel o `destroyed` ze síly `strength`. */
export function clashSlow(destroyed, strength) {
  const ratio = strength > 0 ? destroyed / strength : 0;
  if (ratio < R.CLASH_SLOW_MIN) return 0;
  return Math.min(R.CLASH_SLOW_MAX, ratio * R.CLASH_SLOW_PER);
}

/** Kolik hexů dobude útok za tick podle délky fronty. */
export function attackRate(frontier) {
  return 0.25 + Math.sqrt(frontier) * 0.17;
}

export function buildCost(type, count) {
  const b = BUILDINGS[type];
  return Math.round(b.baseCost * (1 + b.grow * count));
}

/** Násobitel ceny dobytí od `forts` vojenských základen (počet z fortCovered; true = 1). */
export function fortMult(forts) {
  const n = Math.min(R.FORT_MAX, +forts || 0);
  return n > 0 ? R.FORT_MULT + (n - 1) * R.FORT_STACK : 1;
}

/**
 * Cena (ve vojácích) za dobytí jednoho hexu. Odříznutý hex (bez zásobování) nemá bonus opevnění.
 * `fort` = počet vojenských základen, které hex kryjí (viz fortCovered).
 */
export function hexCost(terrain, neutral, density = 0, defBonusValue = 0, fort = 0, cut = false) {
  const tc = TERRAIN[terrain].cost;
  if (neutral) return tc * R.NEUTRAL_MULT;
  return tc * (R.ATTACK_BASE + density * R.DENSITY_MULT) * (1 + (cut ? 0 : defBonusValue)) * fortMult(fort);
}

/** Za kolik sekund se obklíčená kapsa o `size` hexech vzdá. */
export function siegeTime(size) {
  return Math.min(R.SIEGE_MAX_S, R.SIEGE_S + size * R.SIEGE_PER_HEX_S);
}

export function production(incomeSum, cities, ports = 0) {
  return R.BASE_PROD + Math.pow(Math.max(0, incomeSum), R.PROD_EXP) * R.PROD_PER_INCOME + cities * R.CITY_PROD + ports * R.PORT_PROD;
}

/** Přírůstek vojáků za sekundu: podíl produkce na armádu + zásobované továrny a základny + úrok. */
export function troopRate(armyProd, factories, bases, troops) {
  return armyProd + factories * R.FACTORY_TROOPS + bases * R.FORT_TROOPS + troops * R.INTEREST;
}

/** Zlato za sekundu: podíl produkce na ekonomiku + zásobované doly, továrny, města a přístavy. */
export function goldRate(ecoProd, mines, factories, cities, ports) {
  return ecoProd * R.GOLD_RATE + mines * R.MINE_GOLD + factories * R.FACTORY_GOLD + cities * R.CITY_GOLD + ports * R.PORT_GOLD;
}

export function maxTroops(land, cities, shrines = 0) {
  return (R.BASE_MAX + land * R.MAX_PER_HEX + cities * R.CITY_MAX) * (1 + shrines * R.SHRINE_MAX);
}

/** Kolik bodů opevnění se dá nastřádat: roste s velikostí území. */
export function defCap(land) {
  return land * R.DEF_PER_HEX + R.DEF_BASE;
}

/** Kolik bodů opevnění je potřeba na plný bonus: rozpočítává se jen mezi hexy fronty (hranice s jinými hráči). */
export function defNeed(front) {
  return front * R.DEF_PER_FRONT + R.DEF_BASE;
}

/** Bonus opevnění platí pro celé území, ale jeho výše závisí na délce fronty: kratší fronta = silnější obrana. */
export function defBonus(defPts, front) {
  return R.DEF_MAX_BONUS * Math.min(1, defPts / defNeed(front));
}

/**
 * Délka fronty každého hráče: počet jeho hexů, které po souši sousedí s hexem hráče, který ho může napadnout.
 * `peace[o * players + q]` = 1, když `q` na `o` zaútočit nesmí (aliance, platný pakt o neútočení).
 * Hranice s neutrální zemí a mořem se nepočítá.
 */
export function frontLengths(owner, terrain, nb, players, peace) {
  const front = new Int32Array(players);
  for (let i = 0; i < owner.length; i++) {
    const o = owner[i];
    if (o < 0) continue;
    for (let d = 0; d < 6; d++) {
      const n = nb[i * 6 + d];
      if (n < 0) continue;
      const q = owner[n];
      if (q >= 0 && q !== o && terrain[n] !== T.WATER && !peace[o * players + q]) { front[o]++; break; }
    }
  }
  return front;
}

/**
 * Kolika vojenskými základnami svého vlastníka (do vzdálenosti 2) je hex i chráněný? Obsazený průsmyk se počítá jako jedna.
 * 0 = nechráněný, takže výsledek jde používat i jako boolean.
 */
export function fortCovered(i, owner, building, nb, site) {
  const o = owner[i];
  if (o < 0) return 0;
  let n = site && site[i] === SITES.pass.id ? 1 : 0;
  if (building[i] === 2) n++;
  // základna ve vzdálenosti 2 je dosažitelná přes víc sousedů; každou počítáme jen jednou
  const seen = [];
  for (let d = 0; d < 6; d++) {
    const a = nb[i * 6 + d];
    if (a < 0) continue;
    if (building[a] === 2 && owner[a] === o && !seen.includes(a)) { seen.push(a); n++; }
    for (let d2 = 0; d2 < 6; d2++) {
      const m = nb[a * 6 + d2];
      if (m >= 0 && m !== i && building[m] === 2 && owner[m] === o && !seen.includes(m)) { seen.push(m); n++; }
    }
  }
  return n;
}

/**
 * Dá se k hexu i dojít po souši? Tj. souvislý kus pevniny jeho vlastníka, na kterém i leží,
 * sousedí s územím hráče pid. Když ne (typicky ostrov), útok na něj míří lodí.
 */
export function landReachable(i, pid, owner, terrain, nb) {
  const o = owner[i];
  const seen = new Uint8Array(owner.length);
  const queue = [i];
  seen[i] = 1;
  for (let k = 0; k < queue.length; k++) {
    const c = queue[k];
    for (let d = 0; d < 6; d++) {
      const n = nb[c * 6 + d];
      if (n < 0 || seen[n] || terrain[n] === T.WATER) continue;
      if (owner[n] === pid) return true;
      if (owner[n] === o) { seen[n] = 1; queue.push(n); }
    }
  }
  return false;
}

/** Vrátí text chyby, nebo null, pokud se dá stavět. */
export function buildError(type, i, pid, owner, building, terrain, nb, gold, count, site) {
  if (!BUILDINGS[type]) return 'Neznámá budova.';
  if (i < 0 || owner[i] !== pid) return 'Stavět můžeš jen na svém území.';
  if (building[i]) return 'Tady už budova stojí.';
  if (site && site[i]) return `Tady je ${SITES[SITE_BY_ID[site[i]]].name.toLowerCase()}, stavět se tu nedá.`;
  let coast = false;
  for (let d = 0; d < 6; d++) {
    const n = nb[i * 6 + d];
    if (n < 0) continue;
    if (building[n]) return 'Příliš blízko jiné budovy.';
    if (terrain[n] === T.WATER) coast = true;
  }
  if (type === 'port' && !coast) return 'Přístav musí stát na pobřeží.';
  const cost = buildCost(type, count);
  if (gold < cost) return `Potřebuješ ${cost} zlata.`;
  return null;
}
