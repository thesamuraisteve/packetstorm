import { describe, expect, it } from 'vitest';
import {
  createBossEvent,
  createCyberIncident,
  getScaledThreatStats,
  getTotalThreatWeight,
  getWaveSpawnProfile,
  pickThreatKind,
} from '../src/waves';

describe('Wave, Boss Crisis & Cyber Incident Generator', () => {
  it('increases threat intensity as wave and active contracts scale', () => {
    const early = getWaveSpawnProfile(1, ['local_cafe'], null);
    const mid = getWaveSpawnProfile(5, ['local_cafe', 'fintech_startup', 'regional_bank'], null);

    expect(mid.threatInterval).toBeLessThan(early.threatInterval);
    expect(mid.hpMultiplier).toBeGreaterThan(early.hpMultiplier);
    expect(mid.bountyMultiplier).toBeGreaterThan(early.bountyMultiplier);
    expect(getTotalThreatWeight(['local_cafe', 'fintech_startup'])).toBeGreaterThan(
      getTotalThreatWeight(['local_cafe'])
    );
  });

  it('accelerates spawn rate and shifts weights during Botnet DDoS and Ransomware boss events', () => {
    const normal = getWaveSpawnProfile(4, ['local_cafe', 'fintech_startup'], null);
    const ddosBoss = createBossEvent(3, ['local_cafe', 'fintech_startup'], 'botnet_ddos');
    const ddosProfile = getWaveSpawnProfile(4, ['local_cafe', 'fintech_startup'], ddosBoss);

    expect(ddosProfile.threatInterval).toBeLessThan(normal.threatInterval);
    expect(ddosProfile.weights.ddos).toBeGreaterThan(normal.weights.ddos);
    expect(ddosBoss.rewardCash).toBeGreaterThan(0);

    const ransomBoss = createBossEvent(4, ['local_cafe', 'regional_bank'], 'ransomware_campaign');
    const ransomProfile = getWaveSpawnProfile(4, ['local_cafe', 'regional_bank'], ransomBoss);
    expect(ransomProfile.weights.ransomware).toBeGreaterThan(normal.weights.ransomware);
    expect(ransomBoss.rewardCash).toBeGreaterThan(ddosBoss.rewardCash);
  });

  it('applies Live Cyber Incident modifiers to spawn weights and traffic pacing', () => {
    const normal = getWaveSpawnProfile(2, ['local_cafe'], null, null);
    const cveSurge = createCyberIncident(4, 'zero_day_cve_surge', () => 0.5);
    const cveProfile = getWaveSpawnProfile(2, ['local_cafe'], null, cveSurge);
    expect(cveProfile.weights.zeroday).toBeGreaterThan(normal.weights.zeroday);

    const reroute = createCyberIncident(2, 'carrier_fiber_reroute', () => 0.5);
    const rerouteProfile = getWaveSpawnProfile(2, ['local_cafe'], null, reroute);
    expect(rerouteProfile.legitInterval).toBeLessThan(normal.legitInterval);
  });

  it('deterministically picks threats according to weights and scales boss stats', () => {
    const profile = getWaveSpawnProfile(6, ['local_cafe', 'cloud_hyperscaler'], null);
    const pickedLow = pickThreatKind(profile, () => 0.01);
    const pickedHigh = pickThreatKind(profile, () => 0.99);
    expect(pickedLow).toBe('ddos');
    expect(['ransomware', 'zeroday', 'sqli', 'ddos']).toContain(pickedHigh);

    const bossStats = getScaledThreatStats('boss_ransomware', profile);
    const ddosStats = getScaledThreatStats('ddos', profile);
    expect(bossStats.hp).toBeGreaterThan(ddosStats.hp * 10);
    expect(bossStats.bounty).toBeGreaterThan(ddosStats.bounty * 5);
  });
});
