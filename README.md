# OpenBastion

Your D&D party's stronghold, built and run between adventures. Above ground you lay hex tiles and
raise facilities on them; below ground you dig cellars, vaults, forges and crypts. They are **one
bastion**: the keep's tile holds the stairs down. When the Dungeon Master says that days pass,
the bastion works: hirelings gather, craft and trade, wages and upkeep are paid, and visitors,
opportunities, trouble, omens and raids come. Keep it fed, paid and defended, and grow its renown.

**Play:** https://www.fantasymaps.org/openbastion/ (repository: [openfantasymap/openbastion](https://github.com/openfantasymap/openbastion))

OpenBastion joins two games: the free-build sandbox of [OpenDorf](https://github.com/sirmmo/opendorf)
(hex tiles, three.js, KayKit models) above ground, and that of
[OpenDelve](https://github.com/sirmmo/opendelve) (a square-grid dungeon) below. Its rules are written
in [GlassBox](https://crates.io/crates/glassbox), the rule language of Lilienstern, so a bastion is a
located entity that can also live inside a bigger simulated world.

## The rules are original, and replaceable

The rules shipped with OpenBastion are **original**: written for this game, as GlassBox packages,
from first principles. They do not reproduce any published book's bastion rules, facilities, tables
or numbers. What they take from Dungeons & Dragons is only open content from the **System Reference
Document 5.2.1** (CC-BY-4.0): hirelings' pay, creatures' challenge ratings and XP, equipment prices
and the crafting rules, kept in their own package (`rules/srd52-lite`).

A group can load **its own rules** instead (menu › Rules › Import your own rules): a folder or files
of a GlassBox package, checked against a JSON Schema, GlassBox's own parser and the script compiler,
with every problem reported by file and line. Rules a group imports are that group's own
responsibility. The format, and how to write a facility, are in [RULES-FORMAT.md](RULES-FORMAT.md).

## Crew and Lair (Forged in the Dark)

OpenBastion also ships **Crew and Lair**, rules for a crew of scoundrels and its hideout,
compatible with Blades in the Dark (`rules/forged`, chosen when founding, or `?rules=forged`). The
lair is one building whose rooms are the crew's upgrades; a turn is a downtime phase. After each
score the Dungeon Master presses **A score happened…** in the Crew tab (payoff, heat, a claim, an
entanglement), each scoundrel picks their downtime activities, rolled here with every die in the
log, and **End downtime** goes back to free play. Tier, hold, rep, heat and wanted level, coin and
the vault, claims and turf, cohorts, faction clocks and raids, stress, trauma and vice. Presets: by
the book (SRD), gentler heat, no entanglements, solo crew; every part has a switch. The mechanics
follow the Blades in the Dark SRD (CC-BY-3.0), in our own words; its city and factions are
invented for OpenBastion and marked as such. `rules/forged/README.md` says what was taken from
the SRD and what was left out; `rules/templates/forged` is the start of a group's own variant.

## Bring your own book

Does your group own a book with bastion rules, and want to play with those? Type them in, for
your table: **menu › Rules › Your own rules › Create new**. The game supports the *shape* of
such rules and ships none of anyone's content:

* **What you can model:** facility categories (built with coin, or granted as characters rise);
  a minimum level per facility and a per-level table of how many of a category a character may
  have; named sizes with their space and the cost and days to build and to enlarge; order kinds
  (your own verbs) and, for each facility's orders, their outcomes: goods made, costs, days, a
  check with dice, defenders; hirelings per facility; the turn length (OpenBastion's 10 days, 7,
  or any); event tables with dice, ranges, what each row does, and when they roll (every turn,
  when an order kind was given to every facility, to any, or by hand); defenders and an attack
  rule (dice where some faces take a defender, facilities that change the dice), or OpenBastion's
  own sum; each character's own facilities.
* **How to enter it:** the editor has a step for each part, a "?" on each, problems shown as you
  type, duplicate and search to get through a few dozen facilities in an evening, and "Try it"
  to play a few turns on a test bastion. Every feature has a switch, at the table too.
* **Paste from your book:** typing a few dozen facilities is slow, so on the facilities, event
  tables, sizes and level table steps there is **📋 Paste from your book**. Copy text from your own
  copy (a PDF, an ebook, a scan's OCR) and paste it: one facility, a whole chapter of them, or a
  table (tabs, pipes, spaces, or columns run together). The editor cleans it (broken and
  hyphenated lines, ligatures, page headers and numbers, misread digits), splits it into
  facilities for you to check, and asks **once** what your book's labels mean ("this label is the
  size, that one the hirelings..."); it remembers that as your *layout* and uses it the next time,
  with the fields it is unsure of marked "?". Each one is shown as a filled form beside the text
  it came from (Enter accepts and moves on, Tab goes to the next field to check); nothing is added
  until you confirm, and a whole paste can be undone. Scans read by OCR may need more checking. The
  game ships the parser only, never any book's content or layout: the only layouts included are
  generic ones for the invented examples. The paste box can be switched off (step 1, Settings);
  the forms are always there.
* **Extract with a language model (optional, your own OpenRouter account):** for messy layouts,
  scans and rules written as prose, the paste box can also have the text read by a language model,
  **through your own [OpenRouter](https://openrouter.ai) account** and never through any server of
  OpenBastion's: no relay, no key of ours. It is off every time the paste box opens; turning it on
  shows, the first time, what it means (the pasted text goes to OpenRouter and to the provider of
  the model you choose, under your account and their terms; you are responsible for what you
  send), and a short reminder every time. You sign in with OpenRouter (OAuth PKCE, in a popup; the
  key stays in the tab's memory only, never in your rules, saves, exports or files), choose a
  model, and see what will be sent and an estimated cost from OpenRouter's price list (above a few
  cents, or at an unknown price, you tick a box to confirm). A long paste is cut into parts at the
  facilities' edges (at most 120,000 characters), with progress and Cancel. The model answers in
  the editor's own fields (a JSON Schema, with structured outputs where the model has them), marks
  what it is unsure of, and every answer is checked: a bad one is asked again once, then the reader
  on this device is used for that part. The model's reading goes to the same review, with a "?" on
  every field it was unsure of, did not find in the text, or read differently from the reader on
  this device, and both readings side by side to pick from. No credit, rate limits, timeouts or a
  revoked key stop it with a way back to the reader on this device. Settings can hide the option
  altogether.
* **Privacy:** what you type or paste is your group's own, from your own book, for private use.
  It is read in your browser and stays there (IndexedDB, with automatic backups); your layouts
  too. Pasted text is never sent anywhere **unless you choose to extract it with your own
  OpenRouter account**, for that paste. Do not publish it.
* **Sharing with your group:** export the package file and send it to your group only; or open
  an online room: the DM's rules go to that room's players, read only. A save remembers its rules
  by id and hash and asks for them if they are missing, never playing on with others.

The format is in [RULES-FORMAT.md](RULES-FORMAT.md) ("A bastion system from your own book");
`rules/templates/blank/` is an empty package with every section, and `rules/templates/example/`
an invented one ("Example Keep rules") that uses every feature.

## How it plays

1. **Lay the land.** Choose a tile in the Build tab (forest, fields, village, meadow, hills, roads,
   rivers, coasts...) and lay it on a glowing spot next to the land you have. Tiles cost coin.
2. **Raise facilities.** Tap a tile you laid: the card lists the facilities that can stand there,
   with their cost, their days of work and whether the land round them suits them (a farm needs
   fields beside it, a lumber camp woods, a quarry hills). Above ground: farm, lumber camp, quarry,
   mine, herb garden, wool shed and stables, watermill, market, tavern, shrine, watchtower, walls,
   catapult tower, barracks, archery range, blacksmith, harbour, well, dig site.
3. **Dig the cellars.** *Go below* (the stairs under the keep). Dig corridors and rooms, door to
   door, with OpenDelve's rules, and build in the rooms: storeroom, vault, forge, kitchen, feasting
   hall, barracks, prison, chapel, library, crypt, deep mine, fishpond, mushroom grove, crystal
   grotto, armoury, guardroom. A room's size is its area: 3×3 is 1, 5×3 is 2, 5×5 is 3, 7×5 is 4.
4. **Staff and orders.** Open a facility: hire hirelings (each takes a recruit; skilled ones are
   paid 2 gp a day and untrained ones 2 sp, as the SRD has it, and every one eats a ration) and give
   it an order: gather, craft, trade, recruit, study, tend, host, patrol or train. Orders stand until
   changed. Enlarge a facility by building more: another tile or room next to it.
5. **Let time pass.** The Dungeon Master advances the days (Time tab): +1, +7, to the next turn, or
   any number. A day is a GlassBox tick; every turn (10 days, or as the DM sets it) ends with
   storage, loyalty, rumours, maybe an event, and the turn's log.
6. **Defend it.** Hire defenders (SRD creatures: Guards, Scouts, Warrior Veterans, Knights, a Guard
   Captain, Priest Acolytes, Mastiffs), raise walls and towers. An attack is a plain sum, written out
   in the log: the raiders' threat (SRD XP ÷ 25) against the defence (defenders, fortifications,
   villagers, allies), a d6 of fortune, and the ratio decides: routed, held, breached or sacked.

What the bastion makes goes to its stores: coin, food, timber, stone, iron, cloth, herbs, gems,
relics; arms, armour, potions, scrolls and mounts that characters can take at SRD prices;
information (lore, rumours for the DM, foretold events) and allies (favours, called in when the
bastion is attacked). **Renown** is how far its name has spread.

### Presets and switches

**Hearth** (gentle: no attacks, few troubles, a generous start), **Keep** (standard) and **Siege**
(dangerous: events every turn, frequent and stronger raids, a war chest to build walls with). Then
every switch on its own: events, attacks, upkeep and wages, food, staff loyalty, seasons,
construction time, costs of land and digging (off: a sandbox), the DM approving players' orders,
and party play. The DM can also set the days in a turn and the surroundings (how dangerous the
wilds are, how rich the village, how hungry the market).

## One building

A bastion can also be **one building** instead of countryside and cellars: choose "One building"
when founding it (or open `?site=building`). Its site is a **blueprint**, a top-down grid of 5-foot
squares, storey by storey from the cellar up:

* **Draw** rooms (rectangles; "Add a part" makes L-shapes and merged rectangles), towers that rise
  storey on storey, and open yards walled where they meet the outside; put doors, arches, windows
  and gates on walls, and stairs where a room has another above it. Select a room to move it or drag
  its handles; Undo steps back. Upper rooms stand over walled rooms; nothing overlaps. It works with
  a mouse and with fingers, on a phone too.
* **Give a room a use**: tap it, and its card lists the facilities of the active rules (shipped or
  your group's own) that can stand there, each with the squares it needs: "needs 16 squares, this
  room has 12". A room too small is refused, or allowed with a warning, as the rules say (the DM can
  change it, menu › Settings). Drawing is planning and costs nothing; giving a use builds the room
  with its facility, at the rules' costs and days (a plain room, a passage or a yard's wall can be
  built on its own). Enlarging a facility is enlarging its room on the plan, with the cost shown
  first.
* **See it in 3D**: the building rises from the plan, in the manner of
  [OpenInn](https://github.com/sirmmo/openinn): walls with thickness, floors per storey, gabled,
  hipped or flat roofs with battlements, towers, a curtain wall and its gate, spiral stairs, and the
  rooms furnished by their use (a forge has its anvil and hearth, a library its shelves, a barracks
  its bunks...). The mapping from use to furniture is data (`data/furnishing.json`): a group's own
  facility chooses a set by type, else by the words in its name, else a plain one. Styles: stone keep,
  timber hall, dwarven hold, elven spire, desert fort, for the whole building or per wing (a room's
  card). It shows the bastion's state: scaffolding while rooms are built, broken walls and rubble
  after a raid, lit windows by night; "Look inside" cuts it open at a storey.
* **Dwellings**: plans from watabou's [Dwellings](https://watabou.itch.io/dwellings) generator
  (part of Procgen Arcana; "You can use plans created by the generator as you like", attribution
  appreciated) import from its JSON export as a blueprint (menu), and the blueprint exports back to
  that format.
* **The sheet** prints a black-and-white plan of each storey, rooms named, with doors and stairs,
  and the facility table as before.

The plan is part of the bastion's state and changes only by commands, so an online party stays in
step with the same fingerprint; turns, the rules (shipped and your own), the editor, the `World.*`
ports (the gate room and the rooms with an outer wall) work as in the countryside. Old saves stay
countryside.

## Playing alongside a campaign

* **By in-game days.** The DM lets days pass when they pass in the campaign ("7 days pass"); the
  bastion resolves every turn that falls within them, and keeps a log of turns.
* **Shared with the party.** Menu › Presets and switches › Party play, then the Party tab: add the
  characters, each with their own facilities. *Open an online room* makes the DM's browser the
  authority; players join with the code or the invite link (`?join=CODE`), choose their character,
  and build and order their own facilities; the DM lets time pass, answers or approves, and can stage
  events and attacks. Rooms run on the Lilienstern game server's realtime rooms
  (`wss://lilienstern.fantasymaps.org/rt`, or `?server=` for another), which keep a room for a day
  at most. **The bastion lives in the saves**: every browser saves after every change; the DM can
  open a new room from their save at any time and everyone catches up from it; a player whose copy
  is newer can offer it to the DM, who may adopt it. Every client applies the same commands in the
  same order and checks a fingerprint after each, asking the DM for a fresh copy if it ever differs.
* **At a Tabula table.** [Tabula](https://github.com/openfantasymap/table-protocol) is a shared
  table protocol: one log of the party, kept on a Lilienstern server, that the group's apps (a
  character sheet, a transcriber, a virtual tabletop, this game) all read and write. Menu › Party:
  connect to a Tabula table (or the Party tab): sign in, then create a table (you are its master),
  open one you sit at, or take a seat with the master's invitation (with your character's sheet, a
  Foundry or Roll20 fifth-edition export, if you like). The master brings a new bastion to the
  table; from then on it is a **holding of the party** whose state is the replay of the log: the
  master's time at the table runs its turns (a week is seven days), the master's commands are
  orders in the log, players order their own facilities from their own devices (proposed, and
  accepted at once unless the bastion's "approve" switch is on), after each advance the master's
  OpenBastion reports the bastion's fingerprint and every other one checks it, goods and coin go to
  characters as transfers, and a player's device that holds the character's sheet writes them
  there. Sealed notes reach only their seat (the server only ever has the ciphertext). Every part
  is switchable: the Tabula section of the Party tab (the dialog's "Show Tabula"), the master's
  acceptance of the sheet patches after its transfers, and the reports. The online rooms above are
  unchanged; a table is an additional mode. Signing in uses the group's identity provider (AOTM's,
  auth.fantasymaps.org) once OpenBastion has an OIDC client there (`CLIENT_ID` in `js/oidc.js`,
  or `?oidc_client=`, with `oidc-callback.html` as its redirect URI); until then a token can be
  pasted. `?tabula=<server URL>` uses another Lilienstern server; `?party=<table id>` opens that
  table (at once when signed in, else the table dialog filled in), which is how Tabula for
  Foundry VTT's "Open in OpenBastion" links a holding. **A crew's lair** (the Crew and Lair rules)
  sits at a Blades in the Dark table (Tabula's `blades` model) instead: it is attached as a
  holding of type `lair`, the master's scores are orders, the table's downtime phases are the
  lair's turns ("End downtime" passes one), and after each the master's OpenBastion reports the
  turn and raises the table tracks that moved (heat, wanted, rep, tier, hold). A player's
  OpenBastion takes the rules the table's lair or bastion was attached with.
* **On paper.** Menu › Print the bastion sheet: one page with pictures of both levels, the
  facilities, hirelings, stores, defenders and defence, what waits, the rules and the attribution,
  then the turn log. It is laid out for black and white; the browser's print saves it as a PDF.

Saves can be exported to a file and imported (menu); a bastion running imported rules carries them
in its save.

## Development

Plain HTML, CSS and JavaScript modules; no build step, no runtime dependencies.

```sh
python3 -m http.server 8000                    # then open http://localhost:8000
docker run --rm -u $(id -u):$(id -g) -v $PWD:/w -w /w node:22-slim npm test
docker run --rm -v $PWD:/w -w /w node:22-slim node tools/balance.mjs --seeds 10 --turns 72
sh tools/vendor.sh                             # refresh the copied code and models
sh tools/vendor-tabula.sh                      # refresh Tabula's library (vendor/tabula) from table-protocol
LIL_BIN=/path/to/lilienstern-server npm test   # also the Tabula round trip against a real server (mount it into the container)
```

| Path | What |
|---|---|
| `rules/srd52-lite/`, `rules/openbastion/` | the two shipped GlassBox packages (setting and bastion) |
| `rules/templates/blank/`, `rules/templates/example/` | a bastion system with nothing in it, and an invented one using every feature (`tools/templates.mjs` writes both) |
| `rules/schema/package.schema.json` | the JSON Schema of manifests and catalogues |
| `js/package.js` | loads, checks and compiles packages (with presets, switches and parameters) |
| `js/script.js` | the bastion scripts (`.bst`): events, decisions, attacks, outcomes, rumours |
| `js/engine.js` | the bastion: commands, days (GlassBox ticks), turns, events, attacks, fingerprints; pure and seeded |
| `js/places.js` | the two maps (replayed with OpenDorf's and OpenDelve's rules) and the graph of places |
| `js/party.js` | online play: the DM's authority over a realtime room, snapshots, proposals and commits; a mock room for tests |
| `js/saves.js`, `js/sheet.js`, `js/text.js`, `js/i18n.js` | saves (and the rules they need), the printable sheet, log sentences, English and Italian |
| `js/book.js`, `js/editor.js`, `js/library.js` | bring your own book: the editor's model and the package it writes, the editor, the rules library in IndexedDB |
| `js/paste.js`, `js/pastebox.js` | paste from your book: the general parser (cleanup, labels, dice and ranges, tables, layouts learned from the paste) and the paste box (split, labels, review, undo) |
| `js/extract.js`, `js/openrouter.js`, `openrouter-callback.html` | the optional language-model reading through the user's own OpenRouter account: parts, instructions and schema, checks, the two readings; the OpenRouter client (PKCE sign-in, key in memory) and its callback page, from OpenColumns |
| `js/views.js`, `js/main.js` | the two three.js views and the page |
| `js/blueprint.js`, `js/building/` | one building: the blueprint's geometry and checks; the plan editor, the 3D building, furnishing by use (`data/furnishing.json`), and Dwellings JSON (ported from OpenInn) |
| `js/dorf/`, `js/delve/` | copied from OpenDorf and OpenDelve (`tools/vendor.sh`) |
| `js/glassbox/` | GlassBox's JavaScript port, its TOML reader and parameters, as OpenStrata carries them |
| `js/realtime.js` | Lilienstern's realtime client |
| `js/tabula.js`, `js/oidc.js`, `oidc-callback.html` | a bastion at a Tabula table: the master's reports, decisions and transfers, a player's sheet; signing in (OIDC with PKCE) and its callback page |
| `js/replay.js` | the bastion as the replay of a party log: pure, shared with other readers (Tabula for Foundry VTT vendors it with the engine) |
| `js/storeyplan.js` | one storey of a building's blueprint as a black-and-white SVG plan: stands alone (the sheet's plans, and Tabula for Foundry VTT's) |
| `vendor/tabula/` | Tabula's reference library and the `dnd-5.2` and `blades` models, copied from table-protocol (its README says which commit) |
| `tests/glassbox/`, `tools/glassbox-conformance/` | GlassBox's conformance scenarios, and the runner that checks them against the crate |
| `tools/balance.mjs` | bots run bastions for months at each preset and report coin, goods, events and losses |

Tests (`npm test`): the rules packages and a broken custom one (schema, GlassBox and script errors
with file and line, missing requirements, clashes); days and turns; orders and production; costs,
switches, enlarging, digging; permissions; replaying a history; events and attacks from the seed
and the plain sum of an attack; questions and their defaults; saves and export; online play over a
mock room (a DM and two players, forged commits ignored, a late joiner, approval, a room reopened
from a save); a downtime at a Tabula table (the master's week, a player's order, the bastion's
potions and report, a potion to the player's sheet, a sealed note) over the protocol's mocks, and
against a real lilienstern-server when `LIL_BIN` names one; the printable sheet in both languages; a bastion inside a host world; and GlassBox's
conformance against the crate. For bastion systems (invented content only): the schema and the
model, level gates and counts, sizes and enlarging, orders and outcomes, event conditions, the
dice attack and the sum, the editor's package and its round trip, the templates, the IndexedDB
library and its backups; pasting from a book in six invented layouts ("Label: value", a heading
and bullets, a PDF extract with columns, page headers and broken words, OCR noise, tables with
tabs, pipes and spaces, long dashes), splitting a batch, learning a layout and using it again,
asking about a word once, a review that adds nothing until confirmed, undo, 60 facilities in well
under a second, and that nothing pasted goes to the network; with the language-model option, against a mock of
OpenRouter: the PKCE sign-in and the key kept out of saves, exports, storage and logs, what is sent,
answers checked against the schema (asked again once, then the reader on this device), the two
readings compared, a chapter cut into parts with progress and Cancel, the cost estimate and when to
confirm it, no credit, rate limits, timeouts and a revoked key, and that the text then goes to
OpenRouter only; saves bound to their rules by hash, a group's rules in an online room;
and that the shipped rules and an old save go on exactly as before. One building: the blueprint's
geometry (areas, L-shapes, overlaps refused, nothing floating, doors on shared walls, windows,
gates and stairs between storeys), the size check against the rules (refused, warned), giving a room
a use and enlarging it, a group's sizes in squares, furnishing by use, a Dwellings plan in and out,
saves with the site and replays, an online room, raids, the sheet's storey plans, a host world.

## Credits

* Code: GPL-3.0-or-later. Copied from OpenDorf and OpenDelve (Marco Montanari, GPL-3.0-or-later),
  GlassBox's port from OpenStrata (by way of OpenColumns, GPL-3.0-or-later), the realtime client from
  Lilienstern (GPL-3.0-or-later); each copied file says where it came from.
* SRD material: see below.
* 3D models: KayKit Medieval Hexagon Pack, KayKit Dungeon Pack (with its EXTRA pieces), KayKit RPG
  Tools Bits and KayKit Resource Bits by
  [Kay Lousberg](https://www.kaylousberg.com), CC0; Modular Dungeon Kit, Modular Cave Kit, Mini
  Dungeon, Graveyard Kit, Nature Kit, Hexagon Kit, Pirate Kit, Survival Kit, Train Kit and Tower
  Defense Kit by [Kenney](https://kenney.nl), CC0 (licences in each folder of `models/`); Ultimate
  Modular Ruins Pack by [Quaternius](https://quaternius.com), CC0. KayKit's `banner_*` models are
  renamed `pennant_*`.
* Dwellings JSON: the format of watabou's [Dwellings](https://watabou.itch.io/dwellings) (Procgen
  Arcana); reading and writing it is ported from OpenInn.
* [three.js](https://threejs.org), MIT (`vendor/three-LICENSE.txt`); openachievements, MIT or
  Apache-2.0; fonts Cinzel and Fredoka (OFL).

### Blades in the Dark SRD (Crew and Lair)

This work is based on Blades in the Dark (found at http://www.bladesinthedark.com/), product of One
Seven Design, developed and authored by John Harper, and licensed for our use under the Creative
Commons Attribution 3.0 Unported license (http://creativecommons.org/licenses/by/3.0/).

OpenBastion is not affiliated with or endorsed by One Seven Design; "Blades in the Dark" names only
what Crew and Lair is compatible with.

### SRD 5.2.1

This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of
the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the
Creative Commons Attribution 4.0 International License, available at
https://creativecommons.org/licenses/by/4.0/legalcode.

OpenBastion is compatible with fifth edition.

## Publishing

Pages (`.github/workflows/pages.yml`), Wavedash (`wavedash.toml`, `game_id` to be set, and
`tools/wavedash.sh`) and itch.io (`tools/itch.sh`), as in the other games: see OpenDorf's README for
the steps. The store art and listing are in `store/`.
