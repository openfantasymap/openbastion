# Store art and text

What OpenBastion's store pages use, on Wavedash and on itch.io. None of it is in the game's builds.
Made by `tools/store-art.mjs` from the screenshots the Playwright playthroughs take (desktop
1280 × 800 and a 390 × 844 phone), composed in the game's own look; the icon is `tools/icons.mjs`'s.

| File | Size | What it shows |
|---|---|---|
| `cover.png` | 1920 × 1080 | The title and tagline; the land above, the cellars below, a player's herb garden in a shared session (phone). |
| `itch-cover.png` | 630 × 500 | The icon and the title. |
| `itch-banner.png` | 1920 × 600 | The title over the two levels. `itch-banner-960.png` is 960 × 300. |
| `screenshot-1.png` | 1920 × 1080 | Laying the land round the keep, the step guide. |
| `screenshot-2.png` | 1920 × 1080 | The cellars: a storeroom and a forge, a vault waiting for coin. |
| `screenshot-3.png` | 1920 × 1080 | A tile's card: what can stand there and whether the land suits it. |
| `screenshot-4.png` | 1920 × 1080 | A turn's log: a merchant caravan and a goblin raid, the sum written out. |
| `screenshot-5.png` | 1920 × 1080 | Online on a phone: choosing your character, building, the shared log. |
| `screenshot-6.png` | 1920 × 1080 | The printed bastion sheet. |
| `listing.md` | | The store text in English and Italian, credits (with the SRD attribution), classification. |

**Wavedash** (Developer Portal): cover `cover.png`, the screenshots in order, description, genre and
tags from `listing.md`. The game id goes in `wavedash.toml` (empty now) or the repository variable
`WAVEDASH_GAME_ID_OPENBASTION`.

**itch.io** (Edit game): cover `itch-cover.png`, banner `itch-banner.png`, the screenshots, the long
description and credits; the HTML5 build pushed by `tools/itch.sh` (`sirmmo/openbastion:html5`),
played in the browser, mobile friendly.
