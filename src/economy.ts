import {
  COMPANY_TIERS,
  CONTRACT_DEFS,
  IPO_VALUATION_BASE,
  STAFF_DEFS,
  TECH_DEFS,
  TOWER_DEFS,
} from './config';
import type {
  CompanyTierDefinition,
  ContractId,
  GameState,
  StaffRole,
  TechId,
  Tower,
  TowerType,
} from './types';

export function hasTech(state: Pick<GameState, 'unlockedTech'>, techId: TechId): boolean {
  return state.unlockedTech.includes(techId);
}

export function getTowerCost(type: TowerType, existingOfType: number): number {
  const base = TOWER_DEFS[type].cost;
  return Math.round(base * Math.pow(1.16, existingOfType));
}

export function getTowerUpgradeCost(tower: Tower): number {
  const base = TOWER_DEFS[tower.type].cost;
  return Math.round(base * 0.72 * Math.pow(1.62, tower.level - 1));
}

export function getTowerSellValue(tower: Tower): number {
  const base = TOWER_DEFS[tower.type].cost;
  let invested = base;
  for (let lvl = 1; lvl < tower.level; lvl += 1) {
    invested += Math.round(base * 0.72 * Math.pow(1.62, lvl - 1));
  }
  return Math.round(invested * 0.7);
}

export function getStaffCost(role: StaffRole, currentLevel: number): number {
  const def = STAFF_DEFS[role];
  return Math.round(def.baseCost * Math.pow(def.costGrowth, currentLevel));
}

export function getTowerDamageMultiplier(state: Pick<GameState, 'staff' | 'unlockedTech'>): number {
  let mult = 1 + state.staff.threat_researcher * 0.07;
  if (hasTech(state, 'zero_day_sigs')) mult *= 1.3;
  if (hasTech(state, 'quantum_encryption')) mult *= 1.6;
  return mult;
}

export function getTowerFireRateMultiplier(state: Pick<GameState, 'unlockedTech'>): number {
  return hasTech(state, 'ai_auto_triage') ? 1.2 : 1.0;
}

export function getEffectiveTowerStats(
  tower: Tower,
  state: Pick<GameState, 'staff' | 'unlockedTech'>
): {
  damage: number;
  range: number;
  fireRate: number;
  aoeRadius: number;
  intelBonus: number;
  shieldRegen: number;
} {
  const def = TOWER_DEFS[tower.type];
  const levelScale = 1 + (tower.level - 1) * 0.42;
  const dmgMult = getTowerDamageMultiplier(state);
  const rateMult = getTowerFireRateMultiplier(state);
  const aoeMult = tower.type === 'waf' && hasTech(state, 'bgp_anycast') ? 1.35 : 1.0;
  const intelMult = hasTech(state, 'threat_intel_share') ? 1.45 : 1.0;

  return {
    damage: Math.round(def.damage * levelScale * dmgMult),
    range: Math.round(def.range * (1 + (tower.level - 1) * 0.07)),
    fireRate: Number((def.fireRate * (1 + (tower.level - 1) * 0.12) * rateMult).toFixed(2)),
    aoeRadius: Math.round(def.aoeRadius * aoeMult),
    intelBonus: Math.round(def.intelBonus * (1 + (tower.level - 1) * 0.35) * intelMult),
    shieldRegen: Number((def.shieldRegen * (1 + (tower.level - 1) * 0.4)).toFixed(1)),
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
    'staff' | 'unlockedTech' | 'prestigeMultiplier' | 'slaUptime' | 'reputation' | 'regionsUnlocked'
  >,
  tierBonus = 0
): number {
  const salesBonus = 1 + state.staff.sales_engineer * 0.18;
  const failoverBonus = hasTech(state, 'multi_region_failover') ? 1.35 : 1.0;
  const regionBonus = 1 + Math.max(0, state.regionsUnlocked - 1) * 0.25;
  const slaFactor = 0.45 + 0.55 * (Math.max(0, Math.min(100, state.slaUptime)) / 100);
  const repFactor = 0.8 + 0.4 * (Math.max(0, Math.min(100, state.reputation)) / 100);
  return (
    salesBonus *
    failoverBonus *
    regionBonus *
    (1 + tierBonus) *
    state.prestigeMultiplier *
    slaFactor *
    repFactor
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
    (sum, id) => sum + CONTRACT_DEFS[id].packetPayout * 0.55,
    0
  );
  const tier = getCompanyTier(calculateValuation(state, baseRetainer));
  return (baseRetainer + estPacketBase) * getRevenueMultiplier(state, tier.incomeBonus);
}

export function calculateValuation(
  state: Pick<
    GameState,
    | 'cash'
    | 'activeContracts'
    | 'towers'
    | 'staff'
    | 'unlockedTech'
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

  const annualizedRevenueValue = baseRetainer * 115 * state.prestigeMultiplier;
  const infraValue = state.towers.reduce((sum, t) => sum + getTowerSellValue(t) * 1.6, 0);
  const staffValue =
    (state.staff.soc_analyst +
      state.staff.incident_responder +
      state.staff.sales_engineer +
      state.staff.threat_researcher) *
    420;
  const techValue = state.unlockedTech.length * 1650;
  const contractPrestige = state.activeContracts.length * 1200;
  const qualityFactor =
    0.6 +
    0.4 * ((state.slaUptime + state.reputation) / 200);
  const quantumMult = hasTech(state, 'quantum_encryption') ? 1.5 : 1.0;
  const regionMult = 1 + Math.max(0, state.regionsUnlocked - 1) * 0.35;

  const raw =
    (state.cash * 0.65 +
      state.stats.totalCashEarned * 0.22 +
      annualizedRevenueValue +
      infraValue +
      staffValue +
      techValue +
      contractPrestige) *
    qualityFactor *
    quantumMult *
    regionMult;

  return Math.max(500, Math.round(raw));
}

export function getIpoThreshold(prestigeCount: number): number {
  return Math.round(IPO_VALUATION_BASE * Math.pow(2.4, prestigeCount));
}

export function getNextPrestigeMultiplier(currentMultiplier: number, valuation: number, prestigeCount: number): number {
  const threshold = getIpoThreshold(prestigeCount);
  const overshootRatio = Math.max(1, valuation / threshold);
  const gain = 0.75 + Math.log2(overshootRatio) * 0.45;
  return Number((currentMultiplier + gain).toFixed(2));
}

export function getRegionExpansionCost(regionsUnlocked: number): number {
  return Math.round(6_500 * Math.pow(2.8, Math.max(0, regionsUnlocked - 1)));
}

export function canSignContract(
  state: GameState,
  contractId: ContractId
): { ok: boolean; reason?: string } {
  if (state.activeContracts.includes(contractId)) {
    return { ok: false, reason: 'Already active' };
  }
  const def = CONTRACT_DEFS[contractId];
  const tier = getCompanyTier(calculateValuation(state));
  if (tier.tier < def.tierRequired) {
    return { ok: false, reason: `Requires Tier ${def.tierRequired}` };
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
    return { ok: false, reason: `Needs ${def.intelCost} Intel` };
  }
  if (state.cash < def.cashCost) {
    return { ok: false, reason: `Needs $${formatMoney(def.cashCost)}` };
  }
  return { ok: true };
}

export function getManualZapDamage(state: Pick<GameState, 'staff' | 'unlockedTech' | 'wave'>): number {
  // Base 36 ensures Wave-1 DDoS (34 HP) pops in one snappy click during the opening 60s
  const base = 36 + state.staff.soc_analyst * 16 + Math.floor((state.wave - 1) * 4);
  return Math.round(base * (hasTech(state, 'zero_day_sigs') ? 1.3 : 1));
}

export function getComboMultiplier(comboCount: number): number {
  return Number((1 + Math.min(20, comboCount) * 0.1).toFixed(2));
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
