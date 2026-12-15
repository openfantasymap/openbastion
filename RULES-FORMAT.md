# OpenBastion rules packages

OpenBastion's rules are not in its code. They are **GlassBox packages**: folders of plain-text
files that the game reads, checks and runs. The game ships two:

| Package | Kind | What it is | Licence |
|---|---|---|---|
| `rules/srd52-lite/` | setting | hirelings' pay, creatures (CR, XP), equipment prices and crafting rules from the D&D **System Reference Document 5.2.1** | CC-BY-4.0, with its attribution |
| `rules/openbastion/` | bastion | **the original rules**: lands, facilities and their orders, staff, upkeep, loyalty, events, choices, attacks, rumours, presets, switches | GPL-3.0-or-later |

The bastion package *requires* the setting package. A group can replace either, or both, with its
own (menu › Rules › Import your own rules): for instance a bastion package written from a book the
group owns. **The shipped rules are original**; a package a group imports is that group's own
business and responsibility, and the game says so wherever the rules are named.

Two more folders are templates for such packages, original and fictional:

| Package | What it is |
|---|---|
| `rules/templates/blank/` | a **bastion system** with every section present and nothing in it |
| `rules/templates/example/` | "Example Keep rules": invented content that uses every feature of a bastion system |
| `rules/templates/forged/` | a crew and its lair, Forged in the Dark ([below](#a-crew-and-its-lair-forged-in-the-dark)) |

A **bastion system** (below, [A bastion system from your own book](#a-bastion-system-from-your-own-book))
is the shape of a book's bastion rules (categories, level gates, sizes, order kinds with
outcomes, hirelings, turn length, event tables, an attack rule), with no content filled in. The
rules editor in the game (menu › Rules › Your own rules) writes such packages.

This page describes the format, how the game runs it, how to write a facility, how packages are
layered, and how a world host attaches a bastion to a bigger GlassBox world.

## A package

```text
rules/openbastion/
├── package.toml      the manifest: what the package is, needs and declares
├── params.toml       its numbers, used as $name in every other file
├── lands.gbx         GlassBox rules: what each kind of land gives the maps round it
├── economy.gbx       GlassBox rules: facilities, their orders, people, upkeep
├── surroundings.gbx  GlassBox rules: the built-in world round a bastion (standalone only)
├── events.bst        bastion scripts: events, choices, attacks, outcomes, rumours
└── facilities.toml   the catalogue: lands, facilities (with their orders), defenders
```

Every file is checked when a package is loaded, and every problem is reported with its file and
line:

1. **TOML** (`package.toml`, `params.toml`, catalogues) is read by `js/glassbox/toml.js`, then
   checked against the **JSON Schema** in `rules/schema/package.schema.json` (`$defs/manifest`,
   `$defs/catalogue`), e.g. `rules/mine/facilities.toml:42: facility[3].where: must be one of
   "above", "below", "either", not "underground"`.
2. **GlassBox rules** (`.gbx`) are compiled by GlassBox itself (`js/glassbox/glassbox.js`, a
   bit-for-bit port of the `glassbox` crate, kept faithful by the conformance suite in
   `tests/glassbox/`), e.g. `economy.gbx:212: expected a number after "global Bastion.Timber out"`.
3. **Bastion scripts** (`.bst`) are compiled by `js/script.js`, which also checks every name they
   use (creatures, facilities, switches, tables, attacks, the decisions a question needs), e.g.
   `events.bst:301: there is no creature "dragonling"`.
4. **The set** is checked as a whole: every package a package `requires` is there; no parameter,
   resource, map, land, facility, defender, creature or item is declared twice; every facility's
   costs name declared resources; every order has a GlassBox rule; every defender is a creature.

### package.toml

```toml
id = "openbastion"                 # lower-case, dashes; a package with a shipped id replaces it
name = "OpenBastion: the original rules"
name_it = "OpenBastion: le regole originali"
kind = "bastion"                   # bastion, setting or world
version = "1.0.0"
namespace = "Bastion"              # its unit kinds are Bastion.<...>
license = "GPL-3.0-or-later"
original = true                    # written for OpenBastion (the game shows it)
requires = ["srd52-lite"]          # packages loaded before this one
params = "params.toml"
scripts = ["lands.gbx", "economy.gbx", "events.bst"]   # .gbx and .bst may be mixed in a file
standalone = ["surroundings.gbx"]  # only when no world host is attached
catalogues = ["facilities.toml"]
attribution = "..."                # a setting package's required attribution (shown in the game and on the sheet)

[[resource]]                       # GlassBox resources it declares
id = "Bastion.Food"
scope = "global"                   # local (a unit's), global (the bastion's stores), agent (sent along the graph)
reach = 0                          # agent: how many steps it travels
name = "Food"
unit = "rations"
value = 0.5                        # what a market pays for one, in gp
goods = true                       # counts against storage, can be plundered
equipment = true                   # (stocks) sells at half (SRD)
stock = ["weapon"]                 # (stocks) the SRD item kinds a character can take from it

[[map]]                            # GlassBox maps it declares
id = "World.Danger"
decay = 0.1                        # share lost every day
diffuse = 0.2                      # share spread to the neighbouring places every day
max = 100
port = "both"                      # in, out or both: shared with a world host (below)
driven = "season"                  # set every day by the engine's calendar

[[unit]]                           # unit kinds that are not in a catalogue
id = "World.wilds"

[engine]                           # how the engine runs turns, events and attacks (values may be $params)
turn_days = $turn_days             # days in a bastion turn
event_chance = $event_chance       # chance of an event at the end of a turn
attack_scale = $attack_scale       # raiders' numbers are multiplied by it
threat_xp = 25                     # a creature's threat is its XP / threat_xp
fortune = [0.8, 0.9, 1, 1, 1.1, 1.2]   # the defence is multiplied by one of these, on a die
warned = 1.25                      # defence when a watchtower keeps watch
drilled = 1.25                     # defenders' strength while the barracks drill
armed = 1.5                        # defenders' strength when the armoury can arm them
leave_below = 0.5                  # hirelings whose GlassBox satisfaction is below this...
leave_chance = $leave_chance       # ...may walk out at the end of a turn, unless
calm_keeps = 2                     # the Calm map at their post is at least this
intel_per_rumour = 5
storage_base = $storage_base       # goods of each kind kept without storerooms
storage_per_area = $storage_per_area
tile_cost = $tile_cost             # gp to lay a tile above
village_cost = $village_cost
dig_cost_per_cell = $dig_cost_per_cell
repair_share = 0.25                # repairs cost this share of the build
start_season_day = 90              # day of the year a bastion starts on (90: the start of summer)
[engine.start]                     # starting stores
"Coin" = $start_coin
[engine.surroundings]              # the built-in surroundings' numbers, shown to the DM
wild_danger = $wild_danger

[[table]]                          # event tables, drawn by weight
id = "raid"
weight = $w_raid
attacks = true                     # skipped while the Attacks switch is off

[[preset]]                         # presets set parameters and switches
id = "siege"
name = "Siege"
[preset.params]
event_chance = 0.9
[preset.toggles]
attacks = true

[[toggle]]                         # switches
id = "upkeep"
name = "Upkeep and wages"
default = true
[toggle.off]                       # parameters while it is off
srd_wage_skilled = 0
```

Every switch is also visible to the rules as a global resource, `Bastion.Switch.<id>`, kept at 1
while it is on and 0 while it is off, so a rule can be gated on it (`test global
Bastion.Switch.upkeep atLeast 1`). The engine itself reads the switches `events`, `attacks`,
`loyalty`, `seasons`, `buildtime`, `costs`, `approve` and `party`.

### params.toml

A flat list of numbers, strings and booleans. `$name` stands for the value in every file of every
package of the set (a set has one parameter name space: two packages may not declare the same
name). Presets, switches and the Dungeon Master's settings override them; the package is compiled
again with the new values, which is cheap and deterministic.

## How the game runs a package

**Places.** Every tile above ground (`a:q,r`), every piece dug below (`b:<id>`) and, with no world
host, three places of the built-in surroundings (`w:wilds`, `w:village`, `w:market`) are GlassBox
places. Touching tiles are neighbours; pieces joined by a door are neighbours; the keep's tile
(the **gate**) and the stairs below it are neighbours, which makes the two maps one bastion. The
wilds touch every tile at the edge of the land; the village lies beyond the gate, the market
beyond the village.

**Units.**

| GlassBox unit | Where | One for each |
|---|---|---|
| `Bastion.land.<land>` | its tile | tile of that land (a mixed tile: one for each of its lands) |
| `Bastion.<facility>` | the facility's first tile or room | area of a facility with no order |
| `Bastion.<facility>.<order>` | the same | area of a facility carrying out `<order>` |
| `Srd.hireling.skilled`, `Srd.hireling.untrained` | the facility they work at | hireling |
| `Bastion.defender.<kind>` | the facility that houses them | defender |
| `World.wilds`, `World.village`, `World.market` | the surroundings | (standalone only) |

A facility's **area** is its tiles above, or its rooms' cells divided by 9 and rounded up below (a
3×3 room is 1, 5×3 is 2, 5×5 is 3, 7×5 is 4). Enlarging adds a tile or a room next to it, so a
bigger facility is more units, and takes more hirelings.

**Time.** One GlassBox tick is **one day**. When the Dungeon Master lets days pass, the engine
steps the world a day at a time, and every `turn_days` days ends a **bastion turn**:

1. goods beyond what the storerooms hold spoil;
2. (Staff loyalty switch) each hireling whose GlassBox *satisfaction* (how well its rules were met:
   pay, rations) is below `leave_below`, and whose post's Calm is below `calm_keeps`, walks out with
   `leave_chance`;
3. full points of `Bastion.Training` turn Guards into Scouts; every `intel_per_rumour` of
   `Bastion.Intel` brings a rumour; a full point of `Bastion.Omens` foretells the next event;
4. questions left unanswered take their `default` decision;
5. (Events switch) with `event_chance` (or always, when foretold) a table is drawn by weight and an
   event of it by its weights, and runs;
6. modifiers run out; the turn's log entry keeps what happened, the change in every store, and the
   **ledger**: what each GlassBox rule took and gave.

**Commands.** Everything a player or the Dungeon Master does is a command (`lay`, `dig`, `build`,
`enlarge`, `order`, `hire`, `assign`, `dismiss`, `recruit`, `release`, `repair`, `demolish`, `take`,
`deposit`, `research`, `answer`; the DM's `advance`, `settings`, `adjust`, `character`, `give`,
`event`, `raid`, `rename`, `location`). A bastion is its first state and its commands: the engine
is pure and seeded, so every client that applies the same commands gets the same fingerprint.

## Writing a facility

A facility is a catalogue entry and the GlassBox rules of its unit kinds. Here is a smokehouse
that turns fish into rations a party can take on the road.

In `facilities.toml`:

```toml
[[facility]]
id = "smokehouse"
name = "Smokehouse"
name_it = "Affumicatoio"
where = "above"                         # above, below or either
seat = ["village", "grass", "coast"]    # the lands it may stand on (below: room kinds)
model = "tavern"                        # the OpenDorf building drawn on its tile
needs = "Bastion.land.Fish"             # shown on its card: is the land right?
build = { Coin = 40, "Bastion.Timber" = 6, days = 4 }
enlarge = { Coin = 20, days = 2 }
staff = { untrained = 2 }               # hirelings per area, by kind
text = "Smokes the catch for the larder."
  [[facility.order]]
  id = "smoke"
  name = "Smoke fish"
  kind = "craft"                        # craft, gather, trade, recruit, study, tend, host, patrol, train
                                        # (a bastion system declares its own order kinds instead)
  staff = "untrained"                   # the hirelings this order puts to work
  text = "4 food a day become 2 days of rations for the road."
```

In a `.gbx` file:

```text
unitRule smokehouse-upkeep
    appliesTo Bastion.smokehouse Bastion.smokehouse.smoke
    test global Bastion.Switch.upkeep atLeast 1
    global Coin in 0.1
end

unitRule smoke
    appliesTo Bastion.smokehouse.smoke
    map Bastion.land.Fish greater 0.3     # a test: only by fishing water
    agent Labour.untrained in 2           # two labourers' day of work
    global Bastion.Food in 4
    global Bastion.Stock.rations out 2   # a stock declared in package.toml
end
```

What GlassBox does with it, every day:

* **tests** (`map M greater n`, `test global R atLeast n`) gate a rule: if one fails, the rule does
  nothing that day;
* **inputs** (`... in n`) scale it: with half the labour or half the food, it takes half and gives
  half (so a facility with one of its two hirelings works at half);
* **outputs** (`... out n`) go to the bastion's stores (`global`), the unit (`local`), the places
  round it (`map ... out n radius r`: `n / (1 + steps)` within `r` steps) or, for agent resources,
  to the units that need them along the graph;
* `log Metric n` counts a metric (the engine reads `Drill` and `Watch` this way).

A hireling's rule (in `srd52-lite/hirelings.gbx`) takes its pay from `Coin` and gives a day of
`Labour.skilled` or `Labour.untrained`, an agent resource with `reach = 0`: it goes only to units at
the hireling's own place, which is the facility it works at.

## Bastion scripts (`.bst`)

Blocks from a keyword to `end`, a statement a line, `#` comments. `label` and `text` are the
English; `label.it` and `text.it` the Italian. Amounts may be **dice**: `2d6`, `1d4+1`, `-2d6*5`,
`1d2-1`, rolled with the bastion's own seeded generator.

```text
event merchant                # an event
    table visitors            # its table
    label A merchant caravan
    text Merchants stop on their way to the coast...
    weight 2                  # its weight in the table (weights add up)
    weight map World.Danger 0.2       # ...k x a map at the gate
    weight global Bastion.Renown 0.1  # ...k x a store
    once                      # at most once a bastion
    cooldown 3                # not again for 3 turns
    if facility market        # conditions (all must hold)
    chance 0.5                # drawn only when the event comes up
    do ask caravan            # effects, in order
end

decision caravan-timber       # a choice an event offers (`do ask caravan`)
    for caravan
    label Sell them 15 timber for 25 gp
    if global Bastion.Timber atLeast 15   # offered only if it holds
    do global Bastion.Timber add -15
    do global Coin add 25
    weight 2                  # how much a bot (or nobody answering) likes it
end

decision caravan-none
    for caravan
    label Nothing today
    default                   # taken when nobody answers by the next turn
end

attack bandits
    label Bandit raid
    from wilds                # wilds, sea, road (above ground) or deep (below)
    foe bandit 2d4+2          # creatures of the setting package (srd.bandit)
    foe bandit-captain 1d2-1
end

outcome routed                # how a fight ends: the first whose ratio holds
    ratio atLeast 1.5         # defence divided by attack
    do captives 1d2
end

rumour rumour-ferry
    text The ferryman downriver has not been seen for a week, but his boat still crosses.
end
```

**Conditions** (`if ...`): `global R <cmp> n`, `map M <cmp> n [at gate|max|mean]`, `facility F
[<cmp> n]`, `nofacility F`, `day|turn|facilities|damaged|staff|defenders|defense|characters <cmp> n`,
`season is spring|summer|autumn|winter`, `on|off <switch>`, `preset is <id>`, `fired|notFired
<event>`, `chance p`. `<cmp>` is `atLeast`, `atMost`, `greater`, `less` or `is`.

**Effects** (`do ...`): `global R add|set|mul <amount>`, `map M add|set|mul n [at gate|max] [radius
r]`, `ask <kind>`, `attack <id>`, `damage any|above|below|target|<facility> [n]`, `repair [n]`,
`staff leave <amount>`, `staff join skilled|untrained <amount>`, `defenders lose <amount>|half`,
`defenders join <defender> <amount>`, `modifier <id> <turns> <factor> [facility]` (that facility's
places produce at `factor`), `plunder <share>` (outcomes: that share of goods and coin, a fifth of
it with a vault), `captives <amount>` (kept if there is a prison), `foretell`, `rumour`, `note
<words>`, `log <metric> [n]`.

**Attacks** are a plain sum, shown whole in the log: the attack is the sum of every foe's threat
(its SRD XP divided by `threat_xp`), times `attack_scale`; the defence is every defender's threat
(half for one unpaid or unfed), times the factors that apply (drilled, armed), plus every
fortification's `defense` times its area (above-ground ones face the wilds, the road and the sea;
below-ground ones, the deep), plus the lands' `defense` (village militia), times `warned` if a
watch was kept; then favours called in (8 each, while the bastion would lose, at most 3), then a
die picks a `fortune` factor. The first outcome whose `ratio` holds for defence ÷ attack ends it.

## A bastion system from your own book

A group that owns a book with bastion rules may type those rules in, for its own table: the
game supports the *shape* of such a system, and a package declares it in a catalogue with a
`[system]` table. Everything in it is optional; nothing is filled in unless the package fills it
in. The game ships no one's content: the blank template has every section empty, the example's
content is invented. **What a group types in is its own, from its own book, for private use: it
is shared only within the group, never published.** The editor marks every package it writes
`private = true` and carries this notice (`notice`, `notice_it`); the game shows it in the rules
dialog, the editor, the exported file and on the printed sheet ("Rules: your group's own
(private)").

### The manifest

```toml
id = "our-bastion-rules"
kind = "bastion"
namespace = "Book"
license = "Private: your group's own rules, not for publication"
private = true                     # a group's own package (never to be published)
notice = "Your group's own rules: ..."
notice_it = "Regole del vostro gruppo: ..."
requires = ["srd52-lite"]          # coin, hirelings' units, SRD creatures for defenders and raiders
replaces = ["openbastion"]         # the original rules are not loaded with it
scripts = ["book.gbx"]
catalogues = ["book.toml"]

[[resource]]                       # the goods the book's orders and events make or cost
id = "Book.widget"
scope = "global"
name = "Widget"

[engine]
turn_days = $turn_days             # the turn: 10 is OpenBastion's own; 7 is the editor's other choice
event_chance = 0                   # (a system rolls its own tables, below)
[engine.start]
"Coin" = $start_coin
```

`replaces` drops the packages it names from the set (an imported package of the same id still
replaces a shipped one, as before). The editor also writes the switches `gates`, `events`,
`attacks`, `costs`, `buildtime`, `approve` and `party`, so the Dungeon Master can turn each
feature on or off at the table (menu › Presets and switches).

### The catalogue

```toml
[system]
name = "Our bastion rules"
space_unit = "squares"             # what a size's space is counted in
start_level = 1                    # characters' level until the DM sets it (Party tab)
source = "the book the group owns" # for the group: where the rules come from

[[category]]                       # facilities that follow the same rules
id = "gated"
name = "Gated"
counts = true                      # the level table limits how many a character may have
acquire = "grant"                  # "build" (cost and days) or "grant" (free, at once)
enlarge = false                    # may they grow to a bigger size?

[[size]]                           # in order, smallest first
id = "small"
name = "Small"
space = 2
build = { Coin = 40, days = 3 }    # to build a facility of this size
enlarge = { Coin = 0, days = 0 }   # to grow one into this size from the one before

[[level]]                          # per character level: how many of each counting category
level = 4
counts = { gated = 1 }

[[order_kind]]                     # the verbs; facilities' orders name one
id = "craft"
name = "Craft"

[[facility]]
id = "test-facility-a"
name = "Test Facility A"
category = "plain"
level = 0                          # the minimum character level
size = "small"                     # its size when built (its build cost too, unless it has `build`)
hirelings = 2                      # who comes to work there with it
notes = "for the group"
source = "p. 0"                    # where it is in the group's book
where = "either"                   # (defaults: either level, any tile or room: seat = ["any"])
seat = ["any"]
  [[facility.order]]
  id = "craft"
  name = "Craft"
  kind = "craft"
  days = 7                         # the work takes (default: one turn)
  repeat = false                   # starts again when done (while it can be paid)
    [[facility.order.outcome]]     # what the player picks when giving the order
    id = "widgets"
    name = "Widgets"
    give = { "Book.widget" = 3 }   # amounts may be dice: "1d4", "2d6*10"
    cost = { Coin = 10 }           # paid when the order is given
    days = 2                       # (overrides the order's)
    roll = "1d20"                  # a check, rolled when the work is done...
    dc = 11                        # ...against this; a miss gives `fail` instead of `give`
    fail = { "Book.widget" = 1 }
    defenders = { sentry = "1" }   # defenders that join

[[defender]]
id = "sentry"
creature = "srd.guard"             # an SRD creature of the setting package
hire = 5
recruit = false                    # hired without a recruit

[[event_table]]
id = "test-happenings"
name = "Test happenings"
dice = "1d10"
when = "turn"                      # turn, order_all, order_any or manual
every = 1                          # (turn) every n turns
order_kind = "tidy"                # (order_all, order_any) the order kind
chance = 1                         # chance it is rolled when its condition holds
  [[event_table.row]]              # rows must not overlap
  min = 6
  max = 8
  label = "Found coins"
  give = { Coin = "2d6" }
  take = { "Book.widget" = 1 }
  damage = 1                       # facilities damaged
  attack = true                    # the attack rule runs...
  attack_dice = "3"                # ...with these dice
  defenders_lose = "1"
  note = "a line for the log"

[attack_rule]
method = "dice"                    # "none", "sum" (OpenBastion's own) or "dice"
name = "Test raid"
dice = "4"                         # how many dice an attack rolls (a number or dice)
sides = 6
lose_on = [1, 2]                   # each die showing one of these takes a defender
undefended_damage = 1              # with no defenders: facilities damaged instead
  [[attack_rule.modifier]]
  facility = "test-facility-c"
  dice = -1                        # dice added (or taken) while it stands
  each = true                      # for each one standing
```

With `method = "sum"`, the editor writes `attacks.bst` with an `attack book-raid` block (its
`[[attack_rule.foe]]` raiders: `creature`, `count`) and OpenBastion's own four outcomes; an
attack is then the plain sum described above. The shipped rules keep the sum.

Every name is checked when the package loads, and every problem named: a facility's category,
size and order kinds, the level table's categories, the resources an outcome or a row gives or
costs, the defenders an outcome brings, the facilities an attack modifier names, overlapping rows,
dice that are not dice, faces a die never shows.

### How the game runs it

* **Building.** A facility stands on any tile laid or any room dug (`seat = ["any"]`). Its cost
  and days are its own `build`, else its size's; a `grant` category costs nothing and is ready at
  once. A facility built by a player belongs to their character; the DM may build one for a
  character (the card's "Build for") or for the bastion.
* **Level gates** (switch `gates`). A character's facility needs the character's level (Party
  tab; the system's `start_level` until set) to be at least the facility's `level`, and, in a
  category that `counts`, fewer facilities of that category than the level table gives: the row
  of the highest level not above the character's. Facilities of the bastion itself (no owner)
  are the DM's call.
* **Sizes.** Enlarging (`enlarge` with no place) grows a facility into the next size, paying that
  size's `enlarge` cost and taking its days; a category with `enlarge = false` does not grow.
* **Orders.** Giving an order (`order` with `option`, an outcome's id) pays its cost; the work
  takes its days (one turn when none is said) while the facility stands undamaged; then the
  check is rolled, the goods or defenders come, and the facility is idle again, or (`repeat`)
  starts again if it can pay. The log says what was made, and the roll.
* **Hirelings** are the facility's `hirelings`: shown on its card and the sheet. (A package may
  still give facilities `staff` to hire with recruits, as OpenBastion's own do.)
* **Turns.** Every `turn_days` (or the DM's setting), the turn ends: each event table whose
  condition holds is rolled (`turn`: every `every` turns; `order_all`: when every standing
  facility that can take `order_kind` was given it this turn, and at least one could;
  `order_any`: when any was; `manual`: only by the DM's `roll`), its row found and done.
* **Attacks** (switch `attacks`) come from a row with `attack = true`, or from the DM (Time tab).
  With `dice`: the dice, plus every standing facility's modifier, are rolled one by one; each face
  in `lose_on` takes a defender at random; with no defenders, `undefended_damage` facilities are
  damaged. Every die is in the log.

New commands: `order` takes `option`; `enlarge` without `at` grows to the next size; `character`
takes `level: { id, level }`; the DM's `roll { table }` rolls a table by hand and `raid { book:
true, dice? }` runs the attack rule. All of it is seeded like the rest: the same commands give the
same fingerprint, on every client of an online room.

### Saves, rooms and the library

* A bastion remembers its rules: the set's hash, and a group's own package by **id and hash**
  (`state.rules.packages`). Opening a save looks for that very package in the save, then in the
  browser's library; if it is not there, the game asks for its file and does not open the save
  with any other rules.
* The **library** keeps a group's packages in the browser's IndexedDB (`openbastion-rules`), with
  a backup of the previous version every couple of minutes of editing and before every restore,
  import or delete; a deleted package can be restored.
* **Sharing within the group:** the editor exports a package file, `<id>.obrules.json`
  (`{ format: "openbastion-rules/1", notice, hash, model, packages: [{ dir, files }] }`); the
  rules dialog imports it. The `model` is the editor's; if the files were edited by hand since,
  they win.
* **Online:** when the DM opens a room, the DM's own package travels with the bastion's snaps to
  the room's players only, who run exactly those rules (the same hash) and cannot edit them.

### The editor

Menu › Rules › Your own rules › Create new (or start from the invented example). One step per
section, each with a "?" help: book and settings (the turn: OpenBastion's 10 days or 7, or any),
categories, sizes, the level table, order kinds (an empty list, or a few plain verbs offered:
craft, empower, harvest, maintain, recruit, research, trade), goods, facilities (one form each;
a list with search, duplicate, reorder, and keys: Alt+N, Alt+D, Alt+↑/↓, /), event tables, and
defenders and attacks. Problems show as you type (the editor's own checks, then the JSON Schema,
GlassBox and the system's on the package it writes). "Try it" plays a few turns on a test
bastion, or one turn on a copy of the current one. "Use & share" founds a bastion with the rules
(or switches the current one, if its facilities fit), exports the package file and lists the
backups. "Advanced" shows and downloads the files: `package.toml`, `params.toml`, `book.toml`,
`book.gbx` (and `attacks.bst`). Hand-edited files can be imported again; files the editor does
not write are kept as they are.

### Pasting from your own book

On the facilities, event tables, sizes and level table steps, **📋 Paste from your book** reads
text the group copies from its own copy (a PDF, an ebook, a scan's OCR) on the device, unless the
user chooses to extract it with their own OpenRouter account (see below)
(`js/paste.js`, a general parser with no knowledge of any book; `js/pastebox.js`, the box):

* **Cleanup:** ligatures, soft hyphens, smart quotes and dashes (`01–40` is `01-40`), words
  hyphenated at a line's end joined, wrapped lines put back together, two columns run together
  taken apart, page numbers and running headers or footers (lines that repeat with a rising
  number) left out, OCR slips inside numbers and dice (`5OO`, `l0`, `ld6`) fixed and marked.
* **Shapes:** `Label: value`, bold labels, a label that ends a caps run, `Label — value` and
  `Label. value` when the paste repeats them; headings (Markdown, bold, capitals, underlined, a
  short title line); bullets; dice (`d100`, `2d6`, `1d4 + 1`), ranges (`01-40`, `17+`, `00`),
  money (`500 gp`), days and weeks, spaces (`16 squares`, `4 x 4`), lists, and order lines
  ("Verb: what it makes, costs, days, a check"). Tables by pipes, tabs, aligned spaces, or a
  range run into its text; a row with no range continues the one before.
* **Batches** split at headings (a heading that repeats is a section of each facility), else
  where the name label (or the first label) comes again, else at blank lines; the user can merge,
  split at a line, or leave a piece out.
* **Layouts (label profiles):** the first paste lists the labels found and the user says once
  what each is (name, category, level, size, hirelings, cost, days, the order kinds, an order, an
  outcome, a description, a note with its label such as a prerequisite, source/page, or nothing);
  words the rules do not know yet (a size, a category, an order verb) are asked once, "a size? a
  category? an order kind? a note?". Answers make a profile, `{ id, name, labels, values, columns
  }`, kept in IndexedDB (store `profiles`) and in the model (`pasteProfiles`, so in the
  `.obrules.json` file, not in the package's files: its hash does not change). Later pastes pick
  the profile that knows the most labels. Profiles can be renamed, edited, deleted, exported as
  `.obprofile.json` (`{ format: "openbastion-paste-profile/1", profile }`) and imported. The only
  profiles shipped are generic: they know the editor's own field names, nothing else.
* **Review:** each facility (or the table) is a filled form beside the lines it came from (a
  field shows its line, a line goes to its field); fields guessed, or from a line with an OCR fix,
  are marked "?". Enter accepts and moves on, Tab goes to the next field to check. Nothing is added
  until "Add them to my rules", which shows what will change and the checks first; a facility
  with the same name as one already there replaces it (its id stays). The editor then offers
  "Undo the paste", which puts the rules back as they were.
* **Privacy:** all of the above runs on the device; nothing pasted is sent anywhere, unless the
  user chooses to extract it with their own OpenRouter account (below), for that paste.

### Extracting with a language model (optional, the user's own OpenRouter account)

The paste box can also have a paste read by a language model, **through the user's own
OpenRouter account** (`js/extract.js`, `js/openrouter.js`, `openrouter-callback.html`). There is
no relay and no key of the game's: the text goes from the browser to OpenRouter and the chosen
model's provider only.

* **Opt-in, each time:** the option ("Extract with a language model") is off whenever the paste box
  opens. The first time it is turned on a notice says what it means (the pasted text goes to
  OpenRouter and the model's provider, under the user's account and their terms; the user is
  responsible for what they send); a short one is shown every time. A switch in step 1 (Settings,
  "In this editor") hides the option altogether; without it the reader on the device works fully
  offline.
* **Sign-in:** OpenRouter's OAuth PKCE flow in a popup (a fresh verifier and state; the callback
  page hands the code back to the opener, same origin only; the code and verifier are exchanged
  for a key). The key stays in the tab's memory: never in localStorage, sessionStorage,
  IndexedDB, the rules, a save, an export or the console. The key is labelled "OpenBastion: paste
  from your book" with a prefilled $1 limit; it can be revoked on OpenRouter. The chosen model and
  OpenRouter's public price list are kept in localStorage (no secret).
* **What is sent:** the paste, cleaned on the device (the same cleanup as above), cut into parts at
  the facilities' edges as the device splits them (at most 7,000 characters a part, 120,000 and 24
  parts in all; a table by lines); for each part one request with our instructions (extract
  faithfully, never invent: leave missing values null; list the fields you are unsure of), the
  fields of the editor's model and, as hints, the labels and words of the user's layout. Nothing
  of the group's rules, saves or anything else. Before sending, the box shows what will be sent,
  where, the model, and the estimated cost from OpenRouter's price list (`prompt` and `completion`
  per token, the instructions and text at about 3.6 characters a token); above 5 cents, or at an
  unknown price, the user ticks a box to confirm it. Progress is shown and Cancel stops sending
  (a part already sent cannot be called back).
* **The answer:** a JSON object per kind of paste (`facilities`, `events`, `levels`, `sizes`),
  asked for with `response_format: { type: "json_schema", json_schema: { strict: true, ... } }`
  and `provider.require_parameters` when the model supports structured outputs, else by the schema
  in the instructions (a code fence or words around the JSON are tolerated). Every answer is
  checked against the schema and for sense (ranges in order, no negative numbers, levels up to
  30); a bad one is asked again once, then the device's reading is used for that part.
  Facilities: `{ name, category, level, size, space, hirelings, cost, days, source, notes,
  orders: [{ kind, days, outcomes: [{ name, makes: [{ good, amount }], cost, days, roll, dc,
  unsure }] }], unsure }`; event rows `{ min, max, label, text, coin_gain, coin_loss, attack,
  damage, unsure }`; the level table `{ categories, rows: [{ level, counts }] }`; sizes `{ name,
  space, build_cost, build_days, enlarge_cost, enlarge_days, unsure }`.
* **Review:** the same review step as a paste read on the device. A field is marked "?" when the
  model said it was unsure, when the value is not in the text (a number or a name the text does
  not show), or when the device's reader read it differently; then both readings are shown and the
  user picks one. A facility only the device found is listed, left out unless put back. Nothing is
  added until confirmed, and the paste can be undone.
* **Errors:** no credit (402), a rate limit (429: waits as asked and tries once more), a timeout
  (tried once more, then the device's reading for that part) and a revoked key (401: signed out)
  each say what happened, with a way back to the reader on the device; every dialog can be closed.

## Layers: a bastion package on a setting package

The bastion package never names the D&D rules directly: it talks to the setting package through
stable ids and **setting ports**:

| Port | From the setting | Used by the bastion |
|---|---|---|
| `Coin` | a global resource, in gp | every price, wage and sale |
| `Labour.skilled`, `Labour.untrained` | agent resources, a day of a hireling's work | every order's work |
| `Srd.hireling.skilled`, `Srd.hireling.untrained` | unit kinds, with their pay | the bastion's hirelings |
| `srd.<creature>` | `[[creature]]`: `name`, `cr`, `xp`, `type` | defenders (`[[defender]] creature = ...`) and foes (`foe <creature>`) |
| `srd.<item>` | `[[item]]`: `name`, `price`, `kind` | what characters take from the bastion's stocks (`stock = ["weapon"]`) |
| `$srd_wage_skilled`, `$srd_feed`, ... | parameters | the bastion's rules may use them |

Anything SRD-derived lives in `srd52-lite`; the bastion package adds only its own rules on top. A
fuller setting package, such as a complete **D&D 5.2 GlassBox package** generated from the SRD 5.2
dataset, can replace `srd52-lite` as long as it provides the same ports (it declares them in its
manifest's `[provides]`), and the bastion's rules need no change. Another setting (a different
game, a different currency) can provide the same ports with its own content.

**Loading several packages together.** A host passes the game a list of packages; later ones of
the same id replace earlier ones (an imported package replaces the shipped one of its id). The set
is ordered so every package comes after those it requires. Ids are namespaced by convention
(`Bastion.*`, `Srd.*`, `World.*`); any clash is an error naming both packages, never a silent
override: two packages may not declare the same parameter, resource (with another scope), map,
land, facility, defender, creature or item.

## A bastion in a bigger world

A bastion is a **located** GlassBox entity: `state.location` says where it stands (`world`, such as
`ofm:planetos` for an OpenFantasyMap world, or a Lilienstern game; `place`, a place's key or name;
`lon`, `lat`), and its rules talk to the world only through **ports**: maps shared with the world.

| Map | Port | The bastion reads it | The bastion writes it |
|---|---|---|---|
| `World.Danger` | both | raids come where it is high (`weight map World.Danger`) | watchtowers, defenders, the keep's petitions and roads take it away |
| `World.Demand` | both | markets sell only where there is demand | every sale takes some |
| `World.Population` | both | taverns, shrines and the keep need people near; recruits come from it | recruiting takes people; village tiles add some |
| `World.Prosperity` | in | a tavern serves where it is above 0.5 | roads add a little |
| `World.Renown` | out | — | the keep, feasts, councils and taverns spread the bastion's name |
| `World.Season` | in | farms and herb gardens give less below 0.4 | — (the engine's calendar sets it, or the world) |

With **no world attached**, the built-in surroundings (`surroundings.gbx`, the `standalone`
scripts) fill the ports: the wilds breathe out danger (`$wild_danger`), the village people and
prosperity, the market town demand; the Dungeon Master can change their numbers (menu › Presets and
switches › Surroundings).

**Attaching a bastion to a world host** (`tests/world.test.mjs` does it with a village and a
market town):

1. compile the bastion's packages without their surroundings: `compileRules(set, settings,
   { standalone: false })`;
2. add the host's own unit kinds and rules to the same GlassBox `Rules` (the host's maps must use
   the `World.*` ids above; its places and units may use any other names);
3. step the bastion with the host's places and units attached:
   `advance(state, ctx, days, { host: { places, links, units } })`, where `places` are the host's
   place keys, `links` pair a host place with a bastion place (`'gate'`, `'boundary'` for every edge
   tile, or a place key), and `units` are `{ key, def, place }`;
4. keep ticks aligned: **one tick is one day**, as in Lilienstern; the host steps its world and the
   bastion together, so maps diffuse across the link both ways the same day. The engine runs the
   bastion's turns (events, attacks, logs) on its own `turn_days` schedule.

Everything stays deterministic: the same world and the same commands give the same fingerprint.

## A crew and its lair (Forged in the Dark)

A bastion system's catalogue may declare **`[crew]`**: then the bastion is a crew's lair, run the
Forged in the Dark way (`js/crew.js`). The shipped example is `rules/forged/` ("Crew and Lair",
compatible with Blades in the Dark, with the Blades in the Dark SRD's attribution); its README
says what it takes from the SRD and how it maps onto OpenBastion. `rules/templates/forged/` is the
same without its invented city, for a group's own variant (the editor's Crew step edits it).

* **The crew's tracks are global stores**, declared by the engine: `Crew.Tier`, `Crew.Hold` (1
  strong, 0 weak), `Crew.Rep`, `Crew.Heat`, `Crew.Wanted`, `Crew.XP`, `Crew.Upgrade` (unspent
  upgrade boxes), and `Coin` if no package declares it. Conditions, the turn's changes and the
  ledger see them; after every command and turn the engine keeps them inside their rules (heat
  into wanted, rep capped and a weak hold firmed, crew advances, coin beyond the vault to the
  scoundrels, stress into trauma).
* **A turn is a downtime phase.** The master's `score` command (`outcome`, `target_tier`, `quiet`,
  `coin`, `tags`, `tithe`, `claim`, `exposure`, `high_profile`, `hostile_turf`, `killing`,
  `extra_heat`, `crew_xp`, `entangle`) ends a downtime still open, brings payoff and heat, rolls an
  entanglement, the claims' income, cohorts' healing and the watched factions' clocks, and opens
  downtime; the bastion's turn (`advance`) closes it (vice's pull, open questions take their
  default).
* **Commands:** `downtime` (`pc`, `act`, `dice`, `help`, `push`, `pay`, and per kind `asset`,
  `min`, `restricted`, `again`, `project`, `name`, `size`, `healer`, `track`, `cohort`),
  `improve` (coin after a roll), `resolve` (`id`, `choice`, `faction`, `pc`), `develop`,
  `upgrade`, `cohort` (`add`, `replace`, `harm`, `remove`), `pc` (`stress`, `harm`, `heal`,
  `condition`, `stash`, `give`, `vice`, `xp`), and the master's `claim`, `faction`,
  `incarcerate`; `raid { book: true, faction }` with `[attack_rule] method = "fitd"`.

```toml
[crew]
heat_track = $heat_track        # numbers (all optional; the SRD's by default): start_tier,
rep_track = $rep_track          # start_hold, start_upgrades, rep_track, turf_max, rep_min,
lair_at = [2, 1]                # tier_cost, tier_max, heat_track, wanted_max, vault_base,
                                # activities, activities_war, extra_activity, pc_coin_max,
                                # stress_max, trauma_max, healing_clock, crew_xp_track,
                                # advance_boxes, cohort_boxes, war_heat, restricted_heat,
                                # asset_coin, repair_coin, cohort_replace, project_size, tithe
[[crew.activity]]
id = "reduce-heat"
kind = "heat"                   # asset, project, recover, heat, train, vice, cohort
dice = "action"                 # tier, action, quality, lowest, none
ladder = [1, 2, 3, 5]           # what 1-3, 4/5, 6 and a critical do

[[crew.claim]]
id = "vice-den"
at = [1, 0]                     # on the claim map (the lair at lair_at)
turf = false                    # turf: one less rep to develop
income = true                   # each downtime: Tier dice, coin = highest - heat
payoff_coin = 0                 # + coin on a score with one of `tags`
heat = 0                        # heat a score; `rep`: rep a score
dice = { recover = 1 }          # dice for an activity; `scale = { gangs = 1 }` in a raid
venue = true                    # can be run from a lair room

[[crew.upgrade]]                # upgrades that are not rooms ("composed", "hardened" are known)
id = "mastery"
boxes = 4

[[crew.cohort_type]]            # gang types
id = "thugs"

[[crew.trouble]]                # what an entanglement can be
id = "rivals"
faction = "neutral"             # none, any, neutral, enemy, negative, ally
none = "avoid"                  # with no such faction it is avoided
  [[crew.trouble.choice]]
  id = "coin"
  label = "Pay (1 coin for each of their Tiers)"
  effects = { coin = "-tier" }  # coin, rep, heat, wanted, hold, status, claim, stress, harm,
  default = true                # cohort, entangle, war, clear_heat, note; amounts are sums of
                                # tier, crew_tier, wanted, heat
  [[crew.trouble.choice]]
  id = "talk"
  label = "See how much they say"
  fortune = 2                   # a fortune roll, and what each result does
  poor = { heat = 2 }
  partial = { heat = 1 }

[[crew.entanglement]]           # every heat and roll exactly once
heat = [0, 3]
roll = [1, 3]                   # the wanted level's dice (none: two, the lower)
options = ["gang-trouble", "usual-suspects"]

[[crew.faction]]
id = "rivals"
tier = 2
hold = 1
status = -2                     # -3 is war
clock = { name = "Raid the lair", size = 8, kind = "raid" }   # raid, claim, grow, other

[[crew.district]]
id = "docks"

[crew.attack]                   # dice per part of a raid: tier, secure, quarters, hidden, gang, scale, weak
tier = 1
```

A lair room may carry its crew part:

```toml
[facility.crew]
vault = [8, 16]                 # the coin the lair keeps, by the room's size
secure = [1, 2]                 # defence dice in a raid, by size
quarters = 1                    # the crew at home: defence dice
hidden = 1                      # dice the raiders lose
train = "prowess"               # training that track here marks one more xp
claim = "vice-den"              # houses the claim (built only while it is held; free in a grant category)
dice = { recover = 1 }          # dice for an activity
```

Nothing of it runs without `[crew]`. `js/tabula.js` reports a lair to a Tabula table: a
`holding.report`, the `blades` model's table tracks, each scoundrel's canonical values.

## The SRD attribution

The `srd52-lite` package carries, in its manifest, the attribution the SRD 5.2.1 asks every work
that uses it to include; the game shows it (menu › About and credits) and prints it on the sheet
(`rules/forged` carries the Blades in the Dark SRD's, and replaces `srd52-lite`):

> This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of
> the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the
> Creative Commons Attribution 4.0 International License, available at
> https://creativecommons.org/licenses/by/4.0/legalcode.

## One building

A bastion founded as **one building** (`site = "building"`) has a blueprint instead of tiles and
cellars (`js/blueprint.js`): rooms drawn in 5-foot squares on storeys from the cellar (-1) up, of
three kinds (`room`, `tower`, `yard`), with doors, arches, windows, gates and stairs. Its rooms are
the GlassBox places (`r:<id>`), joined by doors, arches, gates and stairs; the gate is the keep's
room (else the first gate's, else the first outer door's); with a world host, `gate` is that room
and `boundary` every room with an outer wall.

What a package says about it, all optional:

```toml
# a facility of a catalogue
squares = 12                       # the squares its room needs (default 9); also how many make one area
rooms = ["room"]                   # the rooms it may stand in: room (walled, towers too), cellar, upper,
                                   # tower, yard, any; [] for none (it needs land round it)
furnish = "forge"                  # the furnishing set drawn in its room (data/furnishing.json)

[engine]
room_fit = "refuse"                # a room too small for its facility: refuse, warn or off
room_cost_per_square = 2           # coin to raise a square (towers twice, yards half)
room_days_per_square = 0.25        # days to raise a square

# a bastion system
[system]
space_squares = 1                  # 5-ft squares per unit of a size's space (default 1)
room_fit = "warn"
```

A bastion system's facility needs its size's `space` times `space_squares`; with no `rooms` it may
stand in any room. Without `furnish`, a facility is furnished by the set whose `match` words are in
its id or name, else plainly. The Dungeon Master may override `room_fit` (menu › Settings).

New commands: `plan` with `do` = `room` (`s`, `kind`, `rects`, `name`), `shape` (`id`, `rects`),
`remove` (`id`), `open` (`s`, `x`, `y`, `d`, `t`: door, arch, window, gate, or null), `stairs` (`s`,
`x`, `y`, `on`), `style` (`style`, `id`), `name` (`id`, `name`) and `import` (`plan`, the DM's,
before anything but the keep is built); `raise` (`rid`) builds a room with no facility; `build` at
`r:<id>` raises the room with its facility; `enlarge` with `rects` grows a facility's room (and, in a
system, its size when the room holds the next one); `settings` takes `fit`. Drawing is free; the
plan is in the state, so every client of an online room has the same building and fingerprint.
