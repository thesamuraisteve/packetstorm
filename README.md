# âš¡ packetstorm

> **Cyber-Defense Startup Tycoon & Real-Time Network Defense Arcade Game**

[![CI](https://github.com/thesamuraisteve/packetstorm/actions/workflows/ci.yml/badge.svg)](https://github.com/thesamuraisteve/packetstorm/actions/workflows/ci.yml)
[![Deploy Pages](https://github.com/thesamuraisteve/packetstorm/actions/workflows/pages.yml/badge.svg)](https://github.com/thesamuraisteve/packetstorm/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-38bdf8.svg)](./LICENSE)
[![Zero Runtime Dependencies](https://img.shields.io/badge/runtime%20deps-0-34d399.svg)](#architecture)

Scale a solo garage **Security Operations Center (SOC) Startup** (`Tier 1: Garage MSP`) into a **Global Sovereign Cyber-Defense Enterprise** â€” while defending live neon fiber networks at 60fps against volumetric DDoS floods, SQLi probes, ransomware worms, stealth zero-days, and scripted crisis boss storms.

ðŸŽ® **Play Live (GitHub Pages):** `https://thesamuraisteve.github.io/packetstorm/`  
ðŸ“¦ **Repository:** `https://github.com/thesamuraisteve/packetstorm`

---

## âœ¨ Core Gameplay Loop

1. **Active + Tycoon Hybrid Defense**:
   - **Click/Zap incoming threats** directly on the 60fps neon network canvas for instant bounty cash and stacking **Zap Combo multipliers**.
   - **Legitimate green packets** reaching client servers pay out live **SLA Revenue ($)** alongside continuous client retainers.
   - **Deploy automated defense infrastructure** anywhere along the backbone with real-time range previews and fiber-lane coverage highlighting.
2. **Defense Infrastructure Arsenal** (Keys `1`â€“`5`):
   | Key | Unit | Role | Special Capability |
   | :-: | :--- | :--- | :--- |
   | `1` | **Packet Filter Firewall** | Fast Single-Target | High-rate L4 packet drop engine |
   | `2` | **Deep-Packet IDS Turret** | Reveal + Slow | Exposes stealth Zero-Day polymorphs & slows by 45% |
   | `3` | **Honeypot Decoy Node** | Divert + Cash Intel | Lures attackers off-lane & harvests cash + IOC intel |
   | `4` | **WAF / Rate-Limiter** | AoE Anti-DDoS | Shockwave burst damage against clustered botnet swarms |
   | `5` | **Quantum Zero-Trust Shield** | Beam + Shield Regen | Heavy beam disassembler & regenerates nearby server shields |
3. **Scale Your Cybersecurity Business**:
   - **Client Contracts**: Expand from **BeanByte Local Cafe** â†’ **NovaPay FinTech** â†’ **Meridian Regional Bank** â†’ **Stratos Cloud Hyperscaler** â†’ **Apex Global Exchange** â€” each unlocking new live fiber routes, higher payouts, and tougher threat waves.
   - **Hire & Train SOC Staff**: Junior SOC Analysts (auto-zap), Incident Responders (SLA & shield repair), Sales Engineers (revenue multipliers), and Threat Researchers (IOC Intel generation & tower damage).
   - **R&D Tech Tree**: Spend cash + Threat Intel (`IOC`) on *Zero-Day Signatures*, *Threat Intel Sharing*, *BGP Anycast Absorption*, *AI Auto-Triage Co-Pilot*, *Global Multi-Region Failover*, and *Post-Quantum Zero-Trust*.
   - **Boss Crisis Events**: Survive **Botnet DDoS Storms** and **Ransomware Campaigns** for massive crisis bounties (+35% Zero-Breach bonus!).
   - **Region Expansion & IPO Prestige**: Launch sovereign regions or take your startup **Public (IPO)** for permanent Valuation & Revenue Multipliers.

---

## âŒ¨ï¸ Controls & Shortcuts

| Input | Action |
| :--- | :--- |
| **Left Click (Threat)** | Manual Zap (instant damage + combo multiplier) |
| **Left Click (Tower)** | Select tower to inspect stats, Upgrade, or Sell |
| **Keys `1`â€“`5`** | Select Defense Infrastructure unit for placement |
| **Right Click / `Esc`** | Cancel tower placement or close modal |
| **`Space`** | Pause / Resume simulation |
| **`F`** | Toggle simulation speed (`1x` / `2x`) |
| **`C`** | Open / Close Client Contract Market modal |
| **`M`** | Mute / Unmute synthesized Web Audio SFX |

---

## ðŸš€ Quick Start

```bash
git clone https://github.com/thesamuraisteve/packetstorm.git
cd packetstorm
npm install
npm run dev
```

Open `http://127.0.0.1:4173` in your browser.

### Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start local static dev server + `esbuild` watch mode |
| `npm run build` | Bundle strict TypeScript (`src/main.ts`) into static `assets/app.js` |
| `npm run typecheck` | Run strict TypeScript compiler checks (`tsc --noEmit`) |
| `npm test` | Run Vitest unit test suite (21 tests across 4 suites) |

---

## ðŸ—ï¸ Architecture

`packetstorm` is engineered as a **strict TypeScript** codebase bundled with `esbuild` into a **100% static GitHub Pages-ready web application** (`index.html` + `assets/app.js` + `assets/style.css`) with **zero runtime dependencies**.

```text
packetstorm/
â”œâ”€â”€ index.html                 # Static GitHub Pages entry point
â”œâ”€â”€ assets/
â”‚   â”œâ”€â”€ app.js                 # Minified IIFE production bundle (esbuild)
â”‚   â””â”€â”€ style.css              # Dark obsidian/neon SOC command center theme
â”œâ”€â”€ src/
â”‚   â”œâ”€â”€ types.ts               # Strict domain & simulation interfaces
â”‚   â”œâ”€â”€ config.ts              # Towers, contracts, staff, tech tree, threats
â”‚   â”œâ”€â”€ economy.ts             # Pure economy, valuation, tier & IPO math
â”‚   â”œâ”€â”€ waves.ts               # Wave & Boss Crisis spawn generator
â”‚   â”œâ”€â”€ engine.ts              # Headless 60fps simulation engine (DOM-free)
â”‚   â”œâ”€â”€ storage.ts             # localStorage persistence + v1->v2 migration
â”‚   â”œâ”€â”€ audio.ts               # Zero-dependency Web Audio API synthesizer
â”‚   â”œâ”€â”€ renderer.ts            # High-DPI Canvas 2D neon topology renderer
â”‚   â”œâ”€â”€ ui.ts                  # Signature-diffed HUD, tooltips & modals
â”‚   â””â”€â”€ main.ts                # Bootstrap & requestAnimationFrame loop
â”œâ”€â”€ tests/                     # Vitest unit tests (economy, engine, waves, storage)
â””â”€â”€ scripts/                   # esbuild production bundler & local dev server
```

---

## ðŸ¤ Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request.

## ðŸ”’ Security

Please see [SECURITY.md](./SECURITY.md) for responsible vulnerability reporting.

## ðŸ“„ License

Released under the [MIT License](./LICENSE).
