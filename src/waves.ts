import { CONTRACT_DEFS, THREAT_DEFS } from './config';
import type {
  BossEventKind,
  BossEventState,
  ContractId,
  CyberIncidentKind,
  CyberIncidentState,
  PacketKind,
} from './types';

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
  bossEvent: BossEventState | null,
  cyberIncident: CyberIncidentState | null = null
): WaveSpawnProfile {
  const contractWeight = getTotalThreatWeight(activeContracts);
  const effectiveWave = Math.max(1, wave);

  // Slower, steadier wave escalation (~40% more deliberate pacing)
  let baseLegitInterval = Math.max(0.65, 1.75 - activeContracts.length * 0.11);
  let baseThreatInterval = Math.max(
    0.4,
    2.4 / (1 + (effectiveWave - 1) * 0.095 + (contractWeight - 1) * 0.11)
  );

  if (bossEvent?.active) {
    baseThreatInterval *= bossEvent.kind === 'botnet_ddos' ? 0.44 : 0.64;
  }

  if (cyberIncident?.active) {
    if (cyberIncident.kind === 'botnet_wave') {
      baseThreatInterval *= 0.72;
    } else if (cyberIncident.kind === 'carrier_fiber_reroute') {
      baseLegitInterval *= 0.78;
    }
  }

  const hpMultiplier = Number(
    (1 + (effectiveWave - 1) * 0.12 + Math.max(0, contractWeight - 1) * 0.075).toFixed(3)
  );
  const speedMultiplier = Number(Math.min(1.52, 1 + (effectiveWave - 1) * 0.022).toFixed(3));
  const bountyMultiplier = Number(
    (1 + (effectiveWave - 1) * 0.09 + (activeContracts.length - 1) * 0.13).toFixed(3)
  );

  const hasFintech = activeContracts.includes('fintech_startup');
  const hasBankOrHospital =
    activeContracts.includes('regional_bank') || activeContracts.includes('metro_hospital');
  const hasCloudOrHigher =
    activeContracts.includes('cloud_saas') ||
    activeContracts.includes('cloud_hyperscaler') ||
    activeContracts.includes('telecom_ixp') ||
    activeContracts.includes('global_exchange');

  let ddosWeight = bossEvent?.active && bossEvent.kind === 'botnet_ddos' ? 76 : 50;
  const sqliWeight = effectiveWave >= 2 || hasFintech ? 28 : 8;
  const ransomwareWeight =
    bossEvent?.active && bossEvent.kind === 'ransomware_campaign'
      ? 56
      : effectiveWave >= 3 || hasBankOrHospital
        ? 18
        : 0;
  let zerodayWeight = effectiveWave >= 4 || hasCloudOrHigher ? 16 : 0;

  if (cyberIncident?.active) {
    if (cyberIncident.kind === 'zero_day_cve_surge') {
      zerodayWeight = Math.max(36, zerodayWeight + 26);
    } else if (cyberIncident.kind === 'botnet_wave') {
      ddosWeight += 35;
    }
  }

  return {
    legitInterval: Number(baseLegitInterval.toFixed(3)),
    threatInterval: Number(baseThreatInterval.toFixed(3)),
    hpMultiplier,
    speedMultiplier,
    bountyMultiplier,
    weights: {
      ddos: ddosWeight,
      sqli: sqliWeight,
      ransomware: ransomwareWeight,
      zeroday: zerodayWeight,
    },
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
  const rewardCash = Math.round((380 + wave * 185) * (0.85 + contractFactor * 0.28));

  if (chosenKind === 'botnet_ddos') {
    return {
      active: true,
      kind: chosenKind,
      title: 'BOTNET DDOS STORM',
      subtitle: 'Mirai-class volumetric flood inbound! Hold SLA to claim crisis bounty.',
      timeRemaining: 24,
      duration: 24,
      rewardCash,
      threatsSpawned: 0,
      threatsDefeated: 0,
      breachesDuringEvent: 0,
    };
  }

  return {
    active: true,
    kind: chosenKind,
    title: 'APT RANSOMWARE CAMPAIGN',
    subtitle: 'Nation-state syndicate deploying encrypted C2 carriers! Intercept before breach.',
    timeRemaining: 26,
    duration: 26,
    rewardCash: Math.round(rewardCash * 1.15),
    threatsSpawned: 0,
    threatsDefeated: 0,
    breachesDuringEvent: 0,
  };
}

export function createCyberIncident(
  wave: number,
  kind?: CyberIncidentKind,
  rng: () => number = Math.random
): CyberIncidentState {
  const pool: CyberIncidentKind[] =
    wave >= 3
      ? ['zero_day_cve_surge', 'soc2_audit_bonus', 'carrier_fiber_reroute', 'botnet_wave']
      : ['soc2_audit_bonus', 'carrier_fiber_reroute', 'botnet_wave'];
  const chosen = kind ?? pool[Math.floor(rng() * pool.length)] ?? 'soc2_audit_bonus';

  switch (chosen) {
    case 'zero_day_cve_surge':
      return {
        active: true,
        kind: chosen,
        title: 'ZERO-DAY CVE SURGE',
        subtitle: 'Stealth exploits spiking across IXP links · +60% IOC Intel on every neutralization',
        badge: 'CVE-2026',
        timeRemaining: 20,
        duration: 20,
        accentColor: '#e879f9',
        breachesDuringIncident: 0,
      };
    case 'soc2_audit_bonus':
      return {
        active: true,
        kind: chosen,
        title: 'SOC 2 AUDIT WINDOW',
        subtitle: 'Keep SLA ≥ 90% for +35% revenue and an audited compliance payout',
        badge: 'AUDIT',
        timeRemaining: 22,
        duration: 22,
        accentColor: '#34d399',
        breachesDuringIncident: 0,
      };
    case 'carrier_fiber_reroute':
      return {
        active: true,
        kind: chosen,
        title: 'CARRIER FIBER REROUTE',
        subtitle: 'Peering shift accelerates TLS traffic (+20% rev) while BGP converges',
        badge: 'BGP-OPT',
        timeRemaining: 20,
        duration: 20,
        accentColor: '#38bdf8',
        breachesDuringIncident: 0,
      };
    case 'botnet_wave':
      return {
        active: true,
        kind: chosen,
        title: 'BOTNET RECON WAVE',
        subtitle: 'Elevated SYN-flood probes inbound · +40% threat kill bounties',
        badge: 'SYN-WAVE',
        timeRemaining: 18,
        duration: 18,
        accentColor: '#fb7185',
        breachesDuringIncident: 0,
      };
  }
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
