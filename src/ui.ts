import type { SoundFX } from './audio';
import {
  COMPLIANCE_CERT_ORDER,
  COMPLIANCE_CERTS,
  CONTRACT_DEFS,
  CONTRACT_ORDER,
  FUNDING_ROUND_ORDER,
  FUNDING_ROUNDS,
  HQ_STAGES,
  MAX_TOWER_LEVEL,
  STAFF_DEFS,
  STAFF_ORDER,
  TECH_DEFS,
  TECH_ORDER,
  TOWER_DEFS,
  TOWER_ORDER,
} from './config';
import {
  calculateValuation,
  canEarnComplianceCert,
  canRaiseFundingRound,
  canSignContract,
  canUnlockTech,
  canUpgradeHq,
  estimateIncomePerSec,
  formatMoney,
  getCompanyTier,
  getEffectiveTowerStats,
  getFounderEquityBonus,
  getHqStage,
  getIpoThreshold,
  getNetProfitPerSec,
  getNextHqStage,
  getNextPrestigeMultiplier,
  getRegionExpansionCost,
  getStaffCost,
  getTotalBurnPerSec,
  getTotalStaffCount,
  getTowerCost,
  getTowerSellValue,
  getTowerUpgradeCost,
  hasComplianceCert,
  hasTech,
} from './economy';
import type { GameEngine } from './engine';
import type { NetworkRenderer, RenderInteractionState } from './renderer';
import { clearStorage, saveToStorage } from './storage';
import type {
  ComplianceCertId,
  ContractId,
  FundingRoundId,
  StaffRole,
  TechId,
  TowerType,
} from './types';

type TabName = 'contracts' | 'staff' | 'tech' | 'company' | 'ipo';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required DOM element #${id}`);
  return el as T;
}

function getHardwareSvg(type: TowerType, color: string): string {
  switch (type) {
    case 'firewall':
      return `<svg class="hw-icon" viewBox="0 0 24 16" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="20" height="12" rx="2" stroke="${color}" stroke-width="1.6" fill="#0b1528"/>
        <path d="M5 6h8M5 10h8M9 2v4M7 6v4M11 10v4" stroke="${color}" stroke-width="1.2"/>
        <rect x="15.5" y="4.5" width="3.5" height="2.8" fill="${color}"/>
        <rect x="15.5" y="8.8" width="3.5" height="2.8" fill="#34d399"/>
      </svg>`;
    case 'ids':
      return `<svg class="hw-icon" viewBox="0 0 24 16" fill="none" aria-hidden="true">
        <path d="M6 4L4 1M18 4l2-3" stroke="#cbd5e1" stroke-width="1.4" stroke-linecap="round"/>
        <rect x="3" y="4" width="18" height="11" rx="2" stroke="${color}" stroke-width="1.6" fill="#120f29"/>
        <path d="M5.5 9.5l2.5-2.5 2.5 4 2.5-4.5 2.5 3 2.5-1.5" stroke="#38bdf8" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
    case 'honeypot':
      return `<svg class="hw-icon" viewBox="0 0 24 16" fill="none" aria-hidden="true">
        <rect x="4" y="2" width="16" height="12" rx="2" stroke="${color}" stroke-width="1.5" fill="#1c1306"/>
        <ellipse cx="12" cy="5.5" rx="4.5" ry="1.8" stroke="#fbbf24" stroke-width="1.2"/>
        <path d="M7.5 5.5v5c0 1 2 1.8 4.5 1.8s4.5-.8 4.5-1.8v-5" stroke="#fbbf24" stroke-width="1.2"/>
      </svg>`;
    case 'waf':
      return `<svg class="hw-icon" viewBox="0 0 24 16" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="20" height="12" rx="2" stroke="${color}" stroke-width="1.6" fill="#1f0d18"/>
        <circle cx="7" cy="8" r="3" stroke="#fda4af" stroke-width="1.2"/>
        <circle cx="17" cy="8" r="3" stroke="#fda4af" stroke-width="1.2"/>
        <rect x="10.2" y="5" width="3.6" height="6" rx="1" fill="${color}"/>
      </svg>`;
    case 'quantum':
      return `<svg class="hw-icon" viewBox="0 0 24 16" fill="none" aria-hidden="true">
        <polygon points="12,1.5 19,4.5 19,11.5 12,14.5 5,11.5 5,4.5" stroke="${color}" stroke-width="1.6" fill="#071d22"/>
        <circle cx="12" cy="8" r="2.6" fill="#99f6e4"/>
      </svg>`;
    case 'bgp_scrubber':
      return `<svg class="hw-icon" viewBox="0 0 24 16" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="20" height="12" rx="2" stroke="${color}" stroke-width="1.6" fill="#071b16"/>
        <rect x="4.5" y="4.5" width="4" height="7" stroke="${color}" stroke-width="1.1"/>
        <rect x="11" y="4.5" width="2.2" height="2" fill="${color}"/>
        <rect x="14.5" y="4.5" width="2.2" height="2" fill="#38bdf8"/>
        <rect x="18" y="4.5" width="2.2" height="2" fill="#f59e0b"/>
        <rect x="11" y="8.5" width="2.2" height="2" fill="#38bdf8"/>
        <rect x="14.5" y="8.5" width="2.2" height="2" fill="${color}"/>
        <rect x="18" y="8.5" width="2.2" height="2" fill="${color}"/>
      </svg>`;
    case 'siem_soar':
      return `<svg class="hw-icon" viewBox="0 0 24 16" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="9" height="8" rx="1.2" stroke="${color}" stroke-width="1.4" fill="#061227"/>
        <rect x="13" y="2" width="9" height="8" rx="1.2" stroke="#38bdf8" stroke-width="1.4" fill="#061227"/>
        <path d="M4.5 8V6M6.8 8V4.5M9 8V5.5" stroke="#34d399" stroke-width="1.3"/>
        <path d="M15 7.5l2-2.5 2 1.8 1.5-2" stroke="#6ee7b7" stroke-width="1.2"/>
        <rect x="6" y="12" width="12" height="2.2" rx="1" fill="${color}"/>
      </svg>`;
  }
}

export class UIController {
  private engine: GameEngine;
  private renderer: NetworkRenderer;
  private sound: SoundFX;
  private canvas: HTMLCanvasElement;
  public interaction: RenderInteractionState = {
    placingType: null,
    selectedTowerId: null,
    hoverWorldPos: null,
    shiftHeld: false,
  };
  private activeTab: TabName = 'contracts';
  private tickerDismissed = false;
  private lastTickerText = '';
  private lastPanelSync = 0;
  private lastDockSignature = '';
  private lastInspectorSignature = '';
  private lastPanelSignature = '';
  private lastMarketSignature = '';

  // Cached DOM references
  private elCash = byId<HTMLElement>('hud-cash');
  private elIncome = byId<HTMLElement>('hud-income');
  private elIntel = byId<HTMLElement>('hud-intel');
  private elSla = byId<HTMLElement>('hud-sla');
  private elRep = byId<HTMLElement>('hud-rep');
  private elValuation = byId<HTMLElement>('hud-valuation');
  private elIpoPct = byId<HTMLElement>('hud-ipo-pct');
  private elIpoFill = byId<HTMLElement>('hud-ipo-fill');
  private elTierBadge = byId<HTMLElement>('hud-tier');
  private elWave = byId<HTMLElement>('hud-wave');
  private elCombo = byId<HTMLElement>('hud-combo');
  private elBossBanner = byId<HTMLElement>('boss-banner');
  private elBossTitle = byId<HTMLElement>('boss-title');
  private elBossSub = byId<HTMLElement>('boss-subtitle');
  private elBossTimer = byId<HTMLElement>('boss-timer');
  private elBossReward = byId<HTMLElement>('boss-reward');
  private elModePill = byId<HTMLElement>('mode-pill');
  private elModePillText = byId<HTMLElement>('mode-pill-text');
  private btnCancelDeploy = byId<HTMLButtonElement>('btn-cancel-deploy');
  private elStatusTicker = byId<HTMLElement>('status-ticker');
  private elStatusTickerText = byId<HTMLElement>('status-ticker-text');
  private btnDismissTicker = byId<HTMLButtonElement>('btn-dismiss-ticker');
  private elTowerDock = byId<HTMLElement>('tower-dock');
  private elInspector = byId<HTMLElement>('tower-inspector');
  private elTooltip = byId<HTMLElement>('tower-tooltip');
  private elPanelBody = byId<HTMLElement>('panel-body');
  private elToastContainer = byId<HTMLElement>('toast-container');
  private elMarketModal = byId<HTMLElement>('market-modal');
  private elMarketGrid = byId<HTMLElement>('market-grid');
  private elCompanyDot = byId<HTMLElement>('company-alert-dot');
  private btnMarket = byId<HTMLButtonElement>('btn-market');
  private btnCloseMarket = byId<HTMLButtonElement>('btn-close-market');
  private btnSpeed = byId<HTMLButtonElement>('btn-speed');
  private btnPause = byId<HTMLButtonElement>('btn-pause');
  private btnMute = byId<HTMLButtonElement>('btn-mute');
  private btnSave = byId<HTMLButtonElement>('btn-save');
  private btnReset = byId<HTMLButtonElement>('btn-reset');
  private btnCrisis = byId<HTMLButtonElement>('btn-crisis');

  constructor(engine: GameEngine, renderer: NetworkRenderer, sound: SoundFX, canvas: HTMLCanvasElement) {
    this.engine = engine;
    this.renderer = renderer;
    this.sound = sound;
    this.canvas = canvas;

    this.bindCanvasEvents(canvas);
    this.bindTopbarControls();
    this.bindTabs();
    this.bindKeyboard();
    this.renderTowerDock(true);
    this.renderActivePanel(true);
    this.syncModePill();
    this.syncButtons();
    this.syncStatusTicker();
  }

  public showToast(message: string, tone: 'info' | 'success' | 'warn' | 'danger' = 'info'): void {
    const toast = document.createElement('div');
    toast.className = `toast toast-${tone}`;
    toast.textContent = message;
    this.elToastContainer.appendChild(toast);
    window.setTimeout(() => {
      toast.classList.add('toast-out');
      window.setTimeout(() => toast.remove(), 260);
    }, 3200);
  }

  private openMarketModal(): void {
    this.elMarketModal.hidden = false;
    this.renderMarketModal(true);
  }

  private closeMarketModal(): void {
    this.elMarketModal.hidden = true;
  }

  private showTowerTooltip(type: TowerType): void {
    const def = TOWER_DEFS[type];
    const extras: string[] = [];
    if (def.aoeRadius > 0) extras.push(`AoE ${def.aoeRadius}`);
    if (def.slowFactor > 0) extras.push(`Slow ${Math.round(def.slowFactor * 100)}%`);
    if (def.revealsStealth) extras.push('Reveals Stealth');
    if (def.intelBonus > 0) extras.push(`+$${def.intelBonus} Intel`);
    if (def.shieldRegen > 0) extras.push(`+${def.shieldRegen} Shield/s`);
    if (def.fireRateAura > 0) extras.push(`+${Math.round(def.fireRateAura * 100)}% Aura Rate`);
    if (def.passiveIntelPerSec > 0) extras.push(`+${def.passiveIntelPerSec} IOC/s`);
    if (def.ddosDamageMult > 1.2) extras.push(`${def.ddosDamageMult}x vs DDoS`);

    this.elTooltip.hidden = false;
    this.elTooltip.innerHTML = `
      <div class="tooltip-head">
        <span style="color:${def.color}">${def.name}</span>
        <span class="pill">[${def.hotkey}]</span>
      </div>
      <div class="tooltip-desc">${def.description}</div>
      <div class="tooltip-stats">
        <span>DMG ${def.damage}</span>
        <span>RNG ${def.range}</span>
        <span>RATE ${def.fireRate}/s</span>
        ${extras.map((e) => `<span>${e}</span>`).join('')}
      </div>
    `;
  }

  private hideTowerTooltip(): void {
    this.elTooltip.hidden = true;
  }

  private syncModePill(): void {
    const type = this.interaction.placingType;
    if (!type) {
      this.elModePill.classList.remove('mode-deploy');
      this.elModePill.classList.add('mode-zap');
      this.elModePill.style.borderColor = '';
      this.elModePillText.textContent = '⚡ ZAP MODE — Click hostile packets';
      this.btnCancelDeploy.hidden = true;
      this.canvas.style.cursor = 'crosshair';
      return;
    }

    const def = TOWER_DEFS[type];
    this.elModePill.classList.remove('mode-zap');
    this.elModePill.classList.add('mode-deploy');
    this.elModePill.style.borderColor = def.color;
    this.elModePillText.textContent = `🛡 DEPLOYING ${def.shortName.toUpperCase()} — Click DMZ/Core lane (Shift multi-place, Esc cancel)`;
    this.btnCancelDeploy.hidden = false;
    this.canvas.style.cursor = 'cell';
  }

  private syncStatusTicker(): void {
    if (this.tickerDismissed || this.interaction.selectedTowerId !== null) {
      this.elStatusTicker.hidden = true;
      return;
    }
    this.elStatusTicker.hidden = false;
    const state = this.engine.state;
    let tip =
      'Click hostile packets to drop for bounty · Press 1–7 to deploy network hardware · Manage HQ, Certs & VC in Company tab.';
    if (state.towers.length === 0 && state.cash >= TOWER_DEFS.firewall.cost) {
      tip =
        'TIP: Press [1] to mount a Packet Filter Firewall in DMZ Scrubbing — returns to Zap Mode automatically.';
    } else if (state.pendingDecision) {
      tip = `BOARD MEMO: "${state.pendingDecision.title}" awaits your CEO decision in the Company tab!`;
    } else if (state.towers.length > 0 && state.activeContracts.length === 1) {
      const check = canSignContract(state, 'fintech_startup');
      tip = check.ok
        ? 'READY: Click the glowing FinTech Payments bay on the right (or Clients tab) to open VLAN-20!'
        : `TIP: Save $${formatMoney(CONTRACT_DEFS.fintech_startup.signCost)} for FinTech Payments, or upgrade your HQ in the Company tab.`;
    } else if (state.activeContracts.length >= 2 && state.unlockedTech.length === 0) {
      tip =
        'TIP: Deploy a SIEM/SOAR [7] to boost nearby appliances +22% fire rate & passively farm IOC for R&D Tech!';
    }

    if (tip !== this.lastTickerText) {
      this.lastTickerText = tip;
      this.elStatusTickerText.textContent = tip;
    }
  }

  private bindCanvasEvents(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointermove', (e) => {
      const worldPos = this.renderer.clientToWorld(e.clientX, e.clientY);
      this.interaction.hoverWorldPos = worldPos;
      this.interaction.shiftHeld = e.shiftKey;

      if (this.interaction.placingType) {
        canvas.style.cursor = 'cell';
      } else {
        const hoveredTower = this.renderer.findHoveredTower(worldPos, this.engine.state.towers);
        const hoveredBay = this.renderer.findLockedBayAt(worldPos, this.engine.state);
        canvas.style.cursor = hoveredTower || hoveredBay ? 'pointer' : 'crosshair';
      }
    });

    canvas.addEventListener('pointerleave', () => {
      this.interaction.hoverWorldPos = null;
    });

    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.interaction.placingType = null;
      this.interaction.selectedTowerId = null;
      this.syncModePill();
      this.syncStatusTicker();
      this.renderTowerDock(true);
      this.renderInspector(true);
    });

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const worldPos = this.renderer.clientToWorld(e.clientX, e.clientY);
      this.interaction.shiftHeld = e.shiftKey;

      if (this.interaction.placingType) {
        const placing = this.interaction.placingType;
        const res = this.engine.placeTower(placing, worldPos);
        if (res.ok && res.tower) {
          this.interaction.selectedTowerId = res.tower.id;
          const nextCost = getTowerCost(
            placing,
            this.engine.state.towers.filter((t) => t.type === placing).length
          );
          if (!e.shiftKey || this.engine.state.cash < nextCost) {
            this.interaction.placingType = null;
          }
          this.syncModePill();
          this.syncStatusTicker();
          this.renderTowerDock(true);
          this.renderInspector(true);
          this.renderActivePanel(true);
        } else if (res.reason) {
          this.showToast(res.reason, 'warn');
        }
        return;
      }

      const clickedTower = this.renderer.findHoveredTower(worldPos, this.engine.state.towers);
      if (clickedTower) {
        this.interaction.selectedTowerId = clickedTower.id;
        this.syncStatusTicker();
        this.renderInspector(true);
        return;
      }

      const clickedBay = this.renderer.findLockedBayAt(worldPos, this.engine.state);
      if (clickedBay) {
        const check = canSignContract(this.engine.state, clickedBay);
        if (check.ok) {
          this.engine.signContract(clickedBay);
          this.renderActivePanel(true);
          this.syncStatusTicker();
        } else {
          this.openMarketModal();
        }
        return;
      }

      this.interaction.selectedTowerId = null;
      this.syncStatusTicker();
      this.renderInspector(true);
      this.engine.manualZapAt(worldPos);
    });
  }

  private bindTopbarControls(): void {
    this.btnMarket.addEventListener('click', () => this.openMarketModal());
    this.btnCloseMarket.addEventListener('click', () => this.closeMarketModal());
    this.elMarketModal.addEventListener('click', (e) => {
      if (e.target === this.elMarketModal) this.closeMarketModal();
    });

    this.btnSpeed.addEventListener('click', () => {
      this.engine.toggleSpeed();
      this.syncButtons();
    });

    this.btnPause.addEventListener('click', () => {
      this.engine.togglePause();
      this.syncButtons();
    });

    this.btnMute.addEventListener('click', () => {
      this.sound.toggleMute();
      this.syncButtons();
    });

    this.btnSave.addEventListener('click', () => {
      const ok = saveToStorage(window.localStorage, this.engine.state, this.sound.isMuted());
      this.showToast(
        ok ? 'Game saved to browser storage.' : 'Could not access localStorage.',
        ok ? 'success' : 'danger'
      );
    });

    this.btnCancelDeploy.addEventListener('click', () => {
      this.interaction.placingType = null;
      this.syncModePill();
      this.renderTowerDock(true);
    });

    this.btnDismissTicker.addEventListener('click', () => {
      this.tickerDismissed = true;
      this.syncStatusTicker();
    });

    this.btnReset.addEventListener('click', () => {
      const confirmed = window.confirm('Reset all progress and start a fresh Garage MSP?');
      if (!confirmed) return;
      clearStorage(window.localStorage);
      this.engine.resetGame();
      this.interaction.placingType = null;
      this.interaction.selectedTowerId = null;
      this.tickerDismissed = false;
      this.syncModePill();
      this.syncStatusTicker();
      this.renderTowerDock(true);
      this.renderInspector(true);
      this.renderActivePanel(true);
      this.showToast('Workspace reset. Welcome back to the garage!', 'info');
    });

    this.btnCrisis.addEventListener('click', () => {
      if (this.engine.state.bossEvent?.active) return;
      this.engine.triggerBossEvent();
    });
  }

  private bindTabs(): void {
    const tabBtns = document.querySelectorAll<HTMLButtonElement>('.tab-btn');
    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab as TabName | undefined;
        if (!tab) return;
        this.activeTab = tab;
        tabBtns.forEach((b) => b.classList.toggle('active', b === btn));
        this.renderActivePanel(true);
      });
    });
  }

  private bindKeyboard(): void {
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Shift') {
        this.interaction.shiftHeld = false;
      }
    });

    window.addEventListener('blur', () => {
      this.interaction.shiftHeld = false;
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Shift') {
        this.interaction.shiftHeld = true;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const key = e.key.toLowerCase();

      if (key === ' ') {
        e.preventDefault();
        this.engine.togglePause();
        this.syncButtons();
        return;
      }

      if (key === 'escape') {
        if (!this.elMarketModal.hidden) {
          this.closeMarketModal();
          return;
        }
        this.interaction.placingType = null;
        this.interaction.selectedTowerId = null;
        this.syncModePill();
        this.syncStatusTicker();
        this.renderTowerDock(true);
        this.renderInspector(true);
        return;
      }

      if (key === 'm') {
        this.sound.toggleMute();
        this.syncButtons();
        return;
      }

      if (key === 'f') {
        this.engine.toggleSpeed();
        this.syncButtons();
        return;
      }

      if (key === 'c') {
        if (this.elMarketModal.hidden) this.openMarketModal();
        else this.closeMarketModal();
        return;
      }

      const towerByKey = TOWER_ORDER.find((t) => TOWER_DEFS[t].hotkey === key);
      if (towerByKey) {
        this.selectTowerForPlacement(towerByKey);
      }
    });
  }

  public selectTowerForPlacement(type: TowerType): void {
    if (this.interaction.placingType === type) {
      this.interaction.placingType = null;
    } else {
      this.interaction.placingType = type;
      this.interaction.selectedTowerId = null;
    }
    this.syncModePill();
    this.syncStatusTicker();
    this.renderTowerDock(true);
    this.renderInspector(true);
  }

  public syncButtons(): void {
    this.btnSpeed.textContent = `${this.engine.state.speedMultiplier}x`;
    this.btnSpeed.classList.toggle('btn-active', this.engine.state.speedMultiplier === 2);
    this.btnPause.textContent = this.engine.state.paused ? '▶' : '⏸';
    this.btnPause.title = this.engine.state.paused ? 'Resume simulation (Space)' : 'Pause simulation (Space)';
    this.btnPause.setAttribute('aria-label', this.engine.state.paused ? 'Resume simulation' : 'Pause simulation');
    this.btnPause.classList.toggle('btn-active', this.engine.state.paused);
    this.btnMute.textContent = this.sound.isMuted() ? '🔇' : '🔊';
    this.btnMute.title = this.sound.isMuted() ? 'Unmute Audio (M)' : 'Mute Audio (M)';
    this.btnMute.setAttribute('aria-label', this.sound.isMuted() ? 'Unmute audio' : 'Mute audio');
    this.btnMute.classList.toggle('btn-muted', this.sound.isMuted());
  }

  public updateHud(nowMs: number): void {
    const state = this.engine.state;
    const valuation = calculateValuation(state);
    const tier = getCompanyTier(valuation);
    const netProfit = getNetProfitPerSec(state);
    const ipoTarget = getIpoThreshold(state.prestigeCount);
    const ipoPct = Math.min(100, Math.round((valuation / ipoTarget) * 100));

    this.elCash.textContent = `$${formatMoney(state.cash)}`;
    this.elIncome.textContent = `${netProfit >= 0 ? '+' : '-'}$${formatMoney(Math.abs(netProfit))}/s`;
    this.elIncome.classList.toggle('stat-danger', netProfit < 0);
    this.elIntel.textContent = `${Math.floor(state.intelPoints)} IOC`;
    this.elSla.textContent = `${state.slaUptime.toFixed(1)}%`;
    this.elSla.classList.toggle('stat-danger', state.slaUptime < 65);
    this.elRep.textContent = `${Math.round(state.reputation)}%`;
    this.elValuation.textContent = `$${formatMoney(valuation)}`;
    this.elIpoPct.textContent = `${ipoPct}%`;
    this.elIpoFill.style.width = `${ipoPct}%`;
    this.elTierBadge.textContent = tier.name.replace(/^Tier\s+(\d+):/, 'T$1:');
    this.elTierBadge.style.borderColor = tier.badgeColor;
    this.elTierBadge.style.color = tier.badgeColor;
    this.elWave.textContent = `W${state.wave}`;

    this.elCompanyDot.hidden = !state.pendingDecision;

    if (state.comboCount >= 2) {
      this.elCombo.hidden = false;
      this.elCombo.textContent = `⚡x${state.comboCount}`;
    } else {
      this.elCombo.hidden = true;
    }

    if (state.bossEvent?.active) {
      this.elBossBanner.hidden = false;
      this.elBossTitle.textContent = state.bossEvent.title;
      this.elBossSub.textContent = state.bossEvent.subtitle;
      this.elBossTimer.textContent = `${Math.ceil(state.bossEvent.timeRemaining)}s`;
      this.elBossReward.textContent = `Bounty: $${formatMoney(state.bossEvent.rewardCash)}`;
      this.btnCrisis.disabled = true;
    } else {
      this.elBossBanner.hidden = true;
      this.btnCrisis.disabled = false;
    }

    if (nowMs - this.lastPanelSync >= 220) {
      this.lastPanelSync = nowMs;
      this.syncStatusTicker();
      this.renderTowerDock(false);
      this.renderInspector(false);
      this.renderActivePanel(false);
      if (!this.elMarketModal.hidden) {
        this.renderMarketModal(false);
      }
    }
  }

  private renderTowerDock(force: boolean): void {
    const state = this.engine.state;
    const sigParts = TOWER_ORDER.map((type) => {
      const count = state.towers.filter((t) => t.type === type).length;
      const cost = getTowerCost(type, count);
      const affordable = state.cash >= cost ? '1' : '0';
      const selected = this.interaction.placingType === type ? '1' : '0';
      return `${type}:${cost}:${affordable}:${selected}`;
    });
    const sig = sigParts.join('|');
    if (!force && sig === this.lastDockSignature) return;
    this.lastDockSignature = sig;

    const html = TOWER_ORDER.map((type) => {
      const def = TOWER_DEFS[type];
      const count = state.towers.filter((t) => t.type === type).length;
      const cost = getTowerCost(type, count);
      const affordable = state.cash >= cost;
      const selected = this.interaction.placingType === type;
      return `
        <button
          class="tower-card ${selected ? 'selected' : ''} ${affordable ? '' : 'cant-afford'}"
          data-tower-type="${type}"
        >
          <div class="tower-card-top">
            <span class="hotkey">[${def.hotkey}]</span>
            ${getHardwareSvg(type, def.color)}
            <span class="tower-name">${def.shortName}</span>
          </div>
          <div class="tower-role">${def.roleTag}</div>
          <div class="tower-cost">$${formatMoney(cost)}</div>
        </button>
      `;
    }).join('');

    this.elTowerDock.innerHTML = html;
    this.elTowerDock.querySelectorAll<HTMLButtonElement>('[data-tower-type]').forEach((btn) => {
      const type = btn.dataset.towerType as TowerType | undefined;
      if (!type) return;
      btn.addEventListener('click', () => this.selectTowerForPlacement(type));
      btn.addEventListener('mouseenter', () => this.showTowerTooltip(type));
      btn.addEventListener('mouseleave', () => this.hideTowerTooltip());
    });
  }

  private renderInspector(force: boolean): void {
    const towerId = this.interaction.selectedTowerId;
    if (towerId === null) {
      this.elInspector.hidden = true;
      this.lastInspectorSignature = '';
      return;
    }
    const tower = this.engine.state.towers.find((t) => t.id === towerId);
    if (!tower) {
      this.elInspector.hidden = true;
      this.lastInspectorSignature = '';
      return;
    }

    const def = TOWER_DEFS[tower.type];
    const stats = getEffectiveTowerStats(tower, this.engine.state);
    const upgCost = getTowerUpgradeCost(tower);
    const sellVal = getTowerSellValue(tower);
    const canUpg = tower.level < MAX_TOWER_LEVEL && this.engine.state.cash >= upgCost;

    const sig = `${tower.id}:${tower.level}:${stats.damage}:${stats.fireRate}:${stats.siemBuffed ? 1 : 0}:${tower.kills}:${canUpg ? 1 : 0}`;
    if (!force && sig === this.lastInspectorSignature) return;
    this.lastInspectorSignature = sig;

    this.elInspector.hidden = false;
    this.elInspector.innerHTML = `
      <div class="inspector-head">
        ${getHardwareSvg(tower.type, def.color)}
        <strong>${def.name}</strong>
        <span class="pill">Lv.${tower.level}/${MAX_TOWER_LEVEL}</span>
        ${stats.siemBuffed ? '<span class="pill pill-cyan">⚡+22%</span>' : ''}
      </div>
      <div class="inspector-metrics">
        <span>DMG ${stats.damage}</span>
        <span>RNG ${stats.range}</span>
        <span>RATE ${stats.fireRate}/s</span>
        ${stats.passiveIntelPerSec > 0 ? `<span>+${stats.passiveIntelPerSec} IOC/s</span>` : `<span>KILLS ${tower.kills}</span>`}
      </div>
      <div class="inspector-actions">
        <button id="btn-upg-tower" class="btn-primary" ${canUpg ? '' : 'disabled'}>
          ${tower.level >= MAX_TOWER_LEVEL ? `MAX LV.${MAX_TOWER_LEVEL}` : `Upgrade $${formatMoney(upgCost)}`}
        </button>
        <button id="btn-sell-tower" class="btn-danger-outline">Sell +$${formatMoney(sellVal)}</button>
      </div>
    `;

    this.elInspector.querySelector('#btn-upg-tower')?.addEventListener('click', () => {
      const res = this.engine.upgradeTower(tower.id);
      if (!res.ok && res.reason) this.showToast(res.reason, 'warn');
      this.renderInspector(true);
      this.renderTowerDock(true);
    });

    this.elInspector.querySelector('#btn-sell-tower')?.addEventListener('click', () => {
      this.engine.sellTower(tower.id);
      this.interaction.selectedTowerId = null;
      this.syncStatusTicker();
      this.renderInspector(true);
      this.renderTowerDock(true);
    });
  }

  private renderActivePanel(force: boolean): void {
    if (this.activeTab === 'contracts') {
      this.renderContractsPanel(force);
    } else if (this.activeTab === 'staff') {
      this.renderStaffPanel(force);
    } else if (this.activeTab === 'tech') {
      this.renderTechPanel(force);
    } else if (this.activeTab === 'company') {
      this.renderCompanyPanel(force);
    } else {
      this.renderIpoPanel(force);
    }
  }

  private buildContractCardsHtml(): string {
    const state = this.engine.state;
    const hq = getHqStage(state.hqStage);
    const header = `
      <div class="panel-summary-strip">
        <span>Active SLAs: <strong>${state.activeContracts.length} / ${hq.maxContracts}</strong></span>
        <span>HQ: <strong>${hq.name}</strong></span>
      </div>
    `;
    const cards = CONTRACT_ORDER.map((cid) => {
      const def = CONTRACT_DEFS[cid];
      const active = state.activeContracts.includes(cid);
      const check = canSignContract(state, cid);
      const certNote = def.requiredCert ? ` · ${COMPLIANCE_CERTS[def.requiredCert].name}` : '';
      return `
        <div class="card ${active ? 'card-active' : ''}">
          <div class="card-head">
            <div>
              <div class="card-title" style="color:${def.color}">${def.name}</div>
              <div class="card-sub">${def.sector} · ${def.vlanTag} (${def.cidr})</div>
            </div>
            <span class="pill ${active ? 'pill-green' : ''}">${active ? 'ACTIVE' : `T${def.tierRequired}+`}</span>
          </div>
          <p class="card-desc">${def.description}</p>
          <div class="card-stats">
            <span>+$${def.retainerPerSec}/s</span>
            <span>+$${def.packetPayout}/pkt</span>
            <span>SHD ${def.maxShield}${certNote}</span>
          </div>
          ${
            active
              ? ''
              : `<button class="btn-action" data-sign-contract="${cid}" ${check.ok ? '' : 'disabled'}>
                   ${check.ok ? `Sign SLA ($${formatMoney(def.signCost)})` : check.reason}
                 </button>`
          }
        </div>
      `;
    }).join('');
    return header + cards;
  }

  private getContractsSignature(): string {
    const state = this.engine.state;
    return (
      `${state.hqStage}|${state.complianceCerts.join(',')}|` +
      CONTRACT_ORDER.map((cid) => {
        const active = state.activeContracts.includes(cid) ? 'A' : 'N';
        const check = canSignContract(state, cid);
        return `${cid}:${active}:${check.ok ? '1' : check.reason ?? '0'}`;
      }).join('|')
    );
  }

  private renderContractsPanel(force: boolean): void {
    const sig = `contracts|${this.getContractsSignature()}`;
    if (!force && sig === this.lastPanelSignature) return;
    this.lastPanelSignature = sig;

    this.elPanelBody.innerHTML = this.buildContractCardsHtml();
    this.bindContractSignButtons(this.elPanelBody);
  }

  private renderMarketModal(force: boolean): void {
    const sig = this.getContractsSignature();
    if (!force && sig === this.lastMarketSignature) return;
    this.lastMarketSignature = sig;

    this.elMarketGrid.innerHTML = this.buildContractCardsHtml();
    this.bindContractSignButtons(this.elMarketGrid);
  }

  private bindContractSignButtons(container: HTMLElement): void {
    container.querySelectorAll<HTMLButtonElement>('[data-sign-contract]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.signContract as ContractId | undefined;
        if (!cid) return;
        const res = this.engine.signContract(cid);
        if (!res.ok && res.reason) this.showToast(res.reason, 'warn');
        this.renderActivePanel(true);
        if (!this.elMarketModal.hidden) this.renderMarketModal(true);
      });
    });
  }

  private renderStaffPanel(force: boolean): void {
    const state = this.engine.state;
    const hq = getHqStage(state.hqStage);
    const totalStaff = getTotalStaffCount(state.staff);
    const burn = getTotalBurnPerSec(state);

    const sig =
      `staff|${state.hqStage}:${totalStaff}:${Math.round(burn)}|` +
      STAFF_ORDER.map((role) => {
        const lvl = state.staff[role];
        const cost = getStaffCost(role, lvl);
        const canAfford =
          lvl < STAFF_DEFS[role].maxLevel && totalStaff < hq.maxStaffTotal && state.cash >= cost
            ? '1'
            : '0';
        return `${role}:${lvl}:${canAfford}`;
      }).join('|');

    if (!force && sig === this.lastPanelSignature) return;
    this.lastPanelSignature = sig;

    const header = `
      <div class="panel-summary-strip">
        <span>HQ Seats: <strong>${totalStaff} / ${hq.maxStaffTotal}</strong></span>
        <span>OpEx Burn: <strong class="val-warn">-$${burn.toFixed(1)}/s</strong></span>
      </div>
    `;

    const cards = STAFF_ORDER.map((role) => {
      const def = STAFF_DEFS[role];
      const lvl = state.staff[role];
      const cost = getStaffCost(role, lvl);
      const maxed = lvl >= def.maxLevel;
      const hqFull = totalStaff >= hq.maxStaffTotal;
      const canAfford = !maxed && !hqFull && state.cash >= cost;
      const btnText = maxed
        ? 'MAX ROLE HEADCOUNT'
        : hqFull
          ? 'UPGRADE HQ FOR SEATS'
          : `Hire / Train ($${formatMoney(cost)})`;
      return `
        <div class="card">
          <div class="card-head">
            <div>
              <div class="card-title" style="color:${def.color}">${def.name}</div>
              <div class="card-sub">${def.effectPerLevel} · -$${def.salaryPerSec}/s</div>
            </div>
            <span class="pill">${lvl} / ${def.maxLevel}</span>
          </div>
          <p class="card-desc">${def.summary}</p>
          <button class="btn-action" data-hire-staff="${role}" ${canAfford ? '' : 'disabled'}>
            ${btnText}
          </button>
        </div>
      `;
    }).join('');

    this.elPanelBody.innerHTML = header + cards;

    this.elPanelBody.querySelectorAll<HTMLButtonElement>('[data-hire-staff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const role = btn.dataset.hireStaff as StaffRole | undefined;
        if (!role) return;
        const res = this.engine.hireStaff(role);
        if (!res.ok && res.reason) this.showToast(res.reason, 'warn');
        this.renderActivePanel(true);
      });
    });
  }

  private renderTechPanel(force: boolean): void {
    const state = this.engine.state;
    const sig =
      'tech|' +
      TECH_ORDER.map((techId) => {
        const unlocked = hasTech(state, techId) ? 'U' : 'L';
        const check = canUnlockTech(state, techId);
        return `${techId}:${unlocked}:${check.ok ? '1' : check.reason ?? '0'}`;
      }).join('|');

    if (!force && sig === this.lastPanelSignature) return;
    this.lastPanelSignature = sig;

    const header = `
      <div class="panel-summary-strip">
        <span>R&amp;D Deployed: <strong>${state.unlockedTech.length} / ${TECH_ORDER.length}</strong></span>
        <span>Available IOC: <strong class="val-purple">${Math.floor(state.intelPoints)}</strong></span>
      </div>
    `;

    const cards = TECH_ORDER.map((techId) => {
      const def = TECH_DEFS[techId];
      const unlocked = hasTech(state, techId);
      const check = canUnlockTech(state, techId);
      return `
        <div class="card ${unlocked ? 'card-active' : ''}">
          <div class="card-head">
            <div class="card-title">${def.name}</div>
            <span class="pill ${unlocked ? 'pill-green' : ''}">${unlocked ? 'DEPLOYED' : `${def.intelCost} IOC`}</span>
          </div>
          <div class="tech-badge">${def.effectBadge}</div>
          <p class="card-desc">${def.description}</p>
          ${
            unlocked
              ? ''
              : `<button class="btn-action" data-unlock-tech="${techId}" ${check.ok ? '' : 'disabled'}>
                   ${check.ok ? `Research ($${formatMoney(def.cashCost)} + ${def.intelCost} IOC)` : check.reason}
                 </button>`
          }
        </div>
      `;
    }).join('');

    this.elPanelBody.innerHTML = header + cards;

    this.elPanelBody.querySelectorAll<HTMLButtonElement>('[data-unlock-tech]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const techId = btn.dataset.unlockTech as TechId | undefined;
        if (!techId) return;
        const res = this.engine.unlockTech(techId);
        if (!res.ok && res.reason) this.showToast(res.reason, 'warn');
        this.renderActivePanel(true);
      });
    });
  }

  private renderCompanyPanel(force: boolean): void {
    const state = this.engine.state;
    const valuation = calculateValuation(state);
    const revPerSec = estimateIncomePerSec(state);
    const burnPerSec = getTotalBurnPerSec(state);
    const netPerSec = revPerSec - burnPerSec;
    const hq = getHqStage(state.hqStage);
    const nextHq = getNextHqStage(state.hqStage);
    const hqCheck = canUpgradeHq(state);
    const equityBonus = getFounderEquityBonus(state.founderEquity);
    const isBootstrapped = state.fundingRoundsRaised.length === 0;

    const sig = [
      'company',
      state.hqStage,
      hqCheck.ok ? '1' : '0',
      state.founderEquity,
      state.fundingRoundsRaised.join(','),
      state.complianceCerts.join(','),
      state.pendingDecision?.id ?? 'none',
      Math.round(revPerSec),
      Math.round(burnPerSec),
      Math.round(valuation / 200),
      Math.floor(state.cash / 100),
    ].join('|');

    if (!force && sig === this.lastPanelSignature) return;
    this.lastPanelSignature = sig;

    const decisionHtml = state.pendingDecision
      ? `
        <div class="card card-decision">
          <div class="card-head">
            <div>
              <div class="card-title" style="color:#fbbf24">${state.pendingDecision.title}</div>
              <div class="card-sub">${state.pendingDecision.category} · EXECUTIVE ACTION</div>
            </div>
            <span class="pill pill-amber">BOARD</span>
          </div>
          <p class="card-desc">${state.pendingDecision.prompt}</p>
          <div class="decision-actions">
            ${state.pendingDecision.options
              .map((opt) => {
                const canAfford = opt.cashDelta >= 0 || state.cash >= Math.abs(opt.cashDelta);
                return `
                  <button class="btn-decision" data-decision-opt="${opt.id}" ${canAfford ? '' : 'disabled'}>
                    <strong>${opt.label}</strong>
                    <span>${opt.summary}</span>
                  </button>
                `;
              })
              .join('')}
          </div>
        </div>
      `
      : '';

    const certsHtml = COMPLIANCE_CERT_ORDER.map((certId) => {
      const def = COMPLIANCE_CERTS[certId];
      const owned = hasComplianceCert(state, certId);
      const check = canEarnComplianceCert(state, certId);
      return `
        <div class="sub-item ${owned ? 'sub-item-done' : ''}">
          <div class="sub-item-top">
            <strong>${def.name}</strong>
            <span class="pill ${owned ? 'pill-green' : ''}">${owned ? 'CERTIFIED' : `+$${formatMoney(def.cashCost).replace(/^/, '')}`}</span>
          </div>
          <div class="sub-item-desc">${def.unlocksNote} · +${def.repBonus}% Rep · +${Math.round(def.valuationBonus * 100)}% Val</div>
          ${
            owned
              ? ''
              : `<button class="btn-mini" data-earn-cert="${certId}" ${check.ok ? '' : 'disabled'}>
                   ${check.ok ? `Audit & Certify ($${formatMoney(def.cashCost)})` : check.reason}
                 </button>`
          }
        </div>
      `;
    }).join('');

    const fundingHtml = FUNDING_ROUND_ORDER.map((roundId) => {
      const def = FUNDING_ROUNDS[roundId];
      const raised = state.fundingRoundsRaised.includes(roundId);
      const check = canRaiseFundingRound(state, roundId);
      return `
        <div class="sub-item ${raised ? 'sub-item-done' : ''}">
          <div class="sub-item-top">
            <strong>${def.name} <span class="muted-tag">(${def.investorTag})</span></strong>
            <span class="pill ${raised ? 'pill-green' : ''}">${raised ? 'CLOSED' : `-${def.equityDilution}% EQ`}</span>
          </div>
          <div class="sub-item-desc">+$${formatMoney(def.cashInjection)} capital · Min Val $${formatMoney(def.minValuation)}</div>
          ${
            raised
              ? ''
              : `<button class="btn-mini" data-raise-round="${roundId}" ${check.ok ? '' : 'disabled'}>
                   ${check.ok ? `Raise +$${formatMoney(def.cashInjection)} (-${def.equityDilution}% Equity)` : check.reason}
                 </button>`
          }
        </div>
      `;
    }).join('');

    this.elPanelBody.innerHTML = `
      ${decisionHtml}

      <div class="card">
        <div class="card-head">
          <div class="card-title" style="color:#38bdf8">Startup Financials</div>
          <span class="pill ${isBootstrapped ? 'pill-green' : 'pill-amber'}">${isBootstrapped ? 'BOOTSTRAPPED 100%' : `EQUITY ${state.founderEquity}%`}</span>
        </div>
        <div class="telemetry-grid">
          <div><span>Revenue / s</span><strong class="val-green">+$${formatMoney(revPerSec)}/s</strong></div>
          <div><span>Payroll &amp; HQ Burn</span><strong class="val-warn">-$${burnPerSec.toFixed(1)}/s</strong></div>
          <div><span>Net Profit / s</span><strong class="${netPerSec >= 0 ? 'val-cyan' : 'stat-danger'}">${netPerSec >= 0 ? '+' : '-'}$${formatMoney(Math.abs(netPerSec))}/s</strong></div>
          <div><span>IPO Equity Bonus</span><strong class="val-gold">+${equityBonus.toFixed(2)}x</strong></div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title" style="color:#34d399">HQ: ${hq.name}</div>
            <div class="card-sub">Stage ${hq.level + 1}/5 · Rent -$${hq.rentPerSec}/s · -${Math.round(hq.slaResilience * 100)}% Breach SLA</div>
          </div>
          <span class="pill">${hq.maxStaffTotal} Seats</span>
        </div>
        <p class="card-desc">${hq.description}</p>
        <div class="card-stats">
          <span>Max Staff: ${hq.maxStaffTotal}</span>
          <span>Max SLAs: ${hq.maxContracts}</span>
          <span>Resilience: +${Math.round(hq.slaResilience * 100)}%</span>
        </div>
        ${
          nextHq
            ? `<button id="btn-upgrade-hq" class="btn-action" ${hqCheck.ok ? '' : 'disabled'}>
                 ${hqCheck.ok ? `Upgrade to ${nextHq.name} ($${formatMoney(nextHq.cost)})` : `${nextHq.name}: ${hqCheck.reason}`}
               </button>`
            : '<div class="pill pill-green" style="text-align:center;width:100%">GLOBAL HQ MAXED</div>'
        }
      </div>

      <div class="card">
        <div class="card-head">
          <div class="card-title" style="color:#c084fc">Compliance Certifications</div>
          <span class="pill">${state.complianceCerts.length}/${COMPLIANCE_CERT_ORDER.length}</span>
        </div>
        <div class="sub-list">${certsHtml}</div>
      </div>

      <div class="card">
        <div class="card-head">
          <div class="card-title" style="color:#facc15">VC Funding Rounds</div>
          <span class="pill">Optional</span>
        </div>
        <p class="card-desc">Raise venture capital for fast expansion, or stay 100% Bootstrapped for maximum Founder IPO multiplier.</p>
        <div class="sub-list">${fundingHtml}</div>
      </div>
    `;

    this.elPanelBody.querySelector('#btn-upgrade-hq')?.addEventListener('click', () => {
      const res = this.engine.upgradeHq();
      if (!res.ok && res.reason) this.showToast(res.reason, 'warn');
      this.renderActivePanel(true);
    });

    this.elPanelBody.querySelectorAll<HTMLButtonElement>('[data-decision-opt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const opt = btn.dataset.decisionOpt as 'a' | 'b' | undefined;
        if (!opt) return;
        const res = this.engine.resolveBoardDecision(opt);
        if (!res.ok && res.reason) this.showToast(res.reason, 'warn');
        this.syncStatusTicker();
        this.renderActivePanel(true);
      });
    });

    this.elPanelBody.querySelectorAll<HTMLButtonElement>('[data-earn-cert]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const certId = btn.dataset.earnCert as ComplianceCertId | undefined;
        if (!certId) return;
        const res = this.engine.earnComplianceCert(certId);
        if (!res.ok && res.reason) this.showToast(res.reason, 'warn');
        this.renderActivePanel(true);
      });
    });

    this.elPanelBody.querySelectorAll<HTMLButtonElement>('[data-raise-round]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const roundId = btn.dataset.raiseRound as FundingRoundId | undefined;
        if (!roundId) return;
        const res = this.engine.raiseFundingRound(roundId);
        if (!res.ok && res.reason) this.showToast(res.reason, 'warn');
        this.renderActivePanel(true);
      });
    });
  }

  private renderIpoPanel(force: boolean): void {
    const state = this.engine.state;
    const valuation = calculateValuation(state);
    const ipoTarget = getIpoThreshold(state.prestigeCount);
    const ipoPct = Math.min(100, Math.round((valuation / ipoTarget) * 100));
    const nextMult = getNextPrestigeMultiplier(
      state.prestigeMultiplier,
      valuation,
      state.prestigeCount,
      state.founderEquity
    );
    const equityBonus = getFounderEquityBonus(state.founderEquity);
    const regionCost = getRegionExpansionCost(state.regionsUnlocked);
    const canExpand = state.cash >= regionCost;
    const canIpo = valuation >= ipoTarget;

    const sig = `ipo|${state.regionsUnlocked}:${canExpand ? 1 : 0}:${ipoPct}:${canIpo ? 1 : 0}:${state.founderEquity}:${state.stats.threatsBlocked}:${state.stats.packetsDelivered}:${Math.round(valuation / 200)}`;
    if (!force && sig === this.lastPanelSignature) return;
    this.lastPanelSignature = sig;

    this.elPanelBody.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div class="card-title" style="color:#38bdf8">Global Region Expansion</div>
          <span class="pill">Regions: ${state.regionsUnlocked}</span>
        </div>
        <p class="card-desc">Launch an additional sovereign SOC PoP. Permanently adds +22% revenue and +30% company valuation for this run.</p>
        <button id="btn-expand-region" class="btn-action" ${canExpand ? '' : 'disabled'}>
          Launch Region #${state.regionsUnlocked + 1} ($${formatMoney(regionCost)})
        </button>
      </div>

      <div class="card">
        <div class="card-head">
          <div class="card-title" style="color:#facc15">Sovereign IPO &amp; Prestige</div>
          <span class="pill">IPOs: ${state.prestigeCount} (${state.prestigeMultiplier.toFixed(2)}x)</span>
        </div>
        <p class="card-desc">Take your cybersecurity carrier public! Higher Founder Equity (${state.founderEquity}%) adds a <strong>+${equityBonus.toFixed(2)}x</strong> Founder Score Bonus to your permanent multiplier.</p>
        <div class="progress-wrap">
          <div class="progress-label">
            <span>Valuation: $${formatMoney(valuation)}</span>
            <span>Target: $${formatMoney(ipoTarget)} (${ipoPct}%)</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${ipoPct}%"></div>
          </div>
        </div>
        <button id="btn-trigger-ipo" class="btn-ipo" ${canIpo ? '' : 'disabled'}>
          ${canIpo ? `GO PUBLIC → ${nextMult.toFixed(2)}x Multiplier` : `Reach $${formatMoney(ipoTarget)} Valuation`}
        </button>
      </div>

      <div class="card">
        <div class="card-head">
          <div class="card-title">SOC Telemetry Summary</div>
        </div>
        <div class="telemetry-grid">
          <div><span>Threats Blocked</span><strong>${state.stats.threatsBlocked}</strong></div>
          <div><span>Manual Zaps</span><strong>${state.stats.manualZaps}</strong></div>
          <div><span>TLS Delivered</span><strong>${state.stats.packetsDelivered}</strong></div>
          <div><span>Bosses Survived</span><strong>${state.stats.bossesSurvived}</strong></div>
          <div><span>HQ Stage</span><strong>${HQ_STAGES[state.hqStage].level + 1} / 5</strong></div>
          <div><span>Total Revenue</span><strong>$${formatMoney(state.stats.totalCashEarned)}</strong></div>
        </div>
      </div>
    `;

    this.elPanelBody.querySelector('#btn-expand-region')?.addEventListener('click', () => {
      const res = this.engine.expandRegion();
      if (!res.ok && res.reason) this.showToast(res.reason, 'warn');
      this.renderActivePanel(true);
    });

    this.elPanelBody.querySelector('#btn-trigger-ipo')?.addEventListener('click', () => {
      const ok = window.confirm(
        `Complete Sovereign IPO (${state.founderEquity}% Equity) and launch a fresh run with permanent ${nextMult.toFixed(2)}x Valuation & Revenue Multiplier?`
      );
      if (!ok) return;
      const res = this.engine.triggerIpoPrestige();
      if (!res.ok && res.reason) this.showToast(res.reason, 'warn');
      this.interaction.placingType = null;
      this.interaction.selectedTowerId = null;
      this.syncModePill();
      this.syncStatusTicker();
      this.renderTowerDock(true);
      this.renderInspector(true);
      this.renderActivePanel(true);
    });
  }
}
