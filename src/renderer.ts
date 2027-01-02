import {
  CONTRACT_DEFS,
  MAX_TOWER_LEVEL,
  PLAYFIELD_BOUNDS,
  TOWER_DEFS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './config';
import {
  canSignContract,
  formatMoney,
  getEffectiveTowerStats,
  getTowerCost,
} from './economy';
import { WAVE_DURATION, type GameEngine } from './engine';
import type { ContractId, NetworkNode, Packet, Tower, TowerType, Vec2 } from './types';

export interface RenderInteractionState {
  placingType: TowerType | null;
  selectedTowerId: number | null;
  hoverWorldPos: Vec2 | null;
  shiftHeld: boolean;
}

interface AmbientCircuitNode {
  x: number;
  y: number;
  phase: number;
}

const AMBIENT_NODES: AmbientCircuitNode[] = [
  { x: 175, y: 96, phase: 0.2 },
  { x: 315, y: 88, phase: 1.4 },
  { x: 525, y: 98, phase: 2.3 },
  { x: 715, y: 112, phase: 3.1 },
  { x: 210, y: 215, phase: 0.9 },
  { x: 348, y: 210, phase: 2.8 },
  { x: 645, y: 215, phase: 1.7 },
  { x: 752, y: 255, phase: 4.1 },
  { x: 196, y: 378, phase: 2.0 },
  { x: 332, y: 398, phase: 3.6 },
  { x: 615, y: 376, phase: 0.5 },
  { x: 742, y: 390, phase: 4.8 },
  { x: 235, y: 498, phase: 1.2 },
  { x: 420, y: 516, phase: 3.0 },
  { x: 690, y: 514, phase: 2.5 },
];

const AMBIENT_TRACES: Array<[number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [0, 4],
  [4, 5],
  [5, 6],
  [6, 7],
  [4, 8],
  [8, 9],
  [9, 10],
  [10, 11],
  [8, 12],
  [12, 13],
  [13, 14],
  [1, 5],
  [6, 10],
  [9, 13],
  [3, 7],
  [7, 11],
];

function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 0.0001) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / lenSq));
  return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
}

function seededRand(seed: number): () => number {
  let s = (seed || 1) % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export class NetworkRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cssWidth = WORLD_WIDTH;
  private cssHeight = WORLD_HEIGHT;
  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;
  private dpr = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not acquire 2D rendering context');
    }
    this.ctx = ctx;
    this.resize();
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(320, Math.round(rect.width));
    const height = Math.max(240, Math.round(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    if (
      width === this.cssWidth &&
      height === this.cssHeight &&
      dpr === this.dpr &&
      this.canvas.width === Math.round(width * dpr) &&
      this.canvas.height === Math.round(height * dpr)
    ) {
      return;
    }

    this.dpr = dpr;
    this.cssWidth = width;
    this.cssHeight = height;
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);

    const scaleX = width / WORLD_WIDTH;
    const scaleY = height / WORLD_HEIGHT;
    this.scale = Math.min(scaleX, scaleY);
    this.offsetX = (width - WORLD_WIDTH * this.scale) / 2;
    this.offsetY = (height - WORLD_HEIGHT * this.scale) / 2;
  }

  public clientToWorld(clientX: number, clientY: number): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    return {
      x: (localX - this.offsetX) / this.scale,
      y: (localY - this.offsetY) / this.scale,
    };
  }

  public findHoveredTower(worldPos: Vec2 | null, towers: Tower[]): Tower | null {
    if (!worldPos) return null;
    for (const t of towers) {
      if (Math.hypot(t.pos.x - worldPos.x, t.pos.y - worldPos.y) <= 23) {
        return t;
      }
    }
    return null;
  }

  public findLockedBayAt(worldPos: Vec2 | null, state: GameEngine['state']): ContractId | null {
    if (!worldPos) return null;
    for (const node of state.nodes) {
      if (node.kind !== 'server' || node.active || !node.contractId) continue;
      if (
        worldPos.x >= node.pos.x - 76 &&
        worldPos.x <= node.pos.x + 76 &&
        worldPos.y >= node.pos.y - 23 &&
        worldPos.y <= node.pos.y + 23
      ) {
        return node.contractId;
      }
    }
    return null;
  }

  public render(engine: GameEngine, ui: RenderInteractionState): void {
    this.resize();

    const { ctx } = this;
    const state = engine.state;
    const now = performance.now();

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Deep NOC backdrop
    const bgGrad = ctx.createRadialGradient(
      this.cssWidth * 0.48,
      this.cssHeight * 0.5,
      30,
      this.cssWidth * 0.5,
      this.cssHeight * 0.5,
      Math.max(this.cssWidth, this.cssHeight) * 0.78
    );
    bgGrad.addColorStop(0, '#0f1c34');
    bgGrad.addColorStop(0.58, '#091122');
    bgGrad.addColorStop(1, '#040811');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    ctx.translate(this.offsetX, this.offsetY);
    ctx.scale(this.scale, this.scale);

    // 1. VLAN/Zone regions + cyber telemetry grid
    this.drawZoneBands(ctx);
    this.drawGrid(ctx);
    this.drawAmbientTelemetry(ctx, now);

    // Deployment arena border when placing a defense appliance
    if (ui.placingType) {
      const def = TOWER_DEFS[ui.placingType];
      ctx.save();
      ctx.strokeStyle = `${def.color}66`;
      ctx.fillStyle = `${def.color}0a`;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.roundRect(
        PLAYFIELD_BOUNDS.minX - 8,
        PLAYFIELD_BOUNDS.minY - 6,
        PLAYFIELD_BOUNDS.maxX - PLAYFIELD_BOUNDS.minX + 16,
        PLAYFIELD_BOUNDS.maxY - PLAYFIELD_BOUNDS.minY + 12,
        12
      );
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Crisis red ambient vignette when boss active
    if (state.bossEvent?.active) {
      const pulse = 0.08 + Math.sin(now * 0.008) * 0.045;
      ctx.fillStyle = `rgba(239, 68, 68, ${pulse})`;
      ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    }

    // 2. Fiber links
    this.drawLinks(ctx, state, ui, now);

    // 3. SIEM/SOAR aura rings & buff tether filaments beneath hardware
    this.drawSiemAuraLinks(ctx, state, now);

    // 4. Nodes (BGP carrier routers, core L3 hubs, datacenter racks & locked expansion bays)
    const hoveredLockedBay = !ui.placingType ? this.findLockedBayAt(ui.hoverWorldPos, state) : null;
    for (const node of state.nodes) {
      this.drawNode(ctx, node, state, hoveredLockedBay, now);
    }

    // 5. Tower range rings (hover & selected)
    const hoveredTower = !ui.placingType ? this.findHoveredTower(ui.hoverWorldPos, state.towers) : null;
    if (hoveredTower && hoveredTower.id !== ui.selectedTowerId) {
      this.drawTowerRange(ctx, hoveredTower, state, false);
    }
    if (ui.selectedTowerId !== null) {
      const sel = state.towers.find((t) => t.id === ui.selectedTowerId);
      if (sel) {
        this.drawTowerRange(ctx, sel, state, true);
      }
    }

    // 6. Placement ghost preview (renders full authentic hardware silhouette!)
    if (ui.placingType && ui.hoverWorldPos) {
      this.drawPlacementPreview(ctx, engine, ui.placingType, ui.hoverWorldPos, ui.shiftHeld, now);
    }

    // 7. Deployed Network Hardware Appliances
    for (const tower of state.towers) {
      const isSelected = tower.id === ui.selectedTowerId;
      const isHovered = hoveredTower?.id === tower.id;
      const stats = getEffectiveTowerStats(tower, state);
      this.drawTower(ctx, tower, stats.siemBuffed, isSelected, isHovered, now);
    }

    // 8. Beams, lightning arcs, BGP scrub waves & AoE shockwaves
    this.drawBeams(ctx, state);

    // 9. Authentic Network Packets & Threats
    for (const pkt of state.packets) {
      this.drawPacket(ctx, pkt, now);
    }

    // 10. Hover zap lock-on reticle
    if (!ui.placingType && ui.hoverWorldPos && !hoveredTower) {
      this.drawZapReticle(ctx, state.packets, ui.hoverWorldPos, now);
    }

    // 11. Particles
    for (const p of state.particles) {
      const alpha = Math.max(0, p.ttl / p.maxTtl);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 7;
      ctx.beginPath();
      ctx.arc(p.pos.x, p.pos.y, p.size * (0.5 + 0.5 * alpha), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 12. Floating bounty & event text
    for (const ft of state.floatingTexts) {
      const alpha = Math.max(0, Math.min(1, (ft.ttl / ft.maxTtl) * 1.45));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${Math.round(12 * ft.scale)}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.94)';
      ctx.strokeText(ft.text, ft.pos.x, ft.pos.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.pos.x, ft.pos.y);
      ctx.restore();
    }

    // Paused overlay
    if (state.paused) {
      ctx.save();
      ctx.fillStyle = 'rgba(2, 6, 23, 0.56)';
      ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(WORLD_WIDTH / 2 - 128, WORLD_HEIGHT / 2 - 34, 256, 68, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e0f2fe';
      ctx.font = '800 18px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('SIMULATION PAUSED', WORLD_WIDTH / 2, WORLD_HEIGHT / 2 - 2);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 11px "Inter", sans-serif';
      ctx.fillText('Press Space to resume operations', WORLD_WIDTH / 2, WORLD_HEIGHT / 2 + 18);
      ctx.restore();
    }

    // 13. Top Zone Headers & Wave Meter + Bottom Live NetFlow / Syslog Event Ticker
    this.drawZoneHeaders(ctx, state);
    this.drawSyslogTicker(ctx, state, now);

    ctx.restore();
  }

  private drawZoneBands(ctx: CanvasRenderingContext2D): void {
    ctx.save();

    // 4 Real VLAN / Network Architecture Regions
    const zones = [
      {
        x: 0,
        w: 116,
        fill: 'rgba(14, 165, 233, 0.085)',
        label: 'IXP EDGE',
        cidr: '198.51.100.0/24 · AS64512',
        accent: 'rgba(56, 189, 248, 0.36)',
      },
      {
        x: 116,
        w: 352,
        fill: 'rgba(99, 102, 241, 0.04)',
        label: 'DMZ SCRUBBING',
        cidr: '10.0.10.0/24 · VLAN-10',
        accent: 'rgba(129, 140, 248, 0.3)',
      },
      {
        x: 468,
        w: 348,
        fill: 'rgba(45, 212, 191, 0.032)',
        label: 'CORE ROUTING',
        cidr: '10.0.40.0/24 · VLAN-40',
        accent: 'rgba(45, 212, 191, 0.28)',
      },
      {
        x: 816,
        w: 184,
        fill: 'rgba(16, 185, 129, 0.08)',
        label: 'CLIENT DATACENTERS',
        cidr: '172.16.0.0/16 · VLAN-99',
        accent: 'rgba(52, 211, 153, 0.34)',
      },
    ];

    for (const z of zones) {
      ctx.fillStyle = z.fill;
      ctx.fillRect(z.x, 34, z.w, WORLD_HEIGHT - 64);

      // Subtle VLAN subnet watermark at bottom of region (above syslog bar)
      ctx.font = '700 7.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = z.accent;
      ctx.textAlign = 'left';
      ctx.fillText(z.cidr, z.x + 8, WORLD_HEIGHT - 36);
    }

    // Vertical VLAN boundary dividers
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 6]);
    for (const divX of [116, 468, 816]) {
      ctx.beginPath();
      ctx.moveTo(divX, 34);
      ctx.lineTo(divX, WORLD_HEIGHT - 30);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawGrid(ctx: CanvasRenderingContext2D): void {
    ctx.save();

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.028)';
    ctx.lineWidth = 1;
    for (let x = 20; x < WORLD_WIDTH; x += 20) {
      if (x % 80 === 0) continue;
      ctx.beginPath();
      ctx.moveTo(x, 34);
      ctx.lineTo(x, WORLD_HEIGHT - 30);
      ctx.stroke();
    }
    for (let y = 40; y < WORLD_HEIGHT - 30; y += 20) {
      if (y % 80 === 0) continue;
      ctx.beginPath();
      ctx.moveTo(8, y);
      ctx.lineTo(WORLD_WIDTH - 8, y);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 80; x < WORLD_WIDTH; x += 80) {
      ctx.beginPath();
      ctx.moveTo(x, 34);
      ctx.lineTo(x, WORLD_HEIGHT - 30);
      ctx.stroke();
    }
    for (let y = 80; y < WORLD_HEIGHT - 30; y += 80) {
      ctx.beginPath();
      ctx.moveTo(8, y);
      ctx.lineTo(WORLD_WIDTH - 8, y);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(125, 211, 252, 0.18)';
    for (let x = 160; x <= 800; x += 80) {
      for (let y = 80; y <= 520; y += 80) {
        ctx.beginPath();
        ctx.moveTo(x - 3, y);
        ctx.lineTo(x + 3, y);
        ctx.moveTo(x, y - 3);
        ctx.lineTo(x, y + 3);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawAmbientTelemetry(ctx: CanvasRenderingContext2D, now: number): void {
    ctx.save();
    const t = now * 0.001;

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.09)';
    ctx.lineWidth = 1;
    for (const [i, j] of AMBIENT_TRACES) {
      const a = AMBIENT_NODES[i]!;
      const b = AMBIENT_NODES[j]!;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      const progress = (t * 0.22 + (i * 0.17 + j * 0.11)) % 1;
      const px = a.x + (b.x - a.x) * progress;
      const py = a.y + (b.y - a.y) * progress;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
      ctx.beginPath();
      ctx.arc(px, py, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const node of AMBIENT_NODES) {
      const pulse = 0.45 + 0.55 * Math.sin(t * 2.1 + node.phase);
      ctx.fillStyle = `rgba(56, 189, 248, ${0.12 + pulse * 0.16})`;
      ctx.beginPath();
      ctx.arc(node.x, node.y, 2 + pulse * 0.9, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawZoneHeaders(ctx: CanvasRenderingContext2D, state: GameEngine['state']): void {
    ctx.save();
    ctx.font = '700 9.5px "JetBrains Mono", ui-monospace, monospace';

    ctx.fillStyle = 'rgba(5, 10, 22, 0.86)';
    ctx.fillRect(0, 0, WORLD_WIDTH, 32);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 32);
    ctx.lineTo(WORLD_WIDTH, 32);
    ctx.stroke();

    // Zone titles aligned with the 4 VLAN regions
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'left';
    ctx.fillText('● IXP EDGE', 12, 20);

    ctx.fillStyle = '#a5b4fc';
    ctx.fillText('DMZ SCRUBBING', 126, 20);

    ctx.fillStyle = '#5eead4';
    ctx.fillText('CORE ROUTING', 478, 20);

    // Live Cyber Incident pill in header if active
    if (state.cyberIncident?.active) {
      const inc = state.cyberIncident;
      const pillText = `${inc.badge}: ${inc.title} (${Math.ceil(inc.timeRemaining)}s)`;
      ctx.font = '700 8.5px "JetBrains Mono", ui-monospace, monospace';
      const w = ctx.measureText(pillText).width + 14;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
      ctx.strokeStyle = inc.accentColor;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(236, 7, w, 18, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = inc.accentColor;
      ctx.fillText(pillText, 243, 19);
      ctx.font = '700 9.5px "JetBrains Mono", ui-monospace, monospace';
    }

    // Wave progression meter
    const wavePct = Math.max(0, Math.min(1, state.waveTimer / WAVE_DURATION));
    const secsLeft = Math.max(1, Math.ceil(WAVE_DURATION - state.waveTimer));
    const barX = 682;
    const barY = 11;
    const barW = 108;
    const barH = 10;

    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';
    ctx.fillText(`W${state.wave} · ${secsLeft}s`, barX - 8, 20);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 5);
    ctx.fill();
    ctx.stroke();

    const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    grad.addColorStop(0, '#38bdf8');
    grad.addColorStop(1, '#fb7185');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(barX + 1, barY + 1, Math.max(4, (barW - 2) * wavePct), barH - 2, 4);
    ctx.fill();

    // Right: CLIENT DATACENTERS
    ctx.fillStyle = '#6ee7b7';
    ctx.textAlign = 'right';
    ctx.fillText('CLIENT DATACENTERS ●', WORLD_WIDTH - 12, 20);

    ctx.restore();
  }

  private drawSyslogTicker(ctx: CanvasRenderingContext2D, state: GameEngine['state'], now: number): void {
    ctx.save();
    const barY = WORLD_HEIGHT - 28;

    ctx.fillStyle = 'rgba(4, 9, 20, 0.92)';
    ctx.fillRect(0, barY, WORLD_WIDTH, 28);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, barY);
    ctx.lineTo(WORLD_WIDTH, barY);
    ctx.stroke();

    // Blinking green telemetry status LED + NETFLOW/SYSLOG pill
    const ledOn = Math.floor(now / 450) % 2 === 0;
    ctx.fillStyle = ledOn ? '#34d399' : '#065f46';
    ctx.beginPath();
    ctx.arc(14, barY + 14, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.48)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(24, barY + 5, 102, 18, 4);
    ctx.fill();
    ctx.stroke();

    ctx.font = '700 8.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = '#6ee7b7';
    ctx.textAlign = 'center';
    ctx.fillText('NETFLOW / SYSLOG', 75, barY + 17);

    // Render most recent 2 live syslog events cleanly across the ticker
    const recent = state.syslog.slice(-2).reverse();
    ctx.textAlign = 'left';
    ctx.font = '600 8.5px "JetBrains Mono", ui-monospace, monospace';
    let cursorX = 138;

    for (let i = 0; i < recent.length; i += 1) {
      const entry = recent[i]!;
      const sevColor =
        entry.severity === 'crit'
          ? '#f87171'
          : entry.severity === 'warn'
            ? '#fbbf24'
            : entry.severity === 'ok'
              ? '#34d399'
              : '#7dd3fc';

      ctx.fillStyle = '#64748b';
      ctx.fillText(`[${entry.timestamp}]`, cursorX, barY + 17);
      cursorX += 42;

      ctx.fillStyle = sevColor;
      const maxChars = i === 0 ? 54 : 42;
      const msg =
        entry.message.length > maxChars ? `${entry.message.slice(0, maxChars - 1)}…` : entry.message;
      ctx.fillText(msg, cursorX, barY + 17);
      cursorX += ctx.measureText(msg).width + 18;

      if (i === 0 && recent.length > 1 && cursorX < WORLD_WIDTH - 140) {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.fillText('|', cursorX - 10, barY + 17);
      } else {
        break;
      }
    }

    ctx.restore();
  }

  private drawSiemAuraLinks(
    ctx: CanvasRenderingContext2D,
    state: GameEngine['state'],
    now: number
  ): void {
    const siems = state.towers.filter((t) => t.type === 'siem_soar');
    if (siems.length === 0) return;

    ctx.save();
    for (const siem of siems) {
      const stats = getEffectiveTowerStats(siem, state);
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.003 + siem.id);

      // Soft SIEM/SOAR command aura ring
      ctx.strokeStyle = `rgba(96, 165, 250, ${0.14 + pulse * 0.1})`;
      ctx.fillStyle = 'rgba(96, 165, 250, 0.035)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([6, 6]);
      ctx.lineDashOffset = -(now * 0.015);
      ctx.beginPath();
      ctx.arc(siem.pos.x, siem.pos.y, stats.range, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Telemetry buff filaments to nearby appliances
      ctx.setLineDash([3, 5]);
      ctx.strokeStyle = 'rgba(96, 165, 250, 0.36)';
      ctx.lineWidth = 1.3;
      for (const other of state.towers) {
        if (other.type === 'siem_soar' || other.id === siem.id) continue;
        if (Math.hypot(other.pos.x - siem.pos.x, other.pos.y - siem.pos.y) <= stats.range) {
          ctx.beginPath();
          ctx.moveTo(siem.pos.x, siem.pos.y);
          ctx.lineTo(other.pos.x, other.pos.y);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  private drawLinks(
    ctx: CanvasRenderingContext2D,
    state: GameEngine['state'],
    ui: RenderInteractionState,
    now: number
  ): void {
    const nodeMap = new Map<string, NetworkNode>();
    for (const n of state.nodes) nodeMap.set(n.id, n);

    const previewRange = ui.placingType ? TOWER_DEFS[ui.placingType].range : 0;

    for (const link of state.links) {
      const from = nodeMap.get(link.fromId);
      const to = nodeMap.get(link.toId);
      if (!from || !to) continue;

      ctx.save();
      if (!link.active) {
        const def = CONTRACT_DEFS[link.contractId];
        const canSign = canSignContract(state, link.contractId).ok;
        ctx.strokeStyle = canSign ? `${def.color}5e` : `${def.color}2a`;
        ctx.setLineDash([6, 6]);
        ctx.lineDashOffset = -(now * 0.012);
        ctx.lineWidth = canSign ? 1.8 : 1.2;
        ctx.beginPath();
        ctx.moveTo(from.pos.x, from.pos.y);
        ctx.lineTo(to.pos.x, to.pos.y);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      const isCoveredByPreview =
        Boolean(ui.placingType && ui.hoverWorldPos) &&
        distToSegment(ui.hoverWorldPos!, from.pos, to.pos) <= previewRange;

      ctx.strokeStyle = isCoveredByPreview ? 'rgba(56, 189, 248, 0.38)' : `${to.color}24`;
      ctx.lineWidth = isCoveredByPreview ? 12 : 8.5;
      ctx.beginPath();
      ctx.moveTo(from.pos.x, from.pos.y);
      ctx.lineTo(to.pos.x, to.pos.y);
      ctx.stroke();

      ctx.strokeStyle = isCoveredByPreview ? '#7dd3fc' : to.color;
      ctx.globalAlpha = isCoveredByPreview ? 0.96 : 0.78;
      ctx.lineWidth = isCoveredByPreview ? 3.0 : 2.3;
      ctx.beginPath();
      ctx.moveTo(from.pos.x, from.pos.y);
      ctx.lineTo(to.pos.x, to.pos.y);
      ctx.stroke();

      // Optical data pulses along active fiber
      for (const phaseShift of [0, 0.5]) {
        const t = (link.pulseOffset + phaseShift) % 1;
        const px = from.pos.x + (to.pos.x - from.pos.x) * t;
        const py = from.pos.y + (to.pos.y - from.pos.y) * t;
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = '#f0f9ff';
        ctx.shadowColor = to.color;
        ctx.shadowBlur = 7;
        ctx.beginPath();
        ctx.arc(px, py, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawNode(
    ctx: CanvasRenderingContext2D,
    node: NetworkNode,
    state: GameEngine['state'],
    hoveredLockedBay: ContractId | null,
    now: number
  ): void {
    ctx.save();
    const { x, y } = node.pos;

    if (!node.active) {
      if (node.kind === 'ingress') {
        // Standby BGP Carrier Router chassis
        ctx.fillStyle = 'rgba(10, 18, 34, 0.8)';
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.36)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.roundRect(x - 36, y - 20, 72, 40, 5);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '700 8px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(node.label, x, y - 3);
        ctx.fillStyle = 'rgba(125, 211, 252, 0.65)';
        ctx.font = '600 7px "JetBrains Mono", monospace';
        ctx.fillText(`${node.subLabel ?? 'BGP'} · STBY`, x, y + 10);
        ctx.restore();
        return;
      }

      if (node.kind === 'hub') {
        // Planned Core Router box silhouette
        ctx.fillStyle = 'rgba(13, 21, 38, 0.72)';
        ctx.strokeStyle = `${node.color}48`;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.roundRect(x - 10, y - 8, 20, 16, 3);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        return;
      }

      // Compact Locked Expansion Bay (44px tall — fits all 8 clients cleanly with zero overlap!)
      if (node.contractId) {
        const def = CONTRACT_DEFS[node.contractId];
        const check = canSignContract(state, node.contractId);
        const isReady = check.ok;
        const isHovered = hoveredLockedBay === node.contractId;
        const pulse = isReady ? 0.65 + 0.35 * Math.sin(now * 0.006) : 1;

        const bx = x - 76;
        const by = y - 22;
        const bw = 152;
        const bh = 44;

        ctx.fillStyle = isHovered
          ? 'rgba(20, 34, 62, 0.95)'
          : isReady
            ? 'rgba(14, 28, 52, 0.92)'
            : 'rgba(10, 17, 34, 0.84)';
        ctx.strokeStyle = isReady
          ? `rgba(52, 211, 153, ${0.55 + pulse * 0.45})`
          : isHovered
            ? def.color
            : `${def.color}77`;
        ctx.lineWidth = isReady || isHovered ? 1.8 : 1.3;
        ctx.setLineDash(isReady ? [] : [5, 4]);
        if (isReady || isHovered) {
          ctx.shadowColor = isReady ? '#34d399' : def.color;
          ctx.shadowBlur = isHovered ? 12 : 7;
        }
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 6);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.shadowBlur = 0;

        // Top line: Client Name
        const shortName = def.name.length > 18 ? `${def.name.slice(0, 17)}…` : def.name;
        ctx.font = '700 8.5px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillStyle = isReady ? '#6ee7b7' : '#e2e8f0';
        ctx.fillText(isReady ? `⚡ ${shortName}` : `🔒 ${shortName}`, bx + 7, by + 14);

        // Second line: Ready / Requirement
        ctx.font = '700 7.5px "JetBrains Mono", ui-monospace, monospace';
        ctx.fillStyle = isReady ? '#34d399' : def.color;
        const statusText = isReady
          ? `SIGN SLA · $${formatMoney(def.signCost)}`
          : `T${def.tierRequired} · $${formatMoney(def.signCost)}${def.requiredCert ? ' · CERT' : ''}`;
        ctx.fillText(statusText, bx + 7, by + 27);

        // Third line: Retainer & VLAN
        ctx.font = '600 7px "JetBrains Mono", ui-monospace, monospace';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(`+$${def.retainerPerSec}/s · ${def.vlanTag}`, bx + 7, by + 38);

        ctx.restore();
        return;
      }

      ctx.restore();
      return;
    }

    if (node.kind === 'ingress') {
      // Authentic BGP Edge Carrier Router Chassis
      ctx.fillStyle = '#0b1528';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.shadowColor = 'rgba(56, 189, 248, 0.45)';
      ctx.shadowBlur = 11;
      ctx.beginPath();
      ctx.roundRect(x - 38, y - 22, 76, 44, 5);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Metallic rack ears
      ctx.fillStyle = '#334155';
      ctx.fillRect(x - 42, y - 16, 4, 32);
      ctx.fillRect(x + 38, y - 16, 4, 32);

      // Top faceplate strip + BGP router title
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.fillRect(x - 36, y - 20, 72, 13);
      ctx.fillStyle = '#e0f2fe';
      ctx.font = '800 8px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(node.label, x, y - 10.5);

      // Twin SFP+ optical transceiver ports + blinking RX/TX LEDs
      for (let p = 0; p < 4; p += 1) {
        const px = x - 28 + p * 15;
        ctx.fillStyle = '#020617';
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1;
        ctx.fillRect(px, y - 2, 11, 8);
        ctx.strokeRect(px, y - 2, 11, 8);

        const blink = Math.floor(now / 180 + p * 3 + y) % 3 !== 0;
        ctx.fillStyle = blink ? (p % 2 === 0 ? '#34d399' : '#38bdf8') : '#1e293b';
        ctx.fillRect(px + 2, y - 5, 3, 2);
      }

      // ASN + BGP UP tag
      ctx.fillStyle = '#34d399';
      ctx.font = '700 7px "JetBrains Mono", monospace';
      ctx.fillText(`${node.subLabel ?? 'AS64512'} · BGP`, x, y + 17);
    } else if (node.kind === 'hub') {
      // Authentic Core L3 Switch / BGP Router Node (NOT a plain circle!)
      ctx.fillStyle = '#0c162b';
      ctx.strokeStyle = node.color;
      ctx.lineWidth = 1.9;
      ctx.shadowColor = node.color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.roundRect(x - 16, y - 11, 32, 22, 4);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // 4-way L3 routing crossbar arrows inside router
      ctx.strokeStyle = node.color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x - 9, y - 2);
      ctx.lineTo(x + 9, y - 2);
      ctx.moveTo(x + 6, y - 5);
      ctx.lineTo(x + 9, y - 2);
      ctx.lineTo(x + 6, y + 1);
      ctx.moveTo(x - 6, y - 5);
      ctx.lineTo(x - 9, y - 2);
      ctx.lineTo(x - 6, y + 1);
      ctx.stroke();

      // Blinking router port LEDs along bottom bezel
      for (let i = 0; i < 4; i += 1) {
        const activeLed = Math.floor(now / 210 + i * 2 + x) % 2 === 0;
        ctx.fillStyle = activeLed ? '#34d399' : '#334155';
        ctx.fillRect(x - 10 + i * 6, y + 4, 3.5, 2.5);
      }

      // Router hostname + CIDR subnet tag
      ctx.font = '700 7.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'center';
      ctx.fillText(node.label, x, y + 21);
      if (node.subLabel) {
        ctx.font = '600 6.5px "JetBrains Mono", monospace';
        ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
        ctx.fillText(node.subLabel, x, y + 29);
      }
    } else {
      // Active Client Infrastructure Datacenter Server Rack Cabinet!
      const hitColor = node.hitFlash > 0 ? '#ef4444' : node.color;
      const rw = 42;
      const rh = 34;

      // Ambient glow behind rack
      ctx.fillStyle = `${hitColor}18`;
      ctx.beginPath();
      ctx.roundRect(x - rw / 2 - 7, y - rh / 2 - 5, rw + 14, rh + 10, 8);
      ctx.fill();

      // Rack cabinet outer shell
      ctx.fillStyle = node.hitFlash > 0 ? 'rgba(239, 68, 68, 0.32)' : '#0a1426';
      ctx.strokeStyle = hitColor;
      ctx.lineWidth = 2.1;
      ctx.shadowColor = hitColor;
      ctx.shadowBlur = node.hitFlash > 0 ? 16 : 9;
      ctx.beginPath();
      ctx.roundRect(x - rw / 2, y - rh / 2, rw, rh, 5);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // 3 stacked 1U server blades with vent slots & blinking rack LEDs!
      for (let b = 0; b < 3; b += 1) {
        const by = y - 12 + b * 9;
        ctx.fillStyle = '#14223b';
        ctx.fillRect(x - 16, by, 32, 6.5);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(x - 16, by, 32, 6.5);

        // Intake grill ticks
        ctx.fillStyle = '#334155';
        for (let v = 0; v < 4; v += 1) {
          ctx.fillRect(x - 13 + v * 4, by + 2, 2.2, 2.5);
        }

        // Blinking Server Rack LEDs (power + NIC activity)
        const blinkA = Math.floor(now / 170 + b * 5 + y) % 3 !== 0;
        const blinkB = Math.floor(now / 280 + b * 7 + x) % 2 === 0;
        ctx.fillStyle = node.hitFlash > 0 ? '#ef4444' : blinkA ? '#34d399' : '#064e3b';
        ctx.fillRect(x + 7, by + 2, 3, 2.5);
        ctx.fillStyle = blinkB ? '#38bdf8' : '#1e293b';
        ctx.fillRect(x + 11.5, by + 2, 3, 2.5);
      }

      // Shield health bar directly across top of rack cabinet
      if (node.maxShield > 0) {
        const shieldPct = Math.max(0, Math.min(1, node.shield / node.maxShield));
        ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
        ctx.fillRect(x - rw / 2, y - rh / 2 - 5, rw, 3.2);
        ctx.fillStyle = shieldPct > 0.35 ? '#2dd4bf' : '#f59e0b';
        ctx.fillRect(x - rw / 2, y - rh / 2 - 5, rw * shieldPct, 3.2);
      }

      // Crisp client label below cabinet
      ctx.font = '700 8px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = state.slaUptime < 60 ? '#fca5a5' : '#f1f5f9';
      ctx.textAlign = 'center';
      const displayLabel =
        node.id === 'srv-local_cafe'
          ? 'Cafe POS'
          : node.label.length > 15
            ? `${node.label.slice(0, 14)}…`
            : node.label;
      ctx.fillText(displayLabel, x, y + rh / 2 + 10);
    }

    ctx.restore();
  }

  private drawTowerRange(
    ctx: CanvasRenderingContext2D,
    tower: Tower,
    state: GameEngine['state'],
    selected: boolean
  ): void {
    const def = TOWER_DEFS[tower.type];
    const stats = getEffectiveTowerStats(tower, state);
    ctx.save();
    ctx.fillStyle = selected ? `${def.color}1e` : `${def.color}10`;
    ctx.strokeStyle = selected ? `${def.color}cc` : `${def.color}77`;
    ctx.lineWidth = selected ? 1.8 : 1.4;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.arc(tower.pos.x, tower.pos.y, stats.range, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawPlacementPreview(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    type: TowerType,
    pos: Vec2,
    shiftHeld: boolean,
    now: number
  ): void {
    const def = TOWER_DEFS[type];
    const check = engine.canPlaceTowerAt(pos);
    const existingCount = engine.state.towers.filter((t) => t.type === type).length;
    const cost = getTowerCost(type, existingCount);
    const canAfford = engine.state.cash >= cost;
    const valid = check.valid && canAfford;

    ctx.save();

    if (type === 'quantum') {
      for (const node of engine.state.nodes) {
        if (node.kind === 'server' && node.active) {
          if (Math.hypot(pos.x - node.pos.x, pos.y - node.pos.y) <= def.range + 45) {
            ctx.strokeStyle = '#2dd4bf';
            ctx.lineWidth = 2;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(pos.x, pos.y);
            ctx.lineTo(node.pos.x, node.pos.y);
            ctx.stroke();
          }
        }
      }
    } else if (type === 'siem_soar') {
      for (const other of engine.state.towers) {
        if (other.type === 'siem_soar') continue;
        if (Math.hypot(pos.x - other.pos.x, pos.y - other.pos.y) <= def.range) {
          ctx.strokeStyle = '#60a5fa';
          ctx.lineWidth = 1.8;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(pos.x, pos.y);
          ctx.lineTo(other.pos.x, other.pos.y);
          ctx.stroke();
        }
      }
    }

    ctx.fillStyle = valid ? `${def.color}20` : 'rgba(239, 68, 68, 0.16)';
    ctx.strokeStyle = valid ? def.color : '#ef4444';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, def.range, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    // Render authentic hardware silhouette as ghost preview
    ctx.globalAlpha = valid ? 0.88 : 0.55;
    this.drawHardwareChassis(ctx, type, pos.x, pos.y, 0, 0, now, valid ? def.color : '#ef4444');
    ctx.globalAlpha = 1;

    // Floating placement label
    const suffix = shiftHeld && valid ? ' [MULTI]' : '';
    const label = !check.valid
      ? (check.reason ?? 'BLOCKED').toUpperCase()
      : !canAfford
        ? `NEED $${formatMoney(cost)}`
        : `${def.shortName.toUpperCase()} · $${formatMoney(cost)}${suffix}`;
    ctx.font = '700 9.5px "JetBrains Mono", monospace';
    const textW = ctx.measureText(label).width + 14;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.92)';
    ctx.strokeStyle = valid ? def.color : '#ef4444';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(pos.x - textW / 2, pos.y - 42, textW, 18, 5);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = valid ? '#f8fafc' : '#fca5a5';
    ctx.fillText(label, pos.x, pos.y - 29.5);
    ctx.restore();
  }

  private drawZapReticle(
    ctx: CanvasRenderingContext2D,
    packets: Packet[],
    hoverPos: Vec2,
    now: number
  ): void {
    let locked: Packet | null = null;
    let bestDist = Infinity;
    for (const pkt of packets) {
      if (!pkt.isThreat) continue;
      const d = Math.hypot(pkt.pos.x - hoverPos.x, pkt.pos.y - hoverPos.y);
      if (d <= 46 + pkt.radius && d < bestDist) {
        bestDist = d;
        locked = pkt;
      }
    }
    if (!locked) return;

    ctx.save();
    const spin = now * 0.005;
    ctx.translate(locked.pos.x, locked.pos.y);
    ctx.rotate(spin);
    ctx.strokeStyle = '#38bdf8';
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 8;
    ctx.lineWidth = 2;
    const r = locked.radius + 10;
    for (let i = 0; i < 4; i += 1) {
      const start = (Math.PI / 2) * i + 0.25;
      ctx.beginPath();
      ctx.arc(0, 0, r, start, start + 0.9);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawHardwareChassis(
    ctx: CanvasRenderingContext2D,
    type: TowerType,
    x: number,
    y: number,
    angle: number,
    pulsePhase: number,
    now: number,
    overrideColor?: string
  ): void {
    const def = TOWER_DEFS[type];
    const col = overrideColor ?? def.color;
    const t = now * 0.001;

    ctx.save();
    ctx.translate(x, y);

    if (type === 'firewall') {
      // 1. Packet Filter Firewall: 1U Rackmount Chassis + metallic rails + brick/shield faceplate + twin SFP+ jacks + status LEDs + scan pulse
      // Rackmount metallic rails / ears
      ctx.fillStyle = '#475569';
      ctx.fillRect(-22, -9, 4, 18);
      ctx.fillRect(18, -9, 4, 18);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(-21, -7, 2, 2);
      ctx.fillRect(-21, 5, 2, 2);
      ctx.fillRect(19, -7, 2, 2);
      ctx.fillRect(19, 5, 2, 2);

      // 1U chassis body
      ctx.fillStyle = '#0c172c';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.shadowColor = col;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.roundRect(-18, -11, 36, 22, 4);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Brick / Shield faceplate pattern on left-center
      ctx.fillStyle = `${col}33`;
      ctx.fillRect(-15, -7, 15, 14);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-15, -2);
      ctx.lineTo(0, -2);
      ctx.moveTo(-15, 3);
      ctx.lineTo(0, 3);
      ctx.moveTo(-10, -7);
      ctx.lineTo(-10, -2);
      ctx.moveTo(-5, -2);
      ctx.lineTo(-5, 3);
      ctx.moveTo(-10, 3);
      ctx.lineTo(-10, 7);
      ctx.stroke();

      // Twin SFP+ fiber jacks on right
      for (const fy of [-6, 1]) {
        ctx.fillStyle = '#020617';
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1;
        ctx.fillRect(3, fy, 7, 5);
        ctx.strokeRect(3, fy, 7, 5);
        ctx.fillStyle = col;
        ctx.fillRect(4.5, fy + 1.5, 4, 2);
      }

      // 3 Blinking status LEDs
      const ledColors = ['#34d399', '#38bdf8', '#f59e0b'];
      for (let i = 0; i < 3; i += 1) {
        const on = Math.floor(t * 5 + i * 2) % 2 === 0 || i === 0;
        ctx.fillStyle = on ? ledColors[i]! : '#1e293b';
        ctx.fillRect(12.5, -6 + i * 5, 3, 2.5);
      }

      // Animated packet-scan vertical laser bar
      const scanX = -15 + ((t * 28 + pulsePhase * 4) % 30);
      ctx.strokeStyle = '#bae6fd';
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(scanX, -9);
      ctx.lineTo(scanX, 9);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (type === 'ids') {
      // 2. DPI IDS Appliance: Optical Deep-Packet Tap + mini oscilloscope waveform + twin RF antennae + blue/violet scanner beam
      // Rotating optical scanner beam behind appliance
      const sweepAngle = (t * 2.2 + pulsePhase) % (Math.PI * 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 27, sweepAngle, sweepAngle + 0.72);
      ctx.closePath();
      ctx.fill();

      // Twin RF / telemetry antennae
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-11, -11);
      ctx.lineTo(-14, -20);
      ctx.moveTo(11, -11);
      ctx.lineTo(14, -20);
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(-14, -20, 2.2, 0, Math.PI * 2);
      ctx.arc(14, -20, 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Optical Tap chassis
      ctx.fillStyle = '#110f29';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.shadowColor = col;
      ctx.shadowBlur = 9;
      ctx.beginPath();
      ctx.roundRect(-17, -12, 34, 24, 5);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Mini recessed oscilloscope screen
      ctx.fillStyle = '#030712';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
      ctx.lineWidth = 1;
      ctx.fillRect(-13, -8, 26, 13);
      ctx.strokeRect(-13, -8, 26, 13);

      // Live animated oscilloscope packet waveform trace
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let px = -12; px <= 12; px += 2) {
        const wy = -1.5 + Math.sin(px * 0.55 + t * 8) * 3.8 * Math.cos(px * 0.22 - t * 3);
        if (px === -12) ctx.moveTo(px, wy);
        else ctx.lineTo(px, wy);
      }
      ctx.stroke();

      // Optical tap status LEDs along bottom
      ctx.fillStyle = '#c084fc';
      ctx.fillRect(-11, 7, 5, 2.2);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(-3, 7, 5, 2.2);
      ctx.fillStyle = Math.floor(t * 6) % 2 === 0 ? '#38bdf8' : '#1e293b';
      ctx.fillRect(6, 7, 5, 2.2);
    } else if (type === 'honeypot') {
      // 3. Honeypot Decoy Rack: Twin-blade Bait Server Rack + database cylinder emblem + pulsing amber beacons + magnetic lure arcs
      // Radiating magnetic lure arcs
      for (let ring = 0; ring < 2; ring += 1) {
        const r = 18 + ((t * 18 + ring * 8) % 15);
        const alpha = Math.max(0, 1 - (r - 18) / 15) * 0.48;
        ctx.strokeStyle = `rgba(245, 158, 11, ${alpha})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, r, -0.8, 0.8);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, r, Math.PI - 0.8, Math.PI + 0.8);
        ctx.stroke();
      }

      // Twin-blade vertical decoy rack enclosure
      ctx.fillStyle = '#1b1407';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.shadowColor = col;
      ctx.shadowBlur = 9;
      ctx.beginPath();
      ctx.roundRect(-15, -14, 30, 28, 4);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Twin bait server blade divider
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-14, 0);
      ctx.lineTo(14, 0);
      ctx.stroke();

      // Database cylinder emblem in center
      ctx.fillStyle = '#2b1d07';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.4;
      ctx.fillRect(-7, -6, 14, 12);
      ctx.beginPath();
      ctx.ellipse(0, -6, 7, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-7, -6);
      ctx.lineTo(-7, 6);
      ctx.moveTo(7, -6);
      ctx.lineTo(7, 6);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, 6, 7, 2.8, 0, 0, Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, 0, 7, 2.4, 0, 0, Math.PI);
      ctx.stroke();

      // Pulsing amber decoy beacons on top corners
      const beaconGlow = 0.5 + 0.5 * Math.sin(t * 7);
      ctx.fillStyle = `rgba(251, 191, 36, ${0.4 + beaconGlow * 0.6})`;
      ctx.beginPath();
      ctx.arc(-11, -11, 2.6, 0, Math.PI * 2);
      ctx.arc(11, -11, 2.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'waf') {
      // 4. WAF Burst Scrubber: Multi-port Reverse-Proxy Load Balancer stack + dual cooling fan rotors + HTTP/L7 badge + shockwave ring
      const shock = 19 + ((t * 14) % 10);
      ctx.strokeStyle = `rgba(251, 113, 133, ${Math.max(0, 1 - (shock - 19) / 10) * 0.35})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, shock, 0, Math.PI * 2);
      ctx.stroke();

      // Multi-port load balancer chassis
      ctx.fillStyle = '#1f0d18';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.shadowColor = col;
      ctx.shadowBlur = 9;
      ctx.beginPath();
      ctx.roundRect(-19, -12, 38, 24, 5);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Dual spinning cooling fan rotors (left & right)
      for (const fx of [-11.5, 11.5]) {
        ctx.save();
        ctx.translate(fx, -1);
        ctx.fillStyle = '#090710';
        ctx.strokeStyle = 'rgba(251, 113, 133, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.rotate(t * 7 * (fx < 0 ? 1 : -1));
        ctx.strokeStyle = '#fda4af';
        ctx.lineWidth = 1.4;
        for (let b = 0; b < 4; b += 1) {
          ctx.rotate(Math.PI / 2);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(4.2, 0);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Central HTTP / L7 badge
      ctx.fillStyle = '#be123c';
      ctx.beginPath();
      ctx.roundRect(-6.5, -8, 13, 11, 2.5);
      ctx.fill();
      ctx.fillStyle = '#fff1f2';
      ctx.font = '800 7px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('L7', 0, 0);

      // Multi-port RJ45 / SFP bar along bottom
      for (let p = 0; p < 5; p += 1) {
        ctx.fillStyle = Math.floor(t * 5 + p) % 2 === 0 ? '#fb7185' : '#475569';
        ctx.fillRect(-13 + p * 6, 6.5, 3.6, 2.8);
      }
    } else if (type === 'quantum') {
      // 5. Quantum Zero-Trust Core: Cryogenic Hex Server Tower + counter-rotating fiber coils + coherent core
      // Outer counter-rotating optical fiber coils
      ctx.save();
      ctx.rotate(t * 1.4);
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, 21, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.rotate(-t * 2.1);
      ctx.strokeStyle = 'rgba(153, 246, 228, 0.45)';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, 17, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Cryogenic Hex Server Tower body
      ctx.fillStyle = '#071d22';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.2;
      ctx.shadowColor = col;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        const hx = Math.cos(a) * 15;
        const hy = Math.sin(a) * 15;
        if (i === 0) ctx.moveTo(hx, hy);
        else ctx.lineTo(hx, hy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Inner cryogenic cooling ribs + coherent laser core
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.6)';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 3; i += 1) {
        const a = (Math.PI / 3) * i;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * -11, Math.sin(a) * -11);
        ctx.lineTo(Math.cos(a) * 11, Math.sin(a) * 11);
        ctx.stroke();
      }
      ctx.fillStyle = '#99f6e4';
      ctx.beginPath();
      ctx.arc(0, 0, 4.5 + Math.sin(t * 5) * 0.9, 0, Math.PI * 2);
      ctx.fill();

      // Directional coherent emitter tip
      ctx.strokeStyle = '#ccfbf1';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * 5, Math.sin(angle) * 5);
      ctx.lineTo(Math.cos(angle) * 15, Math.sin(angle) * 15);
      ctx.stroke();
    } else if (type === 'bgp_scrubber') {
      // 6. BGP Anycast Scrubbing Node: Carrier Border Router chassis + 3x4 BGP routing-table LED matrix + fiber uplinks
      ctx.fillStyle = '#071b16';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.shadowColor = col;
      ctx.shadowBlur = 9;
      ctx.beginPath();
      ctx.roundRect(-20, -12, 40, 24, 4);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Left carrier uplink ports (twin optical jacks)
      ctx.fillStyle = '#020617';
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 1;
      ctx.fillRect(-17, -8, 7, 6);
      ctx.strokeRect(-17, -8, 7, 6);
      ctx.fillRect(-17, 2, 7, 6);
      ctx.strokeRect(-17, 2, 7, 6);

      // Animated 3x4 BGP Routing-Table LED Matrix in center-right
      for (let row = 0; row < 3; row += 1) {
        for (let colIdx = 0; colIdx < 4; colIdx += 1) {
          const phase = Math.floor(t * 6 + row * 3 + colIdx * 5) % 4;
          ctx.fillStyle =
            phase === 0
              ? '#34d399'
              : phase === 1
                ? '#38bdf8'
                : phase === 2
                  ? '#f59e0b'
                  : '#14332a';
          ctx.fillRect(-6 + colIdx * 6, -8 + row * 6, 4, 3.6);
        }
      }

      // Micro BGP tag
      ctx.fillStyle = '#a7f3d0';
      ctx.font = '800 6.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('BGP', -13.5, 1.2);
    } else if (type === 'siem_soar') {
      // 7. SIEM / SOAR Orchestrator: Dual-Screen SOC Command Console node + live telemetry charts
      // Console desk base
      ctx.fillStyle = '#0b1730';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.shadowColor = col;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.roundRect(-20, -13, 40, 26, 5);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Left Monitor Screen (live IOC bar chart)
      ctx.fillStyle = '#020617';
      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = 1;
      ctx.fillRect(-17, -10, 15, 13);
      ctx.strokeRect(-17, -10, 15, 13);
      for (let b = 0; b < 4; b += 1) {
        const h = 3 + Math.abs(Math.sin(t * 4 + b * 1.4)) * 7;
        ctx.fillStyle = b === 2 ? '#34d399' : '#38bdf8';
        ctx.fillRect(-15.2 + b * 3.3, 2 - h, 2.2, h);
      }

      // Right Monitor Screen (live alert radar / trace)
      ctx.fillStyle = '#020617';
      ctx.strokeStyle = '#38bdf8';
      ctx.fillRect(2, -10, 15, 13);
      ctx.strokeRect(2, -10, 15, 13);
      ctx.strokeStyle = '#6ee7b7';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(4, -3);
      ctx.lineTo(7, -6);
      ctx.lineTo(10, -2);
      ctx.lineTo(13, -7 + Math.sin(t * 6) * 2);
      ctx.lineTo(15.5, -4);
      ctx.stroke();

      // Console keyboard/orchestrator bar at bottom
      ctx.fillStyle = '#1e3a5f';
      ctx.fillRect(-14, 6, 28, 4.5);
      ctx.fillStyle = Math.floor(t * 4) % 2 === 0 ? '#60a5fa' : '#34d399';
      ctx.fillRect(-12, 7.2, 6, 2);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(6, 7.2, 6, 2);
    }

    ctx.restore();
  }

  private drawTower(
    ctx: CanvasRenderingContext2D,
    tower: Tower,
    siemBuffed: boolean,
    selected: boolean,
    hovered: boolean,
    now: number
  ): void {
    const def = TOWER_DEFS[tower.type];
    const { x, y } = tower.pos;
    ctx.save();

    if (selected || hovered) {
      ctx.strokeStyle = selected ? '#ffffff' : 'rgba(226, 232, 240, 0.65)';
      ctx.lineWidth = selected ? 2.1 : 1.4;
      ctx.beginPath();
      ctx.roundRect(x - 25, y - 19, 50, 38, 8);
      ctx.stroke();
    }

    // Draw the distinct hardware icon!
    this.drawHardwareChassis(ctx, tower.type, x, y, tower.angle, tower.pulsePhase, now);

    // Upgrade level pips (Lv.1 -> Lv.5) along top edge
    const pipStartX = x - ((MAX_TOWER_LEVEL - 1) * 5) / 2;
    for (let lvl = 1; lvl <= MAX_TOWER_LEVEL; lvl += 1) {
      ctx.fillStyle = lvl <= tower.level ? def.color : 'rgba(30, 41, 59, 0.9)';
      ctx.fillRect(pipStartX + (lvl - 1) * 5 - 1.5, y - 17, 3, 2.5);
    }

    // Level badge
    ctx.fillStyle = '#020617';
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.roundRect(x + 11, y + 7, 16, 12, 3.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 8px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`L${tower.level}`, x + 19, y + 15.8);

    // SIEM +22% Fire-Rate Buff indicator pill
    if (siemBuffed) {
      ctx.fillStyle = 'rgba(37, 99, 235, 0.92)';
      ctx.strokeStyle = '#93c5fd';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.roundRect(x - 24, y + 7, 22, 11, 3.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#eff6ff';
      ctx.font = '800 6.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('⚡22%', x - 13, y + 15);
    }

    ctx.restore();
  }

  private drawLightningPath(
    ctx: CanvasRenderingContext2D,
    from: Vec2,
    to: Vec2,
    seed: number
  ): void {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    if (length < 4) return;

    const segments = Math.max(4, Math.min(10, Math.floor(length / 28)));
    const nx = -dy / length;
    const ny = dx / length;
    const rand = seededRand(seed);

    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    for (let i = 1; i < segments; i += 1) {
      const t = i / segments;
      const jitter = (rand() - 0.5) * Math.min(26, length * 0.14);
      ctx.lineTo(from.x + dx * t + nx * jitter, from.y + dy * t + ny * jitter);
    }
    ctx.lineTo(to.x, to.y);
  }

  private drawBeams(ctx: CanvasRenderingContext2D, state: GameEngine['state']): void {
    for (const b of state.beams) {
      const alpha = Math.max(0, b.ttl / b.maxTtl);
      ctx.save();
      ctx.globalAlpha = alpha;

      if (b.kind === 'aoe' || b.kind === 'bgp' || (b.kind === 'zap' && (b.radius ?? 0) > 0)) {
        const ringRadius = (b.radius ?? 45) * (1.18 - alpha * 0.5);
        ctx.strokeStyle = b.color;
        ctx.fillStyle = `${b.color}20`;
        ctx.lineWidth = b.kind === 'bgp' ? 2.4 : b.kind === 'zap' ? 2.2 : 2.6;
        if (b.kind === 'bgp') {
          ctx.setLineDash([8, 4]);
        }
        ctx.beginPath();
        ctx.arc(b.to.x, b.to.y, Math.max(4, ringRadius), 0, Math.PI * 2);
        if (b.kind === 'aoe' || b.kind === 'bgp') ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (b.from.x !== b.to.x || b.from.y !== b.to.y) {
        if (b.kind === 'zap') {
          const seed = b.seed ?? 1337;
          ctx.strokeStyle = b.color;
          ctx.shadowColor = b.color;
          ctx.shadowBlur = 14;
          ctx.lineWidth = b.width + 1.4;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          this.drawLightningPath(ctx, b.from, b.to, seed);
          ctx.stroke();

          ctx.strokeStyle = '#ffffff';
          ctx.shadowBlur = 4;
          ctx.lineWidth = Math.max(1.2, b.width * 0.45);
          this.drawLightningPath(ctx, b.from, b.to, seed);
          ctx.stroke();
        } else {
          ctx.strokeStyle = b.color;
          ctx.shadowColor = b.color;
          ctx.shadowBlur = 9;
          ctx.lineWidth = b.width;
          if (b.kind === 'honeypot' || b.kind === 'shield' || b.kind === 'bgp' || b.kind === 'siem') {
            ctx.setLineDash([4, 4]);
          }
          ctx.beginPath();
          ctx.moveTo(b.from.x, b.from.y);
          ctx.lineTo(b.to.x, b.to.y);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  private drawPacketTrail(ctx: CanvasRenderingContext2D, pkt: Packet, isStealthed: boolean): void {
    if (pkt.trail.length === 0) return;
    const points = [...pkt.trail, pkt.pos];
    if (points.length < 2) return;

    ctx.save();
    const baseAlpha = isStealthed ? 0.14 : pkt.isBoss ? 0.5 : 0.34;
    ctx.lineCap = 'round';
    for (let i = 1; i < points.length; i += 1) {
      const prev = points[i - 1]!;
      const curr = points[i]!;
      const frac = i / points.length;
      ctx.globalAlpha = baseAlpha * frac;
      ctx.strokeStyle = pkt.isThreat ? pkt.color : '#34d399';
      ctx.lineWidth = Math.max(1.3, pkt.radius * (pkt.isBoss ? 0.72 : 0.55) * frac);
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(curr.x, curr.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawPacket(ctx: CanvasRenderingContext2D, pkt: Packet, now: number): void {
    const isStealthed = pkt.isThreat && pkt.stealth && !pkt.revealed;
    this.drawPacketTrail(ctx, pkt, isStealthed);

    ctx.save();
    const { x, y } = pkt.pos;

    if (!pkt.isThreat) {
      // Legitimate traffic: sleek glowing emerald TCP/TLS Frame with checksum chevron
      ctx.translate(x, y);
      ctx.rotate(pkt.heading);
      ctx.fillStyle = '#064e3b';
      ctx.strokeStyle = '#34d399';
      ctx.shadowColor = '#34d399';
      ctx.shadowBlur = 9;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(-8.5, -5.2, 17, 10.4, 2.5);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Header band + bright checksum chevron »
      ctx.fillStyle = '#34d399';
      ctx.fillRect(-7, -3.5, 3, 7);
      ctx.strokeStyle = '#ecfdf5';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-1, -2.8);
      ctx.lineTo(2.2, 0);
      ctx.lineTo(-1, 2.8);
      ctx.moveTo(2.5, -2.8);
      ctx.lineTo(5.7, 0);
      ctx.lineTo(2.5, 2.8);
      ctx.stroke();
      ctx.restore();
      return;
    }

    ctx.globalAlpha = isStealthed ? 0.3 + Math.sin(now * 0.016 + pkt.id) * 0.12 : 1;
    const fillCol = pkt.hitFlash > 0 ? '#ffffff' : pkt.color;
    const r = pkt.radius;

    if (pkt.isBoss) {
      // Boss APT / Nation-State: Heavy armored Multi-Segment C2 Command Carrier with orbiting beacon rings!
      const orbitA = now * 0.004;
      ctx.save();
      ctx.translate(x, y);
      // Orbiting beacon rings
      ctx.strokeStyle = `${pkt.color}bb`;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, r + 9, orbitA, orbitA + Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r + 13, -orbitA * 1.3, -orbitA * 1.3 + Math.PI * 1.1);
      ctx.stroke();
      ctx.setLineDash([]);

      // Orbiting C2 beacon nodes
      for (let b = 0; b < 2; b += 1) {
        const ba = orbitA + b * Math.PI;
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(Math.cos(ba) * (r + 9), Math.sin(ba) * (r + 9), 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.rotate(pkt.heading);
      ctx.shadowColor = pkt.color;
      ctx.shadowBlur = 18;
      // Rear, Mid, and Nose armored C2 segments
      ctx.fillStyle = '#18071c';
      ctx.strokeStyle = fillCol;
      ctx.lineWidth = 2.2;
      // Rear thruster pod
      ctx.beginPath();
      ctx.roundRect(-22, -8, 10, 16, 2);
      ctx.fill();
      ctx.stroke();
      // Mid command hull
      ctx.beginPath();
      ctx.roundRect(-10, -11, 16, 22, 3);
      ctx.fill();
      ctx.stroke();
      // Armored nose wedge
      ctx.beginPath();
      ctx.moveTo(8, -9);
      ctx.lineTo(22, 0);
      ctx.lineTo(8, 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Core beacon + C2 stripe
      ctx.shadowBlur = 0;
      ctx.fillStyle = fillCol;
      ctx.fillRect(-6, -5, 8, 10);
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(-2, 0, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (pkt.kind === 'ddos') {
      // DDoS Flood: Jagged crimson SYN-Burst Cluster
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(pkt.heading);
      ctx.fillStyle = fillCol;
      ctx.shadowColor = pkt.color;
      ctx.shadowBlur = 10;

      // Triple jagged SYN burst chevrons in tight cluster
      const offsets: Array<[number, number, number]> = [
        [3.5, 0, 1.0],
        [-3.5, -5.2, 0.72],
        [-3.5, 5.2, 0.72],
      ];
      for (const [ox, oy, sc] of offsets) {
        ctx.beginPath();
        ctx.moveTo(ox + 7 * sc, oy);
        ctx.lineTo(ox - 5 * sc, oy - 4.8 * sc);
        ctx.lineTo(ox - 1.5 * sc, oy);
        ctx.lineTo(ox - 5 * sc, oy + 4.8 * sc);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    } else if (pkt.kind === 'sqli') {
      // SQLi / Exploit: Amber Injected Bracket Frame (<>)
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = '#241404';
      ctx.strokeStyle = fillCol;
      ctx.shadowColor = pkt.color;
      ctx.shadowBlur = 10;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.roundRect(-10.5, -7.5, 21, 15, 3);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Crisp glowing < > injection brackets
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-2.5, -4);
      ctx.lineTo(-6.5, 0);
      ctx.lineTo(-2.5, 4);
      ctx.moveTo(2.5, -4);
      ctx.lineTo(6.5, 0);
      ctx.lineTo(2.5, 4);
      ctx.stroke();
      ctx.restore();
    } else if (pkt.kind === 'ransomware') {
      // Ransomware: Purple/Red Encrypted Padlock Payload Frame
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = '#230829';
      ctx.strokeStyle = fillCol;
      ctx.shadowColor = pkt.color;
      ctx.shadowBlur = 12;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-10, -8, 20, 18, 3.5);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Padlock shackle arch
      ctx.strokeStyle = '#fda4af';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -5, 4.5, Math.PI, 0);
      ctx.stroke();

      // Padlock body + crimson keyhole
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.roundRect(-6, -4, 12, 9.5, 2);
      ctx.fill();
      ctx.fillStyle = '#090210';
      ctx.beginPath();
      ctx.arc(0, 0.2, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-1, 1.2, 2, 3);
      ctx.restore();
    } else {
      // Stealth / Zero-Day: Flickering ghosted Hex Diamond with glitch outline
      const glitchX = Math.sin(now * 0.04 + pkt.id) > 0.65 ? 2.2 : 0;
      ctx.save();
      ctx.translate(x, y);
      ctx.shadowColor = pkt.color;
      ctx.shadowBlur = 12;

      // Glitch offset ghost outline
      if (glitchX !== 0) {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(glitchX, -r);
        ctx.lineTo(glitchX + r * 0.9, -r * 0.35);
        ctx.lineTo(glitchX + r * 0.9, r * 0.35);
        ctx.lineTo(glitchX, r);
        ctx.lineTo(glitchX - r * 0.9, r * 0.35);
        ctx.lineTo(glitchX - r * 0.9, -r * 0.35);
        ctx.closePath();
        ctx.stroke();
      }

      // Main Hex Diamond silhouette
      ctx.fillStyle = 'rgba(28, 10, 42, 0.85)';
      ctx.strokeStyle = fillCol;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.9, -r * 0.35);
      ctx.lineTo(r * 0.9, r * 0.35);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.9, r * 0.35);
      ctx.lineTo(-r * 0.9, -r * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner stealth diamond core
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.lineTo(4, 0);
      ctx.lineTo(0, 4);
      ctx.lineTo(-4, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Slow frost ring indicator
    if (pkt.slowTimer > 0) {
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(x, y, r + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // HP bar if damaged or boss
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    if (pkt.hp < pkt.maxHp || pkt.isBoss) {
      const barW = pkt.isBoss ? 42 : 24;
      const barH = pkt.isBoss ? 5 : 3.5;
      const pct = Math.max(0, pkt.hp / pkt.maxHp);
      ctx.fillStyle = 'rgba(2, 6, 23, 0.9)';
      ctx.fillRect(x - barW / 2, y - r - 12, barW, barH);
      ctx.fillStyle = pkt.isBoss ? '#facc15' : '#fb7185';
      ctx.fillRect(x - barW / 2, y - r - 12, barW * pct, barH);
    }

    ctx.restore();
  }
}
