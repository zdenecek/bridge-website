---
title: Deal generator scripts
date: 2026-12-25
translationKey: deal-generator-scripts
description: How to write scripts for the deal generator in the hand viewer
---

The deal generator in the [hand viewer](/en/handviewer/) (Edit → Deal generator → Script) deals random hands until enough of them fit your script. The language is the one of the Dealer program by Hans van Staveren, which BBO also reads in its deal source, so most scripts work in both places.

A script says what a deal must look like:

```
opener = hcp(north) >= 15 and hcp(north) <= 17 and shape(north, any 4333 + any 4432 + any 5332)
condition opener and hcp(south) >= 8
```

North has 15–17 points and a balanced hand, South has at least 8 points.

## Lines of a script

| Line | Meaning |
|---|---|
| `condition` *expression* | What every deal must satisfy. The word `condition` can be left out. With several conditions the last one counts, so join them with `and`. |
| *name* `=` *expression* | Gives a part of the condition a name to use further down. |
| `produce 16` | How many deals to make, at most 200. Without it the number in the form is used. |
| `generate 100000` | How many random deals to try at most. |
| `dealer west` | The dealer of every deal. Without it the dealer follows the board number. |
| `vulnerable ns` | `none`, `ns`, `ew` or `all`. Without it the vulnerability follows the board number. |
| `predeal south SAQ542, HKJ87, D32, CAK` | Gives a player these cards. Fewer than 13 is fine, the rest is dealt at random. |
| `pointcount 4 3 2 1` | The points `hcp` counts for the ace, king, queen, jack and further down. |
| `altcount 9 6 4 2 1` | The same for one of the counts `pt0` to `pt9`. |
| `action …` | What to count on the [statistics page](/en/deal-lab/), see below. The print actions are accepted and ignored. |

Players are `north`, `east`, `south` and `west`. Suits are `spades`, `hearts`, `diamonds` and `clubs`. Comments start with `#` or `//`, or sit between `/*` and `*/`.

## What you can ask about a hand

| Written as | Gives |
|---|---|
| `hcp(north)` | high card points, ace 4, king 3, queen 2, jack 1 |
| `hcp(north, spades)` | the same in one suit |
| `spades(north)`, `hearts(north)`, `diamonds(north)`, `clubs(north)` | the number of cards in the suit |
| `shape(north, any 4432 + 5xxx)` | whether the hand has one of the shapes, see below |
| `hascard(west, AS)` | whether the player holds the card, here the ace of spades |
| `controls(north)` | controls, ace 2 and king 1 |
| `losers(north)` | losers: in each suit one for a missing ace, king and queen, as far as the suit is long |
| `aces(north)`, `kings`, `queens`, `jacks`, `tens` | the number of those cards |
| `top2(north, hearts)` to `top5` | how many of the top two to five cards of a suit the player holds |
| `c13(north)` | points with ace 6, king 4, queen 2, jack 1 |
| `pt0(north)` to `pt9(north)` | the same ten counts by number, for use with `altcount` |
| `quality(north, spades)` | suit quality from The Bridge World, October 1982, times 100 |
| `cccc(north)` | hand strength by the same article (Kaplan and Rubens), times 100 |
| `score(vul, x4S, 10)` | declarer's score for an undoubled contract and a number of tricks; `vul` or `nv`, the contract with an `x` in front |
| `imps(score(vul, x4S, 10) - 620)` | a score difference in IMPs |
| `tricks(north, spades)` | the tricks North takes as declarer in spades with all four hands open (double dummy); the strain can also be `notrumps` |

Everything from `controls` down also takes a suit, like `hcp` does.

## Shapes

A shape is four digits in the order spades, hearts, diamonds, clubs: `5431` is five spades, four hearts, three diamonds and a club. An `x` stands for any length, so `5xxx` is exactly five spades. `any` in front allows the lengths in any suits: `any 5431` is every 5-4-3-1 hand.

Join shapes with `+` and take some away with `-`:

```
shape(north, any 4333 + any 4432 + any 5332)
shape(south, xx6x + xx7x - any 4xxx - any 5xxx)
```

The first is a balanced hand. The second has six or seven diamonds and no four- or five-card suit beside them.

### Shapes in braces

With braces instead of brackets you get the shorter notation of dpp, the preprocessor that comes with Dealer. It has no `any`; brackets around lengths mean any order instead.

| Written as | Means |
|---|---|
| `shape{north, (4432)}` | 4-4-3-2 in any suits |
| `shape{north, 5+xx5+}` | at least five spades and five clubs |
| `shape{north, 2-xxx}` | at most two spades |
| `shape{north, x[3-5]x[13]}` | three to five hearts, one or three clubs |
| `shape{north, 5s(431)}` | five spades, the other suits 4-3-1 in any order |
| `shape{north, 5M(xxx)}` | five cards in a major |
| `shape{north, 5M5m(xx)}` | five in a major and five in a minor |
| `shape{north, 4M(3+3+2+)}` | balanced with a four-card major |
| `shape{north, x5+xx:h>s,h>=d,h>=c}` | five or more hearts, longer than spades and no shorter than a minor |

After a colon come conditions on the lengths `s`, `h`, `d` and `c`, joined with commas for "and" or with `or`. Write them without spaces around `+` and `-`. Shapes are joined with `+` and `-` as before: `shape{north, (4432) + (4333)}`.

## Combining

- `and`, `or`, `not`, or as in C `&&`, `||`, `!`
- `==`, `!=`, `<`, `<=`, `>`, `>=`. Equal is two signs; a single `=` gives a name.
- `+`, `-`, `*`, `/`, `%`. Division rounds down.
- brackets, and `test ? this : that`

A true comparison is 1 and a false one 0, so they can be added up.

## Examples

A 1NT opening opposite a singleton or void:

```
produce 8
opener = hcp(north) >= 15 and hcp(north) <= 17 and shape(north, any 4333 + any 4432 + any 5332)
shortness = shape(south, any 0xxx + any 1xxx)
condition opener and shortness and hcp(south) >= 8
```

A weak two in a major by West:

```
dealer west
weak2s = spades(west) == 6 and hearts(west) < 4 and top5(west, spades) >= 2
weak2h = hearts(west) == 6 and spades(west) < 4 and top5(west, hearts) >= 2
condition hcp(west) >= 6 and hcp(west) <= 10 and (weak2s or weak2h)
```

North–South in the slam zone with an eight-card major fit:

```
total = hcp(north) + hcp(south)
majorfit = spades(north) + spades(south) >= 8 or hearts(north) + hearts(south) >= 8
condition total >= 31 and total <= 34 and majorfit
```

Your own hand opposite a raise:

```
predeal south SAQ542, HKJ87, D32, CAK
condition hcp(north) >= 6 and hcp(north) <= 9 and spades(north) >= 3
```

A takeout double of 1♥: East opens, South is short in hearts with support for the other suits:

```
dealer east
opening = hcp(east) >= 12 and hearts(east) >= 5 and spades(east) < 5
takeout = hcp(south) >= 12 and hearts(south) <= 2 and spades(south) >= 3 and diamonds(south) >= 3 and clubs(south) >= 3
condition opening and takeout
```

## Double dummy tricks

`tricks(north, spades)` solves the deal, which takes far longer than anything else in a script: some tens of milliseconds for each deal that gets that far. The generator therefore checks every other part of an `and` first and solves only the deals that pass, whatever order you write them in. Give it something cheap to check:

```
produce 8
condition spades(north) + spades(south) >= 9 and hcp(north) + hcp(south) <= 22 and tricks(north, spades) >= 10
```

Deals are solved on several processor cores at once. Eight deals like these take about a second; a script with nothing but `tricks` in its condition can take much longer. The hand viewer gives such a search thirty seconds, the statistics page five minutes.

Together with `score` it answers questions about contracts:

```
produce 300
balanced = shape{north, (4333) + (4432) + (5332)} and shape{south, (4333) + (4432) + (5332)}
condition balanced and hcp(north) + hcp(south) == 25
action
  average "3NT makes" tricks(north, notrumps) >= 9,
  average "Score not vulnerable" score(nv, x3N, tricks(north, notrumps))
```

Double dummy is not real play: declarer and the defenders see all the cards, so finesses never fail by guessing wrong and the opening lead is always the best one.

## Statistics

The [statistics page](/en/deal-lab/) runs the same scripts over thousands of deals and counts instead of showing boards. The `action` line says what to count; several things are separated by commas.

| Written as | Gives |
|---|---|
| `average "name" expression` | the average of the expression over all deals that fit |
| `frequency "name" (expression, from, to)` | how often each value from `from` to `to` came up |
| `frequency "name" (expr1, from, to, expr2, from, to)` | a table of one value against the other |

```
opener = hcp(north) >= 15 and hcp(north) <= 17 and shape{north, (4333) + (4432) + (5332)}
condition opener
action
  average "South's points" hcp(south),
  frequency "Combined points" (hcp(north) + hcp(south), 15, 37)
```

A true condition counts as 1, so the average of a condition is the share of deals where it holds:

```
fit = spades(north) + spades(south) >= 8 or hearts(north) + hearts(south) >= 8
action average "Major fit" fit
```

The page also says how many random deals it had to try, which tells you how rare your condition is. It counts up to a million deals and stops after a minute, or after five minutes when the script uses `tricks`.

## What does not work here

- the print actions; you always get the deals themselves
- doubled contracts in `score`, which Dealer does not have either

The generator in the hand viewer looks for five seconds at most. If your conditions are very rare it finds fewer deals than you asked for and says so.

The full description of the original language is in the [Dealer manual on BBO](https://www.bridgebase.com/tools/dealer/Manual/input.html).
