# PacketStorm

Build-your-own cyber-defense startup tycoon and real-time network hardware defense game.

**[Launch Live App](https://thesamuraisteve.github.io/packetstorm/)** · [Report a Bug](https://github.com/thesamuraisteve/packetstorm/issues) · [MIT License](LICENSE) · Zero Runtime Dependencies

![PacketStorm UI Preview](docs/preview.png)

## Quick Start

Play directly in your browser (zero install), or run locally:

- **Browser (no install):** Open **[https://thesamuraisteve.github.io/packetstorm/](https://thesamuraisteve.github.io/packetstorm/)**
- **Run locally:**

```bash
git clone https://github.com/thesamuraisteve/packetstorm.git
cd packetstorm
npm install
npm run dev
```

<details>
<summary><strong>Installation Help &amp; Troubleshooting (Windows, PowerShell, <code>npm.cmd</code>)</strong></summary>

### Prerequisites
- **Node.js 18+** (includes `npm`) — download LTS from [nodejs.org](https://nodejs.org/)
- **Git** — download from [git-scm.com](https://git-scm.com/)

### If `npm` fails on Windows PowerShell
Windows PowerShell often blocks `npm.ps1` with:
> `npm.ps1 cannot be loaded because running scripts is disabled on this system.`

You have **three easy ways** to fix this:
1. **Use `npm.cmd` instead of `npm`** (fastest, no system changes):
   ```powershell
   npm.cmd install
   npm.cmd run build
   npm.cmd run dev
   ```
2. **Or run the commands in Command Prompt (`cmd`)** or Git Bash instead of PowerShell.
3. **Or allow local scripts for your user account** once in PowerShell, then use normal `npm`:
   ```powershell
   Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
   ```

### Other common issues
- **`node` or `npm` is not recognized:** Install Node.js LTS from [nodejs.org](https://nodejs.org/) and close/reopen your terminal so `PATH` refreshes.
- **`npm.cmd` still not found:** Add `C:\Program Files\nodejs\` to your Windows System `PATH` or run the Node.js installer's Repair option.
- **No Node.js installed?** You do not need Node.js to use PacketStorm — just open the live link at [https://thesamuraisteve.github.io/packetstorm/](https://thesamuraisteve.github.io/packetstorm/) in any modern browser.

</details>

<details>
<summary><strong>Key Features — Network Hardware, Progression &amp; Startup Tycoon</strong></summary>

- **7 Authentic Network Defense Appliances (`[1]`–`[7]`, `Lv.1 → Lv.5`):**
  1. **Packet Filter Firewall** — 1U rackmount L4 filter with twin SFP+ jacks and scan pulse
  2. **DPI IDS Appliance** — Optical deep-packet tap with live oscilloscope trace; exposes stealth Zero-Days & slows threats
  3. **Honeypot Decoy Rack** — Twin-blade bait server with database emblem & lure arcs; diverts threats for cash & IOC intel
  4. **WAF Burst Scrubber** — Dual-fan reverse-proxy load balancer emitting radial L7 shockwaves
  5. **Quantum Zero-Trust Core** — Cryogenic hex server tower with rotating fiber coils & server shield regeneration
  6. **BGP Anycast Scrubbing Node** — Carrier border router with BGP LED matrix that slows & diverts DDoS floods across fiber links
  7. **SIEM / SOAR Orchestrator** — Dual-screen SOC console buffing nearby appliances (+22% fire rate), exposing stealth threats, and passively farming IOC Intel
- **Real Network Topology & Live NetFlow / Syslog:** 4 VLAN/CIDR regions (`IXP EDGE`, `DMZ SCRUBBING`, `CORE ROUTING`, `CLIENT DATACENTERS`), BGP carrier routers, blinking datacenter server racks, distinct vector packet frames (TCP/TLS, SYN-Burst, Encrypted Padlock Ransomware, `<>` SQLi, Ghosted Hex Zero-Day, Multi-Segment APT C2 Carriers), Live Cyber Incident alerts, and a live NetFlow/Syslog event ticker.
- **6 Company Tiers & 8 Enterprise Client SLAs:** Scale deliberately from `T1: Garage MSP` → `T2: Boutique SOC` → `T3: Regional MSSP` → `T4: Enterprise MDR` → `T5: Global Threat-Intel Carrier` → `T6: Sovereign Cyber-Defense IPO` across 8 clients (Local Cafe, FinTech Payments, Regional Bank, Metro Hospital EMR, Cloud SaaS Unicorn, Hyperscaler IaaS, Tier-1 Telecom IXP, Sovereign Stock Exchange).
- **Company Building Tycoon (`Company` tab):** Upgrade HQ stages (`Garage Desk` → `Global 24/7 Follow-the-Sun SOC`), track live Revenue/Burn/Net Profit/Founder Equity, raise optional VC rounds (`Seed`–`Series C`) or stay 100% Bootstrapped for a higher Founder IPO multiplier, pass Compliance Certifications (`SOC 2 Type II`, `ISO 27001`, `FedRAMP Ready`), and make periodic Executive / Board Decisions.
- **6 Staff Roles & 10 Real-World R&D Upgrades:** Hire SOC Tier-1 Analysts, Incident Responders, Malware Reverse Engineers, Threat Hunters, Principal Network Architects, and a CISO; research `eBPF XDP Kernel Filter`, `BGP Flowspec`, `TLS 1.3 Deep Inspection`, `mTLS Zero-Trust Mesh`, `Automated SOAR Playbooks`, `Dual-ISP Failover`, `Hardware HSM Signing`, `Global Threat-Intel Exchange`, `SOC 2 Type II Compliance`, and `ISO 27001 Enterprise Trust`.

</details>

<details>
<summary><strong>Controls &amp; Development Scripts</strong></summary>

- Click hostile packets to zap/drop them for combo bounties, or let green TLS frames pass to earn client revenue.
- Press `1`–`7` to deploy network appliances (`Shift+Click` to multi-place, `Esc` to cancel), `Space` to pause, `F` for `2x` speed, `M` to mute, and `C` to open the Client SLA Market.

```bash
npm run typecheck  # Strict TypeScript verification
npm run build      # Bundle browser build to assets/app.js
npm test           # Run economy, engine, company, wave & storage unit tests
```

</details>

---

Built by **[Steve (@thesamuraisteve)](https://github.com/thesamuraisteve)** · Copyright (c) 2026 Steve (@thesamuraisteve) · Released under the [MIT License](LICENSE).
