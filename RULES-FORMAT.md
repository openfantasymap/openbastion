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

## The SRD attribution

The `srd52-lite` package carries, in its manifest, the attribution the SRD 5.2.1 asks every work
that uses it to include; the game shows it (menu › About and credits) and prints it on the sheet:

> This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of
> the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the
> Creative Commons Attribution 4.0 International License, available at
> https://creativecommons.org/licenses/by/4.0/legalcode.
