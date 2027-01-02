# PacketStorm

Build-your-own cyber-defense startup tycoon and real-time packet-triage arcade game.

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
<summary><strong>Key Features</strong></summary>

- Run a cybersecurity startup from garage SOC to enterprise MSSP while defending live network pipelines from DDoS, ransomware, SQLi, and zero-day waves.
- Click, classify, and quarantine live incoming packets before they breach your SLA.
- Hire SOC analysts, deploy WAF/IDS appliances, sign enterprise contracts, and track burn rate, MRR, and uptime.
- Zero runtime dependencies, strict TypeScript, local save persistence, and automated unit tests.

</details>

<details>
<summary><strong>Controls & Development Scripts</strong></summary>

- Click incoming hostile packets to drop/quarantine them, or let clean traffic pass through to earn revenue.
- Upgrade firewall capacity, hire automated triage analysts, and take on higher-tier enterprise contracts between waves.

```bash
npm run build      # Bundle browser build to assets/app.js
npm test           # Run economy and wave simulation tests
```

</details>

---

Built by **[Steve (@thesamuraisteve)](https://github.com/thesamuraisteve)** · Copyright (c) 2026 Steve (@thesamuraisteve) · Released under the [MIT License](LICENSE).
