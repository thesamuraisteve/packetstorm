import {
  CONTRACT_DEFS,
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
  { x: 185, y: 105, phase: 0.2 },
  { x: 315, y: 92, phase: 1.4 },
  { x: 525, y: 102, phase: 2.3 },
  { x: 725, y: 118, phase: 3.1 },
  { x: 215, y: 225, phase: 0.9 },
  { x: 350, y: 215, phase: 2.8 },
  { x: 645, y: 215, phase: 1.7 },
  { x: 755, y: 255, phase: 4.1 },
  { x: 200, y: 385, phase: 2.0 },
  { x: 335, y: 405, phase: 3.6 },
  { x: 615, y: 380, phase: 0.5 },
  { x: 745, y: 390, phase: 4.8 },
  { x: 240, y: 505, phase: 1.2 },
  { x: 420, y: 522, phase: 3.0 },
  { x: 690, y: 520, phase: 2.5 },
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
      if (Math.hypot(t.pos.x - worldPos.x, t.pos.y - worldPos.y) <= 22) {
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
        worldPos.x >= node.pos.x - 62 &&
        worldPos.x <= node.pos.x + 84 &&
        worldPos.y >= node.pos.y - 28 &&
        worldPos.y <= node.pos.y + 28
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

    // Rich deep-space NOC backdrop
    const bgGrad = ctx.createRadialGradient(
      this.cssWidth * 0.48,
      this.cssHeight * 0.5,
      30,
      this.cssWidth * 0.5,
      this.cssHeight * 0.5,
      Math.max(this.cssWidth, this.cssHeight) * 0.78
    );
    bgGrad.addColorStop(0, '#101d36');
    bgGrad.addColorStop(0.58, '#0a1224');
    bgGrad.addColorStop(1, '#050912');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    // World transform
    ctx.translate(this.offsetX, this.offsetY);
    ctx.scale(this.scale, this.scale);

    // Zone backdrops + glowing cyber-grid telemetry
    this.drawZoneBands(ctx);
    this.drawGrid(ctx);
    this.drawAmbientTelemetry(ctx, now);

    // Deployment arena border when placing a defense unit
    if (ui.placingType) {
      const def = TOWER_DEFS[ui.placingType];
      ctx.save();
      ctx.strokeStyle = `${def.color}66`;
      ctx.fillStyle = `${def.color}0a`;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.roundRect(
        PLAYFIELD_BOUNDS.minX - 10,
        PLAYFIELD_BOUNDS.minY - 8,
        PLAYFIELD_BOUNDS.maxX - PLAYFIELD_BOUNDS.minX + 20,
        PLAYFIELD_BOUNDS.maxY - PLAYFIELD_BOUNDS.minY + 16,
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

    // Fiber links (active neon lanes + stylized locked blueprints)
    this.drawLinks(ctx, state, ui, now);

    // Nodes (ingress, hubs, active client servers, stylized locked expansion bays)
    const hoveredLockedBay = !ui.placingType ? this.findLockedBayAt(ui.hoverWorldPos, state) : null;
    for (const node of state.nodes) {
      this.drawNode(ctx, node, state, hoveredLockedBay, now);
    }

    // Hovered tower range ring (soft) & Selected tower range ring (bright)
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

    // Placement ghost preview with lane & server coverage feedback
    if (ui.placingType && ui.hoverWorldPos) {
      this.drawPlacementPreview(ctx, engine, ui.placingType, ui.hoverWorldPos, ui.shiftHeld);
    }

    // Deployed towers
    for (const tower of state.towers) {
      const isSelected = tower.id === ui.selectedTowerId;
      const isHovered = hoveredTower?.id === tower.id;
      this.drawTower(ctx, tower, isSelected, isHovered, now);
    }

    // Beams, lightning arcs & AoE shockwaves
    this.drawBeams(ctx, state);

    // Packets & threats with glowing comet trails
    for (const pkt of state.packets) {
      this.drawPacket(ctx, pkt, now);
    }

    // Hover zap lock-on reticle when in Zap mode
    if (!ui.placingType && ui.hoverWorldPos && !hoveredTower) {
      this.drawZapReticle(ctx, state.packets, ui.hoverWorldPos, now);
    }

    // Particles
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

    // Crisp outlined floating bounty & event popups
    for (const ft of state.floatingTexts) {
      const alpha = Math.max(0, Math.min(1, (ft.ttl / ft.maxTtl) * 1.45));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${Math.round(12.5 * ft.scale)}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.94)';
      ctx.strokeText(ft.text, ft.pos.x, ft.pos.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.pos.x, ft.pos.y);
      ctx.restore();
    }

    // Paused overlay badge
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

    // High-contrast zone headers & live wave progress bar
    this.drawZoneHeaders(ctx, state);

    ctx.restore();
  }

  private drawZoneBands(ctx: CanvasRenderingContext2D): void {
    ctx.save();

    // Left: Internet Edge column
    const leftGrad = ctx.createLinearGradient(0, 0, 114, 0);
    leftGrad.addColorStop(0, 'rgba(14, 165, 233, 0.12)');
    leftGrad.addColorStop(1, 'rgba(14, 165, 233, 0.02)');
    ctx.fillStyle = leftGrad;
    ctx.fillRect(0, 38, 114, WORLD_HEIGHT - 48);

    // Right: Client Infrastructure column
    const rightGrad = ctx.createLinearGradient(836, 0, WORLD_WIDTH, 0);
    rightGrad.addColorStop(0, 'rgba(16, 185, 129, 0.02)');
    rightGrad.addColorStop(1, 'rgba(16, 185, 129, 0.11)');
    ctx.fillStyle = rightGrad;
    ctx.fillRect(836, 38, WORLD_WIDTH - 836, WORLD_HEIGHT - 48);

    // Vertical lane dividers
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(114, 40);
    ctx.lineTo(114, WORLD_HEIGHT - 14);
    ctx.moveTo(836, 40);
    ctx.lineTo(836, WORLD_HEIGHT - 14);
    ctx.stroke();

    ctx.restore();
  }

  private drawGrid(ctx: CanvasRenderingContext2D): void {
    ctx.save();

    // Subtle minor grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.032)';
    ctx.lineWidth = 1;
    for (let x = 20; x < WORLD_WIDTH; x += 20) {
      if (x % 80 === 0) continue;
      ctx.beginPath();
      ctx.moveTo(x, 40);
      ctx.lineTo(x, WORLD_HEIGHT - 14);
      ctx.stroke();
    }
    for (let y = 40; y < WORLD_HEIGHT; y += 20) {
      if (y % 80 === 0) continue;
      ctx.beginPath();
      ctx.moveTo(12, y);
      ctx.lineTo(WORLD_WIDTH - 12, y);
      ctx.stroke();
    }

    // Crisp major telemetry grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.095)';
    ctx.lineWidth = 1;
    for (let x = 80; x < WORLD_WIDTH; x += 80) {
      ctx.beginPath();
      ctx.moveTo(x, 40);
      ctx.lineTo(x, WORLD_HEIGHT - 14);
      ctx.stroke();
    }
    for (let y = 80; y < WORLD_HEIGHT; y += 80) {
      ctx.beginPath();
      ctx.moveTo(12, y);
      ctx.lineTo(WORLD_WIDTH - 12, y);
      ctx.stroke();
    }

    // Glowing + crosshairs at major intersections
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.22)';
    ctx.lineWidth = 1;
    for (let x = 160; x <= 800; x += 80) {
      for (let y = 80; y <= 560; y += 80) {
        ctx.beginPath();
        ctx.moveTo(x - 3.5, y);
        ctx.lineTo(x + 3.5, y);
        ctx.moveTo(x, y - 3.5);
        ctx.lineTo(x, y + 3.5);
        ctx.stroke();
      }
    }

    // Subtle sector coordinate labels along bottom edge
    ctx.font = '600 8px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.34)';
    ctx.textAlign = 'center';
    for (let i = 1; i <= 8; i += 1) {
      ctx.fillText(`SEC-0${i}`, 120 + i * 80, WORLD_HEIGHT - 4);
    }

    ctx.restore();
  }

  private drawAmbientTelemetry(ctx: CanvasRenderingContext2D, now: number): void {
    ctx.save();
    const t = now * 0.001;

    // Background circuit traces across defense lanes
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.11)';
    ctx.lineWidth = 1;
    for (const [i, j] of AMBIENT_TRACES) {
      const a = AMBIENT_NODES[i]!;
      const b = AMBIENT_NODES[j]!;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      // Traveling subtle telemetry pulse along trace
      const progress = (t * 0.22 + (i * 0.17 + j * 0.11)) % 1;
      const px = a.x + (b.x - a.x) * progress;
      const py = a.y + (b.y - a.y) * progress;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.26)';
      ctx.beginPath();
      ctx.arc(px, py, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Breathing fiber-optic background telemetry nodes
    for (const node of AMBIENT_NODES) {
      const pulse = 0.45 + 0.55 * Math.sin(t * 2.1 + node.phase);
      ctx.fillStyle = `rgba(56, 189, 248, ${0.14 + pulse * 0.18})`;
      ctx.beginPath();
      ctx.arc(node.x, node.y, 2.2 + pulse * 1.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(125, 211, 252, ${0.08 + pulse * 0.12})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(node.x, node.y, 5.5 + pulse * 2.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawZoneHeaders(ctx: CanvasRenderingContext2D, state: GameEngine['state']): void {
    ctx.save();
    ctx.font = '700 10px "JetBrains Mono", ui-monospace, monospace';

    // Top translucent strip
    ctx.fillStyle = 'rgba(5, 10, 22, 0.78)';
    ctx.fillRect(0, 0, WORLD_WIDTH, 34);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 34);
    ctx.lineTo(WORLD_WIDTH, 34);
    ctx.stroke();

    // Left: INTERNET EDGE
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'left';
    ctx.fillText('● INTERNET EDGE', 16, 21);

    // Center-left: DEFENSE LANES
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'left';
    ctx.fillText('DEFENSE LANES', 128, 21);

    // Center-right: Wave progression meter
    const wavePct = Math.max(0, Math.min(1, state.waveTimer / WAVE_DURATION));
    const secsLeft = Math.max(1, Math.ceil(WAVE_DURATION - state.waveTimer));
    const barX = 638;
    const barY = 12;
    const barW = 110;
    const barH = 10;

    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';
    ctx.fillText(`WAVE ${state.wave} · ${secsLeft}s`, barX - 8, 21);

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

    // Right: CLIENT INFRASTRUCTURE
    ctx.fillStyle = '#6ee7b7';
    ctx.textAlign = 'right';
    ctx.fillText('CLIENT INFRASTRUCTURE ●', WORLD_WIDTH - 16, 21);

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
        ctx.strokeStyle = canSign ? `${def.color}66` : `${def.color}36`;
        ctx.setLineDash([7, 7]);
        ctx.lineDashOffset = -(now * 0.014);
        ctx.lineWidth = canSign ? 2.0 : 1.5;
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

      // Outer fiber glow
      ctx.strokeStyle = isCoveredByPreview
        ? 'rgba(56, 189, 248, 0.38)'
        : `${to.color}28`;
      ctx.lineWidth = isCoveredByPreview ? 13 : 9.5;
      ctx.beginPath();
      ctx.moveTo(from.pos.x, from.pos.y);
      ctx.lineTo(to.pos.x, to.pos.y);
      ctx.stroke();

      // Core neon fiber line
      ctx.strokeStyle = isCoveredByPreview ? '#7dd3fc' : to.color;
      ctx.globalAlpha = isCoveredByPreview ? 0.96 : 0.78;
      ctx.lineWidth = isCoveredByPreview ? 3.2 : 2.5;
      ctx.beginPath();
      ctx.moveTo(from.pos.x, from.pos.y);
      ctx.lineTo(to.pos.x, to.pos.y);
      ctx.stroke();

      // Dual animated optical pulses traveling along fiber
      for (const phaseShift of [0, 0.5]) {
        const t = (link.pulseOffset + phaseShift) % 1;
        const px = from.pos.x + (to.pos.x - from.pos.x) * t;
        const py = from.pos.y + (to.pos.y - from.pos.y) * t;
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = '#f0f9ff';
        ctx.shadowColor = to.color;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(px, py, 2.8, 0, Math.PI * 2);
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
        // Standby IXP gateway — clearly legible, not invisible
        ctx.fillStyle = 'rgba(11, 20, 38, 0.78)';
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.roundRect(x - 28, y - 17, 56, 34, 6);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '700 8px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(node.label, x, y - 1);
        ctx.fillStyle = 'rgba(125, 211, 252, 0.7)';
        ctx.font = '600 7px "JetBrains Mono", monospace';
        ctx.fillText('STANDBY', x, y + 10);
        ctx.restore();
        return;
      }

      if (node.kind === 'hub') {
        // Planned router waypoint marker
        ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
        ctx.strokeStyle = `${node.color}55`;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(x, y, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        return;
      }

      // Stylized Locked Expansion Bay (high-contrast cyan/violet dashed card!)
      if (node.contractId) {
        const def = CONTRACT_DEFS[node.contractId];
        const check = canSignContract(state, node.contractId);
        const isReady = check.ok;
        const isHovered = hoveredLockedBay === node.contractId;
        const pulse = isReady ? 0.65 + 0.35 * Math.sin(now * 0.006) : 1;

        const bx = x - 62;
        const by = y - 26;
        const bw = 146;
        const bh = 52;

        ctx.fillStyle = isHovered
          ? 'rgba(20, 34, 62, 0.94)'
          : isReady
            ? 'rgba(14, 28, 52, 0.90)'
            : 'rgba(12, 20, 38, 0.84)';
        ctx.strokeStyle = isReady
          ? `rgba(52, 211, 153, ${0.55 + pulse * 0.45})`
          : isHovered
            ? def.color
            : `${def.color}88`;
        ctx.lineWidth = isReady || isHovered ? 2.0 : 1.5;
        ctx.setLineDash(isReady ? [] : [6, 4]);
        if (isReady || isHovered) {
          ctx.shadowColor = isReady ? '#34d399' : def.color;
          ctx.shadowBlur = isHovered ? 14 : 8;
        }
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 8);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.shadowBlur = 0;

        // Top badge line: Contract name
        const shortName = def.name.split(' ').slice(0, 2).join(' ').toUpperCase();
        ctx.font = '700 9.5px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillStyle = isReady ? '#6ee7b7' : '#e2e8f0';
        ctx.fillText(isReady ? `⚡ ${shortName}` : `🔒 ${shortName}`, bx + 9, by + 18);

        // Second line: Clear unlock requirement or clickable sign prompt
        ctx.font = '700 8.5px "JetBrains Mono", ui-monospace, monospace';
        ctx.fillStyle = isReady ? '#34d399' : def.color;
        const statusText = isReady
          ? `READY · SIGN ($${formatMoney(def.signCost)})`
          : `LOCKED · T${def.tierRequired} ($${formatMoney(def.signCost)})`;
        ctx.fillText(statusText, bx + 9, by + 33);

        // Third line: Retainer teaser
        ctx.font = '600 7.5px "Inter", system-ui, sans-serif';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(`+$${def.retainerPerSec}/s retainer · +$${def.packetPayout}/pkt`, bx + 9, by + 45);

        ctx.restore();
        return;
      }

      ctx.restore();
      return;
    }

    if (node.kind === 'ingress') {
      ctx.fillStyle = '#0c1830';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.shadowColor = 'rgba(56, 189, 248, 0.5)';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.roundRect(x - 28, y - 18, 56, 36, 7);
      ctx.fill();
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.fillStyle = '#e0f2fe';
      ctx.font = '800 8.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(node.label, x, y - 1);

      ctx.fillStyle = '#34d399';
      ctx.font = '700 7px "JetBrains Mono", monospace';
      ctx.fillText('LIVE LINK', x, y + 11);
    } else if (node.kind === 'hub') {
      ctx.fillStyle = '#0d172c';
      ctx.strokeStyle = node.color;
      ctx.lineWidth = 2.2;
      ctx.shadowColor = node.color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      ctx.fillStyle = node.color;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '700 7.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'center';
      ctx.fillText(node.label, x, y + 21);
    } else {
      // Active Client Server Node
      const radius = 23;
      const hitColor = node.hitFlash > 0 ? '#ef4444' : node.color;

      // Subtle glowing halo behind server
      ctx.fillStyle = `${hitColor}18`;
      ctx.beginPath();
      ctx.arc(x, y, radius + 12, 0, Math.PI * 2);
      ctx.fill();

      // Shield ring track + fill
      if (node.maxShield > 0) {
        ctx.strokeStyle = 'rgba(45, 212, 191, 0.22)';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(x, y, radius + 6.5, 0, Math.PI * 2);
        ctx.stroke();

        if (node.shield > 0) {
          const shieldPct = Math.max(0, Math.min(1, node.shield / node.maxShield));
          ctx.strokeStyle = '#2dd4bf';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.arc(x, y, radius + 6.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * shieldPct);
          ctx.stroke();
        }
      }

      // Server hexagon
      ctx.fillStyle = node.hitFlash > 0 ? 'rgba(239,68,68,0.38)' : '#0d182e';
      ctx.strokeStyle = hitColor;
      ctx.lineWidth = 2.6;
      ctx.shadowColor = hitColor;
      ctx.shadowBlur = node.hitFlash > 0 ? 18 : 10;
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        const hx = x + Math.cos(a) * radius;
        const hy = y + Math.sin(a) * radius;
        if (i === 0) ctx.moveTo(hx, hy);
        else ctx.lineTo(hx, hy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Server rack bars icon + green LED dots
      ctx.fillStyle = hitColor;
      ctx.fillRect(x - 9, y - 8, 18, 4);
      ctx.fillRect(x - 9, y - 1, 18, 4);
      ctx.fillRect(x - 9, y + 6, 18, 4);

      // High-contrast Client label + live shield percentage
      ctx.font = '700 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = state.slaUptime < 60 ? '#fca5a5' : '#f1f5f9';
      ctx.textAlign = 'center';
      const displayLabel =
        node.id === 'srv-local_cafe'
          ? 'BeanByte POS'
          : node.label.split(' ').slice(0, 2).join(' ');
      ctx.fillText(displayLabel, x, y + radius + 17);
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
    shiftHeld: boolean
  ): void {
    const def = TOWER_DEFS[type];
    const check = engine.canPlaceTowerAt(pos);
    const existingCount = engine.state.towers.filter((t) => t.type === type).length;
    const cost = getTowerCost(type, existingCount);
    const canAfford = engine.state.cash >= cost;
    const valid = check.valid && canAfford;

    ctx.save();

    // Quantum shield-link preview to nearby servers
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
    }

    ctx.fillStyle = valid ? `${def.color}22` : 'rgba(239, 68, 68, 0.16)';
    ctx.strokeStyle = valid ? def.color : '#ef4444';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, def.range, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.globalAlpha = 0.92;
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = valid ? def.color : '#ef4444';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Floating placement badge
    const suffix = shiftHeld && valid ? ' [MULTI]' : '';
    const label = !check.valid
      ? (check.reason ?? 'BLOCKED').toUpperCase()
      : !canAfford
        ? `NEED $${formatMoney(cost)}`
        : `${def.shortName.toUpperCase()} · $${formatMoney(cost)}${suffix}`;
    ctx.font = '700 10px "JetBrains Mono", monospace';
    const textW = ctx.measureText(label).width + 14;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.92)';
    ctx.strokeStyle = valid ? def.color : '#ef4444';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(pos.x - textW / 2, pos.y - 40, textW, 18, 5);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = valid ? '#f8fafc' : '#fca5a5';
    ctx.fillText(label, pos.x, pos.y - 27.5);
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

  private drawTower(
    ctx: CanvasRenderingContext2D,
    tower: Tower,
    selected: boolean,
    hovered: boolean,
    now: number
  ): void {
    const def = TOWER_DEFS[tower.type];
    const { x, y } = tower.pos;
    ctx.save();

    if (selected || hovered) {
      ctx.strokeStyle = selected ? '#ffffff' : 'rgba(226, 232, 240, 0.65)';
      ctx.lineWidth = selected ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.arc(x, y, 22, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Subtle radar sweep for IDS turrets / ripple for Honeypots
    if (tower.type === 'ids') {
      const sweepAngle = (now * 0.0022 + tower.id) % (Math.PI * 2);
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.32)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 25, sweepAngle, sweepAngle + 1.1);
      ctx.stroke();
    } else if (tower.type === 'honeypot') {
      const ripple = 18 + ((now * 0.02 + tower.id * 9) % 14);
      ctx.strokeStyle = `rgba(245, 158, 11, ${Math.max(0, 1 - (ripple - 18) / 14) * 0.45})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, ripple, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Base chassis
    ctx.fillStyle = '#0b1427';
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 2.5;
    ctx.shadowColor = def.color;
    ctx.shadowBlur = selected ? 15 : hovered ? 11 : 7;
    ctx.beginPath();
    ctx.arc(x, y, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Inner animated core based on type
    const pulse = 0.75 + Math.sin(tower.pulsePhase) * 0.25;
    ctx.fillStyle = def.color;
    ctx.globalAlpha = pulse;
    ctx.beginPath();
    if (tower.type === 'firewall') {
      ctx.rect(x - 6, y - 6, 12, 12);
    } else if (tower.type === 'ids') {
      ctx.arc(x, y, 6.5, 0, Math.PI * 2);
    } else if (tower.type === 'honeypot') {
      ctx.moveTo(x, y - 8);
      ctx.lineTo(x + 8, y);
      ctx.lineTo(x, y + 8);
      ctx.lineTo(x - 8, y);
      ctx.closePath();
    } else if (tower.type === 'waf') {
      ctx.moveTo(x, y - 8);
      ctx.lineTo(x + 8, y + 6);
      ctx.lineTo(x - 8, y + 6);
      ctx.closePath();
    } else {
      ctx.arc(x, y, 8, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.globalAlpha = 1;

    // Turret directional barrel
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(tower.angle) * 14, y + Math.sin(tower.angle) * 14);
    ctx.stroke();

    // Level badge
    ctx.fillStyle = '#020617';
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(x + 7, y + 7, 17, 13, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 8.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`L${tower.level}`, x + 15.5, y + 16.5);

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

      if (b.kind === 'aoe' || (b.kind === 'zap' && (b.radius ?? 0) > 0)) {
        const ringRadius = (b.radius ?? 45) * (1.18 - alpha * 0.5);
        ctx.strokeStyle = b.color;
        ctx.fillStyle = `${b.color}24`;
        ctx.lineWidth = b.kind === 'zap' ? 2.2 : 2.6;
        ctx.beginPath();
        ctx.arc(b.to.x, b.to.y, Math.max(4, ringRadius), 0, Math.PI * 2);
        if (b.kind === 'aoe') ctx.fill();
        ctx.stroke();
      }

      if (b.from.x !== b.to.x || b.from.y !== b.to.y) {
        if (b.kind === 'zap') {
          const seed = b.seed ?? 1337;
          // Outer glowing electric arc
          ctx.strokeStyle = b.color;
          ctx.shadowColor = b.color;
          ctx.shadowBlur = 14;
          ctx.lineWidth = b.width + 1.4;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          this.drawLightningPath(ctx, b.from, b.to, seed);
          ctx.stroke();

          // White-hot inner lightning core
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
          if (b.kind === 'honeypot' || b.kind === 'shield') {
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
    const baseAlpha = isStealthed ? 0.14 : pkt.isBoss ? 0.52 : 0.36;
    ctx.lineCap = 'round';
    for (let i = 1; i < points.length; i += 1) {
      const prev = points[i - 1]!;
      const curr = points[i]!;
      const frac = i / points.length;
      ctx.globalAlpha = baseAlpha * frac;
      ctx.strokeStyle = pkt.isThreat ? pkt.color : '#34d399';
      ctx.lineWidth = Math.max(1.4, pkt.radius * (pkt.isBoss ? 0.78 : 0.68) * frac);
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
      ctx.fillStyle = '#34d399';
      ctx.shadowColor = '#34d399';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x + 8, y);
      ctx.lineTo(x, y + 6);
      ctx.lineTo(x - 8, y);
      ctx.closePath();
      ctx.fill();

      // Bright white center glint
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ecfdf5';
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    ctx.globalAlpha = isStealthed ? 0.3 + Math.sin(now * 0.015 + pkt.id) * 0.12 : 1;

    // Boss warning aura ring
    if (pkt.isBoss) {
      const auraR = pkt.radius + 7 + Math.sin(now * 0.012) * 3;
      ctx.strokeStyle = `${pkt.color}aa`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, auraR, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = pkt.hitFlash > 0 ? '#ffffff' : pkt.color;
    ctx.shadowColor = pkt.color;
    ctx.shadowBlur = pkt.isBoss ? 20 : 12;

    const r = pkt.radius;
    ctx.beginPath();
    if (pkt.kind === 'ddos' || pkt.kind === 'boss_botnet') {
      ctx.moveTo(x + r, y);
      ctx.lineTo(x - r, y - r * 0.85);
      ctx.lineTo(x - r, y + r * 0.85);
      ctx.closePath();
    } else if (pkt.kind === 'sqli') {
      for (let i = 0; i < 6; i += 1) {
        const a = (Math.PI / 3) * i;
        const px = x + Math.cos(a) * r;
        const py = y + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else if (pkt.kind === 'ransomware' || pkt.kind === 'boss_ransomware') {
      const rot = now * 0.003;
      for (let i = 0; i < 8; i += 1) {
        const a = (Math.PI / 4) * i + rot;
        const rad = i % 2 === 0 ? r * 1.15 : r * 0.72;
        const px = x + Math.cos(a) * rad;
        const py = y + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else {
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fill();

    // Slow frost outline
    if (pkt.slowTimer > 0) {
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // HP bar if damaged or boss
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    if (pkt.hp < pkt.maxHp || pkt.isBoss) {
      const barW = pkt.isBoss ? 40 : 24;
      const barH = pkt.isBoss ? 5 : 3.5;
      const pct = Math.max(0, pkt.hp / pkt.maxHp);
      ctx.fillStyle = 'rgba(2, 6, 23, 0.9)';
      ctx.fillRect(x - barW / 2, y - r - 11, barW, barH);
      ctx.fillStyle = pkt.isBoss ? '#facc15' : '#fb7185';
      ctx.fillRect(x - barW / 2, y - r - 11, barW * pct, barH);
    }

    ctx.restore();
  }
}
