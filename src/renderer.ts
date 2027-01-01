import { PLAYFIELD_BOUNDS, TOWER_DEFS, WORLD_HEIGHT, WORLD_WIDTH } from './config';
import { formatMoney, getEffectiveTowerStats, getTowerCost } from './economy';
import type { GameEngine } from './engine';
import type { NetworkNode, Packet, Tower, TowerType, Vec2 } from './types';

export interface RenderInteractionState {
  placingType: TowerType | null;
  selectedTowerId: number | null;
  hoverWorldPos: Vec2 | null;
}

function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 0.0001) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / lenSq));
  return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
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

  public render(engine: GameEngine, ui: RenderInteractionState): void {
    // Keep DPI & layout synced if boss banner or viewport resizes
    this.resize();

    const { ctx } = this;
    const state = engine.state;
    const now = performance.now();

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Obsidian SOC backdrop
    const bgGrad = ctx.createRadialGradient(
      this.cssWidth * 0.5,
      this.cssHeight * 0.48,
      40,
      this.cssWidth * 0.5,
      this.cssHeight * 0.5,
      Math.max(this.cssWidth, this.cssHeight) * 0.78
    );
    bgGrad.addColorStop(0, '#0d162a');
    bgGrad.addColorStop(1, '#050911');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    // World transform
    ctx.translate(this.offsetX, this.offsetY);
    ctx.scale(this.scale, this.scale);

    // Subtle cyber grid
    this.drawGrid(ctx);

    // Deployment arena border when placing a defense unit
    if (ui.placingType) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.025)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.roundRect(
        PLAYFIELD_BOUNDS.minX - 14,
        PLAYFIELD_BOUNDS.minY - 14,
        PLAYFIELD_BOUNDS.maxX - PLAYFIELD_BOUNDS.minX + 28,
        PLAYFIELD_BOUNDS.maxY - PLAYFIELD_BOUNDS.minY + 28,
        12
      );
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Crisis red ambient vignette when boss active
    if (state.bossEvent?.active) {
      const pulse = 0.07 + Math.sin(now * 0.008) * 0.04;
      ctx.fillStyle = `rgba(239, 68, 68, ${pulse})`;
      ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    }

    // Fiber links (with placement coverage highlight)
    this.drawLinks(ctx, state, ui);

    // Nodes (ingress, hubs, client servers)
    for (const node of state.nodes) {
      this.drawNode(ctx, node, state.slaUptime);
    }

    // Selected tower range ring
    if (ui.selectedTowerId !== null) {
      const sel = state.towers.find((t) => t.id === ui.selectedTowerId);
      if (sel) {
        this.drawTowerRange(ctx, sel, state, true);
      }
    }

    // Placement ghost preview with lane & server coverage feedback
    if (ui.placingType && ui.hoverWorldPos) {
      this.drawPlacementPreview(ctx, engine, ui.placingType, ui.hoverWorldPos);
    }

    // Deployed towers
    for (const tower of state.towers) {
      this.drawTower(ctx, tower, tower.id === ui.selectedTowerId, now);
    }

    // Beams & shockwaves
    this.drawBeams(ctx, state);

    // Packets & threats
    for (const pkt of state.packets) {
      this.drawPacket(ctx, pkt, now);
    }

    // Hover zap lock-on reticle when not placing a tower
    if (!ui.placingType && ui.hoverWorldPos) {
      this.drawZapReticle(ctx, state.packets, ui.hoverWorldPos, now);
    }

    // Particles
    for (const p of state.particles) {
      const alpha = Math.max(0, p.ttl / p.maxTtl);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.arc(p.pos.x, p.pos.y, p.size * (0.5 + 0.5 * alpha), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Floating texts
    for (const ft of state.floatingTexts) {
      const alpha = Math.max(0, Math.min(1, (ft.ttl / ft.maxTtl) * 1.45));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${Math.round(12 * ft.scale)}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(2, 6, 23, 0.92)';
      ctx.fillText(ft.text, ft.pos.x + 1.2, ft.pos.y + 1.2);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.pos.x, ft.pos.y);
      ctx.restore();
    }

    // Paused overlay badge
    if (state.paused) {
      ctx.save();
      ctx.fillStyle = 'rgba(2, 6, 23, 0.52)';
      ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(WORLD_WIDTH / 2 - 120, WORLD_HEIGHT / 2 - 32, 240, 64, 10);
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

    // Subtle zone labels
    ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.44)';
    ctx.textAlign = 'left';
    ctx.fillText('INTERNET EDGE', 18, 24);
    ctx.textAlign = 'center';
    ctx.fillText(
      ui.placingType
        ? `DEPLOYING ${TOWER_DEFS[ui.placingType].name.toUpperCase()} — CLICK TO PLACE · RIGHT-CLICK/ESC TO CANCEL`
        : 'DEFENSE BACKBONE — CLICK THREATS TO ZAP · KEYS 1–5 TO DEPLOY UNITS',
      WORLD_WIDTH / 2,
      24
    );
    ctx.textAlign = 'right';
    ctx.fillText('CLIENT SERVERS', WORLD_WIDTH - 18, 24);

    ctx.restore();
  }

  private drawGrid(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.048)';
    ctx.lineWidth = 1;
    for (let x = 40; x < WORLD_WIDTH; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 34);
      ctx.lineTo(x, WORLD_HEIGHT - 18);
      ctx.stroke();
    }
    for (let y = 40; y < WORLD_HEIGHT; y += 40) {
      ctx.beginPath();
      ctx.moveTo(18, y);
      ctx.lineTo(WORLD_WIDTH - 18, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawLinks(
    ctx: CanvasRenderingContext2D,
    state: GameEngine['state'],
    ui: RenderInteractionState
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
        ctx.strokeStyle = 'rgba(71, 85, 105, 0.14)';
        ctx.setLineDash([5, 7]);
        ctx.lineWidth = 1.5;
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
        ? 'rgba(56, 189, 248, 0.34)'
        : 'rgba(56, 189, 248, 0.14)';
      ctx.lineWidth = isCoveredByPreview ? 11 : 8;
      ctx.beginPath();
      ctx.moveTo(from.pos.x, from.pos.y);
      ctx.lineTo(to.pos.x, to.pos.y);
      ctx.stroke();

      // Core fiber line
      ctx.strokeStyle = isCoveredByPreview ? '#7dd3fc' : to.color;
      ctx.globalAlpha = isCoveredByPreview ? 0.92 : 0.58;
      ctx.lineWidth = isCoveredByPreview ? 2.8 : 2.2;
      ctx.beginPath();
      ctx.moveTo(from.pos.x, from.pos.y);
      ctx.lineTo(to.pos.x, to.pos.y);
      ctx.stroke();

      // Animated data pulse along fiber
      const px = from.pos.x + (to.pos.x - from.pos.x) * link.pulseOffset;
      const py = from.pos.y + (to.pos.y - from.pos.y) * link.pulseOffset;
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath();
      ctx.arc(px, py, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawNode(ctx: CanvasRenderingContext2D, node: NetworkNode, slaUptime: number): void {
    ctx.save();
    const { x, y } = node.pos;

    if (!node.active) {
      ctx.globalAlpha = 0.22;
      ctx.strokeStyle = '#64748b';
      ctx.fillStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, node.kind === 'server' ? 20 : 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (node.kind === 'server') {
        ctx.font = '600 8.5px "JetBrains Mono", monospace';
        ctx.fillStyle = '#94a3b8';
        ctx.textAlign = 'center';
        ctx.fillText('SIGN CONTRACT', x, y + 32);
      }
      ctx.restore();
      return;
    }

    if (node.kind === 'ingress') {
      ctx.fillStyle = '#0b1426';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.shadowColor = 'rgba(56, 189, 248, 0.35)';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.roundRect(x - 24, y - 16, 48, 32, 6);
      ctx.fill();
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.fillStyle = '#7dd3fc';
      ctx.font = '700 8px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(node.label, x, y + 3);
    } else if (node.kind === 'hub') {
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = node.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = node.color;
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Client Server Node
      const radius = 23;
      const hitColor = node.hitFlash > 0 ? '#ef4444' : node.color;

      // Shield ring track + fill
      if (node.maxShield > 0) {
        ctx.strokeStyle = 'rgba(45, 212, 191, 0.16)';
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
      ctx.fillStyle = node.hitFlash > 0 ? 'rgba(239,68,68,0.34)' : '#0d1629';
      ctx.strokeStyle = hitColor;
      ctx.lineWidth = 2.6;
      ctx.shadowColor = hitColor;
      ctx.shadowBlur = node.hitFlash > 0 ? 16 : 8;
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

      // Server rack bars icon
      ctx.fillStyle = hitColor;
      ctx.fillRect(x - 9, y - 8, 18, 4);
      ctx.fillRect(x - 9, y - 1, 18, 4);
      ctx.fillRect(x - 9, y + 6, 18, 4);

      // Client label + shield readout
      ctx.font = '700 10px "Inter", system-ui, sans-serif';
      ctx.fillStyle = slaUptime < 60 ? '#fca5a5' : '#e2e8f0';
      ctx.textAlign = 'center';
      ctx.fillText(node.label.split(' ')[0] ?? node.label, x, y + radius + 19);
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
    ctx.fillStyle = selected ? `${def.color}1a` : `${def.color}0d`;
    ctx.strokeStyle = selected ? `${def.color}aa` : `${def.color}55`;
    ctx.lineWidth = 1.6;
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
    pos: Vec2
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

    ctx.fillStyle = valid ? `${def.color}20` : 'rgba(239, 68, 68, 0.16)';
    ctx.strokeStyle = valid ? def.color : '#ef4444';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, def.range, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = valid ? def.color : '#ef4444';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Floating placement badge
    const label = !check.valid
      ? (check.reason ?? 'BLOCKED').toUpperCase()
      : !canAfford
        ? `NEED $${formatMoney(cost)}`
        : `${def.shortName.toUpperCase()} · $${formatMoney(cost)}`;
    ctx.font = '700 10px "JetBrains Mono", monospace';
    const textW = ctx.measureText(label).width + 14;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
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
    const spin = now * 0.004;
    ctx.translate(locked.pos.x, locked.pos.y);
    ctx.rotate(spin);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    const r = locked.radius + 9;
    for (let i = 0; i < 4; i += 1) {
      const start = (Math.PI / 2) * i + 0.25;
      ctx.beginPath();
      ctx.arc(0, 0, r, start, start + 0.9);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawTower(ctx: CanvasRenderingContext2D, tower: Tower, selected: boolean, now: number): void {
    const def = TOWER_DEFS[tower.type];
    const { x, y } = tower.pos;
    ctx.save();

    if (selected) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 22, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Subtle radar sweep for IDS turrets
    if (tower.type === 'ids') {
      const sweepAngle = (now * 0.0022 + tower.id) % (Math.PI * 2);
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.26)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 25, sweepAngle, sweepAngle + 1.1);
      ctx.stroke();
    } else if (tower.type === 'honeypot') {
      const ripple = 18 + ((now * 0.02 + tower.id * 9) % 14);
      ctx.strokeStyle = `rgba(245, 158, 11, ${Math.max(0, 1 - (ripple - 18) / 14) * 0.4})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, ripple, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Base chassis
    ctx.fillStyle = '#0b1324';
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 2.5;
    ctx.shadowColor = def.color;
    ctx.shadowBlur = selected ? 14 : 6;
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
    ctx.strokeStyle = '#e2e8f0';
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

  private drawBeams(ctx: CanvasRenderingContext2D, state: GameEngine['state']): void {
    for (const b of state.beams) {
      const alpha = Math.max(0, b.ttl / b.maxTtl);
      ctx.save();
      ctx.globalAlpha = alpha;

      if (b.kind === 'aoe' || b.kind === 'zap') {
        const ringRadius = (b.radius ?? 45) * (1.15 - alpha * 0.45);
        ctx.strokeStyle = b.color;
        ctx.fillStyle = `${b.color}22`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(b.to.x, b.to.y, Math.max(4, ringRadius), 0, Math.PI * 2);
        if (b.kind === 'aoe') ctx.fill();
        ctx.stroke();
      }

      if (b.from.x !== b.to.x || b.from.y !== b.to.y) {
        ctx.strokeStyle = b.color;
        ctx.shadowColor = b.color;
        ctx.shadowBlur = 8;
        ctx.lineWidth = b.width;
        if (b.kind === 'honeypot' || b.kind === 'shield') {
          ctx.setLineDash([4, 4]);
        }
        ctx.beginPath();
        ctx.moveTo(b.from.x, b.from.y);
        ctx.lineTo(b.to.x, b.to.y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawPacket(ctx: CanvasRenderingContext2D, pkt: Packet, now: number): void {
    ctx.save();
    const { x, y } = pkt.pos;

    if (!pkt.isThreat) {
      ctx.fillStyle = '#34d399';
      ctx.shadowColor = '#34d399';
      ctx.shadowBlur = 9;
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x + 7.5, y);
      ctx.lineTo(x, y + 6);
      ctx.lineTo(x - 7.5, y);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return;
    }

    const isStealthed = pkt.stealth && !pkt.revealed;
    ctx.globalAlpha = isStealthed ? 0.28 + Math.sin(now * 0.015 + pkt.id) * 0.12 : 1;
    ctx.fillStyle = pkt.hitFlash > 0 ? '#ffffff' : pkt.color;
    ctx.shadowColor = pkt.color;
    ctx.shadowBlur = pkt.isBoss ? 18 : 10;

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
      const barW = pkt.isBoss ? 38 : 22;
      const barH = pkt.isBoss ? 5 : 3.2;
      const pct = Math.max(0, pkt.hp / pkt.maxHp);
      ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
      ctx.fillRect(x - barW / 2, y - r - 10, barW, barH);
      ctx.fillStyle = pkt.isBoss ? '#facc15' : '#fb7185';
      ctx.fillRect(x - barW / 2, y - r - 10, barW * pct, barH);
    }

    ctx.restore();
  }
}
