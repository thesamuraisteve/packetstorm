import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/engine';
import {
  clearStorage,
  LEGACY_SAVE_KEY,
  loadFromStorage,
  migrateAndValidateSave,
  SAVE_STORAGE_KEY,
  saveToStorage,
  type StorageLike,
} from '../src/storage';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('Storage & Save Migration', () => {
  it('round-trips full GameEngine state including HQ, funding, compliance, and new appliances', () => {
    const storage = createMemoryStorage();
    const engine = new GameEngine({}, () => 0.5);
    engine.state.cash = 25_000;
    engine.state.intelPoints = 60;
    engine.state.reputation = 75;
    engine.state.wave = 5;
    engine.state.staff.soc_analyst = 2;
    engine.state.staff.ciso = 1;
    engine.placeTower('bgp_scrubber', { x: 300, y: 260 });
    engine.placeTower('siem_soar', { x: 360, y: 260 });
    engine.upgradeHq();
    engine.earnComplianceCert('soc2_type2');
    engine.raiseFundingRound('seed');
    engine.signContract('fintech_startup');
    engine.unlockTech('ebpf_xdp');

    expect(saveToStorage(storage, engine.state, true)).toBe(true);
    const loaded = loadFromStorage(storage);
    expect(loaded).not.toBeNull();
    expect(loaded!.version).toBe(2);
    expect(loaded!.cash).toBeCloseTo(engine.state.cash, 1);
    expect(loaded!.muted).toBe(true);
    expect(loaded!.towers).toHaveLength(2);
    expect(loaded!.hqStage).toBe('coworking_rack');
    expect(loaded!.founderEquity).toBe(88);
    expect(loaded!.fundingRoundsRaised).toContain('seed');
    expect(loaded!.complianceCerts).toContain('soc2_type2');
    expect(loaded!.activeContracts).toContain('fintech_startup');
    expect(loaded!.unlockedTech).toContain('ebpf_xdp');

    const restored = new GameEngine({}, () => 0.5);
    restored.loadSave(loaded!);
    expect(restored.state.wave).toBe(5);
    expect(restored.state.hqStage).toBe('coworking_rack');
    expect(restored.state.founderEquity).toBe(88);
    expect(restored.state.complianceCerts).toContain('soc2_type2');
    expect(restored.state.towers).toHaveLength(2);
  });

  it('migrates legacy v1 saves to v2 and maps legacy staff/tech IDs cleanly', () => {
    const storage = createMemoryStorage();
    const legacyV1 = {
      version: 1,
      cash: 1800,
      reputation: 74,
      slaUptime: 92,
      wave: 4,
      activeContracts: ['local_cafe', 'invalid_contract_xyz'],
      towers: [{ id: 3, type: 'ids', pos: { x: 400, y: 250 }, level: 2 }],
      staff: { soc_analyst: 1, sales_engineer: 2, threat_researcher: 1 },
      unlockedTech: ['zero_day_sigs', 'nonexistent_tech'],
      stats: { threatsBlocked: 50, totalCashEarned: 5200 },
    };

    storage.setItem(LEGACY_SAVE_KEY, JSON.stringify(legacyV1));
    const migrated = loadFromStorage(storage);
    expect(migrated).not.toBeNull();
    expect(migrated!.version).toBe(2);
    expect(migrated!.intelPoints).toBe(10); // 50 * 0.2 backfill
    expect(migrated!.regionsUnlocked).toBe(1);
    expect(migrated!.hqStage).toBe('garage_desk');
    expect(migrated!.founderEquity).toBe(100);
    expect(migrated!.staff.ciso).toBe(2);
    expect(migrated!.staff.threat_hunter).toBe(1);
    expect(migrated!.activeContracts).toEqual(['local_cafe']);
    expect(migrated!.unlockedTech).toEqual(['ebpf_xdp']);
    expect(storage.getItem(SAVE_STORAGE_KEY)).not.toBeNull();
  });

  it('rejects malformed or unsupported save payloads safely and clears storage', () => {
    expect(migrateAndValidateSave(null)).toBeNull();
    expect(migrateAndValidateSave({ version: 99 })).toBeNull();

    const storage = createMemoryStorage();
    storage.setItem(SAVE_STORAGE_KEY, '{not-valid-json');
    expect(loadFromStorage(storage)).toBeNull();

    clearStorage(storage);
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();
  });
});
