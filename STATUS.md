# Gate 0 web: status

**2026-12-02 ~06:00 (integrator): Kai's Hermès redesign is built, exported and baked.** Open http://localhost:8093
(`?bake=0` = real-time light for comparison).
- Full build `build.py --save --glb` at 03:33: every module ok (shell, 7 rooms, apron, concourse dress, stand-ins,
  products, merch, tripo, spa_dress), no rolled-back module. New `graybox.glb` (16 MB), `collision.glb`, `merch.glb`,
  `dress.glb`, `tour.json`, `zones.json`, `blender/gate0.blend`. One Blender warning: `lounge__wall__wall_skin.001`
  "is not valid" (FIXLIST).
- Lightmaps: all 9 spa groups rebaked on the new geometry (`run_bake.sh --refreeze`, 64–128 spp per group, OIDN),
  live 05:56. `baked.glb` 3.3 MB + 9 atlases 1.7 MB. 669 baked objects, 0 stale (the old travertine desk drum is
  gone from the reception bake). Concourse stays real-time.
- Checks (headless, numbers only): page loads with `?bake=1` and `?bake=0`, no console errors or warnings;
  `shoot.mjs` 18/18 walk tests pass; lounge 39.5 fps avg headless, load 13 s, heap 400 MB; render 4–5 ms at the
  reception/changing/lounge stops, ≤ 548 calls, ≤ 1.28 M tris on screen. Stills: `web/shots/bake/r2int_*`.

**2026-11-30 ~21:45 (web integrator): full build with real materials and real-time light.** Every module builds
(shell, 7 room modules, apron, vitrines, curtain, furniture, products, Tripo swap); the guided tour and all 17
walk tests pass. No bake yet: this is the fast-iteration stage (AGENTS 20:30 process change). Kai reviews by walking it.

What changed in this pass:
- **Materials** (`src/materials.js`): every glTF material name maps to a real three.js material. Stone, plaster,
  tadelakt, walnut, birch, leather, boucle, linen/terry, hinoki, granite, the concourse tile, concrete and asphalt
  use the CC0 scans in `assets/tex/` (1k JPG, 6.9 MB) through a **triplanar** projection (no UVs needed), at the
  MATERIALS.md tile size, tint and roughness. Metals, glass, ceramics, plastics, plants, products: solid PBR.
  Glass is cheap (opacity + reflection, never `transmission`). Unknown names keep their glTF values and are listed
  in the console (`[materials] ... fallback`); right now there are none.
- **Light** (`src/lighting.js`): the HDRI (`assets/hdri/scythian_tombs_2_1k.hdr`) as sky + reflections in the
  concourse, a low warm sun from the south-west with ONE static shadow map over the concourse, a warm hemisphere
  fill, and an interior reflection environment captured from the lounge while 12 warm 2700 K room lights are on
  (they are removed after the capture: 12 live point lights cost ~100 ms a frame on the M1). Exposure eases
  between the concourse (0.85) and the spa (1.0). Emissive coves + bloom (softened, threshold 1.4). A clamp pass
  before the bloom stops one overflowing highlight from blacking out the whole frame.
- **FIDS** (`src/fids.js`) wired: 9 live departures / gate screens.
- **Performance**: one merged mesh per material **per room**, and room culling by zone (your room, the rooms that
  touch it, and the open line concourse - reception - lounge). DPR 1 by default.
- **Workarounds for module bugs** (flagged to their owners, marked WORKAROUND in `main.js`): the concourse
  `glazing__joints` mesh exports as huge dark slabs (hidden), and the 30 m concourse tube now runs through the spa
  (its triangles inside the spa below 4.6 m are dropped). The changing-room boulder vanities (0.54 m deep, layout
  0.29) narrow the approach to the changing -> lounge door: the tour leg uses 0.28 m clearance there.

New URL options: `?ao` (GTAO contact shadows, off by default for the M1), `?dpr=1.5`, `?lights=N` (keep N room
lights live), `?expo_c=0.85` / `?expo_i=1.0` (exposure, concourse / spa), `?hemi=0.65`, `?noshadow`, `?nofids`,
`?nocull`, `?msaa=0|2|4` (default 2).

**Measured** (headless Chrome 1440x900, DPR 1, this M1 with ~6 GB of swap in use, so frame rates are noisy):
load 2.4-5 s; draw calls <= 333 (reception); visible triangles <= 3.0 M; JS heap ~250 MB; GPU time in the lounge
2.5-6 ms; lounge frame rate 13-40 fps across identical runs (the machine, not the page, set the spread).
The root cost is geometry: **the build is 4.3 M triangles / 152 MB glb** (concourse vault slats 109k, lounge wall
skin 92k, A350 60k, beam seats 59k each). It needs a triangle budget per module before the bake.

---

## Earlier status (graybox, kept for reference)

**2026-11-30: first walkable graybox, plus two review rounds** (11 + 10 fixes, see the AGENTS.md Handoff Log), **plus Kai's Round 2** (a door from each changing room straight into the lounge, curved walnut sliding doors on the 6 treatment doorways, the guided route through the new door) and the modular room build (one file per room, AGENTS.md §6). It's built on the real pipeline (layout.json → Blender build scripts → glTF → three.js). Clay materials only, and no light bake yet.

## Run it

```bash
cd /Users/kailevan/Code/IFM/hospitality/final-project/world
python3 web/serve.py              # then open http://localhost:8093 in Chrome
```
Add `--local` to serve only this Mac. Never open `index.html` as a file (the modules need the server).

URL options:
- `?auto` skips the Enter button
- `?stop=N` starts at stop N (0 = gate)
- `?free` starts in free walk
- `?debug` shows fps, draw calls, triangles, stop and room
- `?nobloom`
- `?dpr=1`

## Controls

| Key | Guided (default) | Free walk |
|---|---|---|
| → · PageDown · Space | next stop | (switches to guided) |
| ← · PageUp · Backspace | previous stop | (switches to guided) |
| 1–8 | gate · reception · changing · lounge · treatment · quiet room · tea bar · out | same (flies there) |
| Home | back to the start | |
| **F or G** (or Tab) | switch to free walk, keeping the exact view | switch to guided: an eased 1.5 s flight to the nearest stop |
| WASD | switches to free walk | walk (Shift = faster, 2.2 m/s) |
| Mouse | ignored, so a bumped mouse can't spoil the guided view | click to lock the mouse look (Esc releases); drag also works |
| H | hide or show the room caption | same |

The caption names the room the camera is in while gliding or walking freely. While the guided tour holds at a stop, it always shows that stop's own label ("The silk curtain"; "Hammam" and "Sauna" are framed through their glass doors from the quiet room).

**Doors** (`src/doors.js`):
- The changing-room entrance doors are shut, so reception never sees in. They swing open (about 1 s) as you walk up to them, guided or free, and shut behind you.
- **New (Round 2): a walnut door from each changing room straight into the lounge**, through the angled corner. Same behaviour: shut until you walk up to it, then it swings 90° into the short passage and lies flat against its wall (0.92 m clear), and shuts behind you. It is shut from the lounge stop. It is flush with the changing-room wall (a frameless "jib" door) with a bronze lever on the changing side and a recessed pull on the passage side.
- The entrance doors are now 44 mm walnut too, flush with the reception wall, with a lever on the changing side and a push plate toward reception. The cubicle doors have small bar pulls and visible butt hinges (spec/MODELLING.md K-HW).
- **New (Round 2): the 6 lounge → treatment doorways have curved walnut sliding doors** that follow the ellipse wall. They hang from a track concealed in a curved plaster pelmet on the lounge side (only a 6 mm slot shows), carry recessed bronze pulls on both faces, and are closed until you come within 1.6 m (from either side, whichever way you face), then slide sideways along the wall like automatic doors: t14 and t10 slide east, t20 slides west. The guided treatment stop is 1.15 m from its doorway, so its door is open while the tour holds there.
- The cubicle double doors are shut and stay shut. The sauna and hammam glass leaves and the treatment 14↔10 leaf are parked open, as drawn.
- The entrance stays an open portal (no doors).

The journey has 11 stops (the separate curtain stop is gone: the reception stop still looks through the silk curtain, and in free walk you can still walk through it):
1. Gate K47
2. Hall K
3. Reception, looking through the curtain to the vitrine pair
4. Changing room
5. Lounge, reached **through the new changing → lounge door**
6. Treatment room (the room for two; its sliding door opens)
7. Quiet room
8. Hammam
9. Sauna
10. Tea bar
11. Out, back in the concourse facing the storefront

How it moves:
- Glides use minimum-jerk easing at 0.9 m/s, clamped to 3–12 s.
- Pressing next or previous mid-glide re-plans from the current speed instead of stopping dead.
- Holds have a ±0.15° drift so the frame stays alive.

## Rebuild after a change

```bash
export CGI_ROOT=/Users/kailevan/Code/IFM/hospitality/final-project/world
~/Code/cgi-playbook/kit/tools/rb.sh --deadline 400 --tag g0_build -- --python "$CGI_ROOT/blender/build.py" -- \
    --save --glb --top "$CGI_ROOT/renders/graybox_top.png"      # about 6 s, writes web/assets/*
node web/tools/shoot.mjs --out web/shots                         # needs serve.py running; stills + walk tests
```
- To change a stop, edit `STOPS` in `blender/scripts/tour.py`, then rebuild. The path between stops is re-planned automatically: A* on a 10 cm grid, kept at least 0.34 m from anything that collides. A stop can force its incoming route through points with `{"via": [(x, y), ...]}` (the lounge stop uses it to come through the new door, because going back out through reception is shorter).
- Close-up check renders of anything you build (Workbench, shows bevels and gaps): `blender/closeup.py` (usage in its header; `--open door_id=deg` poses a door). Round-2 stills: `renders/closeup/r2_*.png`.
- To change the layout, edit `spec/tools/make_layout.py` (never `layout.json` by hand), re-run it, then rebuild.

## What's in it

**Built from `spec/layout.json`:**
- All 20 rooms: floors, ceilings and walls (straight walls plus the lounge ellipse arcs), with real thickness.
- The solid masses (the NW/SW ones split by the changing → lounge passages).
- 37 openings, each with a lintel or soffit (the two passages get a full soffit through the mass).
- Spa bulkheads.
- The hammam barrel vault.
- The lounge cove: a 0.9 m perimeter band, a lip, a hidden LED line, and a raised recess at 4.0 m that glows until the bake.
- Emissive cove lines in every other room.

**Vitrines:**
- All 12 are closed with a solid back (the two NW/SW lounge niches gave way to the new passages). Wall and mass vitrines are true niches cut into the wall.
- The back-to-back pair on the curtain line has its gap filled, so nobody walks into it.
- Each has a plinth, glass shelves, a light strip and a glass front (which collides).
- Each holds `PH_` product stand-ins, ready for the Tripo swap.

**Silk curtain:**
- Two pleated sheer panels.
- In the web they sway, part around you as you pass, and do not collide.

**Back office:** staff only. Its two 1.1 m sliding doors are modelled closed (frosted glass leaf, thin dark frame, a pull), and they collide.

**Furniture:** all 149 items (Round 2: the 4 NW/SW lounge sofa modules removed, the east lockers shortened to 5 bays) (the tea-bar planter now continues on the office side of the partition, as on the plan) as stand-ins at real footprint and height, one object each (`<room>__furn__<id>`).

**Concourse stub** (from `spec/CONCOURSE.md`):
- stone walkway and carpet holdroom
- elliptical vault, with the glazing band below 3.8 m
- steel arches every 4 m and downlight rows
- glowing end walls
- the apron with an A350 stand-in and a jet bridge
- beam seating, gate desk K47 with its oval sign, FIDS pylon, wayfinding sign, trees
- an A350 stand-in standing on its nose gear and two 4-wheel main gears
- the storefront portal frame, fascia and pavilion roof, neighbour pavilions
- invisible walk bounds

**Last measured** (`web/shots/metrics.json`, headless Chrome, 1440×900):

| Measure | Result |
|---|---|
| Load | 0.4 s |
| GPU time per frame in the lounge (60 frames, bloom included, `gl.finish`) | 3.7 ms (0.7 ms before the products landed) |
| Frame rate in the lounge | 60 fps (p95 16.7 ms). One run before read a flat 30 fps: headless Chrome sometimes caps rAF at 30 Hz; the GPU time above is the real cost. |
| Load | 2.7–7.2 s since `mod_products` (was 0.4 s) |
| Draw calls | ≤ 318 (reception, with the products) |
| Visible triangles | **≤ 1.26 M at reception, from the 224 modelled products** (the Round-2 doors added ~14k). Needs a budget before the bake (PIPELINE M1 budget). |
| JS heap | 67 MB |

**Walk tests, all passing (17):**
- you can walk through the curtain
- the reception desk blocks you
- the vitrine glass blocks you
- the closed frosted doors keep you out of the back office (staff only)
- the shut cubicle double doors stop you (privacy)
- the changing-room door is shut seen from reception (at the stop and from 1.7 m away)
- it swings open and you walk through it from reception (free walk)
- the guided glide reception → changing room finds it open (≥ 84°) in the doorway
- switching guided → free over a tub chair leaves you on the floor, not on the chair
- next/previous mid-glide settles on the right stop
- Round 2: the changing → lounge door is shut from the lounge stop; it swings open (90°) and you walk through it from the changing room into the lounge, and back from the lounge; the guided glide changing → lounge goes through it and finds it open (≥ 79°) in the doorway
- Round 2: all 6 sliders are closed from the lounge stop; the treatment stop holds its slider fully open; you can walk from the lounge through the t14 doorway into the treatment room (the slider opens fully on the way)

`shoot.mjs` also records the on-screen caption for every stop (`metrics.json` → `shots[].caption`). The walk-through tests walk until they arrive (with a time-out) and record the widest door angle on the way, so a slow frame rate can't fail them.

## Not done yet (next steps)

- **No light bake.** The light is a soft hemisphere + key + environment, for reading the volumes only. The next step is the PIPELINE §4 path: UV0 + LM UVs, the cove/downlight rig, the seed-pass Cycles bake, then `baked.glb` / `rt.glb`.
- **No real materials yet.** Every `M_clay_*` name maps to a palette material in `blender/scripts/materials.py` and `web/src/main.js` `rebind()`.
- **Room culling is not wired yet.** At ~135 calls it isn't needed. `zones.json` already has the room polygons.
- **FIDS and screens are flat emissive blue.** The canvas-drawn boards are not built yet.
- **No silk carrés yet.**
- **Product stand-ins are boxes.** Furniture is still stand-ins: the room modules (`blender/scripts/mod_<room>.py`) replace them by id, using `geo.py`.
- Phone touch controls are not ported.
- **Eye height is 1.65 m**, as asked for this build. Kai picked 1.56 m on Acqua di Gio, and it is one constant: `EYE` in `web/src/player.js` and `blender/scripts/tour.py`.
- Headless stills are for numbers and a sanity check only. Kai judges the look on his screen.
