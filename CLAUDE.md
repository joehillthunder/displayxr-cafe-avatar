# CLAUDE.md

Ella · Coffee School 3D: a LIFE-SIZE robot-barista avatar who teaches coffee (beans, roast, espresso, milk foam,
aroma) for glasses-free 3D, made for a 27" 4K 3D monitor in a kiosk side panel; also runs 2D. Inspired by a photo
of a robot-barista kiosk whose left screen shows beans and a steaming espresso.

## Ground rules

- **Original design only.** No real company names, logos or kiosk branding. The repo is public.
- **No build step.** ES modules; three 0.161 + `@displayxr/inline3d` 1.60.1 from jsDelivr (import map in index.html).
- **Deploy = push to `main`** (Pages, `.nojekyll`).
- **No `transmission` materials**, **no CSS `backdrop-filter`** (costs ~45 fps woven), live canvases are
  `willReadFrequently` and redraw only on change (see displayxr-ella-barista's CLAUDE.md for the measurements).
- `ella.js`, `ellaskin.js`, `audio.js`, `assets.js`, `util.js` and `assets/models/ella.glb` come from
  displayxr-ella-barista. Changes here: `ELLA_Z`, `baseY` (hover), `EllaSkin.k` (scaled distance thresholds),
  a smaller face patch.

## Life size (js/stage.js)

- A **display rig**, not a camera rig: the canvas is a portal at world z = 0 (`RIG` = (0, 1.5, 0)), and
  `virtualDisplayHeight` = the canvas's physical height from `handle.displayMetrics()` (before that, from
  `?screen=` inches, default 27). One world metre = one real metre. Eye poses come back in the world, so
  `stage.viewer` is the tracked mid-eye and Ella looks right at it.
- Framing `life` (default when the canvas is ≥ 28 cm tall) or `fit` (`vdh = max(0.336, 0.598/aspect)`, the
  27" window on any canvas). `Z` toggles; saved in localStorage.
- Comfort (Shibata, 0.65 m): ~0.18 m in front, ~0.44 m behind. Ella at z = −0.36, wall at −0.54 (dark),
  beans/notes at most ~+0.12.
- Mono 2D is the same portal from one eye (off-axis frustum, pointer parallax).
- The Tripo Ella has a cartoon helmet, so it is scaled by the head (`HEAD_SCALE` 0.7 in main.js → ~27 cm helmet)
  and hovered so her eyes sit at `EYE_Y` 1.5; `ella.waist`/`ella.head` are moved to match the skin.

## Layout

| File | Role |
|---|---|
| `js/main.js` | Boot, HUD (lesson rail, subtitles, readout, context controls), picking, keys, URL params |
| `js/stage.js` | Life-size display-rig stage, mono portal, bloom/grade |
| `js/set.js` | Café behind the glass (wall, copper rail, neon, bokeh, lights), the lesson coaster; `SPOT`, `ENV` |
| `js/lessons.js` | `Director`: props, five lessons as step timelines, bean facts, attract loop, `simulate()` |
| `js/beans.js` | Procedural bean geometry (arabica/robusta), roast ramp, `BeanSwarm`, `HeroBean`, `Cherry` |
| `js/props.js` | Glass `Cup` (crema / latte-art canvas), glass `Pitcher` (foam, whirlpool, bubbles, wand), `Portafilter`, `AromaNotes` |
| `js/input.js` | Ultraleap hands (`watchHands`) + Gamepad + mouse → two virtual hands at z = +5 cm (`PLANE_Z`), life-size in x/y, re-centred vertically; pinch; `HandViz` |
| `js/juggle.js` | Bean juggling: 0.9 m/s² gravity, palms bounce beans toward the other hand, up to 5 beans, best in localStorage |
| `js/barista.js` | "Be the barista": `update()` (before Ella) turns the player's spout point + tip into a hand target; `post()` (after Ella) puts the jug in her REAL palm, then pours: `ArcStream` (g = 9.8), landing-point assist toward the cup's middle, tip ≤ 1 rad, the espresso jug holds exactly the shot; pour height decides milk (high) vs foam + art (low); cup at `GAME_CUP`, Ella steps to x 0.14; scores vs `ORDERS` |
| `js/fx.js` | `Puffs` (instanced steam), `Ribbon`/`Wisps` (golden smoke), `Stream`, `Label` (3D captions) |

A step: `{ say, mood, dur, look, point, present, wave, begin, tick(k, dt), end }`; `look`/`point` may be functions.
No timers: `cafe.director.simulate(sec)` fast-forwards.

## Testing

Serve the folder; headless Chrome over CDP (Python + websocket-client) with `?mono&mute`, then
`cafe.director.play('milk'); cafe.director.simulate(44)` and screenshot. Panel: `displayxr-compat/scripts/run-demo.ps1
-Demo "http://127.0.0.1:8770/?auto&mute"` → 2026-12-09: woven=True, 58.8 fps, 5120×1440, framing life
(that box reported a 69.8 × 39.3 cm canvas).

Hands on the panel (2026-12-09): browser log `[DisplayXR][hands] frame gate: available (rig-scoped joints)` on this display-rig page; juggle mode 59.8 fps woven. Real-hand play not yet tried with a person at the tracker.
Barista game on the panel (2026-12-09): 59.5 fps woven, no errors. Tested headless with mouse and simulated-hand bots (`cafe.barista.last` holds the last scored drink).

Text sizes (2026-12-09, "make it larger"): `LABEL_SCALE` 1.45 in fx.js for every 3D caption (and `Label.show` keeps cards on the window, clear of the rail); subtitle/toast/title use `clamp(…vw…)`; `#fact` is the big explainer card for a picked bean (`hud.fact`). Beans: `BeanSwarm.push` / `nearest` / `hover` (hands push, pinch picks), wired in `Director.handPicks`.

Hands on the HUD (2026-12-09): `js/handcursor.js` maps each tracked hand's BOX position onto the whole window (ring cursor), pinch after an 0.18 s hover clicks the DOM control (range inputs drag); it sets `hand.ui` so `handPicks` and the barista pour ignore that pinch. Roast: touching the slider/RT calls `director.roastBy` (sets `userRoast`), which stops the narration's temperature ramp. `endLesson` keeps `lesson` while juggle/barista is active. Juggle catch: 6 cm palm, 9 cm vertical band, sideways assist within 12 cm, one hand bounces back to itself, G 0.8.

Controller UI (2026-12-09): `js/padguide.js` = context legend (`#padguide`, bottom-left under the rail; menu/lesson/roast/aroma/juggle/barista), glows the first time (no scaling: it would cover the rail), hidden when hands or mouse drive. It also owns D-pad ◀▶ focus over `#controls` (`.pfocus`); `pad:A` asks `padGuide.press()` first. `hud.lesson` moves the rail's `focusIx` to the lesson playing.
