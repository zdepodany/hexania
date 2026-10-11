# Návrh B: armády po oblastech

Stav: implementováno (server, klient, boti, kapacita lodí). Navazuje na krok A (lokální úseky fronty, commit `9115791`). Odchylky od původního návrhu jsou v části „Změny při implementaci“.

## Problém

Hráč má jeden pool vojáků (`p.troops`) a obrana každého hexu se počítá z průměru celé říše (`density(p) = troops / land`). Z toho plyne:

- Enkláva o 3 hexech na cizím kontinentu se brání celou armádou říše a útočí z ní plnou silou.
- Ostrov se brání stejně jako jádro říše. Nikde nemá smysl „mít vojáky na správném místě“.
- Vojáci nejsou nikde, takže hráč nemá co plánovat ani co číst na mapě.

## Základní myšlenka

**Oblast** je souvislý kus území jednoho hráče, tedy komponenta souvislosti vlastních hexů po souši. Každá oblast má **vlastní posádku**. Na jednom souvislém území se nic nemění, protože je to jedna oblast. Změna se týká jen území rozděleného mořem nebo obklíčením: ostrovů, kolonií, předmostí a kapes.

Oblasti jsou čistě funkcí `owner[]`, takže si je klient spočítá sám a server posílá jen počty vojáků.

## Pravidla

### 1. Oblasti a přepočet

- `regionOf: Int32Array(N)` je id oblasti hexu (-1 = neutrál nebo moře). Id oblasti = nejmenší index hexu v komponentě. Je deterministické, takže klient dojde ke stejnému výsledku.
- Přepočet (BFS přes všechny hexy) proběhne **na začátku ticku, pokud se změnilo vlastnictví**. Na mapě extreme (184×122 ≈ 22k hexů, svět asi 2× víc) to je zlomek milisekundy, takže stačí jednou za tick a ne 1×/s jako u zásobování.
- **Zachování vojáků při dělení a spojení:** nová oblast dostane z každé staré oblasti podíl podle počtu hexů, které z ní převzala:
  `nová.troops = Σ stará.troops × |stará ∩ nová| / |stará|`
  - Rozdělení obklíčením tak dá každé části vojáky úměrně její velikosti. Spojení vojáky sečte.
  - Ztracený hex už v žádné staré oblasti není (velikost se snižuje průběžně v `setOwner`), takže se ztráta nepočítá dvakrát. Jediná ztráta za dobytý hex zůstává `DEF_LOSS × hustota`.
  - Nově dobytý hex do přepočtu žádné vojáky nepřinese.

### 2. Ekonomika

- Celková produkce se počítá **stejně jako teď** ze součtu příjmů a budov zásobovaných hexů. Konkávnost `PROD_EXP` zůstává na úrovni říše.
- Vojáci z produkce se **rozdělí mezi zásobované oblasti podle jejich podílu na příjmu**. Továrny a základny přidávají vojáky oblasti, ve které stojí.
- `BASE_PROD` jde do oblasti s hlavním městem (při ztrátě hlavního města do provizorního centra z `pickCapital`). Úrok dostává každá oblast ze své posádky.
- Odříznuté oblasti (kapsy bez zásobování) dál nedostávají nic, jako teď.
- ~~Maximum vojáků po oblastech~~ – zrušeno při implementaci, maximum platí pro celou říši (viz „Změny při implementaci“).
- Hráč s jedinou oblastí má **přesně stejná čísla jako dnes**. To je důležité pro bezpečné zavedení a pro kontrolu přes simulace.

### 3. Obrana

- `costOf(i)` používá hustotu oblasti, ve které hex leží: `troops_r / land_r`.
- Ztráta obránce za dobytý hex (`DEF_LOSS`), ztráty z atomovky a zajetí kapsy při kapitulaci se odečítají jen z dotčené oblasti.
- Kapitulace obklíčené kapsy znamená, že její posádka přirozeně zmizí, protože je to celá oblast.
- Bonus obrany (`def`), základny, terén a odříznutí fungují beze změny.

### 4. Útoky

- **Odkud jdou vojáci:**
  - Útok po souši: z oblasti, která na cílový úsek fronty z kroku A naráží nejvíc hexy (skoro vždy jediná).
  - Osa: z oblasti hexu `from`.
  - Loď: z oblasti zvoleného přístavu (nebo nejbližšího přístavu, ze kterého se k cíli dá doplout).
- Procento ze slideru se bere **z posádky této oblasti**, ne z celé říše. Útok si pamatuje `at.reg`.
- **Kam se vojáci vrátí:** když útok skončí nebo je zrušen, zbylí vojáci zůstanou v oblasti, kde útok stojí (oblast hexu `at.last`). Pokud tam nikdy nepostoupil, vrátí se do výchozí oblasti. Vojáci „zůstanou, kde jsou“: vylodění, které se zastaví, se stane posádkou předmostí.
- Obránce předmostí bez posádky dobývá za cenu prázdných hexů (`ATTACK_BASE × terén`). Okamžitý protiútok na vylodění je tedy levný, což je přirozená výhoda obránce. Útočník musí předmostí buď rychle rozšířit, nebo posílat další lodě.

### 5. Přesuny mezi oblastmi

- Dvě oblasti jednoho hráče z definice nesousedí po souši, takže přesun je vždy **lodí**.
- Nový intent `move` (nebo `attack` na vlastní pobřežní hex jiné oblasti) vypluje z přístavu výchozí oblasti a po přistání přidá vojáky do cílové oblasti. Dnešní `landBoat` vojáky v takovém případě vrací („cíl už nebyl nepřátelský“); to se změní na připsání cílové oblasti.
- Lodě jsou vidět, trvají a počítají se do `MAX_BOATS`. Posílení ostrova je tedy rozhodnutí s cenou.
- Dar spojenci (`donate`) jde z oblasti s hlavním městem dárce do oblasti s hlavním městem příjemce.

## Síť a klient

- `tick` i `init` u každého hráče navíc posílají `rg`: plochý seznam `[idOblasti, vojáci, …]`. `tr` zůstává jako součet pro žebříček a graf.
- Klient přepočítá oblasti při `ownersDirty` (overlay vlastníků se tehdy stejně překresluje). Funkce na výpočet oblastí patří do `shared/`, aby ji server i klient měli jednu.
- Všechny klientské odhady, které dnes berou `q.tr / q.l`, přejdou na hustotu oblasti: tooltip ceny hexu (`main.js` ~1114, ~1141), `estimateConquest` a obarvení síly hranic (`render.js` ~831).
- **HUD:** u vojáků celkový počet a pod ním „v této oblasti“, tedy oblast pod kurzorem nebo oblast, ze které by šel útok. Hodnota „pošleš = X“ se počítá z oblasti.
- **Mapa:** u vlastních vedlejších oblastí (od pár hexů) štítek s počtem vojáků v jejich středu. Hlavní oblast má počet u jména jako dnes.
- **Tooltip:** „Klik = útok s X vojáky (z oblasti Y)“, u vlastního pobřeží jiné oblasti „Klik = přesun lodí“, u cizího hexu „brání ho ~Z vojáků“.

## Boti (`server/bot.js`)

- Rozhodnutí o útoku po oblastech: pro každou oblast plnost (`troops_r / max_r`), sousedé a odhad ceny ze vzorového hexu.
- Nová povinnost: když vedlejší oblast sousedí s nepřítelem a má nízkou hustotu, pošle se k ní posila lodí z nejplnější oblasti s přístavem. To je jednoduché pravidlo, ladí se přes povahy (budovatel posiluje víc, agresor méně).
- Výsadky botů zůstávají, ale vojáci jdou z oblasti s přístavem.

## Co B nevyřeší

**Souboj 100k proti 30k o ostrov samotné B nerozhodne.** Útočník má těch 100k v jedné oblasti s přístavem a lodě dnes nemají limit velikosti. B zařídí, že ostrov se brání *svými* vojáky, předmostí je křehké a vojáci jsou na mapě vidět. Aby počty přestaly rozhodovat, je potřeba aspoň jedna věc z kroku C, nejlépe **kapacita lodí** (například podle počtu přístavů) a postih za vylodění. Doporučuju kapacitu lodí zahrnout do posledního kroku B, protože bez ní se efekt na ostrovní mapě ve hře neprojeví.

## Postup implementace

1. **Model na serveru:** `regionOf`, posádky, přepočet se zachováním vojáků, produkce a maximum po oblastech, `costOf` z hustoty oblasti. `p.troops` jako odvozený součet. Kontrola: pangea a continents v `simulate.js` musí dát prakticky stejné výsledky jako teď.
2. **Útoky a lodě:** výchozí oblast útoku, procento z oblasti, návrat vojáků do oblasti `at.last`, přesuny lodí mezi vlastními oblastmi, dar spojenci.
3. **Síť a klient:** `rg`, sdílený výpočet oblastí, odhady a tooltipy, HUD, štítky na mapě.
4. **Boti:** útoky po oblastech a posilování ostrovů.
5. **Kapacita lodí** (část C) a ladění konstant přes `simulate.js` na mapách islands a continents. Aktualizace `CLAUDE.md` a `CHEATS.md` (cheat na doplnění vojáků doplní všechny oblasti).

Každý krok jde commitnout samostatně. Po kroku 1 se hra pro hráče s jedním územím nemění.

## Změny při implementaci

- **Maximum vojáků zůstalo za celou říši**, oblasti vlastní maximum nemají. Simulace s maximem po oblastech ukázaly, že zbytek vylodění v malém předmostí (maximum ~100) se rozpadl rychlostí 3 %/s. Přes moře se pak nikdo neprosadil a zápasy na mapách continents a islands vypršely po 30 minutách. Teď se přírůstek dělí do oblastí podle příjmu, dokud součet nedosáhne maxima říše, a přebytek se rozpadá rovným dílem ze všech oblastí.
- **Boti byli nutnou součástí**, ne pozdějším krokem. Se starou logikou (útok podle celkového počtu vojáků) se zasekli na předmostích s pár vojáky.
- Klient vybírá přístav pro odhad lodi vzdušnou čarou. Server hledá nejkratší plavbu, takže výjimečně zvolí jiný přístav.

## Rozhodnutí (10. 10. 2026)

1. Produkce jde do oblastí podle podílu na příjmu.
2. Vojáci z útoku zůstanou tam, kde útok skončil.
3. Kapacita lodí je součástí B (návrh níže, čísla se doladí simulacemi).
4. Posádky soupeřů jsou vidět přesně.

## Kapacita lodí (návrh)

- Jedna loď uveze nejvýš `BOAT_CAP_BASE + BOAT_CAP_PORT × přístavy` vojáků. Počítají se zásobované přístavy **oblasti, ze které loď vyplouvá**, výchozí návrh je 400 + 400 × přístavy. Velká flotila tedy potřebuje vybudované přístaviště, ne jen velkou armádu.
- Limit `MAX_BOATS` (3 lodě na moři) zůstává. Říše se 4 přístavy tak má na moři najednou nejvýš 3 × 2000 = 6000 vojáků.
- Když hráč pošle víc, než loď uveze, odpluje plná loď a zbytek zůstane doma. Tooltip ukáže „uveze nejvýš X“.
- Přesun vlastních vojáků mezi oblastmi má stejný limit.
## Krok C: postih za vylodění a pobřežní obrana (implementováno)

- Hexy hráčů do vzdálenosti `LANDING_R` = 2 od místa přistání stojí výsadek ×`LANDING_MULT` = 1,5. Platí pro samotné přistání i pro útok, který z výsadku vznikne. Útoky po souši se nemění.
- **Pobřežní obrana:** když hex kryje vojenská základna, postih je ×`LANDING_FORT_MULT` = 2 navíc k ceně základny (×2). Přistání na bráněném pobřeží je tak zhruba 4× dražší než na nebráněném, oproti 1,5× bez obrany.
- Neutrální země se nebrání a odříznuté hexy nemají pobřežní obranu, takže tam postih ani obrana neplatí.
- Tooltip u cíle lodi ukazuje „vylodění ×1,5“ nebo „pobřežní obrana – vylodění ×2“ a cenu už s postihem. Zpráva o nezdařeném vylodění na bráněném pobřeží zmíní základnu.
- Boti při hledání místa pro výsadek pobřeží krytému základnou přednostně vynechávají.
