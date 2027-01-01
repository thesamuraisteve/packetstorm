import { CONTRACT_DEFS, THREAT_DEFS } from './config';
import type { BossEventKind, BossEventState, ContractId, PacketKind } from './types';

export interface WaveSpawnProfile {
  legitInterval: number; // seconds between legit packets per contract
  threatInterval: number; // seconds between threats globally
  hpMultiplier: number;
  speedMultiplier: number;
  bountyMultiplier: number;
  weights: Record<Exclude<PacketKind, 'legit' | 'boss_botnet' | 'boss_ransomware'>, number>;
}

export function getTotalThreatWeight(activeContracts: ContractId[]): number {
  if (activeContracts.length === 0) return 1;
  return activeContracts.reduce((sum, id) => sum + CONTRACT_DEFS[id].threatWeight, 0);
}

export function getWaveSpawnProfile(
  wave: number,
  activeContracts: ContractId[],
  bossEvent: BossEventState | null
): WaveSpawnProfile {
  const contractWeight = getTotalThreatWeight(activeContracts);
  const effectiveWave = Math.max(1, wave);

  // First 60s (wave 1-2) should feel crisp, lively, and winnable by manual clicking + 1st tower
  const baseLegitInterval = Math.max(0.55, 1.55 - activeContracts.length * 0.14);
  let baseThreatInterval = Math.max(
    0.38,
    2.25 / (1 + (effectiveWave - 1) * 0.11 + (contractWeight - 1) * 0.14)
  );

  if (bossEvent?.active) {
    baseThreatInterval *= bossEvent.kind === 'botnet_ddos' ? 0.42 : 0.62;
  }

  const hpMultiplier = Number(
    (1 + (effectiveWave - 1) * 0.13 + Math.max(0, contractWeight - 1) * 0.08).toFixed(3)
  );
  const speedMultiplier = Number(Math.min(1.55, 1 + (effectiveWave - 1) * 0.025).toFixed(3));
  const bountyMultiplier = Number(
    (1 + (effectiveWave - 1) * 0.12 + (activeContracts.length - 1) * 0.18).toFixed(3)
  );

  const hasFintech = activeContracts.includes('fintech_startup');
  const hasBank = activeContracts.includes('regional_bank');
  const hasCloud = activeContracts.includes('cloud_hyperscaler');

  const weights = {
    ddos: bossEvent?.active && bossEvent.kind === 'botnet_ddos' ? 75 : 52,
    sqli: effectiveWave >= 2 || hasFintech ? 28 : 8,
    ransomware:
      bossEvent?.active && bossEvent.kind === 'ransomware_campaign'
        ? 55
        : effectiveWave >= 3 || hasBank
          ? 18
          : 0,
    zeroday: effectiveWave >= 4 || hasCloud ? 16 : 0,
  };

  return {
    legitInterval: Number(baseLegitInterval.toFixed(3)),
    threatInterval: Number(baseThreatInterval.toFixed(3)),
    hpMultiplier,
    speedMultiplier,
    bountyMultiplier,
    weights,
  };
}

export function pickThreatKind(
  profile: WaveSpawnProfile,
  rng: () => number = Math.random
): Exclude<PacketKind, 'legit' | 'boss_botnet' | 'boss_ransomware'> {
  const entries = Object.entries(profile.weights) as Array<
    [Exclude<PacketKind, 'legit' | 'boss_botnet' | 'boss_ransomware'>, number]
  >;
  const total = entries.reduce((sum, [, w]) => sum + Math.max(0, w), 0);
  if (total <= 0) return 'ddos';

  let roll = rng() * total;
  for (const [kind, weight] of entries) {
    if (weight <= 0) continue;
    roll -= weight;
    if (roll <= 0) return kind;
  }
  return 'ddos';
}

export function createBossEvent(
  wave: number,
  activeContracts: ContractId[],
  kind?: BossEventKind
): BossEventState {
  const chosenKind: BossEventKind =
    kind ?? (wave % 2 === 0 ? 'ransomware_campaign' : 'botnet_ddos');
  const contractFactor = getTotalThreatWeight(activeContracts);
  const rewardCash = Math.round((450 + wave * 240) * (0.85 + contractFactor * 0.35));

  if (chosenKind === 'botnet_ddos') {
    return {
      active: true,
      kind: chosenKind,
      title: 'BOTNET DDOS STORM',
      subtitle: 'Mirai-class volumetric flood inbound! Hold SLA to claim crisis bounty.',
      timeRemaining: 22,
      duration: 22,
      rewardCash,
      threatsSpawned: 0,
      threatsDefeated: 0,
      breachesDuringEvent: 0,
    };
  }

  return {
    active: true,
    kind: chosenKind,
    title: 'RANSOMWARE CAMPAIGN',
    subtitle: 'APT syndicate deploying encrypted worms! Intercept payloads before breach.',
    timeRemaining: 24,
    duration: 24,
    rewardCash: Math.round(rewardCash * 1.15),
    threatsSpawned: 0,
    threatsDefeated: 0,
    breachesDuringEvent: 0,
  };
}

export function getScaledThreatStats(
  kind: Exclude<PacketKind, 'legit'>,
  profile: WaveSpawnProfile
): {
  hp: number;
  speed: number;
  bounty: number;
  slaDamage: number;
  repDamage: number;
} {
  const def = THREAT_DEFS[kind];
  const bossWaveScale = def.isBoss ? 1 + (profile.hpMultiplier - 1) * 1.15 : profile.hpMultiplier;
  return {
    hp: Math.round(def.hp * bossWaveScale),
    speed: Math.round(def.speed * profile.speedMultiplier),
    bounty: Math.round(def.bounty * profile.bountyMultiplier),
    slaDamage: def.slaDamage,
    repDamage: def.repDamage,
  };
}
