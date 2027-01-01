import { describe, expect, it } from 'vitest';
import { CONTRACT_DEFS, STARTING_CASH, TOWER_DEFS } from '../src/config';
import {
  calculateValuation,
  canSignContract,
  canUnlockTech,
  formatMoney,
  getComboMultiplier,
  getCompanyTier,
  getEffectiveTowerStats,
  getIpoThreshold,
  getManualZapDamage,
  getNextPrestigeMultiplier,
  getRevenueMultiplier,
  getStaffCost,
  getTowerCost,
  getTowerSellValue,
  getTowerUpgradeCost,
} from '../src/economy';
import { createInitialState } from '../src/engine';

describe('Economy & Progression Math', () => {
  it('scales tower placement, upgrade, and sell refund consistently', () => {
    const firstCost = getTowerCost('firewall', 0);
    const secondCost = getTowerCost('firewall', 1);
    expect(firstCost).toBe(TOWER_DEFS.firewall.cost);
    expect(secondCost).toBeGreaterThan(firstCost);

    const tower = {
      id: 1,
      type: 'firewall' as const,
      pos: { x: 300, y: 300 },
      level: 1,
      cooldown: 0,
      totalDamage: 0,
      kills: 0,
      cashGenerated: 0,
      angle: 0,
      pulsePhase: 0,
    };
    const upg1 = getTowerUpgradeCost(tower);
    expect(upg1).toBeGreaterThan(0);
    expect(getTowerSellValue(tower)).toBe(Math.round(TOWER_DEFS.firewall.cost * 0.7));

    tower.level = 3;
    expect(getTowerUpgradeCost(tower)).toBeGreaterThan(upg1);
    expect(getTowerSellValue(tower)).toBeGreaterThan(TOWER_DEFS.firewall.cost);
  });

  it('scales staff hiring costs exponentially with headcount', () => {
    const c0 = getStaffCost('soc_analyst', 0);
    const c1 = getStaffCost('soc_analyst', 1);
    const c2 = getStaffCost('soc_analyst', 2);
    expect(c1).toBeGreaterThan(c0);
    expect(c2).toBeGreaterThan(c1);
  });

  it('calculates revenue multiplier from sales staff, tech, regions, SLA, and prestige', () => {
    const state = createInitialState(1, 1.75);
    const baseMult = getRevenueMultiplier(state, 0);
    state.staff.sales_engineer = 3;
    state.unlockedTech.push('multi_region_failover');
    state.regionsUnlocked = 2;
    const boosted = getRevenueMultiplier(state, 0.15);
    expect(boosted).toBeGreaterThan(baseMult * 2.2);

    // Lower SLA reduces revenue multiplier
    state.slaUptime = 40;
    const degraded = getRevenueMultiplier(state, 0.15);
    expect(degraded).toBeLessThan(boosted);
  });

  it('enforces contract tier, reputation, and cash requirements', () => {
    const state = createInitialState();
    expect(canSignContract(state, 'local_cafe').ok).toBe(false);

    // NovaPay requires $650 cash and 45% rep (Tier 1)
    state.cash = 400;
    expect(canSignContract(state, 'fintech_startup').ok).toBe(false);

    state.cash = CONTRACT_DEFS.fintech_startup.signCost;
    state.reputation = 30;
    expect(canSignContract(state, 'fintech_startup').ok).toBe(false);

    state.reputation = 60;
    expect(canSignContract(state, 'fintech_startup').ok).toBe(true);

    // Regional Bank requires Tier 2 valuation
    state.cash = 5000;
    state.reputation = 80;
    const bankCheck = canSignContract(state, 'regional_bank');
    expect(bankCheck.ok).toBe(true);
  });

  it('validates R&D tech tree prerequisites, cash, and IOC intel costs', () => {
    const state = createInitialState();
    state.cash = 10_000;
    state.intelPoints = 100;

    // Cannot unlock threat_intel_share before zero_day_sigs
    expect(canUnlockTech(state, 'threat_intel_share').ok).toBe(false);
    expect(canUnlockTech(state, 'zero_day_sigs').ok).toBe(true);

    state.unlockedTech.push('zero_day_sigs');
    expect(canUnlockTech(state, 'threat_intel_share').ok).toBe(true);

    // Insufficient intel blocks unlock
    state.intelPoints = 5;
    expect(canUnlockTech(state, 'threat_intel_share').ok).toBe(false);
  });

  it('applies tech and researcher multipliers to tower stats and manual zap damage', () => {
    const state = createInitialState();
    const wafTower = {
      id: 2,
      type: 'waf' as const,
      pos: { x: 400, y: 300 },
      level: 2,
      cooldown: 0,
      totalDamage: 0,
      kills: 0,
      cashGenerated: 0,
      angle: 0,
      pulsePhase: 0,
    };
    const baseStats = getEffectiveTowerStats(wafTower, state);
    const baseZap = getManualZapDamage(state);

    state.staff.threat_researcher = 2;
    state.unlockedTech.push('zero_day_sigs', 'bgp_anycast', 'ai_auto_triage');

    const upgradedStats = getEffectiveTowerStats(wafTower, state);
    expect(upgradedStats.damage).toBeGreaterThan(baseStats.damage);
    expect(upgradedStats.aoeRadius).toBeGreaterThan(baseStats.aoeRadius);
    expect(upgradedStats.fireRate).toBeGreaterThan(baseStats.fireRate);
    expect(getManualZapDamage(state)).toBeGreaterThan(baseZap);
  });

  it('computes company valuation tiers, IPO prestige scaling, and formatting', () => {
    const state = createInitialState();
    expect(state.cash).toBe(STARTING_CASH);
    const v0 = calculateValuation(state);
    expect(getCompanyTier(v0).tier).toBe(1);

    const ipoTarget = getIpoThreshold(0);
    expect(getIpoThreshold(1)).toBeGreaterThan(ipoTarget);
    const nextMult = getNextPrestigeMultiplier(1, ipoTarget * 2, 0);
    expect(nextMult).toBeGreaterThan(2.0);

    expect(getComboMultiplier(0)).toBe(1);
    expect(getComboMultiplier(10)).toBe(2);
    expect(formatMoney(1_550_000)).toBe('1.55M');
    expect(formatMoney(25_400)).toBe('25.4K');
  });
});
