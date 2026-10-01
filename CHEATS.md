# Cheaty

Testovací cheaty pro rychlejší zkoušení hry ve skutečném zápase.

## Zapnutí

1. Hostitel v lobby zaškrtne **🧪 Testovací cheaty**. Přepínač i jeho stav vidí jen hostitel, ostatní hráči ho nevidí.
2. Spusťte hru.
3. Cheat se zadá do chatu s lomítkem na začátku (Enter, napsat např. `/motherlode`, Enter). Na velikosti písmen ani mezerách kolem nezáleží.

## Seznam

| Kód | Účinek |
|---|---|
| `/motherlode` | +5000 zlata hráči, který kód zadal |
| `/aezakmi` | Doplní vojáky hráče, který kód zadal, na jeho aktuální maximum |
| `/fps` | Zapne/vypne ukazatel výkonu: FPS, čas snímku a ticku, kolik stojí překreslení území a záře na hranici. Funguje i divákům. Časy jsou jen práce JavaScriptu, kreslení na GPU v nich není. |

## Jak se chovají

- Cheat platí **jen pro hráče, který ho zadal**.
- Když jsou cheaty zapnuté, kód (s lomítkem) se do chatu **neodešle**. Potvrzení (fialový řádek v logu) vidí jen hráč, který ho zadal.
- Když jsou cheaty vypnuté, text (i s lomítkem) se odešle jako obyčejná zpráva do chatu. Ostatní tak nepoznají, že cheaty vůbec existují.
- Cheaty fungují jen v běžící hře a jen pro hráče, ne pro diváky. Přepínač jde měnit jen v lobby a platí pro všechny další hry v místnosti.

## Přidání nového cheatu

1. Přidej kód (bez lomítka) do pole `CHEATS` v `server/game.js`. V chatu se pak zadává s `/`.
2. Popiš jeho účinek ve větvi metody `Game.cheat()`. Vrácený text uvidí jen hráč, který kód zadal.
3. Doplň ho do tabulky výše.
