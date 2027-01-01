import type { SoundFX } from './audio';
import {
  CONTRACT_DEFS,
  CONTRACT_ORDER,
  STAFF_DEFS,
  STAFF_ORDER,
  TECH_DEFS,
  TECH_ORDER,
  TOWER_DEFS,
  TOWER_ORDER,
} from './config';
import {
  calculateValuation,
  canSignContract,
  canUnlockTech,
  estimateIncomePerSec,
  formatMoney,
  getCompanyTier,
  getEffectiveTowerStats,
  getIpoThreshold,
  getNextPrestigeMultiplier,
  getRegionExpansionCost,
  getStaffCost,
  getTowerCost,
  getTowerSellValue,
  getTowerUpgradeCost,
  hasTech,
} from './economy';
import type { GameEngine } from './engine';
import type { NetworkRenderer, RenderInteractionState } from './renderer';
import { clearStorage, saveToStorage } from './storage';
import type { ContractId, StaffRole, TechId, TowerType } from './types';

type TabName = 'contracts' | 'staff' | 'tech' | 'ipo';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required DOM element #${id}`);
  return el as T;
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
      this.elModePillText.textContent = '⚡ ZAP MODE — Click red threats';
      this.btnCancelDeploy.hidden = true;
      this.canvas.style.cursor = 'crosshair';
      return;
    }

    const def = TOWER_DEFS[type];
    this.elModePill.classList.remove('mode-zap');
    this.elModePill.classList.add('mode-deploy');
    this.elModePill.style.borderColor = def.color;
    this.elModePillText.textContent = `🛡 DEPLOYING ${def.shortName.toUpperCase()} — Click lane (Shift to multi-place, Esc to cancel)`;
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
      'Click red threats to zap for instant bounty cash · Press 1–5 to deploy defenses (hold Shift to multi-place).';
    if (state.towers.length === 0 && state.cash >= TOWER_DEFS.firewall.cost) {
      tip =
        'TIP: Press [1] to deploy a Packet Filter Firewall near the fiber lanes — returns to Zap Mode automatically after placing.';
    } else if (state.towers.length > 0 && state.activeContracts.length === 1) {
      const check = canSignContract(state, 'fintech_startup');
      tip = check.ok
        ? 'READY: Click the glowing NovaPay FinTech bay on the right (or Contracts tab) to open a 3rd fiber lane!'
        : 'TIP: Save $650 to sign NovaPay FinTech, or hire a Junior SOC Analyst in the Staff tab to auto-zap threats.';
    } else if (state.activeContracts.length >= 2 && state.unlockedTech.length === 0) {
      tip =
        'TIP: Hover any tower to inspect its range ring · Spend IOC Intel in R&D Tech to unlock Zero-Day Signatures.';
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
          // Auto-return to Zap/Select mode by default; hold Shift for multi-placement!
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

      // Check if clicking an existing tower to inspect/upgrade
      const clickedTower = this.renderer.findHoveredTower(worldPos, this.engine.state.towers);
      if (clickedTower) {
        this.interaction.selectedTowerId = clickedTower.id;
        this.syncStatusTicker();
        this.renderInspector(true);
        return;
      }

      // Check if clicking a locked expansion bay on the right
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

      // Otherwise: manual zap!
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
    const income = estimateIncomePerSec(state);
    const ipoTarget = getIpoThreshold(state.prestigeCount);
    const ipoPct = Math.min(100, Math.round((valuation / ipoTarget) * 100));

    this.elCash.textContent = `$${formatMoney(state.cash)}`;
    this.elIncome.textContent = `+$${formatMoney(income)}/s`;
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
            <span class="tower-dot" style="background:${def.color}"></span>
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
    const canUpg = tower.level < 8 && this.engine.state.cash >= upgCost;

    const sig = `${tower.id}:${tower.level}:${stats.damage}:${tower.kills}:${canUpg ? 1 : 0}`;
    if (!force && sig === this.lastInspectorSignature) return;
    this.lastInspectorSignature = sig;

    this.elInspector.hidden = false;
    this.elInspector.innerHTML = `
      <div class="inspector-head">
        <span class="tower-dot" style="background:${def.color}"></span>
        <strong>${def.name}</strong>
        <span class="pill">Lv.${tower.level}</span>
      </div>
      <div class="inspector-metrics">
        <span>DMG ${stats.damage}</span>
        <span>RNG ${stats.range}</span>
        <span>RATE ${stats.fireRate}/s</span>
        <span>KILLS ${tower.kills}</span>
      </div>
      <div class="inspector-actions">
        <button id="btn-upg-tower" class="btn-primary" ${canUpg ? '' : 'disabled'}>
          ${tower.level >= 8 ? 'MAX LEVEL' : `Upgrade $${formatMoney(upgCost)}`}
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
    } else {
      this.renderIpoPanel(force);
    }
  }

  private buildContractCardsHtml(): string {
    const state = this.engine.state;
    return CONTRACT_ORDER.map((cid) => {
      const def = CONTRACT_DEFS[cid];
      const active = state.activeContracts.includes(cid);
      const check = canSignContract(state, cid);
      return `
        <div class="card ${active ? 'card-active' : ''}">
          <div class="card-head">
            <div>
              <div class="card-title" style="color:${def.color}">${def.name}</div>
              <div class="card-sub">${def.sector}</div>
            </div>
            <span class="pill ${active ? 'pill-green' : ''}">${active ? 'ACTIVE' : `Tier ${def.tierRequired}+`}</span>
          </div>
          <p class="card-desc">${def.description}</p>
          <div class="card-stats">
            <span>+$${def.retainerPerSec}/s retainer</span>
            <span>+$${def.packetPayout}/pkt</span>
            <span>Shield ${def.maxShield}</span>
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
  }

  private getContractsSignature(): string {
    const state = this.engine.state;
    return CONTRACT_ORDER.map((cid) => {
      const active = state.activeContracts.includes(cid) ? 'A' : 'N';
      const check = canSignContract(state, cid);
      return `${cid}:${active}:${check.ok ? '1' : check.reason ?? '0'}`;
    }).join('|');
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
    const sig =
      'staff|' +
      STAFF_ORDER.map((role) => {
        const lvl = state.staff[role];
        const cost = getStaffCost(role, lvl);
        const canAfford = lvl < STAFF_DEFS[role].maxLevel && state.cash >= cost ? '1' : '0';
        return `${role}:${lvl}:${canAfford}`;
      }).join('|');

    if (!force && sig === this.lastPanelSignature) return;
    this.lastPanelSignature = sig;

    this.elPanelBody.innerHTML = STAFF_ORDER.map((role) => {
      const def = STAFF_DEFS[role];
      const lvl = state.staff[role];
      const cost = getStaffCost(role, lvl);
      const maxed = lvl >= def.maxLevel;
      const canAfford = !maxed && state.cash >= cost;
      return `
        <div class="card">
          <div class="card-head">
            <div>
              <div class="card-title" style="color:${def.color}">${def.name}</div>
              <div class="card-sub">${def.effectPerLevel}</div>
            </div>
            <span class="pill">${lvl} / ${def.maxLevel}</span>
          </div>
          <p class="card-desc">${def.summary}</p>
          <button class="btn-action" data-hire-staff="${role}" ${canAfford ? '' : 'disabled'}>
            ${maxed ? 'MAX HEADCOUNT' : `Hire / Train ($${formatMoney(cost)})`}
          </button>
        </div>
      `;
    }).join('');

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

    this.elPanelBody.innerHTML = TECH_ORDER.map((techId) => {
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

  private renderIpoPanel(force: boolean): void {
    const state = this.engine.state;
    const valuation = calculateValuation(state);
    const ipoTarget = getIpoThreshold(state.prestigeCount);
    const ipoPct = Math.min(100, Math.round((valuation / ipoTarget) * 100));
    const nextMult = getNextPrestigeMultiplier(state.prestigeMultiplier, valuation, state.prestigeCount);
    const regionCost = getRegionExpansionCost(state.regionsUnlocked);
    const canExpand = state.cash >= regionCost;
    const canIpo = valuation >= ipoTarget;

    const sig = `ipo|${state.regionsUnlocked}:${canExpand ? 1 : 0}:${ipoPct}:${canIpo ? 1 : 0}:${state.stats.threatsBlocked}:${state.stats.packetsDelivered}:${Math.round(valuation / 100)}`;
    if (!force && sig === this.lastPanelSignature) return;
    this.lastPanelSignature = sig;

    this.elPanelBody.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div class="card-title" style="color:#38bdf8">Global Region Expansion</div>
          <span class="pill">Regions: ${state.regionsUnlocked}</span>
        </div>
        <p class="card-desc">Launch an additional sovereign SOC region. Permanently adds +25% revenue and +35% company valuation for this run.</p>
        <button id="btn-expand-region" class="btn-action" ${canExpand ? '' : 'disabled'}>
          Launch Region #${state.regionsUnlocked + 1} ($${formatMoney(regionCost)})
        </button>
      </div>

      <div class="card">
        <div class="card-head">
          <div class="card-title" style="color:#facc15">IPO & Prestige Scaling</div>
          <span class="pill">IPOs: ${state.prestigeCount} (${state.prestigeMultiplier.toFixed(2)}x)</span>
        </div>
        <p class="card-desc">Take your cybersecurity startup public! Resets network & contracts into a Series-A super-run with a permanent Valuation & Revenue Multiplier.</p>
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
          <div><span>Packets Cleared</span><strong>${state.stats.packetsDelivered}</strong></div>
          <div><span>Bosses Survived</span><strong>${state.stats.bossesSurvived}</strong></div>
          <div><span>Peak Income/s</span><strong>$${formatMoney(state.stats.peakIncomePerSec)}</strong></div>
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
        `Complete IPO and launch a fresh run with permanent ${nextMult.toFixed(2)}x Valuation & Revenue Multiplier?`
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
