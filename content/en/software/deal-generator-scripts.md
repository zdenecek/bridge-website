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
| `action …` | Accepted and ignored. |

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

Everything from `controls` down also takes a suit, like `hcp` does.

## Shapes

A shape is four digits in the order spades, hearts, diamonds, clubs: `5431` is five spades, four hearts, three diamonds and a club. An `x` stands for any length, so `5xxx` is exactly five spades. `any` in front allows the lengths in any suits: `any 5431` is every 5-4-3-1 hand.

Join shapes with `+` and take some away with `-`:

```
shape(north, any 4333 + any 4432 + any 5332)
shape(south, xx6x + xx7x - any 4xxx - any 5xxx)
```

The first is a balanced hand. The second has six or seven diamonds and no four- or five-card suit beside them.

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

## What does not work here

- `tricks` (double dummy tricks), `score` and `imps`
- `cccc` and `quality`
- the print and statistics actions; the generator always gives you the deals themselves
- shapes written as `5+xxx` or `(4432)`, which belong to a separate preprocessor of Dealer

The generator looks for five seconds at most. If your conditions are very rare it finds fewer deals than you asked for and says so.

The full description of the original language is in the [Dealer manual on BBO](https://www.bridgebase.com/tools/dealer/Manual/input.html).
