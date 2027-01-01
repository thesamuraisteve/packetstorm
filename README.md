# packetstorm

**Defend live fiber networks in real time while growing a solo garage SOC startup into a global cyber-defense enterprise.**

Play live in your browser: **https://thesamuraisteve.github.io/packetstorm/**

![PacketStorm live gameplay preview](docs/preview.png)

[![CI](https://github.com/thesamuraisteve/packetstorm/actions/workflows/ci.yml/badge.svg)](https://github.com/thesamuraisteve/packetstorm/actions/workflows/ci.yml)
[![Deploy Pages](https://github.com/thesamuraisteve/packetstorm/actions/workflows/pages.yml/badge.svg)](https://github.com/thesamuraisteve/packetstorm/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-38bdf8.svg)](./LICENSE)

---

## What It Is

`packetstorm` blends arcade tower defense with startup tycoon progression. You start out protecting a single coffee shop's POS and guest Wi-Fi lanes with $500 in the bank and a manual zapper. Green legitimate packets pay out SLA revenue when they reach client servers; red, amber, and violet threats chew through server shields, uptime, and your reputation if you let them slip by.

Click threats yourself to rack up combo bounties, drop automated defense units along the fiber lanes, hire a 24/7 SOC team, research R&D countermeasures, and sign bigger enterprise contracts until you're ready to take the company public.

---

## How to Play

1. **Zap incoming threats** — In default **Zap Mode**, clicking red/amber/purple threats fires an electric arc for instant damage, bounty cash, and a stacking combo multiplier.
2. **Deploy automated defenses** — Press `1`–`5` (or click a unit in the bottom dock) and click a spot along the defense lanes to place it. Placement automatically returns to Zap Mode so you don't accidentally drain cash while clicking threats. Hold **`Shift`** while placing to drop multiple units in a row, or press **`Esc`** / right-click to cancel.
3. **Inspect & upgrade** — Hover any placed unit to preview its live range ring. Click a unit to upgrade its level or sell it for a 70% refund.
4. **Expand your topology** — Save up cash and reputation to sign new clients (`NovaPay FinTech`, `Meridian Regional Bank`, `Stratos Cloud Hyperscaler`, `Apex Global Exchange`) right from the locked expansion bays on the right or the **Contracts** tab.
5. **Survive crisis storms** — After the opening waves (or whenever you hit **Storm** for instant action), survive scripted **Botnet DDoS Storms** and **Ransomware Campaigns** for large cash bounties and a +35% zero-breach bonus.
6. **Scale & go public** — Hire SOC staff, unlock R&D tech with harvested `IOC` threat intel, expand into new sovereign regions, and trigger an **IPO** for a permanent valuation and revenue multiplier.

---

## Defense Arsenal

| Key | Unit | Role | What It Does |
| :-: | :--- | :--- | :--- |
| `1` | **Packet Filter Firewall** | Fast single-target | High-cadence L4 packet dropper for DDoS floods and early probes. |
| `2` | **Deep-Packet IDS Turret** | Reveal + slow | Exposes stealthed Zero-Day polymorphs, slows threats by 45%, and logs IOC intel. |
| `3` | **Honeypot Decoy Node** | Divert + cash intel | Pulls attackers off their route and harvests bonus cash + IOC telemetry. |
| `4` | **WAF / Rate-Limiter** | AoE anti-DDoS | Emits shockwave bursts that clear clustered botnet swarms. |
| `5` | **Quantum Zero-Trust Shield** | Heavy beam + regen | High-damage beam disassembler that continuously regenerates nearby server shields. |

---

## Controls & Shortcuts

| Input | Action |
| :--- | :--- |
| **Left Click (Threat)** | Zap threat for instant damage and combo multiplier |
| **Left Click (Tower)** | Inspect stats, Upgrade, or Sell |
| **Left Click (Locked Bay)** | Sign contract if eligible, or open the Client Market |
| **Keys `1`–`5`** | Select a defense unit to deploy |
| **`Shift` + Left Click** | Multi-place the same defense unit without leaving Deploy Mode |
| **Right Click / `Esc`** | Cancel deployment or close modal |
| **`Space`** | Pause / Resume simulation |
| **`F`** | Toggle simulation speed (`1x` / `2x`) |
| **`C`** | Open / Close Client Contract Market |
| **`M`** | Mute / Unmute synthesized Web Audio SFX |

---

## Running Locally

Zero runtime dependencies—just strict TypeScript, HTML5 Canvas 2D, and Web Audio API bundled via `esbuild`.

```bash
git clone https://github.com/thesamuraisteve/packetstorm.git
cd packetstorm
npm install
npm run dev
```

Then open `http://127.0.0.1:4173` in your browser.

### Scripts

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Local static dev server with `esbuild` watch rebuilds |
| `npm run build` | Bundle `src/main.ts` into static `assets/app.js` |
| `npm run typecheck` | Run strict TypeScript typechecking (`tsc --noEmit`) |
| `npm test` | Run Vitest unit test suites |

---

## Project Layout

```text
packetstorm/
├── index.html          # Static entry point (GitHub Pages ready)
├── assets/
│   ├── app.js          # Production IIFE bundle (esbuild)
│   └── style.css       # Dark NOC HUD, custom scrollbars, responsive layout
├── src/
│   ├── types.ts        # Simulation and domain interfaces
│   ├── config.ts       # Towers, contracts, staff, tech tree, threat defs
│   ├── economy.ts      # Pure economy, valuation, tier, and IPO math
│   ├── waves.ts        # Wave cadence and crisis storm generator
│   ├── engine.ts       # Headless 60fps simulation engine (DOM-free)
│   ├── storage.ts      # localStorage persistence and v1 -> v2 migration
│   ├── audio.ts        # Procedural Web Audio API sound effects
│   ├── renderer.ts     # High-DPI Canvas 2D topology & effects renderer
│   ├── ui.ts           # HUD controller, mode pill, dock, modals, ticker
│   └── main.ts         # Bootstrap and requestAnimationFrame loop
├── tests/              # Vitest unit tests
└── scripts/            # Build and local dev server scripts
```

---

## Contributing & Security

- Issues and pull requests are welcome—see [CONTRIBUTING.md](./CONTRIBUTING.md).
- To report a security issue, please follow [SECURITY.md](./SECURITY.md).
- Licensed under the [MIT License](./LICENSE).
