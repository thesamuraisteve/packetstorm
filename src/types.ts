export type TowerType = 'firewall' | 'ids' | 'honeypot' | 'waf' | 'quantum';

export type ContractId =
  | 'local_cafe'
  | 'fintech_startup'
  | 'regional_bank'
  | 'cloud_hyperscaler'
  | 'global_exchange';

export type StaffRole =
  | 'soc_analyst'
  | 'incident_responder'
  | 'sales_engineer'
  | 'threat_researcher';

export type TechId =
  | 'zero_day_sigs'
  | 'threat_intel_share'
  | 'bgp_anycast'
  | 'ai_auto_triage'
  | 'multi_region_failover'
  | 'quantum_encryption';

export type PacketKind =
  | 'legit'
  | 'ddos'
  | 'sqli'
  | 'ransomware'
  | 'zeroday'
  | 'boss_botnet'
  | 'boss_ransomware';

export type BossEventKind = 'botnet_ddos' | 'ransomware_campaign';

export interface Vec2 {
  x: number;
  y: number;
}

export interface TowerDefinition {
  type: TowerType;
  name: string;
  shortName: string;
  hotkey: string;
  cost: number;
  range: number;
  fireRate: number; // shots per second
  damage: number;
  aoeRadius: number;
  slowFactor: number; // 0..1 (e.g. 0.45 = 45% slow)
  slowDuration: number;
  revealsStealth: boolean;
  intelBonus: number; // cash harvested when diverting/hitting
  shieldRegen: number; // shield per second to servers in range
  color: string;
  accent: string;
  description: string;
  roleTag: string;
}

export interface SecondaryLaneDefinition {
  ingressId: string;
  hubPos: Vec2;
  hubLabel: string;
  serverPos: Vec2;
  serverLabel: string;
}

export interface ContractDefinition {
  id: ContractId;
  name: string;
  sector: string;
  tierRequired: number;
  signCost: number;
  minReputation: number;
  packetPayout: number;
  retainerPerSec: number;
  threatWeight: number;
  maxShield: number;
  nodePos: Vec2;
  ingressIds: string[];
  hubPos: Vec2;
  secondaryLane?: SecondaryLaneDefinition;
  color: string;
  description: string;
}

export interface StaffDefinition {
  role: StaffRole;
  name: string;
  baseCost: number;
  costGrowth: number;
  maxLevel: number;
  color: string;
  summary: string;
  effectPerLevel: string;
}

export interface TechDefinition {
  id: TechId;
  name: string;
  cashCost: number;
  intelCost: number;
  requires: TechId[];
  description: string;
  effectBadge: string;
}

export interface CompanyTierDefinition {
  tier: number;
  name: string;
  minValuation: number;
  incomeBonus: number; // multiplier bonus e.g. 0.15 = +15%
  badgeColor: string;
}

export interface ThreatDefinition {
  kind: Exclude<PacketKind, 'legit'>;
  name: string;
  hp: number;
  speed: number; // world units per second
  bounty: number;
  slaDamage: number;
  repDamage: number;
  stealth: boolean;
  radius: number;
  color: string;
  isBoss: boolean;
}

export interface NetworkNode {
  id: string;
  kind: 'ingress' | 'hub' | 'server';
  label: string;
  pos: Vec2;
  contractId?: ContractId;
  shield: number;
  maxShield: number;
  hitFlash: number;
  active: boolean;
  color: string;
}

export interface NetworkLink {
  id: string;
  fromId: string;
  toId: string;
  contractId: ContractId;
  active: boolean;
  pulseOffset: number;
}

export interface Packet {
  id: number;
  kind: PacketKind;
  isThreat: boolean;
  path: Vec2[];
  segmentIndex: number;
  segmentProgress: number; // 0..1
  pos: Vec2;
  hp: number;
  maxHp: number;
  speed: number;
  bounty: number;
  slaDamage: number;
  repDamage: number;
  radius: number;
  color: string;
  stealth: boolean;
  revealed: boolean;
  slowTimer: number;
  slowFactor: number;
  divertedByTowerId: number | null;
  divertTimer: number;
  isBoss: boolean;
  hitFlash: number;
  trail: Vec2[];
}

export interface Tower {
  id: number;
  type: TowerType;
  pos: Vec2;
  level: number;
  cooldown: number;
  totalDamage: number;
  kills: number;
  cashGenerated: number;
  angle: number;
  pulsePhase: number;
}

export interface BeamEffect {
  from: Vec2;
  to: Vec2;
  color: string;
  width: number;
  ttl: number;
  maxTtl: number;
  kind: 'laser' | 'aoe' | 'shield' | 'zap' | 'honeypot';
  radius?: number;
  seed?: number;
}

export interface Particle {
  pos: Vec2;
  vel: Vec2;
  color: string;
  size: number;
  ttl: number;
  maxTtl: number;
}

export interface FloatingText {
  pos: Vec2;
  velY: number;
  text: string;
  color: string;
  ttl: number;
  maxTtl: number;
  scale: number;
}

export interface BossEventState {
  active: boolean;
  kind: BossEventKind;
  title: string;
  subtitle: string;
  timeRemaining: number;
  duration: number;
  rewardCash: number;
  threatsSpawned: number;
  threatsDefeated: number;
  breachesDuringEvent: number;
}

export interface GameStats {
  totalCashEarned: number;
  threatsBlocked: number;
  manualZaps: number;
  packetsDelivered: number;
  breaches: number;
  bossesSurvived: number;
  peakIncomePerSec: number;
  elapsedSeconds: number;
}

export interface GameState {
  cash: number;
  intelPoints: number;
  reputation: number; // 0..100
  slaUptime: number; // 0..100
  wave: number;
  waveTimer: number;
  bossCooldown: number;
  comboCount: number;
  comboTimer: number;
  speedMultiplier: 1 | 2;
  paused: boolean;
  prestigeCount: number;
  prestigeMultiplier: number;
  regionsUnlocked: number;
  activeContracts: ContractId[];
  towers: Tower[];
  staff: Record<StaffRole, number>;
  unlockedTech: TechId[];
  nodes: NetworkNode[];
  links: NetworkLink[];
  packets: Packet[];
  beams: BeamEffect[];
  particles: Particle[];
  floatingTexts: FloatingText[];
  bossEvent: BossEventState | null;
  stats: GameStats;
  nextEntityId: number;
}

export interface SavePayloadV2 {
  version: 2;
  savedAt: number;
  cash: number;
  intelPoints: number;
  reputation: number;
  slaUptime: number;
  wave: number;
  waveTimer: number;
  bossCooldown: number;
  prestigeCount: number;
  prestigeMultiplier: number;
  regionsUnlocked: number;
  activeContracts: ContractId[];
  towers: Array<{
    id: number;
    type: TowerType;
    pos: Vec2;
    level: number;
    totalDamage: number;
    kills: number;
    cashGenerated: number;
  }>;
  staff: Record<StaffRole, number>;
  unlockedTech: TechId[];
  stats: GameStats;
  muted: boolean;
}

export type AudioEventType =
  | 'zap'
  | 'cash'
  | 'deploy'
  | 'upgrade'
  | 'sell'
  | 'breach'
  | 'alert'
  | 'boss_win'
  | 'tech'
  | 'ipo';
