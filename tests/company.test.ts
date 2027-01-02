import { describe, expect, it } from 'vitest';
import {
  COMPLIANCE_CERT_ORDER,
  FUNDING_ROUND_ORDER,
  HQ_STAGE_ORDER,
  HQ_STAGES,
} from '../src/config';
import {
  getNetProfitPerSec,
  getStaffBurnPerSec,
  getTotalBurnPerSec,
  getTotalStaffCount,
} from '../src/economy';
import { GameEngine } from '../src/engine';

describe('Company Building Tycoon Systems', () => {
  it('upgrades HQ through all 5 stages, expanding staff seats, contract slots, and SLA resilience', () => {
    const engine = new GameEngine({}, () => 0.5);
    expect(HQ_STAGE_ORDER).toHaveLength(5);
    expect(engine.state.hqStage).toBe('garage_desk');

    // Fill all 6 Garage Desk staff seats -> 7th hire blocked until HQ upgrade
    engine.state.cash = 500_000;
    for (let i = 0; i < 6; i += 1) {
      expect(engine.hireStaff('soc_analyst').ok).toBe(true);
    }
    expect(getTotalStaffCount(engine.state.staff)).toBe(6);
    const blockedHire = engine.hireStaff('incident_responder');
    expect(blockedHire.ok).toBe(false);
    expect(blockedHire.reason).toContain('Upgrade HQ');

    // Upgrade Garage Desk -> Co-Working Rack -> 7th hire now succeeds
    expect(engine.upgradeHq().ok).toBe(true);
    expect(engine.state.hqStage).toBe('coworking_rack');
    expect(HQ_STAGES.coworking_rack.maxStaffTotal).toBe(12);
    expect(engine.hireStaff('incident_responder').ok).toBe(true);

    // Upgrade through remaining stages to Global 24/7 Follow-the-Sun SOC
    expect(engine.upgradeHq().ok).toBe(true);
    expect(engine.state.hqStage).toBe('dedicated_soc');
    expect(engine.upgradeHq().ok).toBe(true);
    expect(engine.state.hqStage).toBe('tier3_datacenter');
    expect(engine.upgradeHq().ok).toBe(true);
    expect(engine.state.hqStage).toBe('global_soc');
    expect(engine.upgradeHq().ok).toBe(false);
  });

  it('tracks real startup financials: payroll burn, HQ rent, and net profit/sec', () => {
    const engine = new GameEngine({}, () => 0.5);
    expect(getStaffBurnPerSec(engine.state.staff)).toBe(0);
    expect(getTotalBurnPerSec(engine.state)).toBe(0);
    expect(getNetProfitPerSec(engine.state)).toBeGreaterThan(0);

    engine.state.cash = 50_000;
    engine.hireStaff('soc_analyst');
    engine.hireStaff('ciso');
    engine.upgradeHq(); // adds Co-Working Rack rent

    expect(getStaffBurnPerSec(engine.state.staff)).toBeGreaterThan(10);
    expect(getTotalBurnPerSec(engine.state)).toBeGreaterThan(getStaffBurnPerSec(engine.state.staff));
  });

  it('supports optional VC Funding Rounds (Seed -> Series C) with cash injection and equity dilution', () => {
    const engine = new GameEngine({}, () => 0.5);
    expect(FUNDING_ROUND_ORDER).toEqual(['seed', 'series_a', 'series_b', 'series_c']);
    expect(engine.state.founderEquity).toBe(100);

    // Series A blocked before Seed
    engine.state.cash = 800_000;
    expect(engine.raiseFundingRound('series_a').ok).toBe(false);

    const cashBeforeSeed = engine.state.cash;
    expect(engine.raiseFundingRound('seed').ok).toBe(true);
    expect(engine.state.cash).toBe(cashBeforeSeed + 4_500);
    expect(engine.state.founderEquity).toBe(88);

    expect(engine.raiseFundingRound('series_a').ok).toBe(true);
    expect(engine.state.founderEquity).toBe(73);
  });

  it('unlocks Compliance Certifications (SOC 2 -> ISO 27001 -> FedRAMP) to gate enterprise clients', () => {
    const engine = new GameEngine({}, () => 0.5);
    expect(COMPLIANCE_CERT_ORDER).toEqual(['soc2_type2', 'iso_27001', 'fedramp_ready']);
    engine.state.cash = 1_500_000;
    engine.state.reputation = 90;
    // Upgrade HQ so contract slots aren't the blocker
    engine.upgradeHq();
    engine.upgradeHq();
    engine.upgradeHq();
    engine.upgradeHq();

    // Sovereign Stock Exchange blocked without FedRAMP Ready
    expect(engine.signContract('global_exchange').ok).toBe(false);

    // Earn certifications in order
    expect(engine.earnComplianceCert('iso_27001').ok).toBe(false);
    expect(engine.earnComplianceCert('soc2_type2').ok).toBe(true);
    expect(engine.earnComplianceCert('iso_27001').ok).toBe(true);
    expect(engine.earnComplianceCert('fedramp_ready').ok).toBe(true);

    // Now enterprise contracts unlock cleanly
    expect(engine.signContract('metro_hospital').ok).toBe(true);
    expect(engine.signContract('cloud_hyperscaler').ok).toBe(true);
    expect(engine.signContract('global_exchange').ok).toBe(true);
  });

  it('spawns and resolves Executive / Board Decisions with real financial and SLA effects', () => {
    const engine = new GameEngine({}, () => 0.5);
    engine.state.cash = 5_000;
    engine.state.reputation = 70;
    engine.state.slaUptime = 85;

    // Spawn "Emergency IR Retainer" (index 0)
    engine.spawnBoardDecision(0);
    expect(engine.state.pendingDecision?.id).toBe('emergency_ir_retainer');

    const cashBefore = engine.state.cash;
    const res = engine.resolveBoardDecision('a');
    expect(res.ok).toBe(true);
    expect(engine.state.pendingDecision).toBeNull();
    expect(engine.state.cash).toBe(cashBefore + 1_600);
    expect(engine.state.intelPoints).toBeGreaterThanOrEqual(18);
    expect(engine.state.slaUptime).toBeCloseTo(81, 1);

    // Spawn "Redundant Dark-Fiber Lease" (index 2) and test full shield heal
    const server = engine.state.nodes.find((n) => n.id === 'srv-local_cafe')!;
    server.shield = 10;
    engine.spawnBoardDecision(2);
    expect(engine.resolveBoardDecision('a').ok).toBe(true);
    expect(server.shield).toBe(server.maxShield);
  });
});
