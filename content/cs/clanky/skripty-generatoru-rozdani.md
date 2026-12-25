---
title: Skripty pro generátor rozdání
date: 2026-12-25
translationKey: deal-generator-scripts
description: Jak psát skripty pro generátor rozdání v prohlížeči rozdání
---

Generátor rozdání v [prohlížeči rozdání](/handviewer/) (Upravit → Generátor rozdání → Skript) rozdává náhodně tak dlouho, dokud dost rozdání nevyhoví vašemu skriptu. Jazyk je stejný jako v programu Dealer Hanse van Staverena. Čte ho i BBO ve zdroji rozdání, takže většina skriptů funguje na obou místech.

Skript říká, jak má rozdání vypadat:

```
opener = hcp(north) >= 15 and hcp(north) <= 17 and shape(north, any 4333 + any 4432 + any 5332)
condition opener and hcp(south) >= 8
```

Sever má 15–17 bodů a pravidelnou rozlohu, Jih aspoň 8 bodů.

## Řádky skriptu

| Řádek | Význam |
|---|---|
| `condition` *výraz* | Co musí každé rozdání splnit. Slovo `condition` lze vynechat. Z více podmínek platí poslední, proto je spojte pomocí `and`. |
| *název* `=` *výraz* | Pojmenuje část podmínky, kterou pak použijete níž. |
| `produce 16` | Kolik rozdání vyrobit, nejvýš 200. Bez něj platí počet z formuláře. |
| `generate 100000` | Kolik náhodných rozdání nejvýš vyzkoušet. |
| `dealer west` | Rozdávající všech rozdání. Bez něj se řídí číslem rozdání. |
| `vulnerable ns` | `none`, `ns`, `ew` nebo `all`. Bez něj se stav her řídí číslem rozdání. |
| `predeal south SAQ542, HKJ87, D32, CAK` | Dá hráči tyto karty. Může jich být méně než 13, zbytek se rozdá náhodně. |
| `pointcount 4 3 2 1` | Body, které `hcp` počítá za eso, krále, dámu, kluka a dál dolů. |
| `altcount 9 6 4 2 1` | Totéž pro jeden z počtů `pt0` až `pt9`. |
| `action …` | Přijme se a nic nedělá. |

Hráči jsou `north` (Sever), `east` (Východ), `south` (Jih) a `west` (Západ). Barvy jsou `spades` (piky), `hearts` (srdce), `diamonds` (kára) a `clubs` (trefy). Poznámka začíná `#` nebo `//`, nebo stojí mezi `/*` a `*/`.

## Na co se lze u ruky ptát

| Zápis | Dává |
|---|---|
| `hcp(north)` | figurové body, eso 4, král 3, dáma 2, kluk 1 |
| `hcp(north, spades)` | totéž v jedné barvě |
| `spades(north)`, `hearts(north)`, `diamonds(north)`, `clubs(north)` | počet karet v barvě |
| `shape(north, any 4432 + 5xxx)` | zda má ruka některou z rozloh, viz níže |
| `hascard(west, AS)` | zda hráč drží kartu, tady pikové eso |
| `controls(north)` | kontroly, eso 2 a král 1 |
| `losers(north)` | ztrátové zdvihy: v každé barvě jeden za chybějící eso, krále a dámu, nejvýš tolik, kolik má barva karet |
| `aces(north)`, `kings`, `queens`, `jacks`, `tens` | počet es, králů, dam, kluků, desítek |
| `top2(north, hearts)` až `top5` | kolik z nejvyšších dvou až pěti karet barvy hráč drží |
| `c13(north)` | body s esem za 6, králem za 4, dámou za 2 a klukem za 1 |
| `pt0(north)` až `pt9(north)` | těch deset počtů podle čísla, pro použití s `altcount` |

Vše od `controls` dolů jde stejně jako `hcp` omezit na jednu barvu.

## Rozlohy

Rozloha jsou čtyři číslice v pořadí piky, srdce, kára, trefy: `5431` je pět piků, čtyři srdce, tři kára a jeden tref. Písmeno `x` znamená libovolnou délku, takže `5xxx` je právě pět piků. Slovo `any` před rozlohou dovolí délky v jakýchkoli barvách: `any 5431` je každá ruka 5-4-3-1.

Rozlohy se sčítají znakem `+` a odebírají znakem `-`:

```
shape(north, any 4333 + any 4432 + any 5332)
shape(south, xx6x + xx7x - any 4xxx - any 5xxx)
```

První je pravidelná ruka. Druhá má šest nebo sedm kár a vedle nich žádný čtyřlist ani pětilist.

## Spojování

- `and`, `or`, `not`, nebo jako v jazyce C `&&`, `||`, `!`
- `==`, `!=`, `<`, `<=`, `>`, `>=`. Rovnost se píše dvěma znaky; jedno `=` dává název.
- `+`, `-`, `*`, `/`, `%`. Dělení zaokrouhluje dolů.
- závorky a `test ? tohle : tamto`

Splněné porovnání je 1 a nesplněné 0, takže je lze sčítat.

## Příklady

Zahájení 1BT proti singlu nebo šikeně:

```
produce 8
opener = hcp(north) >= 15 and hcp(north) <= 17 and shape(north, any 4333 + any 4432 + any 5332)
shortness = shape(south, any 0xxx + any 1xxx)
condition opener and shortness and hcp(south) >= 8
```

Slabé dva v drahé barvě od Západu:

```
dealer west
weak2s = spades(west) == 6 and hearts(west) < 4 and top5(west, spades) >= 2
weak2h = hearts(west) == 6 and spades(west) < 4 and top5(west, hearts) >= 2
condition hcp(west) >= 6 and hcp(west) <= 10 and (weak2s or weak2h)
```

Sever–Jih ve slemové zóně s osmikaretním fitem v drahé barvě:

```
total = hcp(north) + hcp(south)
majorfit = spades(north) + spades(south) >= 8 or hearts(north) + hearts(south) >= 8
condition total >= 31 and total <= 34 and majorfit
```

Vaše ruka proti zvýšení:

```
predeal south SAQ542, HKJ87, D32, CAK
condition hcp(north) >= 6 and hcp(north) <= 9 and spades(north) >= 3
```

Pobídková kontra na 1♥: Východ zahajuje, Jih má krátká srdce a podporu v ostatních barvách:

```
dealer east
opening = hcp(east) >= 12 and hearts(east) >= 5 and spades(east) < 5
takeout = hcp(south) >= 12 and hearts(south) <= 2 and spades(south) >= 3 and diamonds(south) >= 3 and clubs(south) >= 3
condition opening and takeout
```

## Co tu nefunguje

- `tricks` (zdvihy double dummy), `score` a `imps`
- `cccc` a `quality`
- tiskové a statistické akce; generátor vždy vrátí přímo rozdání
- rozlohy zapsané jako `5+xxx` nebo `(4432)`, které patří k samostatnému preprocesoru Dealeru

Generátor hledá nejvýš pět vteřin. Když jsou podmínky hodně vzácné, najde méně rozdání, než jste chtěli, a řekne to.

Úplný popis původního jazyka je v [manuálu Dealeru na BBO](https://www.bridgebase.com/tools/dealer/Manual/input.html) (anglicky).
