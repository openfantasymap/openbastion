# Store art and text

What OpenBastion's store pages use, on Wavedash and on itch.io. None of it is in the game's builds.
All of it is drawn from the game itself, driven through its hook `window.__openbastion` by the
scripts in `tools/store/` (Playwright, WebGL through SwiftShader), and composed in the game's own
look (Cinzel and Fredoka, parchment, slate and gold).

| File | Size | What it shows |
|---|---|---|
| `cover.png` | 1920 × 1080 | The title and tagline over the One building keep (stone) at dusk, its windows lit, among trees. |
| `itch-cover.png` | 630 × 500 | The title over the same keep at dusk. |
| `itch-banner.png` | 1920 × 600 | The title and tagline beside the keep at dusk. `itch-banner-960.png` is 960 × 300. |
| `screenshot-1.png` | 1920 × 1080 | Lay the land, dig the cellars: the hex board round the keep, the cellars below. |
| `screenshot-2.png` | 1920 × 1080 | One building: the blueprint (and its tools) and the keep risen from it in 3D. |
| `screenshot-3.png` | 1920 × 1080 | Five styles: stone keep, timber hall, dwarven hold, elven spire, desert fort. |
| `screenshot-4.png` | 1920 × 1080 | Look inside: the ground floor, the first floor and the cellar cut open, furnished by use. |
| `screenshot-5.png` | 1920 × 1080 | A turn's log: a bandit raid's sum written out, the damaged rooms marked on the building. |
| `screenshot-6.png` | 1920 × 1080 | Crew and Lair (Forged in the Dark): the lair in 3D, the Crew tab in downtime. |
| `screenshot-7.png` | 1920 × 1080 | At a Tabula table: the master's page and a player's phone with her sheet and a sealed note. |
| `screenshot-8.png` | 1920 × 1080 | The printed bastion sheet: the building, each storey's plan, the facilities, the log. |
| `preview.webm` | 1280 × 720 | The preview video, about 42 s, VP8, no sound: the title; the board laid round the keep and the cellars dug; the blueprint drawn and given uses; the keep rising with its scaffolding; stone, dwarven, elven; "Look inside" storey by storey; night; a raid and the repairs; the end card ("Play free in your browser"). |
| `listing.md` | | The store text in English and Italian, credits (with the SRD attribution), classification. |

The trees round the keep in the cover, the banners and the video's title and end cards are the
game's own models (KayKit), set there for the picture; the dusk sky is the picture's too (the game's
night is darker). Everything else is as the game draws it.

## Making them again

Serve the repository, then run the scripts in the Playwright image (1.49.1):

```sh
python3 -m http.server 8517 --bind 127.0.0.1 &        # in the repository
docker run --rm --network host -v $PWD:/w -w /w mcr.microsoft.com/playwright:v1.49.1-noble sh -c '
  npm i --no-save playwright@1.49.1 >/dev/null &&
  URL=http://127.0.0.1:8517/ node tools/store/capture.mjs /tmp/raw &&   # the raw pictures
  node tools/store/compose.mjs /tmp/raw store &&                         # the store images
  URL=http://127.0.0.1:8517/ node tools/store/video.mjs'                 # store/preview.webm
```

* `tools/store/stage.mjs` builds the bastions (the keep and its bailey on the blueprint, the
  countryside board and its cellars) with the game's own commands, hides the page's bars for the
  pictures, and sets the camera, the dusk and the trees.
* `tools/store/capture.mjs <dir> [sections]` writes the raw pictures: `styles`, `inside`, `dusk`,
  `keepui` (the blueprint, the 3D view, the log after a raid, the sheet), `country`, `crew`, and
  `tabula` when `TABULA=` names a lilienstern-server with Tabula on and its test-only unsigned tokens
  (`LIL_TABULA=on LIL_TABULA_DEV_UNSIGNED=1 LIL_ORIGINS=http://127.0.0.1:8517`).
* `tools/store/compose.mjs <dir> [out]` lays them out and warns about any text running off its box.
* `tools/store/video.mjs` records the video on Playwright's fake clock, 1/25 s a frame, each frame a
  screenshot piped into Playwright's ffmpeg: smooth however slow SwiftShader is (it takes some
  minutes).

**Wavedash** (Developer Portal): cover `cover.png`, the screenshots in order, the video
`preview.webm`, description, genre and tags from `listing.md`. The game id goes in `wavedash.toml`
(empty now) or the repository variable `WAVEDASH_GAME_ID_OPENBASTION`.

**itch.io** (Edit game): cover `itch-cover.png`, banner `itch-banner.png`, the screenshots, the
video (itch takes a YouTube or Vimeo link: upload `preview.webm` there first), the long description
and credits; the HTML5 build pushed by `tools/itch.sh` (`sirmmo/openbastion:html5`), played in the
browser, mobile friendly.
