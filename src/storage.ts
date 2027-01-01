import { CONTRACT_DEFS, STARTING_CASH, TECH_DEFS, TOWER_DEFS } from './config';
import type {
  ContractId,
  GameState,
  SavePayloadV2,
  StaffRole,
  TechId,
  TowerType,
} from './types';

export const SAVE_STORAGE_KEY = 'packetstorm_save_v2';
export const LEGACY_SAVE_KEY = 'packetstorm_save_v1';
export const CURRENT_SAVE_VERSION = 2;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const VALID_CONTRACTS = new Set<string>(Object.keys(CONTRACT_DEFS));
const VALID_TOWERS = new Set<string>(Object.keys(TOWER_DEFS));
const VALID_TECHS = new Set<string>(Object.keys(TECH_DEFS));

function clampNumber(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

export function serializeGameState(state: GameState, muted: boolean): SavePayloadV2 {
  return {
    version: 2,
    savedAt: Date.now(),
    cash: Math.round(state.cash * 100) / 100,
    intelPoints: Math.round(state.intelPoints * 100) / 100,
    reputation: Math.round(state.reputation * 100) / 100,
    slaUptime: Math.round(state.slaUptime * 100) / 100,
    wave: state.wave,
    waveTimer: Math.round(state.waveTimer * 100) / 100,
    bossCooldown: Math.round(state.bossCooldown * 100) / 100,
    prestigeCount: state.prestigeCount,
    prestigeMultiplier: state.prestigeMultiplier,
    regionsUnlocked: state.regionsUnlocked,
    activeContracts: [...state.activeContracts],
    towers: state.towers.map((t) => ({
      id: t.id,
      type: t.type,
      pos: { x: Math.round(t.pos.x), y: Math.round(t.pos.y) },
      level: t.level,
      totalDamage: Math.round(t.totalDamage),
      kills: t.kills,
      cashGenerated: Math.round(t.cashGenerated),
    })),
    staff: { ...state.staff },
    unlockedTech: [...state.unlockedTech],
    stats: { ...state.stats },
    muted,
  };
}

export function migrateAndValidateSave(raw: unknown): SavePayloadV2 | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const version = typeof obj.version === 'number' ? obj.version : 1;
  if (version !== 1 && version !== 2) return null;

  const rawContracts = Array.isArray(obj.activeContracts) ? obj.activeContracts : ['local_cafe'];
  const activeContracts = rawContracts.filter(
    (c): c is ContractId => typeof c === 'string' && VALID_CONTRACTS.has(c)
  );
  if (!activeContracts.includes('local_cafe')) {
    activeContracts.unshift('local_cafe');
  }

  const rawTech = Array.isArray(obj.unlockedTech) ? obj.unlockedTech : [];
  const unlockedTech = Array.from(
    new Set(rawTech.filter((t): t is TechId => typeof t === 'string' && VALID_TECHS.has(t)))
  );

  const rawStaff = (obj.staff && typeof obj.staff === 'object' ? obj.staff : {}) as Record<
    string,
    unknown
  >;
  const staff: Record<StaffRole, number> = {
    soc_analyst: Math.floor(clampNumber(rawStaff.soc_analyst, 0, 0, 12)),
    incident_responder: Math.floor(clampNumber(rawStaff.incident_responder, 0, 0, 10)),
    sales_engineer: Math.floor(clampNumber(rawStaff.sales_engineer, 0, 0, 12)),
    threat_researcher: Math.floor(clampNumber(rawStaff.threat_researcher, 0, 0, 10)),
  };

  const rawTowers = Array.isArray(obj.towers) ? obj.towers : [];
  const towers: SavePayloadV2['towers'] = [];
  let fallbackId = 1;
  for (const item of rawTowers) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    if (typeof t.type !== 'string' || !VALID_TOWERS.has(t.type)) continue;
    const pos = t.pos as Record<string, unknown> | undefined;
    const x = clampNumber(pos?.x, 300, 80, 900);
    const y = clampNumber(pos?.y, 300, 40, 560);
    towers.push({
      id: Math.floor(clampNumber(t.id, fallbackId++, 1, 1_000_000)),
      type: t.type as TowerType,
      pos: { x, y },
      level: Math.floor(clampNumber(t.level, 1, 1, 10)),
      totalDamage: clampNumber(t.totalDamage, 0, 0, 1e12),
      kills: Math.floor(clampNumber(t.kills, 0, 0, 1e9)),
      cashGenerated: clampNumber(t.cashGenerated, 0, 0, 1e12),
    });
  }

  const rawStats = (obj.stats && typeof obj.stats === 'object' ? obj.stats : {}) as Record<
    string,
    unknown
  >;

  // Version 1 -> Version 2 migration: add intelPoints, regionsUnlocked, prestige defaults
  const intelPoints =
    version === 1
      ? Math.max(0, Math.round(clampNumber(rawStats.threatsBlocked, 0, 0, 1e9) * 0.2))
      : clampNumber(obj.intelPoints, 0, 0, 1e9);

  return {
    version: 2,
    savedAt: clampNumber(obj.savedAt, Date.now(), 0, Date.now() + 86_400_000),
    cash: clampNumber(obj.cash, STARTING_CASH, 0, 1e14),
    intelPoints,
    reputation: clampNumber(obj.reputation, 65, 0, 100),
    slaUptime: clampNumber(obj.slaUptime, 100, 5, 100),
    wave: Math.floor(clampNumber(obj.wave, 1, 1, 9999)),
    waveTimer: clampNumber(obj.waveTimer, 0, 0, 120),
    bossCooldown: clampNumber(obj.bossCooldown, 55, 5, 300),
    prestigeCount: Math.floor(clampNumber(obj.prestigeCount, 0, 0, 999)),
    prestigeMultiplier: clampNumber(obj.prestigeMultiplier, 1, 1, 1000),
    regionsUnlocked: Math.floor(clampNumber(obj.regionsUnlocked, 1, 1, 10)),
    activeContracts,
    towers,
    staff,
    unlockedTech,
    stats: {
      totalCashEarned: clampNumber(rawStats.totalCashEarned, 0, 0, 1e15),
      threatsBlocked: Math.floor(clampNumber(rawStats.threatsBlocked, 0, 0, 1e9)),
      manualZaps: Math.floor(clampNumber(rawStats.manualZaps, 0, 0, 1e9)),
      packetsDelivered: Math.floor(clampNumber(rawStats.packetsDelivered, 0, 0, 1e9)),
      breaches: Math.floor(clampNumber(rawStats.breaches, 0, 0, 1e9)),
      bossesSurvived: Math.floor(clampNumber(rawStats.bossesSurvived, 0, 0, 1e9)),
      peakIncomePerSec: clampNumber(rawStats.peakIncomePerSec, 0, 0, 1e12),
      elapsedSeconds: clampNumber(rawStats.elapsedSeconds, 0, 0, 1e12),
    },
    muted: Boolean(obj.muted),
  };
}

export function saveToStorage(
  storage: StorageLike | null,
  state: GameState,
  muted: boolean
): boolean {
  if (!storage) return false;
  try {
    const payload = serializeGameState(state, muted);
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadFromStorage(storage: StorageLike | null): SavePayloadV2 | null {
  if (!storage) return null;
  try {
    const rawStr = storage.getItem(SAVE_STORAGE_KEY) ?? storage.getItem(LEGACY_SAVE_KEY);
    if (!rawStr) return null;
    const parsed: unknown = JSON.parse(rawStr);
    const migrated = migrateAndValidateSave(parsed);
    if (migrated && !storage.getItem(SAVE_STORAGE_KEY)) {
      storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(migrated));
    }
    return migrated;
  } catch {
    return null;
  }
}

export function clearStorage(storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.removeItem(SAVE_STORAGE_KEY);
    storage.removeItem(LEGACY_SAVE_KEY);
  } catch {
    // ignore storage failures
  }
}
