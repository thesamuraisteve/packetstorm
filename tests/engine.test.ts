import { describe, expect, it } from 'vitest';
import { CONTRACT_DEFS, MAX_TOWER_LEVEL } from '../src/config';
import { calculateValuation, getIpoThreshold } from '../src/economy';
import { GameEngine } from '../src/engine';

describe('GameEngine Simulation', () => {
  it('places, upgrades up to Lv.5, and sells appliances while respecting spacing and bounds', () => {
    const engine = new GameEngine({}, () => 0.5);
    engine.state.cash = 50_000;

    // Out of bounds rejected
    expect(engine.placeTower('firewall', { x: 20, y: 20 }).ok).toBe(false);

    // Valid placement succeeds
    const placed = engine.placeTower('firewall', { x: 300, y: 250 });
    expect(placed.ok).toBe(true);
    expect(placed.tower).toBeDefined();

    // Overlapping placement rejected
    expect(engine.placeTower('ids', { x: 310, y: 255 }).ok).toBe(false);

    // Upgrade increments smoothly up to MAX_TOWER_LEVEL (5) then stops
    const id = placed.tower!.id;
    for (let lvl = 2; lvl <= MAX_TOWER_LEVEL; lvl += 1) {
      expect(engine.upgradeTower(id).ok).toBe(true);
      expect(engine.state.towers[0]?.level).toBe(lvl);
    }
    expect(engine.upgradeTower(id).ok).toBe(false);

    // Sell refunds cash and removes appliance
    const cashBeforeSell = engine.state.cash;
    const sold = engine.sellTower(id);
    expect(sold.ok).toBe(true);
    expect(engine.state.cash).toBe(cashBeforeSell + sold.refund);
    expect(engine.state.towers).toHaveLength(0);
  });

  it('manual zap neutralizes Wave-1 DDoS in one hit, builds combo, and writes to NetFlow syslog', () => {
    const engine = new GameEngine({}, () => 0.5);
    const threat = engine.spawnThreatPacket('ddos', 'local_cafe');
    const cashBefore = engine.state.cash;
    const syslogBefore = engine.state.syslog.length;

    const hit = engine.manualZapAt({ ...threat.pos });
    expect(hit.hit).toBe(true);
    expect(hit.killed).toBe(true);
    expect(engine.state.comboCount).toBe(1);
    expect(engine.state.stats.manualZaps).toBe(1);
    expect(engine.state.stats.threatsBlocked).toBe(1);
    expect(engine.state.cash).toBeGreaterThan(cashBefore);
    expect(engine.state.syslog.length).toBeGreaterThan(syslogBefore);
    expect(engine.state.syslog.at(-1)?.message).toContain('SYN-FLOOD');
  });

  it('firewall targets threats, IDS reveals stealth zero-days, and WAF applies AoE damage', () => {
    const engine = new GameEngine({}, () => 0.5);
    engine.state.cash = 5000;

    // Stealth Zero-Day cannot be seen by Firewall alone until revealed by IDS
    const fw = engine.placeTower('firewall', { x: 260, y: 260 }).tower!;
    const zeroday = engine.spawnThreatPacket('zeroday', 'local_cafe');
    zeroday.pos = { x: 260, y: 300 };
    expect(zeroday.revealed).toBe(false);

    engine.step(0.05);
    expect(fw.totalDamage).toBe(0);

    // Deploy IDS nearby -> exposes stealth threat and deals slowed damage
    const ids = engine.placeTower('ids', { x: 320, y: 260 }).tower!;
    engine.step(0.05);
    expect(zeroday.revealed).toBe(true);
    expect(ids.totalDamage + fw.totalDamage).toBeGreaterThan(0);

    // WAF AoE hits clustered DDoS packets simultaneously
    const waf = engine.placeTower('waf', { x: 560, y: 250 }).tower!;
    const d1 = engine.spawnThreatPacket('ddos', 'local_cafe');
    const d2 = engine.spawnThreatPacket('ddos', 'local_cafe');
    d1.pos = { x: 560, y: 300 };
    d2.pos = { x: 572, y: 304 };
    d1.hp = 200;
    d2.hp = 200;
    engine.step(0.05);
    expect(d1.hp).toBeLessThan(200);
    expect(d2.hp).toBeLessThan(200);
    expect(waf.totalDamage).toBeGreaterThan(0);
  });

  it('BGP Anycast Scrubbing Node heavily slows, diverts/rolls back, and deals bonus damage to DDoS floods', () => {
    const engine = new GameEngine({}, () => 0.5);
    engine.state.cash = 5000;
    const bgp = engine.placeTower('bgp_scrubber', { x: 340, y: 240 }).tower!;
    const ddos = engine.spawnThreatPacket('ddos', 'local_cafe');
    ddos.segmentProgress = 0.5;
    ddos.pos = { x: 340, y: 260 };
    ddos.hp = 250;

    engine.step(0.05);
    expect(ddos.slowFactor).toBeGreaterThanOrEqual(0.55);
    expect(ddos.slowTimer).toBeGreaterThan(2.5);
    expect(ddos.segmentProgress).toBeLessThan(0.5);
    expect(bgp.totalDamage).toBeGreaterThan(40); // 1.8x bonus vs DDoS
  });

  it('SIEM/SOAR Orchestrator reveals stealth threats, passively generates IOC, and buffs nearby fire rate', () => {
    const engine = new GameEngine({}, () => 0.5);
    engine.state.cash = 5000;
    const siem = engine.placeTower('siem_soar', { x: 360, y: 260 }).tower!;
    expect(siem.type).toBe('siem_soar');

    const stealth = engine.spawnThreatPacket('zeroday', 'local_cafe');
    stealth.pos = { x: 380, y: 270 };
    stealth.hp = 300;
    expect(stealth.revealed).toBe(false);

    const intelBefore = engine.state.intelPoints;
    engine.step(0.1);
    expect(stealth.revealed).toBe(true);
    expect(engine.state.intelPoints).toBeGreaterThan(intelBefore);
  });

  it('honeypot diverts threats and harvests threat-intel cash bonuses', () => {
    const engine = new GameEngine({}, () => 0.5);
    engine.state.cash = 2000;
    const hp = engine.placeTower('honeypot', { x: 350, y: 250 }).tower!;
    const sqli = engine.spawnThreatPacket('sqli', 'local_cafe');
    sqli.pos = { x: 350, y: 300 };
    sqli.hp = 200;

    const cashBefore = engine.state.cash;
    engine.step(0.05);
    expect(sqli.divertedByTowerId).toBe(hp.id);
    expect(hp.cashGenerated).toBeGreaterThan(0);
    expect(engine.state.cash).toBeGreaterThan(cashBefore);
  });

  it('quantum shield regenerates nearby client server shields', () => {
    const engine = new GameEngine({}, () => 0.5);
    engine.state.cash = 3000;
    const server = engine.state.nodes.find((n) => n.id === 'srv-local_cafe')!;
    server.shield = 20;

    engine.placeTower('quantum', { x: 780, y: 250 });
    engine.step(0.1);
    expect(server.shield).toBeGreaterThan(20);
  });

  it('signs client contracts to expand network topology and unlocks R&D tech', () => {
    const engine = new GameEngine({}, () => 0.5);
    engine.state.cash = 5000;
    engine.state.intelPoints = 50;
    engine.state.reputation = 75;

    expect(engine.signContract('fintech_startup').ok).toBe(true);
    expect(engine.state.activeContracts).toContain('fintech_startup');
    const fintechServer = engine.state.nodes.find((n) => n.id === 'srv-fintech_startup');
    expect(fintechServer?.active).toBe(true);

    expect(engine.unlockTech('ebpf_xdp').ok).toBe(true);
    expect(engine.state.unlockedTech).toContain('ebpf_xdp');
  });

  it('triggers and resolves Live Cyber Incident events with SOC 2 Audit compliance bonus', () => {
    const engine = new GameEngine({}, () => 0.5);
    engine.state.slaUptime = 98;
    engine.triggerCyberIncident('soc2_audit_bonus');
    expect(engine.state.cyberIncident?.active).toBe(true);

    const cashBefore = engine.state.cash;
    engine.state.cyberIncident!.timeRemaining = 0.05;
    engine.step(0.1);
    expect(engine.state.cyberIncident).toBeNull();
    expect(engine.state.stats.incidentsCompleted).toBe(1);
    expect(engine.state.cash).toBeGreaterThan(cashBefore + 300);
  });

  it('resolves boss crisis survival with bounty and supports IPO prestige reset', () => {
    const engine = new GameEngine({}, () => 0.5);
    engine.triggerBossEvent('botnet_ddos');
    expect(engine.state.bossEvent?.active).toBe(true);

    engine.state.bossEvent!.timeRemaining = 0.05;
    const cashBefore = engine.state.cash;
    engine.step(0.1);
    expect(engine.state.bossEvent).toBeNull();
    expect(engine.state.stats.bossesSurvived).toBe(1);
    expect(engine.state.cash).toBeGreaterThan(cashBefore + 300);

    // Push valuation past IPO threshold and trigger prestige
    engine.state.cash = getIpoThreshold(0) * 3;
    engine.state.activeContracts.push('fintech_startup', 'regional_bank');
    expect(calculateValuation(engine.state)).toBeGreaterThanOrEqual(getIpoThreshold(0));

    const ipo = engine.triggerIpoPrestige();
    expect(ipo.ok).toBe(true);
    expect(engine.state.prestigeCount).toBe(1);
    expect(engine.state.prestigeMultiplier).toBeGreaterThan(2.0);
    expect(engine.state.activeContracts).toEqual(['local_cafe']);
    expect(CONTRACT_DEFS.local_cafe.retainerPerSec).toBeGreaterThan(0);
  });

  it('respects pause state and 2x speed multiplier', () => {
    const engine = new GameEngine({}, () => 0.5);
    engine.togglePause();
    const t0 = engine.state.stats.elapsedSeconds;
    engine.step(0.1);
    expect(engine.state.stats.elapsedSeconds).toBe(t0);

    engine.togglePause();
    engine.setSpeed(2);
    engine.step(0.05);
    expect(engine.state.stats.elapsedSeconds).toBeCloseTo(0.1, 4);
  });

  it('starts Tier 1 with two active fiber lanes and respects the opening crisis grace window', () => {
    const engine = new GameEngine({}, () => 0.5);
    const activeServers = engine.state.nodes.filter((n) => n.kind === 'server' && n.active);
    const activeLinks = engine.state.links.filter((l) => l.active);
    expect(activeServers).toHaveLength(2);
    expect(activeLinks.length).toBeGreaterThanOrEqual(4);
    expect(engine.state.packets.length).toBeGreaterThanOrEqual(2);

    engine.state.wave = 3;
    engine.state.bossCooldown = 0.01;
    engine.state.stats.elapsedSeconds = 10;
    engine.step(0.05);
    expect(engine.state.bossEvent).toBeNull();

    engine.state.stats.elapsedSeconds = 46;
    engine.state.bossCooldown = 0.01;
    engine.step(0.05);
    expect(engine.state.bossEvent?.active).toBe(true);
  });
});
