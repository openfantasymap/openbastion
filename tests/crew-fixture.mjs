// A small, invented crew package for the engine's tests of `[crew]` (js/crew.js): a lair room, a
// vault, a claim map of three, two activities, one trouble for every heat and roll, a rival with a
// raid clock. Not the shipped rules (rules/forged): those have their own tests.
import { shippedPackages, schema } from './helpers.mjs';
import { loadPackages, compileRules } from '../js/package.js';

export const files = {
  'package.toml': `id = "test-crew"
name = "Test crew"
kind = "bastion"
version = "1.0.0"
namespace = "Book"
license = "GPL-3.0-or-later"
original = true
requires = []
replaces = ["openbastion", "srd52-lite"]
params = "params.toml"
scripts = ["book.gbx"]
catalogues = ["book.toml", "crew.toml"]

[engine]
turn_days = 7
event_chance = 0
room_cost_per_square = 0

[engine.start]
"Coin" = 2

[[preset]]
id = "standard"
name = "Standard"
[preset.params]

[[preset]]
id = "slow-heat"
name = "Slow heat"
[preset.params]
heat_track = 12

[[toggle]]
id = "entanglements"
name = "Entanglements"
default = true

[[toggle]]
id = "attacks"
name = "Attacks"
default = true

[[toggle]]
id = "costs"
name = "Costs"
default = true

[[toggle]]
id = "vice"
name = "Vice"
default = true

[[toggle]]
id = "war"
name = "War"
default = true
`,
  'params.toml': 'heat_track = 9\n',
  'book.toml': `[system]
name = "Test crew"
space_squares = 1

[[category]]
id = "lair"
name = "Lair"
acquire = "grant"
enlarge = false

[[category]]
id = "up"
name = "Upgrade"
acquire = "build"
enlarge = true

[[category]]
id = "venue"
name = "Venue"
acquire = "grant"
enlarge = false

[[size]]
id = "one"
name = "One"
space = 9
build = { "Crew.Upgrade" = 1 }

[[size]]
id = "two"
name = "Two"
space = 16
build = { "Crew.Upgrade" = 2 }
enlarge = { "Crew.Upgrade" = 1 }

[[facility]]
id = "den"
name = "Den"
category = "lair"
start = true

[[facility]]
id = "vault"
name = "Vault"
category = "up"
[facility.crew]
vault = [8, 16]

[[facility]]
id = "alarms"
name = "Alarms"
category = "up"
[facility.crew]
secure = [1, 2]

[[facility]]
id = "gym"
name = "Gym"
category = "up"
[facility.crew]
train = "prowess"

[[facility]]
id = "clinic"
name = "Clinic"
category = "venue"
[facility.crew]
claim = "clinic"

[attack_rule]
method = "fitd"
name = "Raid"
`,
  'book.gbx': 'unitRule den-stands\n    appliesTo Book.den\n    log Facilities 1\nend\n',
  'crew.toml': `[crew]
heat_track = $heat_track

[[crew.activity]]
id = "acquire"
kind = "asset"
name = "Acquire"

[[crew.activity]]
id = "project"
kind = "project"
name = "Project"

[[crew.activity]]
id = "recover"
kind = "recover"
name = "Recover"

[[crew.activity]]
id = "reduce-heat"
kind = "heat"
name = "Reduce heat"

[[crew.activity]]
id = "train"
kind = "train"
name = "Train"

[[crew.activity]]
id = "vice"
kind = "vice"
name = "Vice"

[[crew.claim]]
id = "turf-a"
name = "Turf"
turf = true
at = [1, 1]

[[crew.claim]]
id = "turf-b"
name = "Turf"
turf = true
at = [0, 1]

[[crew.claim]]
id = "clinic"
name = "Clinic"
dice = { recover = 1 }
venue = true
at = [3, 1]

[[crew.claim]]
id = "den-of-vice"
name = "Den of vice"
income = true
at = [2, 0]

[[crew.claim]]
id = "fence"
name = "Fence"
payoff_coin = 2
tags = ["burglary"]
at = [2, 2]

[[crew.trouble]]
id = "pay-up"
name = "Pay up"
faction = "enemy"
  [[crew.trouble.choice]]
  id = "pay"
  label = "Pay"
  effects = { coin = "-tier", rep = -1 }
  [[crew.trouble.choice]]
  id = "refuse"
  label = "Refuse"
  effects = { status = -1 }
  default = true

[[crew.trouble]]
id = "talk"
name = "Talk"
  [[crew.trouble.choice]]
  id = "talk"
  label = "See"
  fortune = 2
  poor = { heat = 2 }
  partial = { heat = 1 }
  default = true

[[crew.entanglement]]
heat = [0, 99]
roll = [1, 3]
options = ["pay-up", "talk"]

[[crew.entanglement]]
heat = [0, 99]
roll = [4, 6]
options = ["talk"]

[[crew.faction]]
id = "rivals"
name = "Rivals"
tier = 1
status = -2
clock = { name = "Raid", size = 4, kind = "raid" }

[[crew.faction]]
id = "friends"
name = "Friends"
tier = 2
status = 3
`,
};

/** The fixture loaded (with the shipped packages, which it replaces) and compiled. */
export async function crewSet(extra = {}) {
  const pkg = { dir: 'rules/test-crew', files: { ...files, ...extra }, origin: 'imported' };
  const set = loadPackages([...(await shippedPackages()), pkg], schema);
  const cache = new Map();
  const C = (s) => {
    const k = JSON.stringify([s.settings?.preset ?? s.preset, s.settings?.toggles ?? s.toggles, s.settings?.params ?? s.params]);
    if (!cache.has(k)) cache.set(k, compileRules(set, s.settings || s));
    return cache.get(k);
  };
  return { set, C, pkg };
}
