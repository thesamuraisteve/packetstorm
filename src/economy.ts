import {
  COMPANY_TIERS,
  COMPLIANCE_CERTS,
  CONTRACT_DEFS,
  FUNDING_ROUNDS,
  HQ_STAGE_ORDER,
  HQ_STAGES,
  IPO_VALUATION_BASE,
  STAFF_DEFS,
  STAFF_ORDER,
  TECH_DEFS,
  TOWER_DEFS,
} from './config';
import type {
  CompanyTierDefinition,
  ComplianceCertId,
  ContractId,
  FundingRoundId,
  GameState,
  HqStageDefinition,
  HqStageId,
  StaffRole,
  TechId,
  Tower,
  TowerType,
} from './types';

export function hasTech(state: Pick<GameState, 'unlockedTech'>, techId: TechId): boolean {
  return state.unlockedTech.includes(techId);
}

export function hasComplianceCert(
  state: Pick<GameState, 'complianceCerts'>,
  certId: ComplianceCertId
): boolean {
  return state.complianceCerts.includes(certId);
}

export function getHqStage(stageId: HqStageId): HqStageDefinition {
  return HQ_STAGES[stageId];
}

export function getNextHqStage(stageId: HqStageId): HqStageDefinition | null {
  const idx = HQ_STAGE_ORDER.indexOf(stageId);
  if (idx === -1 || idx >= HQ_STAGE_ORDER.length - 1) return null;
  return HQ_STAGES[HQ_STAGE_ORDER[idx + 1]!];
}

export function getTotalStaffCount(staff: Record<StaffRole, number>): number {
  return STAFF_ORDER.reduce((sum, role) => sum + (staff[role] ?? 0), 0);
}

export function getStaffBurnPerSec(staff: Record<StaffRole, number>): number {
  const total = STAFF_ORDER.reduce(
    (sum, role) => sum + (staff[role] ?? 0) * STAFF_DEFS[role].salaryPerSec,
    0
  );
  return Number(total.toFixed(2));
}

export function getTotalBurnPerSec(state: Pick<GameState, 'staff' | 'hqStage'>): number {
  const payroll = getStaffBurnPerSec(state.staff);
  const rent = HQ_STAGES[state.hqStage].rentPerSec;
  return Number((payroll + rent).toFixed(2));
}

export function getTowerCost(type: TowerType, existingOfType: number): number {
  const base = TOWER_DEFS[type].cost;
  return Math.round(base * Math.pow(1.22, existingOfType));
}

export function getTowerUpgradeCost(tower: Tower): number {
  const base = TOWER_DEFS[tower.type].cost;
  return Math.round(base * 0.85 * Math.pow(1.78, tower.level - 1));
}

export function getTowerSellValue(tower: Tower): number {
  const base = TOWER_DEFS[tower.type].cost;
  let invested = base;
  for (let lvl = 1; lvl < tower.level; lvl += 1) {
    invested += Math.round(base * 0.85 * Math.pow(1.78, lvl - 1));
  }
  return Math.round(invested * 0.7);
}

export function getStaffCost(role: StaffRole, currentLevel: number): number {
  const def = STAFF_DEFS[role];
  return Math.round(def.baseCost * Math.pow(def.costGrowth, currentLevel));
}

export function getTowerDamageMultiplier(
  state: Pick<GameState, 'staff' | 'unlockedTech'>,
  towerType?: TowerType
): number {
  let mult = 1 + state.staff.threat_hunter * 0.07 + state.staff.malware_engineer * 0.06;
  if (hasTech(state, 'ebpf_xdp')) mult *= 1.25;
  if (hasTech(state, 'hardware_hsm')) mult *= 1.35;
  if (hasTech(state, 'iso27001_trust')) mult *= 1.4;
  if (towerType && (towerType === 'ids' || towerType === 'siem_soar') && hasTech(state, 'tls_dpi')) {
    mult *= 1.3;
  }
  if (towerType === 'quantum' && hasTech(state, 'mtls_zerotrust')) {
    mult *= 1.2;
  }
  return mult;
}

export function getTowerFireRateMultiplier(
  state: Pick<GameState, 'staff' | 'unlockedTech'>
): number {
  const archMult = 1 + state.staff.network_architect * 0.05;
  const soarMult = hasTech(state, 'soar_playbooks') ? 1.18 : 1.0;
  return archMult * soarMult;
}

export function getTowerBaseRange(
  tower: Pick<Tower, 'type' | 'level'>,
  state: Pick<GameState, 'staff' | 'unlockedTech'>
): number {
  const def = TOWER_DEFS[tower.type];
  const archRange = 1 + state.staff.network_architect * 0.04;
  const tlsRange = def.revealsStealth && hasTech(state, 'tls_dpi') ? 1.15 : 1.0;
  return Math.round(def.range * (1 + (tower.level - 1) * 0.07) * archRange * tlsRange);
}

export function isTowerInSiemAura(
  tower: Tower,
  state: Pick<GameState, 'staff' | 'unlockedTech'> & { towers?: Tower[] }
): boolean {
  if (tower.type === 'siem_soar' || !state.towers || state.towers.length === 0) {
    return false;
  }
  for (const other of state.towers) {
    if (other.type !== 'siem_soar' || other.id === tower.id) continue;
    const siemRange = getTowerBaseRange(other, state);
    if (Math.hypot(other.pos.x - tower.pos.x, other.pos.y - tower.pos.y) <= siemRange) {
      return true;
    }
  }
  return false;
}

export function getEffectiveTowerStats(
  tower: Tower,
  state: Pick<GameState, 'staff' | 'unlockedTech'> & { towers?: Tower[] }
): {
  damage: number;
  range: number;
  fireRate: number;
  aoeRadius: number;
  intelBonus: number;
  shieldRegen: number;
  passiveIntelPerSec: number;
  siemBuffed: boolean;
} {
  const def = TOWER_DEFS[tower.type];
  const levelScale = 1 + (tower.level - 1) * 0.36;
  const dmgMult = getTowerDamageMultiplier(state, tower.type);
  const siemBuffed = isTowerInSiemAura(tower, state);
  const siemRateMult = siemBuffed ? 1 + TOWER_DEFS.siem_soar.fireRateAura : 1.0;
  const rateMult = getTowerFireRateMultiplier(state) * siemRateMult;
  const aoeMult =
    (tower.type === 'waf' || tower.type === 'bgp_scrubber') && hasTech(state, 'bgp_flowspec')
      ? 1.3
      : 1.0;
  const intelMult = hasTech(state, 'global_ti_exchange') ? 1.45 : 1.0;
  const passiveIntelMult = hasTech(state, 'global_ti_exchange') ? 1.5 : 1.0;

  return {
    damage: Math.round(def.damage * levelScale * dmgMult),
    range: getTowerBaseRange(tower, state),
    fireRate: Number((def.fireRate * (1 + (tower.level - 1) * 0.11) * rateMult).toFixed(2)),
    aoeRadius: Math.round(def.aoeRadius * aoeMult),
    intelBonus: Math.round(def.intelBonus * (1 + (tower.level - 1) * 0.35) * intelMult),
    shieldRegen: Number((def.shieldRegen * (1 + (tower.level - 1) * 0.38)).toFixed(1)),
    passiveIntelPerSec: Number(
      (def.passiveIntelPerSec * (1 + (tower.level - 1) * 0.35) * passiveIntelMult).toFixed(2)
    ),
    siemBuffed,
  };
}

export function getCompanyTier(valuation: number): CompanyTierDefinition {
  let current = COMPANY_TIERS[0]!;
  for (const tier of COMPANY_TIERS) {
    if (valuation >= tier.minValuation) {
      current = tier;
    }
  }
  return current;
}

export function getRevenueMultiplier(
  state: Pick<
    GameState,
    | 'staff'
    | 'unlockedTech'
    | 'complianceCerts'
    | 'prestigeMultiplier'
    | 'slaUptime'
    | 'reputation'
    | 'regionsUnlocked'
  > & { cyberIncident?: GameState['cyberIncident'] },
  tierBonus = 0
): number {
  const cisoBonus = 1 + state.staff.ciso * 0.15;
  const soc2TechBonus = hasTech(state, 'soc2_compliance') ? 1.35 : 1.0;
  const hsmBonus = hasTech(state, 'hardware_hsm') ? 1.25 : 1.0;
  const certBonus =
    1 +
    state.complianceCerts.reduce((sum, id) => sum + COMPLIANCE_CERTS[id].revenueBonus, 0);
  const regionBonus = 1 + Math.max(0, state.regionsUnlocked - 1) * 0.22;
  const slaFactor = 0.45 + 0.55 * (Math.max(0, Math.min(100, state.slaUptime)) / 100);
  const repFactor = 0.8 + 0.4 * (Math.max(0, Math.min(100, state.reputation)) / 100);
  const incidentMult =
    state.cyberIncident?.active && state.cyberIncident.kind === 'soc2_audit_bonus' && state.slaUptime >= 90
      ? 1.35
      : state.cyberIncident?.active && state.cyberIncident.kind === 'carrier_fiber_reroute'
        ? 1.2
        : 1.0;

  return (
    cisoBonus *
    soc2TechBonus *
    hsmBonus *
    certBonus *
    regionBonus *
    (1 + tierBonus) *
    state.prestigeMultiplier *
    slaFactor *
    repFactor *
    incidentMult
  );
}

export function getPassiveRetainerPerSec(state: GameState): number {
  const baseRetainer = state.activeContracts.reduce(
    (sum, id) => sum + CONTRACT_DEFS[id].retainerPerSec,
    0
  );
  const valuation = calculateValuation(state, baseRetainer);
  const tier = getCompanyTier(valuation);
  return baseRetainer * getRevenueMultiplier(state, tier.incomeBonus);
}

export function estimateIncomePerSec(state: GameState): number {
  const baseRetainer = state.activeContracts.reduce(
    (sum, id) => sum + CONTRACT_DEFS[id].retainerPerSec,
    0
  );
  const estPacketBase = state.activeContracts.reduce(
    (sum, id) => sum + CONTRACT_DEFS[id].packetPayout * 0.42,
    0
  );
  const tier = getCompanyTier(calculateValuation(state, baseRetainer));
  return (baseRetainer + estPacketBase) * getRevenueMultiplier(state, tier.incomeBonus);
}

export function getNetProfitPerSec(state: GameState): number {
  return estimateIncomePerSec(state) - getTotalBurnPerSec(state);
}

export function calculateValuation(
  state: Pick<
    GameState,
    | 'cash'
    | 'activeContracts'
    | 'towers'
    | 'staff'
    | 'unlockedTech'
    | 'complianceCerts'
    | 'hqStage'
    | 'reputation'
    | 'slaUptime'
    | 'prestigeMultiplier'
    | 'regionsUnlocked'
    | 'stats'
  >,
  precomputedBaseRetainer?: number
): number {
  const baseRetainer =
    precomputedBaseRetainer ??
    state.activeContracts.reduce((sum, id) => sum + CONTRACT_DEFS[id].retainerPerSec, 0);

  // Deliberately earned valuation pacing (~45% slower than v2)
  const annualizedRevenueValue = baseRetainer * 78 * state.prestigeMultiplier;
  const infraValue = state.towers.reduce((sum, t) => sum + getTowerSellValue(t) * 1.4, 0);
  const staffCount = getTotalStaffCount(state.staff);
  const staffValue = staffCount * 360;
  const techValue = state.unlockedTech.length * 1_450;
  const contractPrestige = state.activeContracts.length * 1_100;
  const hqValue = HQ_STAGES[state.hqStage].cost * 0.75;

  const qualityFactor = 0.6 + 0.4 * ((state.slaUptime + state.reputation) / 200);
  const cisoMult = 1 + state.staff.ciso * 0.08;
  const certMult =
    1 +
    state.complianceCerts.reduce((sum, id) => sum + COMPLIANCE_CERTS[id].valuationBonus, 0);
  const soc2Mult = hasTech(state, 'soc2_compliance') ? 1.25 : 1.0;
  const isoMult = hasTech(state, 'iso27001_trust') ? 1.5 : 1.0;
  const regionMult = 1 + Math.max(0, state.regionsUnlocked - 1) * 0.3;

  const raw =
    (state.cash * 0.5 +
      state.stats.totalCashEarned * 0.14 +
      annualizedRevenueValue +
      infraValue +
      staffValue +
      techValue +
      contractPrestige +
      hqValue) *
    qualityFactor *
    cisoMult *
    certMult *
    soc2Mult *
    isoMult *
    regionMult;

  return Math.max(500, Math.round(raw));
}

export function getIpoThreshold(prestigeCount: number): number {
  return Math.round(IPO_VALUATION_BASE * Math.pow(2.5, prestigeCount));
}

export function getFounderEquityBonus(founderEquity: number): number {
  const clamped = Math.max(20, Math.min(100, founderEquity));
  // Bootstrapped (100% equity) earns +0.40x founder multiplier bonus; diluted VC runs scale down smoothly
  const equityRatio = (clamped - 20) / 80;
  return Number((0.4 * equityRatio).toFixed(2));
}

export function getNextPrestigeMultiplier(
  currentMultiplier: number,
  valuation: number,
  prestigeCount: number,
  founderEquity = 100
): number {
  const threshold = getIpoThreshold(prestigeCount);
  const overshootRatio = Math.max(1, valuation / threshold);
  const baseGain = 0.65 + Math.log2(overshootRatio) * 0.42;
  const equityBonus = getFounderEquityBonus(founderEquity);
  return Number((currentMultiplier + baseGain + equityBonus).toFixed(2));
}

export function getRegionExpansionCost(regionsUnlocked: number): number {
  return Math.round(14_000 * Math.pow(2.8, Math.max(0, regionsUnlocked - 1)));
}

export function canUpgradeHq(
  state: Pick<GameState, 'hqStage' | 'cash'>
): { ok: boolean; next?: HqStageDefinition; reason?: string } {
  const next = getNextHqStage(state.hqStage);
  if (!next) return { ok: false, reason: 'Max HQ reached' };
  if (state.cash < next.cost) {
    return { ok: false, next, reason: `Needs $${formatMoney(next.cost)}` };
  }
  return { ok: true, next };
}

export function canRaiseFundingRound(
  state: Pick<GameState, 'fundingRoundsRaised' | 'founderEquity'> &
    Parameters<typeof calculateValuation>[0],
  roundId: FundingRoundId
): { ok: boolean; reason?: string } {
  if (state.fundingRoundsRaised.includes(roundId)) {
    return { ok: false, reason: 'Round closed' };
  }
  const def = FUNDING_ROUNDS[roundId];
  if (def.requires && !state.fundingRoundsRaised.includes(def.requires)) {
    return { ok: false, reason: `Raise ${FUNDING_ROUNDS[def.requires].name} first` };
  }
  const valuation = calculateValuation(state);
  if (valuation < def.minValuation) {
    return { ok: false, reason: `Needs $${formatMoney(def.minValuation)} Valuation` };
  }
  if (state.founderEquity - def.equityDilution < 25) {
    return { ok: false, reason: 'Founder control floor (25%)' };
  }
  return { ok: true };
}

export function canEarnComplianceCert(
  state: Pick<GameState, 'cash' | 'reputation' | 'complianceCerts'>,
  certId: ComplianceCertId
): { ok: boolean; reason?: string } {
  if (state.complianceCerts.includes(certId)) {
    return { ok: false, reason: 'Certified' };
  }
  const def = COMPLIANCE_CERTS[certId];
  if (def.requires && !state.complianceCerts.includes(def.requires)) {
    return { ok: false, reason: `Requires ${COMPLIANCE_CERTS[def.requires].name}` };
  }
  if (state.reputation < def.minReputation) {
    return { ok: false, reason: `Requires ${def.minReputation}% Reputation` };
  }
  if (state.cash < def.cashCost) {
    return { ok: false, reason: `Needs $${formatMoney(def.cashCost)}` };
  }
  return { ok: true };
}

export function canSignContract(
  state: GameState,
  contractId: ContractId
): { ok: boolean; reason?: string } {
  if (state.activeContracts.includes(contractId)) {
    return { ok: false, reason: 'Already active' };
  }
  const def = CONTRACT_DEFS[contractId];
  const hq = HQ_STAGES[state.hqStage];
  if (state.activeContracts.length >= hq.maxContracts) {
    const nextHq = getNextHqStage(state.hqStage);
    return {
      ok: false,
      reason: nextHq ? `Upgrade HQ (${nextHq.name})` : 'Max contracts reached',
    };
  }
  const tier = getCompanyTier(calculateValuation(state));
  if (tier.tier < def.tierRequired) {
    return { ok: false, reason: `Requires Tier ${def.tierRequired}` };
  }
  if (def.requiredCert && !hasComplianceCert(state, def.requiredCert)) {
    return { ok: false, reason: `Requires ${COMPLIANCE_CERTS[def.requiredCert].name}` };
  }
  if (state.reputation < def.minReputation) {
    return { ok: false, reason: `Requires ${def.minReputation}% Reputation` };
  }
  if (state.cash < def.signCost) {
    return { ok: false, reason: `Needs $${formatMoney(def.signCost)}` };
  }
  return { ok: true };
}

export function canUnlockTech(
  state: Pick<GameState, 'cash' | 'intelPoints' | 'unlockedTech'>,
  techId: TechId
): { ok: boolean; reason?: string } {
  if (hasTech(state, techId)) {
    return { ok: false, reason: 'Researched' };
  }
  const def = TECH_DEFS[techId];
  for (const req of def.requires) {
    if (!hasTech(state, req)) {
      return { ok: false, reason: `Requires ${TECH_DEFS[req].name}` };
    }
  }
  if (state.intelPoints < def.intelCost) {
    return { ok: false, reason: `Needs ${def.intelCost} IOC` };
  }
  if (state.cash < def.cashCost) {
    return { ok: false, reason: `Needs $${formatMoney(def.cashCost)}` };
  }
  return { ok: true };
}

export function getManualZapDamage(state: Pick<GameState, 'staff' | 'unlockedTech' | 'wave'>): number {
  // Base 36 ensures Wave-1 DDoS (34 HP) pops cleanly in one click during opening onboarding
  const base = 36 + state.staff.soc_analyst * 12 + Math.floor((state.wave - 1) * 3.5);
  return Math.round(base * (hasTech(state, 'ebpf_xdp') ? 1.25 : 1));
}

export function getComboMultiplier(comboCount: number): number {
  return Number((1 + Math.min(20, comboCount) * 0.08).toFixed(2));
}

export function formatMoney(amount: number): string {
  if (!Number.isFinite(amount)) return '0';
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}${(abs / 1_000).toFixed(1)}K`;
  return `${sign}${Math.round(abs).toLocaleString('en-US')}`;
}
