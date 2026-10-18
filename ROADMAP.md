# Roadmapa

Všechno níže jsou zatím **návrhy** k diskusi, nic z toho není schválené ani rozpracované.
Pořadí v sekcích odpovídá odhadu poměru přínos / práce.

## Doporučené pořadí

1. Obklíčení a zásobování + hlavní město (S1, S2) – největší posun ke strategii: mění, *kam* útočit, ne jen *kolik*.
2. Obarvení hranic podle síly (P1) – aby byly nové situace čitelné.

## Strategická hloubka

### S1. Obklíčení a zásobování ✅ hotovo
- Území, které není spojené s hlavním městem (odříznutá kapsa), nepřispívá do produkce a nemá bonus opevnění.
- Po odpočtu (pár sekund, kapsa bliká) se kapsa vzdá tomu, kdo ji obklíčil.
- Odměňuje průlomy přes úzká místa a odříznutí části soupeře.
- Technicky: BFS od hlavního města, přepočet max. 1× za sekundu nebo jen při změně vlastníka hraničního hexu.
- Rizika: výkon na velké mapě, srozumitelnost pro nováčky (proto odpočet a vizuální varování).
- Implementace: `Game.updateSupply` (BFS od hlavního města, nejvýš 1× za s a jen po změně vlastníků). Odříznuté hexy nevynášejí (ani města/přístavy v nich) a `hexCost` jim nepočítá opevnění. Kapsa s přístavem je zásobovaná po moři, pokud přístav má i hlavní území. Obklíčená = sousedí jen s nepřáteli (ne s neutrální zemí ani spojencem); pobřežní kapsu hráče s přístavem obklíčit nelze (aby fungovala vylodění). Vzdá se hráči s nejdelší společnou hranicí po `siegeTime` (10 s + 0,4 s/hex, max 45 s). Klient: šrafování odříznutých hexů, blikání a odpočet u obklíčených, varování v panelu hospodářství.

### S2. Hlavní město ✅ hotovo
- Spawn hex = hlavní město.
- Při ztrátě dočasný postih (např. −50 % produkce) a rozpad opevnění.
- Dává útokům jasný cíl, slouží jako zdroj zásobování pro S1, brání pomalému „drolení“ velké říše.
- Implementace: korunka na mapě; po ztrátě 60 s produkce ×0,5, rozpad 60 % bodů opevnění a nové hlavní město na nejhlubším hexu největší souvislé části území (přednostně město). Boti o hlavních městech zatím nevědí.

### S3. Opevnění vázané na hranici ✅ hotovo
- **Nahrazeno (2026-10):** body opevnění, strop a délka fronty jsou pryč. Posuvník obrany působí přímo: 1 % příjmu = +2 % k ceně útoku na tebe (max +80 %, `defTarget`), skutečný bonus se k cíli posouvá o 2 % za sekundu. Při ztrátě hlavního města spadne na nulu, odříznuté území ho nemá.
- Dřív se body opevnění ředily přes celé území.
- Body opevnění se rozpočítávají jen mezi hexy na hranici s hráči (ne s neutrální zemí).
- Kratší fronta = silnější obrana; vyplatí se kompaktní tvar a hranice za horami. Bez mikromanagementu.
- Implementace: `frontLengths` v `shared/rules.js` spočítá frontu = vlastní hexy sousedící po souši s hexem hráče, který je může napadnout. Spojenci a platný pakt o neútočení se nepočítají; příměří a vypovězený pakt ano, ať má obránce varování. Přepočítává `Game.updateFront` nejvýš 1× za s po změně vlastníků nebo diplomacie. Na plný bonus je potřeba `defNeed(front)` = 40 + 12 bodů/hex fronty. Nastřádat se dá dál až `defCap(land)` (4 body/hex území), takže body z mírového rozšiřování nepropadnou, až dojde ke kontaktu se sousedem. Bonus dál platí pro celé území. Klient: délka fronty v panelu opevnění a v tooltipu opevnění soupeře.

### S4. Zajímavá místa na mapě ✅ hotovo
- Speciální hexy generované s mapou: zlatý důl (+zlato), svatyně (+% k maximu vojáků) apod. (průsmyk byl později odstraněn)
- Vytvoří jasné sporné body a přirozené cíle expanze.
- Implementace: `placeSites` v `server/map.js` (rozestup min. 6 hexů). Zlatý důl (~1 na 320 hexů pevniny, přednostně v kopcích) dává +1,2 zlata/s mimo rozdělení produkce, v odříznuté kapse nevynáší. Svatyně (~1 na 480 hexů) +15 % k maximu vojáků. Průsmyk (~1 na 650 hexů) prorazí horský hřbet tloušťky 1–3 hexy na pláně; obsazený se brání jako pevnost (×2, přes `fortCovered`). Na místech se nedá stavět. Klient: zlaté kosočtverce s ikonou (okraj v barvě vlastníka), popis v tooltipu, počty v panelu diplomacie, hlášky o zisku/ztrátě. Boti míří útoky na místa do 6 hexů (neutrální) / 4 hexů (nepřítel) od své hranice.

### S5. Víc možností, za co utratit zlato
- Zlato má dnes jen jedno využití (budovy), pozdě ve hře nejspíš přebývá.
- Nápady na jednorázové akce: mobilizace (zlato → vojáci za nevýhodný kurz), průzkum (odhalí vojáky soupeře), vylepšení budov.
- Pozor na přibývání tlačítek v UI.

### S6. Opar neznáma (mlha informací)
- Nezakrývat území: hranice a vlastníci hexů zůstávají vidět všem, jinak trpí diplomacie, obklíčení (S1) a čitelnost.
- Zakrýt jen informace mimo dohled (dohled = pár hexů od mé hranice, dosah přístavů po moři):
  - vojáci soupeře jen jako rozmezí („~2–5 tis.“), přesně jen u sousedů v dohledu,
  - budovy (pevnosti, továrny, přístavy) skryté,
  - lodě na moři skryté, dokud se nepřiblíží (překvapivé vylodění),
  - u cizích útoků jen to, že probíhají.
- Zapadá do S5: průzkum za zlato (odhalí hráče na ~30 s), případně strážní věž s dohledem.
- Volitelné nastavení místnosti (vypnuto / zapnuto).
- Technicky:
  - Filtrovat na serveru, jinak to jde obejít v devtools. `broadcast()` dnes posílá všem stejný `tick`. Nově se `pl`, `at`, `bo` a `bch` sestaví pro každého hráče zvlášť, `ch` zůstane společné. Při vstupu hexu do dohledu poslat i jeho budovy.
  - Výpočet dohledu a zaokrouhlování odhadů dát do `shared/rules.js`.
  - Na klientovi musí P1 (síla na hranici) a `estimateConquest` u hráčů mimo dohled počítat s odhadem a ukázat nejistotu.
  - Diváci a obrazovka konce hry vidí všechno.
  - Boti zatím čtou plný stav. Omezit je lze později, třeba jen na obtížnosti „snadná“.
- Rizika: hůř se odhaduje síla soupeře (hlavně pro nováčky) a víc dat se posílá po síti (jedna zpráva na každého člověka za tick).

## Přehlednost

### P1. Síla na hranici ✅ hotovo
- Úseky hranice obarvené podle poměru sil se sousedem: červená = soused je silnější, zelená = já.
- Velký přínos pro rozhodování, skoro žádné nové UI.
- Implementace: poměr `můj_počet_vojáků × cena mého hexu` / `jeho_počet_vojáků × cena jeho hexu` (sdílené `hexCost`, takže zahrnuje terén, opevnění i pevnosti), 5 barevných pásem, vykresleno jako rozmazaná záře (malá offscreen vrstva, `ctx.filter` blur) oříznutá na mé území. Spojenci se nebarví. Přepínač klávesou B.

### P2. Verdikt v tooltipu nad nepřítelem
- Nad existující odhad (`estimateConquest`) přidat lidskou větu, např. „S 50 % vojáků dobudeš ~40 hexů, pak útok vyčerpáš.“

### P3. Přepínatelné vrstvy mapy
- Klávesou přepínat: mapa příjmů, dosah pevností, cena terénu.
- Zapadá do existujících offscreen vrstev v `render.js`.

### P4. Graf na konci hry ✅ hotovo
- Vývoj území a produkce všech hráčů v čase.
- Levné a hráči uvidí, kde prohráli.

## Drobná vylepšení

### D1. Klávesové zkratky
- 1–9 pro procento útoku, Q/W/E pro budovy.

### D2. Pakt o neútočení ✅ hotovo
- Lehčí stupeň diplomacie než aliance.
- Viditelná „pověst“: postih nebo označení za zrušení aliance a okamžitý útok.

### D3. Povahy botů ✅ hotovo
- Agresor, budovatel, diplomat – aby se hry proti botům víc lišily.
