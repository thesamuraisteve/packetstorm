import {
  BOARD_DECISIONS,
  COMPLIANCE_CERTS,
  CONTRACT_DEFS,
  CONTRACT_ORDER,
  FUNDING_ROUNDS,
  HQ_STAGES,
  INGRESS_NODES,
  MAX_TOWER_LEVEL,
  MIN_NODE_SPACING,
  MIN_TOWER_SPACING,
  PLAYFIELD_BOUNDS,
  STAFF_DEFS,
  STARTING_CASH,
  TECH_DEFS,
  THREAT_DEFS,
  TOWER_DEFS,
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
  getComboMultiplier,
  getCompanyTier,
  getEffectiveTowerStats,
  getIpoThreshold,
  getManualZapDamage,
  getNextHqStage,
  getNextPrestigeMultiplier,
  getPassiveRetainerPerSec,
  getRegionExpansionCost,
  getRevenueMultiplier,
  getStaffCost,
  getTotalBurnPerSec,
  getTotalStaffCount,
  getTowerCost,
  getTowerSellValue,
  getTowerUpgradeCost,
  hasTech,
} from './economy';
import type {
  AudioEventType,
  ComplianceCertId,
  ContractId,
  CyberIncidentKind,
  FundingRoundId,
  GameState,
  NetworkLink,
  NetworkNode,
  Packet,
  PacketKind,
  SavePayloadV2,
  StaffRole,
  SyslogSeverity,
  TechId,
  Tower,
  TowerType,
  Vec2,
} from './types';
import {
  createBossEvent,
  createCyberIncident,
  getScaledThreatStats,
  getWaveSpawnProfile,
  pickThreatKind,
} from './waves';

export interface EngineCallbacks {
  onAudio?: (event: AudioEventType) => void;
  onToast?: (message: string, tone?: 'info' | 'success' | 'warn' | 'danger') => void;
}

const MAX_PARTICLES = 180;
const MAX_FLOATING_TEXTS = 48;
const MAX_BEAMS = 56;
const MAX_SYSLOG_ENTRIES = 24;
export const WAVE_DURATION = 40; // deliberate 40s waves for earned progression
const AUTO_BOSS_GRACE_SECONDS = 45;

function dist(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(s / 60) % 60).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function createInitialState(prestigeCount = 0, prestigeMultiplier = 1): GameState {
  const state: GameState = {
    cash: STARTING_CASH,
    intelPoints: 0,
    reputation: 68,
    slaUptime: 100,
    wave: 1,
    waveTimer: 0,
    bossCooldown: 85,
    incidentCooldown: 38,
    decisionCooldown: 48,
    comboCount: 0,
    comboTimer: 0,
    speedMultiplier: 1,
    paused: false,
    prestigeCount,
    prestigeMultiplier,
    regionsUnlocked: 1,
    hqStage: 'garage_desk',
    founderEquity: 100,
    fundingRoundsRaised: [],
    complianceCerts: [],
    pendingDecision: null,
    activeContracts: ['local_cafe'],
    towers: [],
    staff: {
      soc_analyst: 0,
      incident_responder: 0,
      malware_engineer: 0,
      threat_hunter: 0,
      network_architect: 0,
      ciso: 0,
    },
    unlockedTech: [],
    nodes: [],
    links: [],
    packets: [],
    beams: [],
    particles: [],
    floatingTexts: [],
    bossEvent: null,
    cyberIncident: null,
    syslog: [
      {
        id: 1,
        timestamp: '00:00',
        message: 'BGP SESSION UP AS64512 <-> IXP-CORE · VLAN-12 10.0.12.0/24 ONLINE',
        severity: 'ok',
      },
      {
        id: 2,
        timestamp: '00:00',
        message: 'NETFLOW COLLECTOR ACTIVE · MONITORING CLIENT DATACENTERS',
        severity: 'info',
      },
    ],
    stats: {
      totalCashEarned: 0,
      threatsBlocked: 0,
      manualZaps: 0,
      packetsDelivered: 0,
      breaches: 0,
      bossesSurvived: 0,
      incidentsCompleted: 0,
      peakIncomePerSec: 0,
      elapsedSeconds: 0,
    },
    nextEntityId: 10,
  };

  rebuildNetworkTopology(state);
  return state;
}

export function rebuildNetworkTopology(state: GameState): void {
  const prevShields = new Map<string, number>();
  for (const node of state.nodes) {
    if (node.kind === 'server') {
      prevShields.set(node.id, node.shield);
    }
  }

  const nodes: NetworkNode[] = [];
  const links: NetworkLink[] = [];
  let shieldMult = 1.0;
  if (hasTech(state, 'mtls_zerotrust')) shieldMult *= 1.35;
  if (hasTech(state, 'dual_isp_failover')) shieldMult *= 1.45;

  const activeIngressIds = new Set<string>();
  for (const cid of state.activeContracts) {
    const def = CONTRACT_DEFS[cid];
    for (const ingId of def.ingressIds) {
      activeIngressIds.add(ingId);
    }
    if (def.secondaryLane) {
      activeIngressIds.add(def.secondaryLane.ingressId);
    }
  }

  for (const ing of INGRESS_NODES) {
    nodes.push({
      id: ing.id,
      kind: 'ingress',
      label: ing.label,
      subLabel: ing.asn,
      pos: { ...ing.pos },
      shield: 0,
      maxShield: 0,
      hitFlash: 0,
      active: activeIngressIds.has(ing.id),
      color: '#38bdf8',
    });
  }

  for (const cid of CONTRACT_ORDER) {
    const def = CONTRACT_DEFS[cid];
    const isActive = state.activeContracts.includes(cid);
    const hubId = `hub-${cid}`;
    const serverId = `srv-${cid}`;
    const maxShield = Math.round(def.maxShield * shieldMult);
    const prevShield = prevShields.get(serverId);

    nodes.push({
      id: hubId,
      kind: 'hub',
      label: `RTR-${def.vlanTag.replace('VLAN-', 'V')}`,
      subLabel: def.cidr,
      pos: { ...def.hubPos },
      contractId: cid,
      shield: 0,
      maxShield: 0,
      hitFlash: 0,
      active: isActive,
      color: def.color,
    });

    nodes.push({
      id: serverId,
      kind: 'server',
      label: def.name,
      subLabel: def.vlanTag,
      pos: { ...def.nodePos },
      contractId: cid,
      shield: prevShield !== undefined ? Math.min(maxShield, prevShield) : maxShield,
      maxShield,
      hitFlash: 0,
      active: isActive,
      color: def.color,
    });

    for (const ingId of def.ingressIds) {
      links.push({
        id: `lnk-${ingId}-${hubId}`,
        fromId: ingId,
        toId: hubId,
        contractId: cid,
        active: isActive,
        pulseOffset: (links.length * 0.23) % 1,
      });
    }

    links.push({
      id: `lnk-${hubId}-${serverId}`,
      fromId: hubId,
      toId: serverId,
      contractId: cid,
      active: isActive,
      pulseOffset: (links.length * 0.37) % 1,
    });

    if (def.secondaryLane) {
      const sec = def.secondaryLane;
      const secHubId = `hub-${cid}-sec`;
      const secServerId = `srv-${cid}-sec`;
      const prevSecShield = prevShields.get(secServerId);

      nodes.push({
        id: secHubId,
        kind: 'hub',
        label: sec.hubLabel,
        subLabel: '10.0.13.0/24',
        pos: { ...sec.hubPos },
        contractId: cid,
        shield: 0,
        maxShield: 0,
        hitFlash: 0,
        active: isActive,
        color: def.color,
      });

      nodes.push({
        id: secServerId,
        kind: 'server',
        label: sec.serverLabel,
        subLabel: 'VLAN-13',
        pos: { ...sec.serverPos },
        contractId: cid,
        shield: prevSecShield !== undefined ? Math.min(maxShield, prevSecShield) : maxShield,
        maxShield,
        hitFlash: 0,
        active: isActive,
        color: def.color,
      });

      links.push({
        id: `lnk-${sec.ingressId}-${secHubId}`,
        fromId: sec.ingressId,
        toId: secHubId,
        contractId: cid,
        active: isActive,
        pulseOffset: (links.length * 0.29 + 0.5) % 1,
      });

      links.push({
        id: `lnk-${secHubId}-${secServerId}`,
        fromId: secHubId,
        toId: secServerId,
        contractId: cid,
        active: isActive,
        pulseOffset: (links.length * 0.41 + 0.25) % 1,
      });
    }
  }

  state.nodes = nodes;
  state.links = links;
}

export class GameEngine {
  public state: GameState;
  private callbacks: EngineCallbacks;
  private legitSpawnAccum = 1.1;
  private threatSpawnAccum = 1.6;
  private socZapAccum = 0;
  private bossHeavySpawnAccum = 0;
  private legitLogThrottle = 0;
  private rng: () => number;

  constructor(callbacks: EngineCallbacks = {}, rng: () => number = Math.random) {
    this.callbacks = callbacks;
    this.rng = rng;
    this.state = createInitialState();
    this.seedOpeningTraffic();
  }

  private seedOpeningTraffic(): void {
    const p1 = this.spawnLegitPacket('local_cafe', 0);
    p1.segmentProgress = 0.22;
    this.snapPacketToProgress(p1);

    const p2 = this.spawnLegitPacket('local_cafe', 1);
    p2.segmentProgress = 0.54;
    this.snapPacketToProgress(p2);
  }

  private snapPacketToProgress(pkt: Packet): void {
    const start = pkt.path[pkt.segmentIndex];
    const end = pkt.path[pkt.segmentIndex + 1];
    if (!start || !end) return;
    pkt.pos = {
      x: start.x + (end.x - start.x) * pkt.segmentProgress,
      y: start.y + (end.y - start.y) * pkt.segmentProgress,
    };
    pkt.heading = Math.atan2(end.y - start.y, end.x - start.x);
    pkt.trail = [{ ...pkt.pos }];
  }

  public pushSyslog(message: string, severity: SyslogSeverity = 'info'): void {
    const entry = {
      id: this.state.nextEntityId++,
      timestamp: formatClock(this.state.stats.elapsedSeconds),
      message,
      severity,
    };
    this.state.syslog.push(entry);
    if (this.state.syslog.length > MAX_SYSLOG_ENTRIES) {
      this.state.syslog.shift();
    }
  }

  private randomExternalIp(): string {
    const prefixes = ['185.220', '45.155', '91.240', '194.26', '203.0'];
    const prefix = prefixes[Math.floor(this.rng() * prefixes.length)] ?? '185.220';
    const c = Math.floor(1 + this.rng() * 240);
    const d = Math.floor(2 + this.rng() * 250);
    return `${prefix}.${c}.${d}`;
  }

  public loadSave(payload: SavePayloadV2): void {
    const fresh = createInitialState(payload.prestigeCount, payload.prestigeMultiplier);
    fresh.cash = payload.cash;
    fresh.intelPoints = payload.intelPoints;
    fresh.reputation = payload.reputation;
    fresh.slaUptime = payload.slaUptime;
    fresh.wave = payload.wave;
    fresh.waveTimer = payload.waveTimer;
    fresh.bossCooldown = payload.bossCooldown;
    fresh.regionsUnlocked = payload.regionsUnlocked;
    fresh.hqStage = payload.hqStage;
    fresh.founderEquity = payload.founderEquity;
    fresh.fundingRoundsRaised = [...payload.fundingRoundsRaised];
    fresh.complianceCerts = [...payload.complianceCerts];
    fresh.activeContracts = [...payload.activeContracts];
    fresh.staff = { ...payload.staff };
    fresh.unlockedTech = [...payload.unlockedTech];
    fresh.stats = { ...payload.stats };

    let maxId = 10;
    fresh.towers = payload.towers.map((t) => {
      maxId = Math.max(maxId, t.id + 1);
      return {
        id: t.id,
        type: t.type,
        pos: { ...t.pos },
        level: Math.min(MAX_TOWER_LEVEL, Math.max(1, t.level)),
        cooldown: 0,
        totalDamage: t.totalDamage,
        kills: t.kills,
        cashGenerated: t.cashGenerated,
        angle: 0,
        pulsePhase: this.rng() * Math.PI * 2,
      };
    });
    fresh.nextEntityId = maxId;
    rebuildNetworkTopology(fresh);
    this.state = fresh;
    this.pushSyslog(`SOC SESSION RESTORED · HQ: ${HQ_STAGES[fresh.hqStage].name.toUpperCase()}`, 'info');
  }

  public resetGame(): void {
    this.state = createInitialState(0, 1);
    this.legitSpawnAccum = 1.1;
    this.threatSpawnAccum = 1.6;
    this.socZapAccum = 0;
    this.bossHeavySpawnAccum = 0;
    this.legitLogThrottle = 0;
    this.seedOpeningTraffic();
  }

  public togglePause(): boolean {
    this.state.paused = !this.state.paused;
    return this.state.paused;
  }

  public toggleSpeed(): 1 | 2 {
    this.state.speedMultiplier = this.state.speedMultiplier === 1 ? 2 : 1;
    return this.state.speedMultiplier;
  }

  public setSpeed(speed: 1 | 2): void {
    this.state.speedMultiplier = speed;
  }

  public canPlaceTowerAt(pos: Vec2): { valid: boolean; reason?: string } {
    if (
      pos.x < PLAYFIELD_BOUNDS.minX ||
      pos.x > PLAYFIELD_BOUNDS.maxX ||
      pos.y < PLAYFIELD_BOUNDS.minY ||
      pos.y > PLAYFIELD_BOUNDS.maxY
    ) {
      return { valid: false, reason: 'Outside deployment zone' };
    }

    for (const node of this.state.nodes) {
      if (!node.active) continue;
      if (dist(pos, node.pos) < MIN_NODE_SPACING) {
        return { valid: false, reason: 'Too close to network node' };
      }
    }

    for (const tower of this.state.towers) {
      if (dist(pos, tower.pos) < MIN_TOWER_SPACING) {
        return { valid: false, reason: 'Too close to another appliance' };
      }
    }

    return { valid: true };
  }

  public placeTower(type: TowerType, pos: Vec2): { ok: boolean; tower?: Tower; reason?: string } {
    const placement = this.canPlaceTowerAt(pos);
    if (!placement.valid) {
      return { ok: false, reason: placement.reason };
    }
    const existingCount = this.state.towers.filter((t) => t.type === type).length;
    const cost = getTowerCost(type, existingCount);
    if (this.state.cash < cost) {
      return { ok: false, reason: `Need $${formatMoney(cost)}` };
    }

    this.state.cash -= cost;
    const tower: Tower = {
      id: this.state.nextEntityId++,
      type,
      pos: { x: Math.round(pos.x), y: Math.round(pos.y) },
      level: 1,
      cooldown: 0,
      totalDamage: 0,
      kills: 0,
      cashGenerated: 0,
      angle: 0,
      pulsePhase: 0,
    };
    this.state.towers.push(tower);
    this.spawnParticles(tower.pos, TOWER_DEFS[type].color, 12);
    this.spawnFloatingText(
      tower.pos,
      `DEPLOYED ${TOWER_DEFS[type].shortName.toUpperCase()}`,
      TOWER_DEFS[type].color,
      1.0
    );
    this.pushSyslog(
      `APPLIANCE ONLINE: ${TOWER_DEFS[type].name.toUpperCase()} @ [${tower.pos.x},${tower.pos.y}]`,
      'ok'
    );
    this.callbacks.onAudio?.('deploy');
    return { ok: true, tower };
  }

  public upgradeTower(towerId: number): { ok: boolean; reason?: string } {
    const tower = this.state.towers.find((t) => t.id === towerId);
    if (!tower) return { ok: false, reason: 'Appliance not found' };
    if (tower.level >= MAX_TOWER_LEVEL) return { ok: false, reason: `Max Lv.${MAX_TOWER_LEVEL} reached` };

    const cost = getTowerUpgradeCost(tower);
    if (this.state.cash < cost) {
      return { ok: false, reason: `Need $${formatMoney(cost)}` };
    }

    this.state.cash -= cost;
    tower.level += 1;
    this.spawnParticles(tower.pos, '#38bdf8', 14);
    this.spawnFloatingText(tower.pos, `LV.${tower.level}!`, '#38bdf8', 1.15);
    this.pushSyslog(
      `FIRMWARE UPGRADE: ${TOWER_DEFS[tower.type].shortName.toUpperCase()} -> LV.${tower.level}`,
      'info'
    );
    this.callbacks.onAudio?.('upgrade');
    return { ok: true };
  }

  public sellTower(towerId: number): { ok: boolean; refund: number } {
    const idx = this.state.towers.findIndex((t) => t.id === towerId);
    if (idx === -1) return { ok: false, refund: 0 };
    const tower = this.state.towers[idx]!;
    const refund = getTowerSellValue(tower);
    this.state.towers.splice(idx, 1);
    this.state.cash += refund;
    this.spawnParticles(tower.pos, '#facc15', 10);
    this.spawnFloatingText(tower.pos, `+$${formatMoney(refund)}`, '#facc15', 1.05);
    this.pushSyslog(`DECOMMISSIONED ${TOWER_DEFS[tower.type].shortName.toUpperCase()} (+$${formatMoney(refund)})`, 'info');
    this.callbacks.onAudio?.('sell');
    return { ok: true, refund };
  }

  public signContract(contractId: ContractId): { ok: boolean; reason?: string } {
    const check = canSignContract(this.state, contractId);
    if (!check.ok) return check;

    const def = CONTRACT_DEFS[contractId];
    this.state.cash -= def.signCost;
    this.state.activeContracts.push(contractId);
    rebuildNetworkTopology(this.state);
    this.spawnParticles(def.nodePos, def.color, 20);
    this.spawnFloatingText(def.nodePos, `NEW SLA: ${def.name}`, def.color, 1.15);
    this.pushSyslog(`SLA SIGNED: ${def.name.toUpperCase()} (${def.vlanTag} ${def.cidr}) LIVE`, 'ok');
    this.callbacks.onAudio?.('upgrade');
    this.callbacks.onToast?.(`Signed ${def.name}! ${def.vlanTag} fiber lane is live.`, 'success');
    return { ok: true };
  }

  public hireStaff(role: StaffRole): { ok: boolean; reason?: string } {
    const def = STAFF_DEFS[role];
    const level = this.state.staff[role];
    if (level >= def.maxLevel) return { ok: false, reason: 'Max role headcount reached' };

    const hq = HQ_STAGES[this.state.hqStage];
    const totalStaff = getTotalStaffCount(this.state.staff);
    if (totalStaff >= hq.maxStaffTotal) {
      const nextHq = getNextHqStage(this.state.hqStage);
      return {
        ok: false,
        reason: nextHq ? `Upgrade HQ (${nextHq.name}) for seats` : 'HQ staff capacity full',
      };
    }

    const cost = getStaffCost(role, level);
    if (this.state.cash < cost) return { ok: false, reason: `Need $${formatMoney(cost)}` };

    this.state.cash -= cost;
    this.state.staff[role] = level + 1;
    this.pushSyslog(`HR ONBOARDED: ${def.name.toUpperCase()} (LV.${level + 1})`, 'info');
    this.callbacks.onAudio?.('upgrade');
    this.callbacks.onToast?.(`Hired ${def.name} (Lv.${level + 1})!`, 'info');
    return { ok: true };
  }

  public unlockTech(techId: TechId): { ok: boolean; reason?: string } {
    const check = canUnlockTech(this.state, techId);
    if (!check.ok) return check;

    const def = TECH_DEFS[techId];
    this.state.cash -= def.cashCost;
    this.state.intelPoints -= def.intelCost;
    this.state.unlockedTech.push(techId);
    if (techId === 'mtls_zerotrust' || techId === 'dual_isp_failover') {
      rebuildNetworkTopology(this.state);
    }
    this.pushSyslog(`R&D DEPLOYED: ${def.name.toUpperCase()} -> PRODUCTION`, 'ok');
    this.callbacks.onAudio?.('tech');
    this.callbacks.onToast?.(`R&D Complete: ${def.name}!`, 'success');
    return { ok: true };
  }

  public upgradeHq(): { ok: boolean; reason?: string } {
    const check = canUpgradeHq(this.state);
    if (!check.ok || !check.next) return { ok: false, reason: check.reason };

    this.state.cash -= check.next.cost;
    this.state.hqStage = check.next.id;
    this.pushSyslog(
      `HQ EXPANSION: ${check.next.name.toUpperCase()} (${check.next.maxStaffTotal} SEATS · ${check.next.maxContracts} SLAS)`,
      'ok'
    );
    this.callbacks.onAudio?.('tech');
    this.callbacks.onToast?.(`Upgraded HQ to ${check.next.name}!`, 'success');
    return { ok: true };
  }

  public raiseFundingRound(roundId: FundingRoundId): { ok: boolean; reason?: string } {
    const check = canRaiseFundingRound(this.state, roundId);
    if (!check.ok) return check;

    const def = FUNDING_ROUNDS[roundId];
    this.state.fundingRoundsRaised.push(roundId);
    this.state.founderEquity = Math.max(25, this.state.founderEquity - def.equityDilution);
    this.addCash(def.cashInjection);
    this.pushSyslog(
      `VC CLOSED: ${def.name.toUpperCase()} +$${formatMoney(def.cashInjection)} (${this.state.founderEquity}% FOUNDER EQUITY)`,
      'warn'
    );
    this.callbacks.onAudio?.('ipo');
    this.callbacks.onToast?.(
      `Closed ${def.name} (+$${formatMoney(def.cashInjection)}) · Founder Equity now ${this.state.founderEquity}%.`,
      'info'
    );
    return { ok: true };
  }

  public earnComplianceCert(certId: ComplianceCertId): { ok: boolean; reason?: string } {
    const check = canEarnComplianceCert(this.state, certId);
    if (!check.ok) return check;

    const def = COMPLIANCE_CERTS[certId];
    this.state.cash -= def.cashCost;
    this.state.complianceCerts.push(certId);
    this.state.reputation = Math.min(100, this.state.reputation + def.repBonus);
    this.pushSyslog(`COMPLIANCE ATTESTATION PASSED: ${def.name.toUpperCase()} (+${def.repBonus}% REP)`, 'ok');
    this.callbacks.onAudio?.('boss_win');
    this.callbacks.onToast?.(`Certified ${def.name}! ${def.unlocksNote}.`, 'success');
    return { ok: true };
  }

  public spawnBoardDecision(forcedIndex?: number): void {
    if (this.state.pendingDecision) return;
    const idx =
      forcedIndex !== undefined
        ? Math.abs(forcedIndex) % BOARD_DECISIONS.length
        : Math.floor(this.rng() * BOARD_DECISIONS.length);
    const chosen = BOARD_DECISIONS[idx]!;
    this.state.pendingDecision = {
      ...chosen,
      options: [{ ...chosen.options[0] }, { ...chosen.options[1] }],
    };
    this.pushSyslog(`BOARD MEMO PENDING: ${chosen.title.toUpperCase()}`, 'warn');
    this.callbacks.onToast?.(`Executive Decision ready in Company tab: ${chosen.title}`, 'info');
  }

  public resolveBoardDecision(optionId: 'a' | 'b'): { ok: boolean; reason?: string } {
    const decision = this.state.pendingDecision;
    if (!decision) return { ok: false, reason: 'No pending decision' };

    const opt = decision.options.find((o) => o.id === optionId);
    if (!opt) return { ok: false, reason: 'Invalid option' };

    if (opt.cashDelta < 0 && this.state.cash < Math.abs(opt.cashDelta)) {
      return { ok: false, reason: `Needs $${formatMoney(Math.abs(opt.cashDelta))}` };
    }

    if (opt.cashDelta > 0) {
      this.addCash(opt.cashDelta);
    } else if (opt.cashDelta < 0) {
      this.state.cash -= Math.abs(opt.cashDelta);
    }

    if (opt.intelDelta !== 0) {
      this.state.intelPoints = Math.max(0, this.state.intelPoints + opt.intelDelta);
    }
    if (opt.repDelta !== 0) {
      this.state.reputation = Math.max(5, Math.min(100, this.state.reputation + opt.repDelta));
    }
    if (opt.slaDelta !== 0) {
      this.state.slaUptime = Math.max(5, Math.min(100, this.state.slaUptime + opt.slaDelta));
    }
    if (opt.healAllShields) {
      for (const node of this.state.nodes) {
        if (node.kind === 'server' && node.active) {
          node.shield = node.maxShield;
        }
      }
    }

    this.state.pendingDecision = null;
    this.state.decisionCooldown = 62;
    this.pushSyslog(`CEO DECISION: ${decision.title.toUpperCase()} -> ${opt.label.toUpperCase()}`, 'ok');
    this.callbacks.onAudio?.('upgrade');
    this.callbacks.onToast?.(`Decision executed: ${opt.label} (${opt.summary})`, 'success');
    return { ok: true };
  }

  public expandRegion(): { ok: boolean; reason?: string } {
    const cost = getRegionExpansionCost(this.state.regionsUnlocked);
    if (this.state.cash < cost) {
      return { ok: false, reason: `Need $${formatMoney(cost)}` };
    }
    this.state.cash -= cost;
    this.state.regionsUnlocked += 1;
    this.pushSyslog(`SOVEREIGN POP LAUNCHED: REGION #${this.state.regionsUnlocked} ONLINE`, 'ok');
    this.callbacks.onAudio?.('ipo');
    this.callbacks.onToast?.(
      `Expanded to Region #${this.state.regionsUnlocked}! +22% global revenue & +30% valuation.`,
      'success'
    );
    return { ok: true };
  }

  public triggerIpoPrestige(): { ok: boolean; newMultiplier?: number; reason?: string } {
    const valuation = calculateValuation(this.state);
    const threshold = getIpoThreshold(this.state.prestigeCount);
    if (valuation < threshold) {
      return { ok: false, reason: `Requires $${formatMoney(threshold)} Valuation` };
    }

    const equity = this.state.founderEquity;
    const newMult = getNextPrestigeMultiplier(
      this.state.prestigeMultiplier,
      valuation,
      this.state.prestigeCount,
      equity
    );
    const nextPrestigeCount = this.state.prestigeCount + 1;
    this.state = createInitialState(nextPrestigeCount, newMult);
    this.legitSpawnAccum = 0;
    this.threatSpawnAccum = 0;
    this.socZapAccum = 0;
    this.bossHeavySpawnAccum = 0;
    this.seedOpeningTraffic();
    this.pushSyslog(
      `IPO LISTING COMPLETE (${equity}% EQUITY) -> PERMANENT ${newMult.toFixed(2)}X MULTIPLIER`,
      'ok'
    );
    this.callbacks.onAudio?.('ipo');
    this.callbacks.onToast?.(
      `IPO COMPLETE (${equity}% Equity)! Permanent Multiplier is now ${newMult.toFixed(2)}x!`,
      'success'
    );
    return { ok: true, newMultiplier: newMult };
  }

  public manualZapAt(worldPos: Vec2): { hit: boolean; killed: boolean; bounty: number } {
    const zapRadius = 46;
    let bestTarget: Packet | null = null;
    let bestDist = Infinity;

    for (const pkt of this.state.packets) {
      if (!pkt.isThreat) continue;
      const d = dist(worldPos, pkt.pos);
      const effectiveRadius = zapRadius + pkt.radius;
      if (d <= effectiveRadius && d < bestDist) {
        bestDist = d;
        bestTarget = pkt;
      }
    }

    const arcOrigin: Vec2 = bestTarget
      ? {
          x: Math.max(120, Math.min(860, bestTarget.pos.x + (this.rng() - 0.5) * 90)),
          y: bestTarget.pos.y < 300 ? 36 : 562,
        }
      : worldPos;

    this.pushBeam({
      from: arcOrigin,
      to: bestTarget ? { ...bestTarget.pos } : worldPos,
      color: bestTarget ? '#38bdf8' : '#64748b',
      width: bestTarget ? 3.2 : 1.8,
      ttl: bestTarget ? 0.22 : 0.14,
      maxTtl: bestTarget ? 0.22 : 0.14,
      kind: 'zap',
      radius: bestTarget ? zapRadius * 0.78 : zapRadius * 0.45,
      seed: Math.floor(this.rng() * 10_000),
    });

    if (bestTarget && dist(worldPos, bestTarget.pos) > 8) {
      this.pushBeam({
        from: worldPos,
        to: { ...bestTarget.pos },
        color: '#bae6fd',
        width: 2.0,
        ttl: 0.16,
        maxTtl: 0.16,
        kind: 'zap',
        radius: 0,
        seed: Math.floor(this.rng() * 10_000),
      });
    }

    if (!bestTarget) {
      return { hit: false, killed: false, bounty: 0 };
    }

    bestTarget.revealed = true;
    const damage = getManualZapDamage(this.state);
    this.state.stats.manualZaps += 1;
    this.state.comboCount = Math.min(20, this.state.comboCount + 1);
    this.state.comboTimer = 3.2;

    const comboMult = getComboMultiplier(this.state.comboCount);
    const killed = this.damagePacket(bestTarget, damage, 'manual', comboMult);
    this.callbacks.onAudio?.('zap');

    if (killed) {
      this.spawnParticles(bestTarget.pos, '#38bdf8', 8);
      if (this.state.comboCount >= 3) {
        this.spawnFloatingText(
          { x: bestTarget.pos.x, y: bestTarget.pos.y - 20 },
          `COMBO x${this.state.comboCount} (${comboMult.toFixed(1)}x)`,
          '#38bdf8',
          1.12
        );
      }
    } else {
      this.spawnFloatingText(
        { x: bestTarget.pos.x, y: bestTarget.pos.y - 12 },
        `-${damage}`,
        '#bae6fd',
        0.82
      );
    }

    return {
      hit: true,
      killed,
      bounty: killed ? Math.round(bestTarget.bounty * comboMult) : 0,
    };
  }

  public triggerBossEvent(kind?: 'botnet_ddos' | 'ransomware_campaign'): void {
    if (this.state.bossEvent?.active) return;
    const event = createBossEvent(this.state.wave, this.state.activeContracts, kind);
    this.state.bossEvent = event;
    this.bossHeavySpawnAccum = 2.0;
    this.pushSyslog(`CRITICAL CRISIS: ${event.title} DETECTED ON IXP BACKBONE`, 'crit');
    this.callbacks.onAudio?.('alert');
    this.callbacks.onToast?.(`CRISIS ALERT: ${event.title}!`, 'danger');
    this.spawnThreatPacket(event.kind === 'botnet_ddos' ? 'boss_botnet' : 'boss_ransomware');
  }

  public triggerCyberIncident(kind?: CyberIncidentKind): void {
    if (this.state.cyberIncident?.active) return;
    const inc = createCyberIncident(this.state.wave, kind, this.rng);
    this.state.cyberIncident = inc;
    this.pushSyslog(`SOC ALERT [${inc.badge}]: ${inc.title} — ${inc.subtitle}`, 'warn');
    this.callbacks.onToast?.(`${inc.title}: ${inc.subtitle}`, 'warn');
  }

  public step(rawDt: number): void {
    if (this.state.paused) return;
    const clampedDt = Math.min(0.1, Math.max(0, rawDt));
    const dt = clampedDt * this.state.speedMultiplier;
    if (dt <= 0) return;

    this.state.stats.elapsedSeconds += dt;
    this.legitLogThrottle = Math.max(0, this.legitLogThrottle - dt);

    // Combo decay
    if (this.state.comboTimer > 0) {
      this.state.comboTimer -= dt;
      if (this.state.comboTimer <= 0) {
        this.state.comboTimer = 0;
        this.state.comboCount = 0;
      }
    }

    // Wave progression
    this.state.waveTimer += dt;
    if (this.state.waveTimer >= WAVE_DURATION) {
      this.state.waveTimer -= WAVE_DURATION;
      this.state.wave += 1;
      this.pushSyslog(`THREAT WAVE ${this.state.wave} ESCALATION DETECTED`, 'warn');
      this.callbacks.onToast?.(`Threat Wave ${this.state.wave} initiated!`, 'warn');
    }

    // Live Cyber Incident scheduler & timer
    if (this.state.cyberIncident?.active) {
      this.state.cyberIncident.timeRemaining -= dt;
      if (this.state.cyberIncident.timeRemaining <= 0) {
        this.resolveCyberIncident();
      }
    } else {
      this.state.incidentCooldown -= dt;
      if (this.state.incidentCooldown <= 0 && !this.state.bossEvent?.active) {
        this.triggerCyberIncident();
        this.state.incidentCooldown = 54 + Math.round(this.rng() * 18);
      }
    }

    // Periodic Executive / Board Decision scheduler (non-blocking)
    if (!this.state.pendingDecision) {
      this.state.decisionCooldown -= dt;
      if (this.state.decisionCooldown <= 0 && this.state.stats.elapsedSeconds >= 35) {
        this.spawnBoardDecision();
        this.state.decisionCooldown = 68;
      }
    }

    // Boss Crisis scheduler & timer
    if (this.state.bossEvent?.active) {
      this.state.bossEvent.timeRemaining -= dt;
      this.bossHeavySpawnAccum -= dt;
      if (this.bossHeavySpawnAccum <= 0) {
        this.bossHeavySpawnAccum = this.state.bossEvent.kind === 'botnet_ddos' ? 6.8 : 7.8;
        this.spawnThreatPacket(
          this.state.bossEvent.kind === 'botnet_ddos' ? 'boss_botnet' : 'boss_ransomware'
        );
      }
      if (this.state.bossEvent.timeRemaining <= 0) {
        this.resolveBossEvent();
      }
    } else {
      this.state.bossCooldown -= dt;
      if (
        this.state.bossCooldown <= 0 &&
        this.state.wave >= 3 &&
        this.state.stats.elapsedSeconds >= AUTO_BOSS_GRACE_SECONDS
      ) {
        this.triggerBossEvent();
        this.state.bossCooldown = Math.max(70, 108 - this.state.wave * 2);
      }
    }

    // Passive retainer income & Staff/HQ Operating Burn
    const passiveRetainer = getPassiveRetainerPerSec(this.state);
    this.addCash(passiveRetainer * dt);

    const burnPerSec = getTotalBurnPerSec(this.state);
    if (burnPerSec > 0) {
      this.state.cash = Math.max(0, this.state.cash - burnPerSec * dt);
    }

    const estIncome = estimateIncomePerSec(this.state);
    if (estIncome > this.state.stats.peakIncomePerSec) {
      this.state.stats.peakIncomePerSec = estIncome;
    }

    // Threat Hunter generates Intel/sec
    if (this.state.staff.threat_hunter > 0) {
      const intelMult = hasTech(this.state, 'global_ti_exchange') ? 1.5 : 1.0;
      this.state.intelPoints += this.state.staff.threat_hunter * 2.2 * intelMult * dt;
    }

    // Incident Responder repairs SLA, Reputation & Server Shields
    if (this.state.staff.incident_responder > 0) {
      const lvl = this.state.staff.incident_responder;
      this.state.slaUptime = Math.min(100, this.state.slaUptime + lvl * 0.42 * dt);
      this.state.reputation = Math.min(100, this.state.reputation + lvl * 0.2 * dt);
      for (const node of this.state.nodes) {
        if (node.kind === 'server' && node.active) {
          node.shield = Math.min(node.maxShield, node.shield + lvl * 2.4 * dt);
        }
      }
    } else {
      this.state.slaUptime = Math.min(100, this.state.slaUptime + 0.14 * dt);
    }

    // SOC Tier-1 Analysts auto-zap threats
    this.updateSocAnalysts(dt);

    // Spawn packets (legitimate & threats)
    this.updateSpawners(dt);

    // Update appliances (targeting, firing, BGP scrubbing, SIEM aura/IOC, quantum shields)
    this.updateTowers(dt);

    // Move packets & handle arrivals/breaches
    this.updatePackets(dt);

    // Update visuals
    this.updateEffects(dt);
  }

  private addCash(amount: number): void {
    if (amount <= 0) return;
    this.state.cash += amount;
    this.state.stats.totalCashEarned += amount;
  }

  private resolveCyberIncident(): void {
    const inc = this.state.cyberIncident;
    if (!inc) return;
    inc.active = false;
    this.state.stats.incidentsCompleted += 1;

    if (inc.kind === 'soc2_audit_bonus' && this.state.slaUptime >= 90) {
      const bonus = Math.round((360 + this.state.wave * 120) * this.state.prestigeMultiplier);
      this.addCash(bonus);
      this.state.reputation = Math.min(100, this.state.reputation + 4);
      this.pushSyslog(`SOC 2 AUDIT PASSED -> COMPLIANCE BONUS +$${formatMoney(bonus)}`, 'ok');
      this.callbacks.onAudio?.('boss_win');
      this.callbacks.onToast?.(`SOC 2 Audit Passed! +$${formatMoney(bonus)} & +4% Rep.`, 'success');
      this.spawnFloatingText({ x: 500, y: 120 }, `AUDIT BONUS +$${formatMoney(bonus)}`, '#34d399', 1.25);
    } else {
      this.pushSyslog(`INCIDENT CLEARED [${inc.badge}]: ${inc.title} CONCLUDED`, 'info');
    }
    this.state.cyberIncident = null;
  }

  private resolveBossEvent(): void {
    const event = this.state.bossEvent;
    if (!event) return;
    event.active = false;
    if (this.state.slaUptime >= 30) {
      const cleanBonus = event.breachesDuringEvent === 0 ? 1.35 : 1.0;
      const payout = Math.round(event.rewardCash * cleanBonus * this.state.prestigeMultiplier);
      this.addCash(payout);
      this.state.reputation = Math.min(100, this.state.reputation + 6);
      this.state.intelPoints += 16;
      this.state.stats.bossesSurvived += 1;
      this.pushSyslog(
        `CRISIS MITIGATED: ${event.title} -> BOUNTY +$${formatMoney(payout)}`,
        'ok'
      );
      this.callbacks.onAudio?.('boss_win');
      this.callbacks.onToast?.(
        `CRISIS SURVIVED! +$${formatMoney(payout)} bounty${event.breachesDuringEvent === 0 ? ' (ZERO-BREACH BONUS!)' : ''}`,
        'success'
      );
      this.spawnFloatingText(
        { x: 500, y: 120 },
        `CRISIS BONUS +$${formatMoney(payout)}`,
        '#facc15',
        1.4
      );
    } else {
      this.pushSyslog(`CRISIS CONCLUDED WITH SEVERE SLA DEGRADATION`, 'crit');
      this.callbacks.onToast?.('Crisis ended with heavy SLA damage. Stabilize your network!', 'danger');
    }
    this.state.bossEvent = null;
  }

  private updateSocAnalysts(dt: number): void {
    const analysts = this.state.staff.soc_analyst;
    if (analysts <= 0) return;

    const triageMult = hasTech(this.state, 'soar_playbooks') ? 1.8 : 1.0;
    const zapsPerSec = analysts * 0.55 * triageMult;
    this.socZapAccum += dt * zapsPerSec;

    while (this.socZapAccum >= 1) {
      this.socZapAccum -= 1;
      const target = this.pickMostUrgentThreat();
      if (!target) {
        this.socZapAccum = 0.5;
        break;
      }
      target.revealed = true;
      const dmg = Math.round(
        (18 + analysts * 12) * (hasTech(this.state, 'ebpf_xdp') ? 1.25 : 1)
      );
      this.pushBeam({
        from: { x: 500, y: 568 },
        to: { ...target.pos },
        color: '#38bdf8',
        width: 2.2,
        ttl: 0.18,
        maxTtl: 0.18,
        kind: 'zap',
        radius: 16,
        seed: Math.floor(this.rng() * 10_000),
      });
      this.damagePacket(target, dmg, 'analyst', 1.0);
    }
  }

  private pickMostUrgentThreat(): Packet | null {
    let best: Packet | null = null;
    let bestProgress = -1;
    for (const pkt of this.state.packets) {
      if (!pkt.isThreat) continue;
      const progress = pkt.segmentIndex + pkt.segmentProgress;
      if (progress > bestProgress) {
        bestProgress = progress;
        best = pkt;
      }
    }
    return best;
  }

  private updateSpawners(dt: number): void {
    const profile = getWaveSpawnProfile(
      this.state.wave,
      this.state.activeContracts,
      this.state.bossEvent,
      this.state.cyberIncident
    );

    this.legitSpawnAccum += dt;
    if (this.legitSpawnAccum >= profile.legitInterval) {
      this.legitSpawnAccum -= profile.legitInterval;
      this.spawnLegitPacket();
    }

    this.threatSpawnAccum += dt;
    if (this.threatSpawnAccum >= profile.threatInterval) {
      this.threatSpawnAccum -= profile.threatInterval;
      const kind = pickThreatKind(profile, this.rng);
      this.spawnThreatPacket(kind);
    }
  }

  private buildPathForContract(contractId: ContractId, laneHint?: 0 | 1): Vec2[] {
    const def = CONTRACT_DEFS[contractId];
    const useSecondary =
      Boolean(def.secondaryLane) &&
      (laneHint === 1 || (laneHint === undefined && this.rng() > 0.5));

    if (useSecondary && def.secondaryLane) {
      const sec = def.secondaryLane;
      const ingressNode = this.state.nodes.find((n) => n.id === sec.ingressId);
      const start = ingressNode ? ingressNode.pos : { x: 60, y: 452 };
      return [{ ...start }, { ...sec.hubPos }, { ...sec.serverPos }];
    }

    const ingressId =
      def.ingressIds[Math.floor(this.rng() * def.ingressIds.length)] ?? def.ingressIds[0]!;
    const ingressNode = this.state.nodes.find((n) => n.id === ingressId);
    const start = ingressNode ? ingressNode.pos : { x: 60, y: 292 };
    return [{ ...start }, { ...def.hubPos }, { ...def.nodePos }];
  }

  public spawnLegitPacket(contractId?: ContractId, laneHint?: 0 | 1): Packet {
    const cid =
      contractId ??
      this.state.activeContracts[Math.floor(this.rng() * this.state.activeContracts.length)] ??
      'local_cafe';
    const path = this.buildPathForContract(cid, laneHint);
    const def = CONTRACT_DEFS[cid];
    const rerouteBoost =
      this.state.cyberIncident?.active && this.state.cyberIncident.kind === 'carrier_fiber_reroute'
        ? 1.28
        : 1.0;
    const p0 = path[0]!;
    const p1 = path[1]!;

    const pkt: Packet = {
      id: this.state.nextEntityId++,
      kind: 'legit',
      isThreat: false,
      path,
      segmentIndex: 0,
      segmentProgress: 0,
      pos: { ...p0 },
      heading: Math.atan2(p1.y - p0.y, p1.x - p0.x),
      hp: 1,
      maxHp: 1,
      speed: (120 + this.rng() * 20) * rerouteBoost,
      bounty: def.packetPayout,
      slaDamage: 0,
      repDamage: 0,
      radius: 6.5,
      color: '#34d399',
      stealth: false,
      revealed: true,
      slowTimer: 0,
      slowFactor: 0,
      divertedByTowerId: null,
      divertTimer: 0,
      isBoss: false,
      hitFlash: 0,
      trail: [{ ...p0 }],
    };
    this.state.packets.push(pkt);
    return pkt;
  }

  public spawnThreatPacket(
    kind: Exclude<PacketKind, 'legit'>,
    contractId?: ContractId
  ): Packet {
    const cid =
      contractId ??
      this.state.activeContracts[Math.floor(this.rng() * this.state.activeContracts.length)] ??
      'local_cafe';
    const path = this.buildPathForContract(cid);
    const profile = getWaveSpawnProfile(
      this.state.wave,
      this.state.activeContracts,
      this.state.bossEvent,
      this.state.cyberIncident
    );
    const scaled = getScaledThreatStats(kind, profile);
    const def = THREAT_DEFS[kind];
    const flowspecSlow =
      (kind === 'ddos' || kind === 'boss_botnet') && hasTech(this.state, 'bgp_flowspec')
        ? 0.78
        : 1.0;
    const p0 = path[0]!;
    const p1 = path[1]!;

    const pkt: Packet = {
      id: this.state.nextEntityId++,
      kind,
      isThreat: true,
      path,
      segmentIndex: 0,
      segmentProgress: 0,
      pos: { ...p0 },
      heading: Math.atan2(p1.y - p0.y, p1.x - p0.x),
      hp: scaled.hp,
      maxHp: scaled.hp,
      speed: Math.round(scaled.speed * flowspecSlow),
      bounty: scaled.bounty,
      slaDamage: scaled.slaDamage,
      repDamage: scaled.repDamage,
      radius: def.radius,
      color: def.color,
      stealth: def.stealth,
      revealed: !def.stealth,
      slowTimer: 0,
      slowFactor: 0,
      divertedByTowerId: null,
      divertTimer: 0,
      isBoss: def.isBoss,
      hitFlash: 0,
      trail: [{ ...p0 }],
    };
    this.state.packets.push(pkt);
    if (this.state.bossEvent?.active) {
      this.state.bossEvent.threatsSpawned += 1;
    }
    return pkt;
  }

  private updateTowers(dt: number): void {
    for (const tower of this.state.towers) {
      const def = TOWER_DEFS[tower.type];
      const stats = getEffectiveTowerStats(tower, this.state);
      tower.pulsePhase = (tower.pulsePhase + dt * 2.4) % (Math.PI * 2);

      // SIEM / SOAR Orchestrator passive Threat Intel (IOC) generation
      if (stats.passiveIntelPerSec > 0) {
        this.state.intelPoints += stats.passiveIntelPerSec * dt;
      }

      // Quantum Shield continuous server shield regeneration
      if (stats.shieldRegen > 0) {
        for (const node of this.state.nodes) {
          if (node.kind === 'server' && node.active && node.shield < node.maxShield) {
            if (dist(tower.pos, node.pos) <= stats.range + 45) {
              node.shield = Math.min(node.maxShield, node.shield + stats.shieldRegen * dt);
              if (this.rng() < dt * 2.5) {
                this.pushBeam({
                  from: { ...tower.pos },
                  to: { ...node.pos },
                  color: '#2dd4bf',
                  width: 2.2,
                  ttl: 0.22,
                  maxTtl: 0.22,
                  kind: 'shield',
                });
              }
            }
          }
        }
      }

      // Passive stealth reveal aura for IDS, Quantum & SIEM/SOAR
      if (def.revealsStealth) {
        for (const pkt of this.state.packets) {
          if (pkt.isThreat && pkt.stealth && !pkt.revealed) {
            if (dist(tower.pos, pkt.pos) <= stats.range) {
              pkt.revealed = true;
              this.spawnFloatingText(pkt.pos, 'EXPOSED!', '#c084fc', 0.9);
              this.pushSyslog(
                `CVE-ZERO-DAY ${this.randomExternalIp()} -> EXPOSED [${def.shortName.toUpperCase()}]`,
                'warn'
              );
            }
          }
        }
      }

      tower.cooldown -= dt;
      if (tower.cooldown > 0) continue;

      const target = this.findTowerTarget(tower, stats.range, def.revealsStealth);
      if (!target) continue;

      tower.cooldown = 1 / Math.max(0.1, stats.fireRate);
      tower.angle = Math.atan2(target.pos.y - tower.pos.y, target.pos.x - tower.pos.x);

      this.fireTower(tower, target, stats);
    }
  }

  private findTowerTarget(tower: Tower, range: number, canSeeStealth: boolean): Packet | null {
    let best: Packet | null = null;
    let bestScore = -1;

    for (const pkt of this.state.packets) {
      if (!pkt.isThreat || pkt.hp <= 0) continue;
      if (pkt.stealth && !pkt.revealed && !canSeeStealth) continue;
      const d = dist(tower.pos, pkt.pos);
      if (d > range) continue;

      // BGP Anycast Scrubber prioritizes DDoS & Botnet floods
      const ddosBias =
        tower.type === 'bgp_scrubber' && (pkt.kind === 'ddos' || pkt.kind === 'boss_botnet')
          ? 0.9
          : 0;
      const progress = pkt.segmentIndex + pkt.segmentProgress + (pkt.isBoss ? 0.6 : 0) + ddosBias;
      if (progress > bestScore) {
        bestScore = progress;
        best = pkt;
      }
    }
    return best;
  }

  private getSpecializedDamage(baseDamage: number, pkt: Packet, tower: Tower): number {
    const def = TOWER_DEFS[tower.type];
    let dmg = baseDamage;
    if ((pkt.kind === 'ddos' || pkt.kind === 'boss_botnet') && def.ddosDamageMult > 1) {
      dmg *= def.ddosDamageMult;
    }
    if (
      this.state.staff.malware_engineer > 0 &&
      (pkt.kind === 'ransomware' || pkt.kind === 'sqli' || pkt.isBoss)
    ) {
      dmg *= 1 + this.state.staff.malware_engineer * 0.12;
    }
    return Math.round(dmg);
  }

  private fireTower(
    tower: Tower,
    target: Packet,
    stats: ReturnType<typeof getEffectiveTowerStats>
  ): void {
    const def = TOWER_DEFS[tower.type];

    if (def.aoeRadius > 0) {
      const isBgp = tower.type === 'bgp_scrubber';
      this.pushBeam({
        from: { ...tower.pos },
        to: { ...target.pos },
        color: def.color,
        width: tower.type === 'quantum' ? 3.8 : isBgp ? 3.0 : 2.6,
        ttl: isBgp ? 0.28 : 0.22,
        maxTtl: isBgp ? 0.28 : 0.22,
        kind: isBgp ? 'bgp' : 'aoe',
        radius: stats.aoeRadius,
      });

      const snapshot = [...this.state.packets];
      for (const pkt of snapshot) {
        if (!pkt.isThreat || pkt.hp <= 0) continue;
        if (dist(target.pos, pkt.pos) <= stats.aoeRadius + pkt.radius) {
          if (def.slowFactor > 0) {
            pkt.slowFactor = Math.max(pkt.slowFactor, def.slowFactor);
            pkt.slowTimer = Math.max(pkt.slowTimer, def.slowDuration);
          }
          // BGP Anycast Scrubber diverts & pushes back DDoS floods across adjacent links
          if (isBgp && (pkt.kind === 'ddos' || pkt.kind === 'boss_botnet')) {
            const rollback = pkt.isBoss ? def.divertKnockback * 0.35 : def.divertKnockback;
            pkt.segmentProgress = Math.max(0, pkt.segmentProgress - rollback);
            if (pkt.id !== target.id) {
              this.pushBeam({
                from: { ...target.pos },
                to: { ...pkt.pos },
                color: '#34d399',
                width: 1.8,
                ttl: 0.2,
                maxTtl: 0.2,
                kind: 'bgp',
              });
            }
          }
          const rawDmg = pkt.id === target.id ? stats.damage : Math.round(stats.damage * 0.72);
          const dmg = this.getSpecializedDamage(rawDmg, pkt, tower);
          tower.totalDamage += dmg;
          const killed = this.damagePacket(pkt, dmg, 'tower', 1.0, tower);
          if (killed) tower.kills += 1;
        }
      }
      return;
    }

    // Honeypot diversion & intel cash harvest
    if (tower.type === 'honeypot') {
      target.divertedByTowerId = tower.id;
      target.divertTimer = 1.65;
      target.slowFactor = Math.max(target.slowFactor, def.slowFactor);
      target.slowTimer = Math.max(target.slowTimer, def.slowDuration);

      const intelCash = Math.round(stats.intelBonus * this.state.prestigeMultiplier);
      if (intelCash > 0) {
        this.addCash(intelCash);
        tower.cashGenerated += intelCash;
        this.state.intelPoints += hasTech(this.state, 'global_ti_exchange') ? 2.1 : 1.2;
        this.spawnFloatingText(tower.pos, `+$${formatMoney(intelCash)} IOC`, '#facc15', 0.92);
      }

      this.pushBeam({
        from: { ...tower.pos },
        to: { ...target.pos },
        color: def.color,
        width: 2.4,
        ttl: 0.24,
        maxTtl: 0.24,
        kind: 'honeypot',
      });
    } else {
      if (def.slowFactor > 0) {
        target.slowFactor = Math.max(target.slowFactor, def.slowFactor);
        target.slowTimer = Math.max(target.slowTimer, def.slowDuration);
      }
      if (def.revealsStealth) {
        target.revealed = true;
      }
      if (stats.intelBonus > 0) {
        this.state.intelPoints += hasTech(this.state, 'global_ti_exchange') ? 1.4 : 0.8;
      }
      this.pushBeam({
        from: { ...tower.pos },
        to: { ...target.pos },
        color: def.color,
        width: tower.type === 'ids' ? 2.5 : tower.type === 'siem_soar' ? 2.3 : 2.1,
        ttl: 0.16,
        maxTtl: 0.16,
        kind: tower.type === 'siem_soar' ? 'siem' : 'laser',
      });
    }

    const dmg = this.getSpecializedDamage(stats.damage, target, tower);
    tower.totalDamage += dmg;
    const killed = this.damagePacket(target, dmg, 'tower', 1.0, tower);
    if (killed) {
      tower.kills += 1;
    }
  }

  private damagePacket(
    pkt: Packet,
    damage: number,
    source: 'manual' | 'tower' | 'analyst',
    comboMult: number,
    tower?: Tower
  ): boolean {
    if (pkt.hp <= 0) return false;
    pkt.hp -= damage;
    pkt.hitFlash = 0.14;

    if (pkt.hp > 0) {
      this.spawnParticles(pkt.pos, pkt.color, 3);
      return false;
    }

    // Threat neutralized!
    const idx = this.state.packets.findIndex((p) => p.id === pkt.id);
    if (idx !== -1) {
      this.state.packets.splice(idx, 1);
    }

    const intelShareMult = hasTech(this.state, 'global_ti_exchange') ? 1.45 : 1.0;
    const waveIncidentBounty =
      this.state.cyberIncident?.active && this.state.cyberIncident.kind === 'botnet_wave'
        ? 1.4
        : 1.0;
    const bounty = Math.round(
      pkt.bounty * comboMult * intelShareMult * waveIncidentBounty * this.state.prestigeMultiplier
    );
    this.addCash(bounty);
    if (tower) {
      tower.cashGenerated += bounty;
    }

    const cveIntelMult =
      this.state.cyberIncident?.active && this.state.cyberIncident.kind === 'zero_day_cve_surge'
        ? 1.6
        : 1.0;
    const intelGain =
      (pkt.isBoss ? 7.5 : 1.0) *
      (hasTech(this.state, 'global_ti_exchange') ? 1.5 : 1) *
      cveIntelMult;
    this.state.intelPoints += intelGain;
    this.state.stats.threatsBlocked += 1;
    this.state.reputation = Math.min(100, this.state.reputation + (pkt.isBoss ? 2.5 : 0.16));

    if (this.state.bossEvent?.active) {
      this.state.bossEvent.threatsDefeated += 1;
    }

    // Emit realistic NetFlow / Syslog line
    const srcTag = tower
      ? TOWER_DEFS[tower.type].shortName.toUpperCase()
      : source === 'manual'
        ? 'SOC-OP'
        : 'TIER1-AI';
    const ip = this.randomExternalIp();
    if (pkt.kind === 'ddos' || pkt.kind === 'boss_botnet') {
      this.pushSyslog(`TCP:443 SYN-FLOOD ${ip} -> DROPPED [${srcTag}]`, 'ok');
    } else if (pkt.kind === 'sqli') {
      this.pushSyslog(`HTTP:443 SQLi 'OR 1=1 ${ip} -> QUARANTINED [${srcTag}]`, 'ok');
    } else if (pkt.kind === 'ransomware' || pkt.kind === 'boss_ransomware') {
      this.pushSyslog(`SMB:445 RANSOMWARE ${ip} -> ISOLATED [${srcTag}]`, 'ok');
    } else if (pkt.kind === 'zeroday') {
      this.pushSyslog(`ZERO-DAY EXPLOIT ${ip} -> NEUTRALIZED [${srcTag}]`, 'ok');
    }

    this.spawnParticles(pkt.pos, pkt.color, pkt.isBoss ? 24 : 10);
    this.spawnFloatingText(
      pkt.pos,
      `+$${formatMoney(bounty)}`,
      source === 'manual' ? '#38bdf8' : '#34d399',
      pkt.isBoss ? 1.35 : 0.94
    );
    return true;
  }

  private updatePackets(dt: number): void {
    const tier = getCompanyTier(calculateValuation(this.state));
    const revMult = getRevenueMultiplier(this.state, tier.incomeBonus);
    const autoExposeNearServer = hasTech(this.state, 'ebpf_xdp');

    for (let i = this.state.packets.length - 1; i >= 0; i -= 1) {
      const pkt = this.state.packets[i]!;
      if (pkt.hitFlash > 0) pkt.hitFlash = Math.max(0, pkt.hitFlash - dt);

      if (pkt.slowTimer > 0) {
        pkt.slowTimer -= dt;
        if (pkt.slowTimer <= 0) {
          pkt.slowFactor = 0;
        }
      }

      // Honeypot diversion pulls threat slightly toward the honeypot before resuming path
      if (pkt.divertTimer > 0 && pkt.divertedByTowerId !== null) {
        pkt.divertTimer -= dt;
        const hpTower = this.state.towers.find((t) => t.id === pkt.divertedByTowerId);
        if (hpTower) {
          const dx = hpTower.pos.x - pkt.pos.x;
          const dy = hpTower.pos.y - pkt.pos.y;
          const d = Math.hypot(dx, dy);
          if (d > 22) {
            const pull = Math.min(d, pkt.speed * 0.48 * dt);
            pkt.pos.x += (dx / d) * pull;
            pkt.pos.y += (dy / d) * pull;
            pkt.heading = Math.atan2(dy, dx);
            continue;
          }
        }
        if (pkt.divertTimer <= 0) {
          pkt.divertedByTowerId = null;
        }
      }

      const start = pkt.path[pkt.segmentIndex];
      const end = pkt.path[pkt.segmentIndex + 1];
      if (!start || !end) {
        this.state.packets.splice(i, 1);
        continue;
      }

      const segLen = Math.max(1, dist(start, end));
      const effectiveSpeed = pkt.speed * (1 - pkt.slowFactor);
      pkt.segmentProgress += (effectiveSpeed * dt) / segLen;

      if (pkt.segmentProgress >= 1) {
        pkt.segmentIndex += 1;
        pkt.segmentProgress = 0;
        if (pkt.segmentIndex >= pkt.path.length - 1) {
          pkt.pos = { ...end };
          this.handlePacketArrival(pkt, revMult);
          this.state.packets.splice(i, 1);
          continue;
        }
      }

      const curStart = pkt.path[pkt.segmentIndex]!;
      const curEnd = pkt.path[pkt.segmentIndex + 1]!;
      const targetX = curStart.x + (curEnd.x - curStart.x) * pkt.segmentProgress;
      const targetY = curStart.y + (curEnd.y - curStart.y) * pkt.segmentProgress;
      const prevX = pkt.pos.x;
      const prevY = pkt.pos.y;
      pkt.pos.x += (targetX - pkt.pos.x) * Math.min(1, dt * 10);
      pkt.pos.y += (targetY - pkt.pos.y) * Math.min(1, dt * 10);
      if (Math.hypot(pkt.pos.x - prevX, pkt.pos.y - prevY) > 0.2) {
        pkt.heading = Math.atan2(pkt.pos.y - prevY, pkt.pos.x - prevX);
      }

      const lastTrail = pkt.trail[pkt.trail.length - 1];
      if (!lastTrail || dist(lastTrail, pkt.pos) >= 6) {
        pkt.trail.push({ x: pkt.pos.x, y: pkt.pos.y });
        if (pkt.trail.length > 7) {
          pkt.trail.shift();
        }
      }

      if (autoExposeNearServer && pkt.stealth && !pkt.revealed && pkt.pos.x > 650) {
        pkt.revealed = true;
      }
    }
  }

  private handlePacketArrival(pkt: Packet, revMult: number): void {
    const serverNode = this.state.nodes.find(
      (n) => n.kind === 'server' && dist(n.pos, pkt.pos) < 38
    );

    if (!pkt.isThreat) {
      const earned = Math.max(1, Math.round(pkt.bounty * revMult));
      this.addCash(earned);
      this.state.stats.packetsDelivered += 1;
      if (this.legitLogThrottle <= 0) {
        this.legitLogThrottle = 3.5;
        const vlan = serverNode?.subLabel ?? 'VLAN-12';
        this.pushSyslog(`TLS 1.3 HANDSHAKE ${vlan} -> OK (+$${formatMoney(earned)})`, 'info');
      }
      this.spawnFloatingText(
        { x: pkt.pos.x - 16, y: pkt.pos.y - 14 },
        `+$${formatMoney(earned)}`,
        '#34d399',
        0.85
      );
      this.callbacks.onAudio?.('cash');
      return;
    }

    if (serverNode) {
      serverNode.hitFlash = 0.35;
      if (serverNode.shield > 0) {
        const shieldDamage = pkt.slaDamage * 5.5;
        if (serverNode.shield >= shieldDamage) {
          serverNode.shield -= shieldDamage;
          this.spawnParticles(serverNode.pos, '#2dd4bf', 10);
          this.spawnFloatingText(serverNode.pos, 'SHIELD ABSORBED', '#2dd4bf', 0.92);
          return;
        }
        const ratio = 1 - serverNode.shield / shieldDamage;
        serverNode.shield = 0;
        this.applyBreach(pkt, ratio, serverNode.pos, serverNode.label);
        return;
      }
    }

    this.applyBreach(pkt, 1.0, serverNode?.pos ?? pkt.pos, serverNode?.label ?? 'CLIENT');
  }

  private applyBreach(pkt: Packet, scale: number, pos: Vec2, targetLabel: string): void {
    const hqResilience = 1 - HQ_STAGES[this.state.hqStage].slaResilience;
    const failoverResilience = hasTech(this.state, 'dual_isp_failover') ? 0.7 : 1.0;
    const slaHit = pkt.slaDamage * scale * hqResilience * failoverResilience;
    const repHit = pkt.repDamage * scale * hqResilience;

    this.state.slaUptime = Math.max(5, this.state.slaUptime - slaHit);
    this.state.reputation = Math.max(5, this.state.reputation - repHit);
    this.state.stats.breaches += 1;
    this.state.comboCount = 0;
    this.state.comboTimer = 0;
    if (this.state.bossEvent?.active) {
      this.state.bossEvent.breachesDuringEvent += 1;
    }
    if (this.state.cyberIncident?.active) {
      this.state.cyberIncident.breachesDuringIncident += 1;
    }
    this.pushSyslog(
      `BREACH ALERT: ${pkt.kind.toUpperCase()} HIT ${targetLabel.toUpperCase()} (-${slaHit.toFixed(1)}% SLA)`,
      'crit'
    );
    this.spawnParticles(pos, '#ef4444', 18);
    this.spawnFloatingText(pos, `BREACH -${slaHit.toFixed(1)}% SLA`, '#ef4444', 1.15);
    this.callbacks.onAudio?.('breach');
  }

  private pushBeam(beam: GameState['beams'][number]): void {
    if (this.state.beams.length >= MAX_BEAMS) {
      this.state.beams.shift();
    }
    this.state.beams.push(beam);
  }

  public spawnParticles(pos: Vec2, color: string, count: number): void {
    for (let i = 0; i < count; i += 1) {
      if (this.state.particles.length >= MAX_PARTICLES) {
        this.state.particles.shift();
      }
      const angle = this.rng() * Math.PI * 2;
      const speed = 35 + this.rng() * 110;
      const ttl = 0.25 + this.rng() * 0.35;
      this.state.particles.push({
        pos: { x: pos.x, y: pos.y },
        vel: { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed },
        color,
        size: 1.8 + this.rng() * 2.8,
        ttl,
        maxTtl: ttl,
      });
    }
  }

  public spawnFloatingText(pos: Vec2, text: string, color: string, scale = 1): void {
    if (this.state.floatingTexts.length >= MAX_FLOATING_TEXTS) {
      this.state.floatingTexts.shift();
    }
    this.state.floatingTexts.push({
      pos: { x: pos.x, y: pos.y },
      velY: -32,
      text,
      color,
      ttl: 0.95,
      maxTtl: 0.95,
      scale,
    });
  }

  private updateEffects(dt: number): void {
    for (const node of this.state.nodes) {
      if (node.hitFlash > 0) node.hitFlash = Math.max(0, node.hitFlash - dt);
    }

    for (const link of this.state.links) {
      link.pulseOffset = (link.pulseOffset + dt * 0.45) % 1;
    }

    for (let i = this.state.beams.length - 1; i >= 0; i -= 1) {
      const b = this.state.beams[i]!;
      b.ttl -= dt;
      if (b.ttl <= 0) this.state.beams.splice(i, 1);
    }

    for (let i = this.state.particles.length - 1; i >= 0; i -= 1) {
      const p = this.state.particles[i]!;
      p.ttl -= dt;
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
      p.vel.x *= 0.94;
      p.vel.y *= 0.94;
      if (p.ttl <= 0) this.state.particles.splice(i, 1);
    }

    for (let i = this.state.floatingTexts.length - 1; i >= 0; i -= 1) {
      const ft = this.state.floatingTexts[i]!;
      ft.ttl -= dt;
      ft.pos.y += ft.velY * dt;
      if (ft.ttl <= 0) this.state.floatingTexts.splice(i, 1);
    }
  }
}
