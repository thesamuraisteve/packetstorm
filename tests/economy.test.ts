import { describe, expect, it } from 'vitest';
import {
  COMPANY_TIERS,
  CONTRACT_DEFS,
  CONTRACT_ORDER,
  IPO_VALUATION_BASE,
  MAX_TOWER_LEVEL,
  STAFF_ORDER,
  STARTING_CASH,
  TECH_ORDER,
  TOWER_DEFS,
  TOWER_ORDER,
} from '../src/config';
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
  it('defines all 7 defense appliances, 6 company tiers, 8 clients, 6 staff roles, and 10 R&D techs', () => {
    expect(TOWER_ORDER).toHaveLength(7);
    expect(TOWER_ORDER).toContain('bgp_scrubber');
    expect(TOWER_ORDER).toContain('siem_soar');
    expect(COMPANY_TIERS).toHaveLength(6);
    expect(CONTRACT_ORDER).toHaveLength(8);
    expect(STAFF_ORDER).toHaveLength(6);
    expect(TECH_ORDER).toHaveLength(10);
    expect(MAX_TOWER_LEVEL).toBe(5);
    expect(IPO_VALUATION_BASE).toBeGreaterThanOrEqual(750_000);
  });

  it('scales tower placement, Lv.1->Lv.5 upgrade costs, and sell refund consistently', () => {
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

    tower.level = 4;
    expect(getTowerUpgradeCost(tower)).toBeGreaterThan(upg1 * 4);
    expect(getTowerSellValue(tower)).toBeGreaterThan(TOWER_DEFS.firewall.cost);
  });

  it('scales staff hiring costs exponentially with headcount', () => {
    const c0 = getStaffCost('soc_analyst', 0);
    const c1 = getStaffCost('soc_analyst', 1);
    const c2 = getStaffCost('soc_analyst', 2);
    expect(c1).toBeGreaterThan(c0);
    expect(c2).toBeGreaterThan(c1);
  });

  it('calculates revenue multiplier from CISO, compliance certs, tech, regions, SLA, and prestige', () => {
    const state = createInitialState(1, 1.75);
    const baseMult = getRevenueMultiplier(state, 0);
    state.staff.ciso = 3;
    state.unlockedTech.push('soc2_compliance', 'hardware_hsm');
    state.complianceCerts.push('soc2_type2');
    state.regionsUnlocked = 2;
    const boosted = getRevenueMultiplier(state, 0.12);
    expect(boosted).toBeGreaterThan(baseMult * 2.4);

    // Lower SLA reduces revenue multiplier
    state.slaUptime = 40;
    const degraded = getRevenueMultiplier(state, 0.12);
    expect(degraded).toBeLessThan(boosted);
  });

  it('enforces contract HQ capacity, tier, compliance cert, reputation, and cash requirements', () => {
    const state = createInitialState();
    expect(canSignContract(state, 'local_cafe').ok).toBe(false);

    // FinTech Payments requires $1,100 cash and 45% rep (Tier 1, fits in Garage Desk 2-contract limit)
    state.cash = 400;
    expect(canSignContract(state, 'fintech_startup').ok).toBe(false);

    state.cash = CONTRACT_DEFS.fintech_startup.signCost;
    state.reputation = 30;
    expect(canSignContract(state, 'fintech_startup').ok).toBe(false);

    state.reputation = 60;
    expect(canSignContract(state, 'fintech_startup').ok).toBe(true);

    // Regional Bank requires Tier 2 valuation & cash
    state.cash = 25_000;
    state.reputation = 80;
    const bankCheck = canSignContract(state, 'regional_bank');
    expect(bankCheck.ok).toBe(true);

    // Metro Hospital EMR requires SOC 2 Type II Compliance Certification
    expect(canSignContract(state, 'metro_hospital').ok).toBe(false);
    expect(canSignContract(state, 'metro_hospital').reason).toContain('SOC 2 Type II');
    state.complianceCerts.push('soc2_type2');
    expect(canSignContract(state, 'metro_hospital').ok).toBe(true);
  });

  it('validates 10-node R&D tech tree prerequisites, cash, and IOC intel costs', () => {
    const state = createInitialState();
    state.cash = 50_000;
    state.intelPoints = 300;

    // Cannot unlock bgp_flowspec before ebpf_xdp
    expect(canUnlockTech(state, 'bgp_flowspec').ok).toBe(false);
    expect(canUnlockTech(state, 'ebpf_xdp').ok).toBe(true);

    state.unlockedTech.push('ebpf_xdp');
    expect(canUnlockTech(state, 'bgp_flowspec').ok).toBe(true);
    expect(canUnlockTech(state, 'tls_dpi').ok).toBe(true);

    // Insufficient intel blocks unlock
    state.intelPoints = 5;
    expect(canUnlockTech(state, 'bgp_flowspec').ok).toBe(false);
  });

  it('applies tech, staff, and SIEM/SOAR +22% aura to appliance stats and manual zap damage', () => {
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

    state.staff.threat_hunter = 2;
    state.staff.network_architect = 1;
    state.unlockedTech.push('ebpf_xdp', 'bgp_flowspec', 'soar_playbooks');

    const upgradedStats = getEffectiveTowerStats(wafTower, state);
    expect(upgradedStats.damage).toBeGreaterThan(baseStats.damage);
    expect(upgradedStats.aoeRadius).toBeGreaterThan(baseStats.aoeRadius);
    expect(upgradedStats.fireRate).toBeGreaterThan(baseStats.fireRate);
    expect(upgradedStats.siemBuffed).toBe(false);
    expect(getManualZapDamage(state)).toBeGreaterThan(baseZap);

    // Placing a SIEM/SOAR Orchestrator within radius buffs fire rate by +22%
    const siemTower = {
      id: 3,
      type: 'siem_soar' as const,
      pos: { x: 450, y: 300 },
      level: 1,
      cooldown: 0,
      totalDamage: 0,
      kills: 0,
      cashGenerated: 0,
      angle: 0,
      pulsePhase: 0,
    };
    state.towers.push(wafTower, siemTower);
    const buffedStats = getEffectiveTowerStats(wafTower, state);
    expect(buffedStats.siemBuffed).toBe(true);
    expect(buffedStats.fireRate).toBeCloseTo(upgradedStats.fireRate * 1.22, 1);
  });

  it('enforces deliberate slower startup progression across all 6 company tiers and IPO milestones', () => {
    const state = createInitialState();
    expect(state.cash).toBe(STARTING_CASH);
    const v0 = calculateValuation(state);
    expect(getCompanyTier(v0).tier).toBe(1);
    expect(getCompanyTier(v0).name).toContain('Garage MSP');

    // Verify all 6 tier thresholds map cleanly
    expect(getCompanyTier(10_000).tier).toBe(2);
    expect(getCompanyTier(45_000).tier).toBe(3);
    expect(getCompanyTier(150_000).tier).toBe(4);
    expect(getCompanyTier(400_000).tier).toBe(5);
    expect(getCompanyTier(800_000).tier).toBe(6);
    expect(getCompanyTier(800_000).name).toContain('Sovereign Cyber-Defense IPO');

    const ipoTarget = getIpoThreshold(0);
    expect(ipoTarget).toBe(IPO_VALUATION_BASE);
    expect(getIpoThreshold(1)).toBeGreaterThan(ipoTarget * 2);

    // Bootstrapped (100% equity) yields higher IPO multiplier than VC-diluted (60% equity)
    const bootstrappedMult = getNextPrestigeMultiplier(1, ipoTarget * 1.5, 0, 100);
    const dilutedMult = getNextPrestigeMultiplier(1, ipoTarget * 1.5, 0, 60);
    expect(bootstrappedMult).toBeGreaterThan(dilutedMult);

    expect(getComboMultiplier(0)).toBe(1);
    expect(getComboMultiplier(10)).toBe(1.8);
    expect(formatMoney(1_550_000)).toBe('1.55M');
    expect(formatMoney(25_400)).toBe('25.4K');
  });
});
