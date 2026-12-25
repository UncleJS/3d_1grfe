# Toyota 1GR-FE working 3D cutaway

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)
[![three.js 0.188](https://img.shields.io/badge/three.js-0.188-black.svg)](package.json)
[![Podman Quadlet](https://img.shields.io/badge/Podman-Quadlet-892CA0.svg)](quadlet/)

An interactive 3D model of the Toyota 1GR-FE 4.0 litre V6 (the original single VVT-i version, 2002–2009) that runs in the browser. Every moving part is placed from the crank angle, so pistons, valves, chains, sparks and fluids stay in time with each other at any speed, forwards, backwards or paused.

## Table of Contents

- [Start it](#start-it)
- [What you can do](#what-you-can-do)
  - [Controls](#controls)
  - [Finding the exact point of ignition](#finding-the-exact-point-of-ignition)
- [How it works](#how-it-works)
- [Accuracy](#accuracy)
  - [Published figures used](#published-figures-used)
  - [Estimated or simplified](#estimated-or-simplified)
- [Reference documents](#reference-documents)
- [Scripts](#scripts)
- [Project layout](#project-layout)
- [License](#license)

## Start it

You need rootless Podman 5 or later and a systemd user session. Nothing is installed on the host; building, testing and serving all happen in containers.

```bash
scripts/install.sh   # build the image, install the Quadlet units
scripts/start.sh     # start it and print the address
```

Then open <http://127.0.0.1:10250>. The page needs WebGL.

[↑ Back to TOC](#table-of-contents)

## What you can do

- Watch all six cylinders run through intake, compression, power and exhaust, with the flame spreading from the spark plug.
- Follow the oil from the sump through the pump, filter, bearings, piston jets, camshafts and VVT-i, and back.
- Follow the fuel along the rails and out of each injector, the air in, the exhaust out, and the coolant round the cylinders.
- Point at any part to see its name, what it does and what it is doing right now. Click it to keep it, zoom to it or show it alone.
- Show or hide each fluid and each group of parts, or use **All** and **None** to switch a whole list at once.
- Cut the castings lengthwise through either bank, slice crosswise at any position, make them see-through, show them whole, or hide them.
- Change engine speed, throttle and VVT-i advance, and watch the spark, injection and valve timing move.

[↑ Back to TOC](#table-of-contents)

### Controls

| Action | Mouse or touch | Keyboard |
|---|---|---|
| Rotate | Drag | |
| Pan | Right-drag, or two fingers | |
| Zoom | Scroll or pinch (towards the pointer) | |
| Zoom to a part | Double-click it | |
| Play or pause | **Play** / **Pause** | `Space` |
| Step 1°, 5° or 10° | **−10°** **−5°** **−1°** / **+1°** **+5°** **+10°** | `←` `→` for 1° (with `Shift`, 10°) |
| Jump to the next ignition | **Next ignition** | `N` |
| Go to any crank angle | Drag along the timing chart | |

[↑ Back to TOC](#table-of-contents)

### Finding the exact point of ignition

**Next ignition** stops the crank at the instant of the next spark and says which cylinder fires and how many degrees before top dead centre. **Hold at every ignition** pauses there for a moment on each spark while the engine runs. **Look inside this cylinder** moves the camera into the chamber, and then follows each ignition you jump to.

The timing chart shows the same events for all six cylinders over 720° of crank rotation: the white flash is the spark, green is fuel injection, yellow is burning.

[↑ Back to TOC](#table-of-contents)

## How it works

```mermaid
flowchart LR
  A[Crank angle] --> K[kinematics.js]
  S[Speed, throttle, VVT-i] --> K
  K --> E[engine.js: solid parts]
  K --> C[combustion.js: charge, spark, flame, spray]
  K --> F[flows.js: oil, fuel, air, exhaust, coolant]
  K --> T[timingChart.js]
  E --> M[main.js: view, picking, controls]
  C --> M
  F --> M
  T --> M
```

`kinematics.js` holds the engine maths and has no drawing code. The same cam curve shapes the lobe and moves the valve, and the chain length is solved to a whole number of links, so the parts really do mesh. The tests in `test/` check displacement, firing order, valve timing, valve-to-piston clearance, chain fit and more, and run in every image build: if one fails, the build fails.

The block and heads are real solids with the bores, ports and water jackets cut out of them, which is why a cut shows a filled section.

[↑ Back to TOC](#table-of-contents)

## Accuracy

This is a teaching model, not a CAD copy. Do not take measurements from it for repair work; use the service manual.

### Published figures used

| Item | Value | Source |
|---|---|---|
| Bore × stroke | 94.0 × 95.0 mm, 3956 cc | [Toyota GR engine](https://en.wikipedia.org/wiki/Toyota_GR_engine) |
| Compression ratio | 10.0:1 | [Toyota GR engine](https://en.wikipedia.org/wiki/Toyota_GR_engine) |
| Rod length, big-end bore | 160 mm (6.299 in), 59 mm | [Brian Crower 1GR-FE rods](https://www.speedscience.co.nz/products/brian-crower-toyota-1grfe-proh625-connecting-rods-w-arp-custom-age-625-fasteners) |
| Crank journals and pins, piston pin | 72 mm, 56 mm, 22 mm | Service specifications (below) |
| Cam lobe height | intake 44.17–44.27 mm, exhaust 44.58–44.68 mm | Service specifications |
| Valve length, lifter, spring | 106.95 / 105.80 mm, 31 mm, 33.3 mm installed | Service specifications |
| Sprocket sizes over the chain | 61.0, 73.1, 115.5 mm: 18, 22 and 36 teeth at 9.525 mm pitch | Service specifications, [toyota-club.net](https://toyota-club.net/files/faq/13-11-10_faq_gr-engine_eng.htm) |
| Intake valve timing | opens 8° ATDC to 42° BTDC, closes 60° to 10° ABDC | New Features document (below) |
| Exhaust valve timing | opens 54° BBDC, closes 2° ATDC | New Features document |
| Idle ignition check | 8–12° BTDC | Service specifications |
| Chain routing | crank, both intake cams, idle sprocket in the V; short chain to each exhaust cam | Timing chain pages (below), [drawing](https://toyota-club.net/files/faq/13-11-10_faq_gr-engine/1GR-FE_grm.png) |
| Firing order | 1-2-3-4-5-6 | New Features document |
| Belt routing, ACIS switching | see the part descriptions | Repair manual, engine extract (below) |
| Throttle bore | 65 mm | New Features document |

[↑ Back to TOC](#table-of-contents)

### Estimated or simplified

- Outside shapes of the castings, manifolds and accessories, and the pulley sizes.
- Valve angles, valve head diameters, cam base circle (so also the exact lift), piston height above the pin, and the stagger between the banks.
- The routes of oil and coolant passages. The order they feed parts in is right; their exact positions are not.
- Ignition advance, VVT-i, injection and ACIS switching away from idle come from simple formulas, not Toyota's engine computer.
- Cylinder pressure is a simple calculated model.
- Fluid markers move faster than the real fluids so the movement shows in slow motion.

[↑ Back to TOC](#table-of-contents)

## Reference documents

The documents are kept in `reference/` on this computer. They are not in git, because they belong to Toyota and others, so back that folder up separately. [reference/SOURCES.md](reference/SOURCES.md) has the full list with sizes, page counts, chapters and gaps. All were retrieved on 2026-12-25.

| Document | Used for | Found at |
|---|---|---|
| FJ Cruiser 2007 repair manual, one PDF per topic | Reference | [Manual index](https://www.purefjcruiser.com/docs/2007%20Toyota%20FJ%20Cruiser%20Repair%20Manual/) |
| FJ Cruiser repair manual, engine extract (843 pages) | Belt routing, ACIS switching, fuel and oil pressure, thermostat | [PDF](https://www.purefjcruiser.com/docs/FJ_RepairManual.pdf) |
| New Features, 2010 FJ Cruiser 1GR-FE (compares it with the 2009 single VVT-i engine) | Firing order, valve timing, oil circuit, throttle size, spark plugs | [PDF](http://bee.mif.pg.gda.pl/ciasteczkowypotwor/%23samochody/Toyota/1GR-FE-Engine.pdf) |
| Engine mechanical service specifications (SS-6) | Crank, camshaft, valve and timing figures | [PDF](https://www.purefjcruiser.com/docs/2007%20Toyota%20FJ%20Cruiser%20Repair%20Manual/Service%20Specifications/1GR-FE%20Engine%20Mechanical/00300310.pdf) |
| Oil pump (LU-16) | Oil pump and relief valve | [PDF](https://www.purefjcruiser.com/docs/2007%20Toyota%20FJ%20Cruiser%20Repair%20Manual/1GR-FE%20Lubrication/Oil%20Pump/012001.pdf) |
| Timing chain removal (EM-22) | Chain layout | [PDF](https://www.purefjcruiser.com/docs/2007%20Toyota%20FJ%20Cruiser%20Repair%20Manual/1GR-FE%20Engine%20Mechanical/Timing%20Chain/006000.pdf) |
| Timing chain installation (EM-27) | Chain routing and timing marks | [PDF](https://www.purefjcruiser.com/docs/2007%20Toyota%20FJ%20Cruiser%20Repair%20Manual/1GR-FE%20Engine%20Mechanical/Timing%20Chain/006001.pdf) |
| Toyota bulletin T-SB-0044-14, spark knock, 2012–2014 Tacoma | Reference (later dual VVT-i engine) | [PDF](https://static.nhtsa.gov/odi/tsbs/2014/MC-10109402-9999.pdf) |
| Land Cruiser / Prado 120 electrical wiring diagram | Reference | [PDF](https://gershon.ucoz.com/TOYOTA/PRADO/Toyota_LC_Prado_GRJ120-125_TRJ120-125_KDJ120-125_K.pdf) |

Web pages used: [Toyota GR engine](https://en.wikipedia.org/wiki/Toyota_GR_engine), [toyota-club.net GR engine FAQ](https://toyota-club.net/files/faq/13-11-10_faq_gr-engine_eng.htm) and [Brian Crower 1GR-FE rods](https://www.speedscience.co.nz/products/brian-crower-toyota-1grfe-proh625-connecting-rods-w-arp-custom-age-625-fasteners).

Toyota's official and complete manuals are sold by subscription at [techinfo.toyota.com](https://techinfo.toyota.com) (North America) and [toyota-tech.eu](https://www.toyota-tech.eu) (Europe).

[↑ Back to TOC](#table-of-contents)

## Scripts

All of them run from any directory and support `--help`.

| Script | What it does |
|---|---|
| `scripts/install.sh` | Checks Podman, builds the image, installs the Quadlet units |
| `scripts/build.sh` | Rebuilds the image (runs the tests) |
| `scripts/start.sh` | Starts the pod and prints the address |
| `scripts/stop.sh` | Stops the pod |
| `scripts/restart.sh` | Stops, then starts |
| `scripts/uninstall.sh` | Removes containers and images; add `--remove-quadlets` to remove the units too |

`uninstall.sh --purge` is accepted, but this app stores no data, so there are no volumes to delete. After changing the code, run `scripts/build.sh` and then `scripts/restart.sh`.

A second copy can run beside the main one with `JOB=<name> PORT_OFFSET=<n>` in front of any script. The app uses port 10250, on this computer only, from the range 10250–10259.

[↑ Back to TOC](#table-of-contents)

## Project layout

| Path | Contents |
|---|---|
| `src/kinematics.js` | Engine maths, specifications and timing |
| `src/geo.js` | Geometry helpers |
| `src/engine.js` | All solid parts |
| `src/combustion.js`, `src/flows.js` | Combustion and fluids |
| `src/parts.js` | Names and descriptions of the parts |
| `src/timingChart.js`, `src/main.js` | Timing chart, view and controls |
| `test/` | Tests |
| `reference/` | Manuals and specification documents |
| `quadlet/`, `Containerfile`, `nginx.conf` | Container setup |

[↑ Back to TOC](#table-of-contents)

## License

Copyright (C) 2026 UncleJS. This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See [LICENSE](LICENSE).

The documents in `reference/` belong to their owners and are not covered by this license. This project is not affiliated with Toyota.

[↑ Back to TOC](#table-of-contents)

---

© 2026 UncleJS — Licensed under [AGPL-3.0-or-later](https://www.gnu.org/licenses/agpl-3.0.txt)
