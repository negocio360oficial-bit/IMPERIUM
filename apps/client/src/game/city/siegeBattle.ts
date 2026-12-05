import Phaser from 'phaser';
import { totalTroops, type UnitType } from '@imperium/shared';
import { audio } from '../../audio/audio';
import { WALK_FRAMES, addFire, ensureFx, figure, hasUnitArt, loadUnits, setFigure, type FigureKind, type Pose } from '../world/troopArt';
import { figuresFor, mixOf, splitFigures, type PlaceArmy, type PlaceBattle, type PlaceModel } from '../battle/place';
import type { CityScene } from './CityScene';
import { BUILDING_PLOTS, RIVER, WALL_MAX } from './layout';
import { toWorld } from './terrain';

/**
 * Asedio dentro del castillo REAL (mismo plano y aspecto de sus edificios), por etapas:
 *
 * 1. Asalto a la muralla: catapultas al otro lado del río, escalas y ariete
 *    contra la puerta; los arqueros del adarve castigan a los atacantes y la
 *    guarnición apenas sufre. La muralla se va agrietando con la fuerza que le
 *    queda según el servidor.
 * 2. Brecha (la ronda en que el servidor la da por caída): la puerta y un tramo
 *    de muralla se derrumban.
 * 3. Combate dentro: los atacantes entran por la brecha y luchan calle a calle
 *    contra la guarnición, que retrocede a medida que cae.
 * 4. Final: si ganan, asaltan el castillo (arde, cae el estandarte y se planta
 *    el suyo); si pierden, se retiran por donde vinieron.
 *
 * Todo lo que pasa sigue los datos del servidor (ronda de la brecha, fuerza de
 * la muralla, fracción viva de cada bando y resultado final).
 */

const APPROACH_MS = 40_000;
const RESOLVE_MS = 5200;
const FIG_SCALE = 1.55;
/** Altura (px de mundo) del adarve sobre el suelo. */
const WALL_TOP = 78;
/** Puerta principal (rejilla). */
const GATE = { x: 24, y: WALL_MAX };
const BRIDGE = { x: 24, half: 0.55 };
const CASTLE = BUILDING_PLOTS.castle;
const CASTLE_C = { x: CASTLE.x + CASTLE.w / 2, y: CASTLE.y + CASTLE.d / 2 };

type Side = 'attack' | 'defense';
type Pt = [number, number];

interface Soldier {
  img: Phaser.GameObjects.Image;
  kind: FigureKind;
  color: string;
  side: Side;
  gx: number;
  gy: number;
  tx: number;
  ty: number;
  /** Puesto ante la muralla, de reserva y de combate dentro. */
  post: Pt;
  home: Pt;
  inside: Pt;
  onWall: boolean;
  dead: boolean;
  /** Momento de la muerte (para animar la caída). */
  diedAt: number;
  /** De espaldas (avanzando hacia arriba en pantalla). */
  back: boolean;
  phase: number;
  speed: number;
}

interface Group {
  army: PlaceArmy;
  side: Side;
  soldiers: Soldier[];
  battle: PlaceBattle | null;
  resolveStart: number | null;
  done: boolean;
}

interface Live {
  attack: Map<string, number>;
  defense: number;
  fort: number;
  breach: boolean;
  winner: Side | null;
}

export class SiegeBattle {
  private model: PlaceModel;
  private clockOffset: number;
  private groups = new Map<string, Group>();
  private garrison: Soldier[] = [];
  private ram: { body: Phaser.GameObjects.Image; log: Phaser.GameObjects.Image; hit: number } | null = null;
  private engines: { base: Phaser.GameObjects.Image; arm: Phaser.GameObjects.Image; next: number }[] = [];
  private ladders: Phaser.GameObjects.Image[] = [];
  private nextClimb = 0;
  private breached = false;
  private rubble: Phaser.GameObjects.GameObject[] = [];
  private fires: Phaser.GameObjects.GameObject[] = [];
  private gateFire: Phaser.GameObjects.GameObject[] = [];
  private wallSmoke: Phaser.GameObjects.Particles.ParticleEmitter[] = [];
  private sparks: Phaser.GameObjects.Particles.ParticleEmitter;
  private dust: Phaser.GameObjects.Particles.ParticleEmitter;
  private debris: Phaser.GameObjects.Particles.ParticleEmitter;
  private nextArrow = 0;
  private nextClash = 0;
  private openedAt: number;
  private outcome: Side | null = null;
  private started = false;
  private castleTaken = false;
  private camTarget: 'gate' | 'inside' | 'castle' = 'gate';
  /** Repetición: línea de tiempo sintética con el resultado real. */
  private replayState: { battle: PlaceBattle; start: number } | null = null;

  constructor(
    private scene: CityScene,
    model: PlaceModel,
    clockOffset: number,
  ) {
    this.model = model;
    this.clockOffset = clockOffset;
    this.openedAt = this.now();
    ensureFx(scene);
    loadUnits(scene);
    this.ensureTextures();
    this.sparks = scene.add.particles(0, 0, 'fx:spark', {
      lifespan: 380,
      speed: { min: 70, max: 190 },
      scale: { start: 0.9, end: 0 },
      tint: [0xfff2b0, 0xffb347, 0xffffff],
      blendMode: Phaser.BlendModes.ADD,
      emitting: false,
    });
    this.sparks.setDepth(20_000);
    this.dust = scene.add.particles(0, 0, 'fx:dust', {
      lifespan: 1300,
      speedY: { min: -26, max: -6 },
      speedX: { min: -30, max: 30 },
      scale: { start: 1, end: 3.4 },
      alpha: { start: 0.6, end: 0 },
      emitting: false,
    });
    this.dust.setDepth(19_000);
    this.debris = scene.add.particles(0, 0, 'siege:stone', {
      lifespan: 900,
      speed: { min: 80, max: 240 },
      angle: { min: 200, max: 340 },
      gravityY: 520,
      scale: { min: 0.35, max: 0.9 },
      rotate: { min: 0, max: 360 },
      emitting: false,
    });
    this.debris.setDepth(19_600);
    this.buildGarrison();
    this.sync();
    scene.events.on('update', this.update, this);
  }

  private now() {
    return Date.now() + this.clockOffset;
  }

  setClock(offset: number) {
    this.clockOffset = offset;
  }

  setModel(m: PlaceModel) {
    this.model = m;
    this.sync();
  }

  destroy() {
    this.scene.events.off('update', this.update, this);
  }

  /** Bando del que mira (para la música de victoria o derrota). */
  private viewerSide(): Side | null {
    for (const g of this.groups.values()) if (g.army.isOwn) return g.side;
    if (this.model.garrison) return 'defense';
    return null;
  }

  // ── Texturas propias (ariete, catapulta, escala, piedra) ─────────────
  private canvasTex(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
    if (this.scene.textures.exists(key)) return;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d')!);
    this.scene.textures.addCanvas(key, c);
  }

  private ensureTextures() {
    this.canvasTex('siege:ram', 150, 96, (g) => {
      g.fillStyle = '#3a2614';
      for (const x of [34, 72, 110]) {
        g.beginPath();
        g.arc(x, 82, 11, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#5b3b1d';
      g.fillRect(18, 60, 114, 12);
      g.fillStyle = '#7a5530';
      g.beginPath();
      g.moveTo(10, 62);
      g.lineTo(75, 12);
      g.lineTo(140, 62);
      g.closePath();
      g.fill();
      g.strokeStyle = '#3e2711';
      g.lineWidth = 3;
      g.stroke();
      g.strokeStyle = 'rgba(40,24,10,0.6)';
      g.lineWidth = 2;
      for (let i = 1; i < 6; i++) {
        g.beginPath();
        g.moveTo(10 + i * 11, 62 - i * 9.2);
        g.lineTo(140 - i * 11, 62 - i * 9.2);
        g.stroke();
      }
    });
    this.canvasTex('siege:log', 120, 22, (g) => {
      g.fillStyle = '#6b4423';
      g.fillRect(0, 5, 104, 12);
      g.fillStyle = '#4a4a50';
      g.beginPath();
      g.moveTo(100, 0);
      g.lineTo(120, 11);
      g.lineTo(100, 22);
      g.closePath();
      g.fill();
    });
    // Catapulta: bastidor con ruedas (el brazo es otra imagen que gira).
    this.canvasTex('siege:engine', 130, 110, (g) => {
      g.fillStyle = '#3a2614';
      for (const x of [26, 104]) {
        g.beginPath();
        g.arc(x, 96, 12, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#6b4a2a';
        g.beginPath();
        g.arc(x, 96, 5, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#3a2614';
      }
      g.fillStyle = '#5b3b1d';
      g.fillRect(10, 78, 110, 12);
      g.fillStyle = '#6e4826';
      g.beginPath();
      g.moveTo(40, 80);
      g.lineTo(62, 22);
      g.lineTo(70, 22);
      g.lineTo(92, 80);
      g.lineTo(82, 80);
      g.lineTo(66, 36);
      g.lineTo(50, 80);
      g.closePath();
      g.fill();
      g.fillStyle = '#4a4a50';
      g.fillRect(60, 18, 12, 10);
    });
    this.canvasTex('siege:arm', 120, 16, (g) => {
      g.fillStyle = '#7a5530';
      g.fillRect(0, 5, 104, 7);
      g.fillStyle = '#3a2614';
      g.beginPath();
      g.arc(108, 8, 8, 0, Math.PI * 2);
      g.fill();
    });
    this.canvasTex('siege:ladder', 26, 110, (g) => {
      g.strokeStyle = '#6b4423';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(4, 110);
      g.lineTo(6, 0);
      g.moveTo(22, 110);
      g.lineTo(20, 0);
      g.stroke();
      g.lineWidth = 3;
      for (let y = 8; y < 108; y += 12) {
        g.beginPath();
        g.moveTo(5, y);
        g.lineTo(21, y);
        g.stroke();
      }
    });
    this.canvasTex('siege:stone', 14, 14, (g) => {
      g.fillStyle = '#8a8378';
      g.beginPath();
      g.moveTo(2, 6);
      g.lineTo(6, 1);
      g.lineTo(12, 3);
      g.lineTo(13, 9);
      g.lineTo(7, 13);
      g.lineTo(1, 11);
      g.closePath();
      g.fill();
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(7, 7, 5, 4);
    });
    this.canvasTex('siege:boulder', 22, 22, (g) => {
      const gr = g.createRadialGradient(8, 8, 2, 11, 11, 11);
      gr.addColorStop(0, '#9c958a');
      gr.addColorStop(1, '#4b463f');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(11, 11, 10, 0, Math.PI * 2);
      g.fill();
    });
  }

  // ── Figuras ──────────────────────────────────────────────────────────
  private soldier(kind: FigureKind, color: string, side: Side, gx: number, gy: number, post: Pt, onWall = false): Soldier {
    const img = this.scene.add
      .image(0, 0, figure(this.scene, kind, color, 0))
      .setScale(kind === 'banner' ? FIG_SCALE * 1.15 : FIG_SCALE)
      .setFlipX(side === 'defense');
    setFigure(img, kind, color, 0, 'idle', side === 'attack');
    const s: Soldier = {
      img,
      kind,
      color,
      side,
      gx,
      gy,
      tx: post[0],
      ty: post[1],
      post,
      home: [gx, gy],
      inside: post,
      onWall,
      dead: false,
      diedAt: 0,
      back: side === 'attack',
      phase: Math.floor(Math.random() * WALK_FRAMES),
      speed: kind === 'cavalry' ? 2.4 : 1.4,
    };
    this.place(s);
    return s;
  }

  private place(s: Soldier) {
    const [wx, wy] = toWorld(s.gx, s.gy);
    s.img.setPosition(wx, wy - (s.onWall ? WALL_TOP : 0));
    s.img.setDepth(s.onWall ? s.gx + WALL_MAX + 1.6 : s.gx + s.gy + 0.55);
  }

  /** Guarnición: arqueros en el adarve, infantería tras la puerta y estandarte. */
  private buildGarrison() {
    const m = this.model;
    const kinds: UnitType[] = m.garrison
      ? splitFigures(Math.min(24, figuresFor(totalTroops(m.garrison))), mixOf(m.garrison))
      : ['archer', 'spearman', 'archer', 'spearman', 'archer', 'spearman', 'archer', 'spearman', 'cavalry', 'archer', 'spearman', 'spearman'];
    const archers = kinds.filter((k) => k === 'archer');
    const melee = kinds.filter((k) => k !== 'archer');
    // Adarve: a ambos lados de la puerta.
    const wallX = [21.2, 26.8, 20, 28, 18.8, 29.2, 17.6, 30.4, 16.4, 31.6, 15.6, 32.4];
    archers.forEach((k, i) => {
      const x = wallX[i % wallX.length]!;
      this.garrison.push(this.soldier(k, m.color, 'defense', x, WALL_MAX - 0.15, [x, WALL_MAX - 0.15], true));
    });
    melee.forEach((k, i) => {
      const row = Math.floor(i / 5);
      const x = 22.3 + (i % 5) * 0.85;
      const y = WALL_MAX - 1.6 - row * 0.8;
      const s = this.soldier(k, m.color, 'defense', x, y, [x, y]);
      s.inside = [x, y];
      this.garrison.push(s);
    });
    this.garrison.push(this.soldier('banner', m.color, 'defense', 25.6, WALL_MAX - 2.6, [25.6, WALL_MAX - 2.6]));
  }

  /** Ejército que llega: formación al otro lado del río y puestos de asalto. */
  private createGroup(a: PlaceArmy, side: Side): Group {
    const idx = [...this.groups.values()].filter((g) => g.side === side).length;
    const kinds = splitFigures(Math.min(30, figuresFor(a.size)), a.mix);
    const soldiers: Soldier[] = [];
    if (side === 'attack') {
      kinds.forEach((k, i) => {
        const col = i % 8;
        const row = Math.floor(i / 8);
        const home: Pt = [21.5 + col * 0.68 + (idx % 2) * 0.35, 40.7 + row * 0.75 + idx * 1.6];
        // Ante la muralla: infantería al pie del muro (en las escalas y el ariete); arqueros en la orilla.
        const post: Pt =
          k === 'archer' ? [20.4 + (i % 9) * 0.95, 36.7 - (idx % 2) * 0.45] : [19.6 + (i % 10) * 0.95, WALL_MAX + 0.75 + Math.floor(i / 10) * 0.6];
        // Dentro: frente de combate tras la puerta.
        const inside: Pt = [22.4 + (i % 5) * 0.8, WALL_MAX - 1.2 - Math.floor(i / 5) * 0.55];
        const s = this.soldier(k, a.color, 'attack', 24 + (col - 4) * 0.3, 52 + row * 0.8, home);
        s.post = post;
        s.inside = k === 'archer' ? [post[0], post[1] - 1.1] : inside;
        soldiers.push(s);
      });
      const banner = this.soldier('banner', a.color, 'attack', 24, 53, [24.8, 42.6 + idx * 1.6]);
      banner.post = [24.8, 36.4];
      banner.inside = [24.6, WALL_MAX - 0.8];
      soldiers.push(banner);
    } else {
      // Refuerzo aliado: entra por la puerta y forma detrás de la guarnición.
      kinds.forEach((k, i) => {
        const x = 21.6 + (i % 6) * 0.95;
        const y = WALL_MAX - 3 - Math.floor(i / 6) * 0.8 - idx * 1.5;
        const s = this.soldier(k, a.color, 'defense', 24, 46 + i * 0.2, [x, y]);
        s.post = [x, y];
        s.inside = [x, y];
        soldiers.push(s);
      });
    }
    const g: Group = { army: a, side, soldiers, battle: null, resolveStart: null, done: false };
    this.groups.set(a.id, g);
    return g;
  }

  // ── Sincronización con el servidor ───────────────────────────────────
  private sync() {
    const m = this.model;
    for (const [list, side] of [
      [m.attackers, 'attack'],
      [m.allies, 'defense'],
    ] as const) {
      for (const a of list) {
        const g = this.groups.get(a.id);
        if (!g) this.createGroup(a, side);
        else g.army = { ...g.army, arriveAt: a.arriveAt, departAt: a.departAt };
      }
    }
    for (const sa of m.siege?.armies ?? []) {
      const g = this.groups.get(sa.marchId);
      if (g && g.army.arriveAt > m.siege!.startAt) g.army = { ...g.army, arriveAt: Math.min(g.army.arriveAt, this.now()) };
    }
    // Ejércitos que ya combaten aunque no estén en la lista de llegadas.
    for (const sa of m.siege?.armies ?? []) {
      if (this.groups.has(sa.marchId)) continue;
      this.createGroup(
        { id: sa.marchId, name: sa.ownerName, color: sa.color, size: sa.size, approx: !sa.isOwn, mix: sa.mix, departAt: 0, arriveAt: m.siege!.startAt, isOwn: sa.isOwn, againstMe: false },
        sa.side,
      );
    }
    // Batallas cerradas por el servidor: resultado real.
    for (const b of m.battles) {
      const ids = b.armies.map((x) => x.marchId);
      let gs = ids.map((id) => this.groups.get(id)).filter((g): g is Group => !!g);
      const recent = b.at >= this.openedAt - 8000;
      if (gs.length === 0) {
        // Batalla anterior a abrir el visor: solo las secuelas (la última).
        if (b !== m.battles[m.battles.length - 1]) continue;
        if (!recent) {
          if (b.attackerWon) this.aftermath(false);
          else if (b.breachRound !== null && b.breachRound > 0) this.breach(false);
          continue;
        }
        gs = [this.createGroup(this.armyFromBattle(b), 'attack')];
      }
      for (const g of gs) {
        if (g.battle) continue;
        g.battle = b;
        g.resolveStart = recent ? performance.now() : -1;
        if (!recent) this.finish(g, 1, false);
      }
    }
    if ((m.burningUntil ?? 0) > this.now() && this.fires.length === 0) this.aftermath(false);
  }

  private armyFromBattle(b: PlaceBattle): PlaceArmy {
    const sent = b.report?.attackerSent;
    return {
      id: b.marchId,
      name: b.attackerName,
      color: b.attackerColor,
      size: sent ? totalTroops(sent) : 40,
      approx: !sent,
      mix: sent ? mixOf(sent) : { spearman: 0.4, swordsman: 0.1, archer: 0.3, cavalry: 0.2, catapult: 0, transport: 0, warship: 0 },
      departAt: b.at - APPROACH_MS,
      arriveAt: (b.startAt ?? b.at) - 1,
      isOwn: false,
      againstMe: false,
    };
  }

  replay(battleId: string) {
    const b = this.model.battles.find((x) => x.id === battleId);
    if (!b) return;
    // Todo a cero: guarnición en pie, muralla intacta, sin fuego.
    for (const g of this.groups.values()) g.soldiers.forEach((s) => s.img.destroy());
    this.groups.clear();
    this.garrison.forEach((s) => s.img.destroy());
    this.garrison = [];
    for (const list of [this.fires, this.gateFire, this.rubble, this.ladders]) list.forEach((f) => f.destroy());
    this.fires = [];
    this.gateFire = [];
    this.rubble = [];
    this.ladders = [];
    this.wallSmoke.forEach((e) => e.destroy());
    this.wallSmoke = [];
    this.engines.forEach((e) => (e.base.destroy(), e.arm.destroy()));
    this.engines = [];
    this.ram?.body.destroy();
    this.ram?.log.destroy();
    this.ram = null;
    this.breached = false;
    this.outcome = null;
    this.started = false;
    this.castleTaken = false;
    this.restoreBuildings();
    this.focus('gate');
    this.buildGarrison();
    const start = this.now() + 9000;
    const army = { ...this.armyFromBattle(b), arriveAt: start, departAt: start - APPROACH_MS };
    const g = this.createGroup(army, 'attack');
    for (const s of g.soldiers) {
      s.gx = s.home[0] + (24 - s.home[0]) * 0.2;
      s.gy = s.home[1] + 9;
      this.place(s);
    }
    this.replayState = { battle: b, start };
  }

  private restoreBuildings() {
    this.scene.mainGate?.clearTint().setAlpha(1).setScale(1);
    for (const w of this.scene.frontWall) w.img.clearTint().setAlpha(1).setScale(1).setVisible(true);
    const castle = this.scene.buildingSprite('castle');
    castle?.clearTint().setScale(castle.scaleX, Math.abs(castle.scaleX)).setAngle(0);
  }

  // ── Estado del combate según el servidor (o la repetición) ───────────
  private alive(): Live | null {
    const now = this.now();
    const rp = this.replayState;
    if (rp) {
      const b = rp.battle;
      const rounds = Math.max(4, b.rounds);
      const p = Phaser.Math.Clamp((now - rp.start) / (rounds * 3500), 0, 1);
      // Fracción del combate en la que cae la muralla.
      const bf = b.breachRound === null ? null : b.breachRound === 0 ? 0 : Math.min(0.9, b.breachRound / rounds);
      const breach = bf !== null && p >= bf;
      const fort = bf === null ? 1 - 0.55 * p : bf === 0 ? 0 : breach ? 0.3 : 1 - 0.7 * (p / bf);
      const att = new Map<string, number>();
      for (const a of b.armies.filter((x) => x.side === 'attack')) att.set(b.marchId, 1 - a.loss * p);
      if (!att.size) att.set(b.marchId, 1 - b.attackerLoss * p);
      // La guarnición sufre poco mientras aguanta la muralla.
      const before = bf === null ? p : Math.min(p, bf);
      const after = bf === null ? 0 : Math.max(0, p - bf);
      const defLoss = bf === null ? b.defenderLoss * p : b.defenderLoss * (0.2 * (before / Math.max(bf, 0.01)) + 0.8 * (after / Math.max(1 - bf, 0.01)));
      const winner = p >= 1 ? (b.attackerWon ? 'attack' : 'defense') : null;
      return { attack: att, defense: 1 - Math.min(b.defenderLoss, defLoss), fort, breach, winner };
    }
    const s = this.model.siege;
    if (!s) return null;
    const att = new Map(s.armies.map((a) => [a.marchId, a.alive] as const));
    const breach = s.breachRound !== null && (s.breachRound === 0 || s.breachRound <= s.rounds.length);
    return { attack: att, defense: s.garrisonAlive, fort: s.fortAlive, breach, winner: s.winner };
  }

  private killTo(list: Soldier[], aliveFrac: number) {
    const fighters = list.filter((s) => s.kind !== 'banner');
    const target = Math.round(fighters.length * (1 - Phaser.Math.Clamp(aliveFrac, 0, 1)));
    let dead = fighters.filter((s) => s.dead).length;
    // Caen primero los de la primera línea.
    const order = fighters.filter((s) => !s.dead).sort((a, b) => (a.side === 'attack' ? a.gy - b.gy : b.gy - a.gy));
    for (const s of order) {
      if (dead >= target) break;
      this.kill(s);
      dead++;
    }
  }

  private kill(s: Soldier) {
    if (s.dead) return;
    s.dead = true;
    s.diedAt = this.scene.time.now;
    const dir = s.side === 'defense' ? 1 : -1;
    if (hasUnitArt(this.scene, s.kind)) {
      // Personaje real: anima su caída (en update); del adarve, además cae al suelo.
      if (s.onWall) this.scene.tweens.add({ targets: s.img, y: s.img.y + WALL_TOP * 0.9, duration: 520, ease: 'Quad.easeIn' });
      s.img.setTint(0xb0a090);
    } else if (s.onWall) {
      // Cae del adarve.
      this.scene.tweens.add({ targets: s.img, angle: 90 * dir, y: s.img.y + WALL_TOP * 0.9, duration: 520, ease: 'Quad.easeIn' });
    } else {
      this.scene.tweens.add({ targets: s.img, angle: 90 * dir, y: s.img.y + 8, duration: 420, ease: 'Quad.easeIn' });
    }
    if (!hasUnitArt(this.scene, s.kind)) s.img.setTint(0x8a7a6a);
    s.img.setDepth(s.img.depth - 0.4);
    this.dust.emitParticleAt(s.img.x, s.img.y, 2);
  }

  // ── Máquinas de asedio ───────────────────────────────────────────────
  private deployEngines(withWall: boolean) {
    if (!this.ram) {
      const [wx, wy] = toWorld(GATE.x + 0.4, GATE.y + 1.9);
      const body = this.scene.add.image(wx, wy, 'siege:ram').setOrigin(0.5, 0.9).setScale(1.25).setDepth(GATE.x + GATE.y + 2.6);
      // El ariete apunta a la puerta (arriba a la izquierda en pantalla).
      const log = this.scene.add.image(wx - 10, wy - 40, 'siege:log').setOrigin(0.15, 0.5).setAngle(-152).setScale(1.25).setDepth(GATE.x + GATE.y + 2.55);
      this.ram = { body, log, hit: 0 };
    }
    if (!withWall || this.engines.length) return;
    // Catapultas al otro lado del río.
    for (const [gx, gy] of [
      [20.6, 41.4],
      [27.9, 41.8],
    ] as Pt[]) {
      const [wx, wy] = toWorld(gx, gy);
      const base = this.scene.add.image(wx, wy, 'siege:engine').setOrigin(0.5, 0.92).setScale(1.2).setDepth(gx + gy + 0.6);
      const arm = this.scene.add
        .image(wx + 4, wy - 92, 'siege:arm')
        .setOrigin(0.12, 0.5)
        .setScale(1.2)
        .setAngle(40)
        .setDepth(gx + gy + 0.62);
      this.engines.push({ base, arm, next: performance.now() + 800 + this.engines.length * 1700 });
    }
    // Escalas apoyadas en la muralla.
    for (const x of [19.7, 21.3, 27.2, 28.8]) {
      const [wx, wy] = toWorld(x, WALL_MAX + 0.55);
      const l = this.scene.add.image(wx, wy, 'siege:ladder').setOrigin(0.5, 1).setScale(1.1).setAngle(-8).setDepth(x + WALL_MAX + 1.4);
      this.ladders.push(l);
    }
  }

  private fireEngine(e: { base: Phaser.GameObjects.Image; arm: Phaser.GameObjects.Image; next: number }) {
    audio.play('catapult');
    this.scene.tweens.add({ targets: e.arm, angle: -70, duration: 260, ease: 'Back.easeIn', yoyo: true, hold: 300, onYoyo: undefined });
    // La piedra sale del extremo del brazo y cae sobre un tramo de muralla junto a la puerta.
    const sx = e.base.x - 30;
    const sy = e.base.y - 170;
    const tgx = GATE.x + (Math.random() - 0.5) * 9;
    const [tx, ty0] = toWorld(tgx, WALL_MAX);
    const ty = ty0 - WALL_TOP * (0.3 + Math.random() * 0.6);
    const rock = this.scene.add.image(sx, sy, 'siege:boulder').setScale(1.3).setDepth(19_700);
    const h = 260 + Math.random() * 80;
    this.scene.tweens.addCounter({
      from: 0,
      to: 1,
      delay: 200,
      duration: 1300,
      onUpdate: (tw) => {
        const k = tw.getValue() ?? 0;
        rock.setPosition(sx + (tx - sx) * k, sy + (ty - sy) * k - Math.sin(Math.PI * k) * h).setAngle(k * 540);
      },
      onComplete: () => {
        rock.destroy();
        this.impact(tx, ty);
      },
    });
  }

  private impact(x: number, y: number) {
    audio.play('impact');
    this.debris.emitParticleAt(x, y, 10);
    this.dust.emitParticleAt(x, y, 6);
    this.sparks.emitParticleAt(x, y, 8);
    this.scene.cameras.main.shake(160, 0.0035);
  }

  /** Grietas y humo en la muralla según la fuerza que le queda. */
  private damageWall(fort: number) {
    const dmg = Phaser.Math.Clamp((1 - fort) / 0.65, 0, 1);
    const tint = Phaser.Display.Color.Interpolate.ColorWithColor(
      Phaser.Display.Color.ValueToColor(0xffffff),
      Phaser.Display.Color.ValueToColor(0x8f8478),
      100,
      Math.round(dmg * 100),
    );
    const c = Phaser.Display.Color.GetColor(tint.r, tint.g, tint.b);
    for (const w of this.scene.frontWall) if (Math.abs(w.gx - GATE.x) < 7 && !this.breached) w.img.setTint(c);
    if (!this.breached) this.scene.mainGate?.setTint(c);
    // Columnas de humo a medida que se agrieta.
    const want = dmg > 0.66 ? 3 : dmg > 0.33 ? 2 : dmg > 0.1 ? 1 : 0;
    while (this.wallSmoke.length < want) {
      const gx = [21, 27.4, 19.6][this.wallSmoke.length]!;
      const [x, y] = toWorld(gx, WALL_MAX);
      const e = this.scene.add.particles(x, y - WALL_TOP * 0.6, 'fx:smoke', {
        lifespan: 2600,
        frequency: 220,
        speedY: { min: -40, max: -20 },
        speedX: { min: 4, max: 18 },
        scale: { start: 0.6, end: 2.2 },
        alpha: { start: 0.45, end: 0 },
      });
      e.setDepth(gx + WALL_MAX + 3);
      this.wallSmoke.push(e);
    }
  }

  /** La muralla cae: se derrumban la puerta y un tramo, con escombros. */
  private breach(animate = true) {
    if (this.breached) return;
    this.breached = true;
    const gate = this.scene.mainGate;
    const [gx, gy] = toWorld(GATE.x, GATE.y);
    const seg = this.scene.frontWall.filter((w) => !w.tower).sort((a, b) => Math.abs(a.gx - 20.4) - Math.abs(b.gx - 20.4))[0];
    const fall = (img: Phaser.GameObjects.Image, to: number) => {
      img.setTint(0x6a5a4c);
      if (animate) this.scene.tweens.add({ targets: img, scaleY: to, alpha: 0.9, duration: 900, ease: 'Bounce.easeOut' });
      else img.setScale(img.scaleX, to).setAlpha(0.9);
    };
    if (gate) fall(gate, 0.32);
    if (seg) fall(seg.img, 0.45);
    // Montones de escombros.
    for (const [x, y, n] of [
      [GATE.x, GATE.y + 0.3, 12],
      [(seg?.gx ?? 20.4) - 0.5, WALL_MAX + 0.4, 9],
    ] as [number, number, number][]) {
      for (let i = 0; i < n; i++) {
        const [wx, wy] = toWorld(x + (Math.random() - 0.5) * 2.4, y + Math.random() * 0.9);
        this.rubble.push(
          this.scene.add
            .image(wx, wy, 'siege:stone')
            .setScale(1.2 + Math.random() * 1.6)
            .setAngle(Math.random() * 360)
            .setDepth(x + y + 1.1),
        );
      }
    }
    // Los arqueros del adarve junto a la brecha caen con ella.
    for (const s of this.garrison) if (s.onWall && Math.abs(s.gx - GATE.x) < 4.2 && !s.dead) this.kill(s);
    for (const l of this.ladders) this.scene.tweens.add({ targets: l, alpha: 0, duration: 800, onComplete: () => l.destroy() });
    this.ladders = [];
    if (animate) {
      audio.play('collapse');
      for (let i = 0; i < 8; i++) this.dust.emitParticleAt(gx + (Math.random() - 0.5) * 260, gy - Math.random() * 70, 5);
      this.debris.emitParticleAt(gx, gy - 50, 24);
      this.sparks.emitParticleAt(gx, gy - 40, 30);
      this.scene.cameras.main.shake(650, 0.009);
    }
    this.gateFire.push(...addFire(this.scene, gx - 50, gy - 30, 0.7, GATE.x + GATE.y + 1.2));
  }

  /** Secuelas: la ciudad arde y el castillo cae (si ganaron los atacantes). */
  private aftermath(animate: boolean) {
    if (this.fires.length) return;
    this.breach(animate);
    const spots = this.scene
      .buildingSpots()
      .filter((s) => s.type !== 'castle')
      .sort((a, b) => b.gy - a.gy)
      .slice(0, 5);
    spots.forEach((sp, i) => {
      const go = () => {
        const [x, y] = toWorld(sp.gx, sp.gy);
        this.fires.push(...addFire(this.scene, x, y - 30, 0.75 + sp.tier * 0.1, sp.gx + sp.gy + 6));
      };
      if (animate) this.scene.time.delayedCall(600 + i * 700, go);
      else go();
    });
    this.takeCastle(animate);
  }

  /** El castillo cae: se oscurece, se hunde, arde y cambia el estandarte. */
  private takeCastle(animate: boolean) {
    if (this.castleTaken) return;
    this.castleTaken = true;
    const castle = this.scene.buildingSprite('castle');
    const [cx, cy] = toWorld(CASTLE_C.x, CASTLE_C.y);
    const burn = () => {
      for (const [dx, dy, sc] of [
        [-60, -120, 1.0],
        [50, -150, 0.9],
        [0, -60, 1.2],
      ] as [number, number, number][])
        this.fires.push(...addFire(this.scene, cx + dx, cy + dy, sc, CASTLE.x + CASTLE.y + CASTLE.w + CASTLE.d + 2));
    };
    if (castle) {
      if (animate) {
        this.scene.tweens.add({ targets: castle, scaleY: castle.scaleY * 0.86, duration: 1600, delay: 900, ease: 'Bounce.easeOut' });
        this.scene.tweens.addCounter({
          from: 255,
          to: 120,
          duration: 2600,
          onUpdate: (tw) => {
            const v = Math.round(tw.getValue() ?? 255);
            castle.setTint(Phaser.Display.Color.GetColor(v, Math.round(v * 0.9), Math.round(v * 0.82)));
          },
        });
      } else castle.setTint(0x786c62).setScale(castle.scaleX, castle.scaleY * 0.86);
    }
    if (animate) {
      this.scene.time.delayedCall(700, () => {
        audio.play('collapse');
        this.debris.emitParticleAt(cx, cy - 120, 30);
        for (let i = 0; i < 6; i++) this.dust.emitParticleAt(cx + (Math.random() - 0.5) * 300, cy - Math.random() * 160, 5);
        this.scene.cameras.main.shake(700, 0.008);
        burn();
      });
    } else burn();
  }

  private finish(g: Group, p: number, animate = true) {
    const b = g.battle!;
    const mine = b.armies.find((a) => a.marchId === g.army.id);
    const loss = mine ? mine.loss : b.attackerWon ? b.attackerLoss : 1;
    this.killTo(g.soldiers, 1 - loss * p);
    if (g.side === 'attack') this.killTo(this.defenders(), 1 - b.defenderLoss * p);
    if (p >= 1 && !g.done) {
      g.done = true;
      this.outcome = b.attackerWon ? 'attack' : 'defense';
      if (b.breachRound !== null || b.attackerWon) this.breach(animate);
      if (b.attackerWon) {
        this.defenders()
          .filter((s) => s.kind === 'banner')
          .forEach((s) => this.kill(s));
        this.aftermath(animate);
        if (animate) this.focus('castle');
      } else {
        g.soldiers.filter((s) => s.kind === 'banner').forEach((s) => this.kill(s));
        if (this.ram) this.gateFire.push(...addFire(this.scene, this.ram.body.x, this.ram.body.y - 40, 0.6, this.ram.body.depth + 0.1));
      }
      if (animate) {
        const me = this.viewerSide();
        audio.play(me === null ? 'horn' : me === this.outcome ? 'victory' : 'defeat');
      }
    }
  }

  private defenders() {
    return [...this.garrison, ...[...this.groups.values()].filter((g) => g.side === 'defense').flatMap((g) => g.soldiers)];
  }

  /** Lleva la cámara a la zona clave (puerta, calles o castillo). */
  private focus(where: 'gate' | 'inside' | 'castle') {
    if (this.camTarget === where) return;
    this.camTarget = where;
    const cam = this.scene.cameras.main;
    const [x, y] = where === 'gate' ? toWorld(24, 35.6) : where === 'inside' ? toWorld(23.5, 31) : toWorld(CASTLE_C.x + 2, CASTLE_C.y + 4);
    cam.pan(x, y, where === 'castle' ? 2600 : 1600, 'Sine.easeInOut');
  }

  /** Siguiente punto del camino: el río se cruza por el puente y la muralla por la puerta. */
  private waypoint(s: Soldier, tx: number, ty: number): Pt {
    const crossRiver = (s.gy > RIVER.y1 && ty < RIVER.y0) || (s.gy < RIVER.y0 && ty > RIVER.y1);
    if (crossRiver && Math.abs(s.gx - BRIDGE.x) > BRIDGE.half) {
      const bx = BRIDGE.x + Phaser.Math.Clamp(s.gx - BRIDGE.x, -BRIDGE.half, BRIDGE.half) * 0.8;
      return [bx, s.gy > RIVER.y1 ? RIVER.y1 + 0.5 : RIVER.y0 - 0.5];
    }
    const inTarget = ty < WALL_MAX - 0.2;
    const inNow = s.gy < WALL_MAX - 0.2;
    if (inTarget !== inNow && Math.abs(s.gx - GATE.x) > 1.1) {
      const gx = GATE.x + Phaser.Math.Clamp(s.gx - GATE.x, -1, 1);
      return [gx, inNow ? WALL_MAX - 0.7 : WALL_MAX + 0.7];
    }
    return [tx, ty];
  }

  // ── Bucle ────────────────────────────────────────────────────────────
  private lastFrame = 0;
  private update(time: number, _phaserDt: number) {
    // Tiempo real entre fotogramas (Phaser recorta su delta a ~17 ms y, en
    // equipos lentos, los soldados irían a cámara lenta).
    const real = performance.now();
    const dt = this.lastFrame ? Math.min(250, real - this.lastFrame) : 16;
    this.lastFrame = real;
    const now = this.now();
    const step = Math.floor(time / 120);
    const live = this.alive();
    const attackers = [...this.groups.values()].filter((g) => g.side === 'attack');
    const fighting = attackers.some((g) => g.army.arriveAt <= now && !g.done) && this.outcome === null;
    const winner = live?.winner ?? this.outcome;
    const breached = this.breached || !!live?.breach;
    // Avance dentro de la ciudad: la guarnición retrocede a medida que cae.
    const push = breached && live ? Phaser.Math.Clamp(1 - live.defense, 0, 1) : 0;

    if (fighting && !this.started) {
      this.started = true;
      audio.play('horn');
      this.deployEngines((live?.fort ?? 1) > 0 && !live?.breach);
    }

    // Estado del combate según el servidor.
    if (live && fighting) {
      for (const g of attackers) this.killTo(g.soldiers, live.attack.get(g.army.id) ?? 1);
      for (const g of this.groups.values()) if (g.side === 'defense') this.killTo(g.soldiers, live.attack.get(g.army.id) ?? 1);
      this.killTo(this.garrison, live.defense);
      this.damageWall(live.fort);
      if (live.breach) {
        this.breach();
        this.focus('inside');
      }
      if (this.replayState && live.winner) {
        const g = attackers[0];
        if (g && !g.battle) {
          g.battle = this.replayState.battle;
          g.resolveStart = performance.now();
        }
      }
    }
    for (const g of attackers) {
      if (g.resolveStart !== null && g.resolveStart > 0 && !g.done) {
        this.finish(g, Phaser.Math.Clamp((performance.now() - g.resolveStart) / RESOLVE_MS, 0, 1));
      }
    }

    // Movimiento de cada ejército.
    for (const g of attackers) {
      const left = g.army.arriveAt - now;
      const arrived = left <= 0;
      const won = (g.done && g.battle?.attackerWon) || winner === 'attack';
      const lost = (g.done && !g.battle?.attackerWon) || winner === 'defense';
      for (const s of g.soldiers) {
        if (s.dead) continue;
        let t: Pt;
        if (!arrived) {
          // Aproximación por el camino: aparecen cuando faltan 40 s.
          const prog = Phaser.Math.Clamp(1 - left / APPROACH_MS, 0, 1);
          t = [s.home[0], s.home[1] + (1 - prog) * 12];
          s.img.setVisible(prog > 0);
        } else if (!s.img.visible) {
          // Llegó de golpe (acelerador): aparece ya junto al río.
          s.img.setVisible(true);
          [s.gx, s.gy] = [s.home[0], s.home[1] + 2];
          t = s.post;
        } else if (won) {
          // Asalto al castillo: lo rodean (el estandarte, a su puerta).
          const a = (s.phase * 1.7 + s.home[0] * 2.3) % (Math.PI * 2);
          const r = s.kind === 'banner' ? 0 : 4.6 + (s.home[1] % 1) * 1.2;
          t = s.kind === 'banner' ? [CASTLE.x + CASTLE.w + 0.6, CASTLE.y + CASTLE.d + 0.6] : [CASTLE_C.x + Math.cos(a) * r, CASTLE_C.y + Math.abs(Math.sin(a)) * r];
        } else if (lost) {
          t = [s.home[0], s.home[1] + 10];
        } else if (breached && (s.kind !== 'archer' || push > 0.5)) {
          // Dentro: el frente avanza a medida que cae la guarnición.
          t = [s.inside[0], s.inside[1] - push * 5];
        } else t = s.post;
        s.tx = t[0];
        s.ty = t[1];
      }
      if (lost) g.soldiers.forEach((s) => !s.dead && s.img.setAlpha(Math.max(0, s.img.alpha - dt / 9000)));
    }
    for (const g of this.groups.values()) {
      if (g.side !== 'defense') continue;
      const arrived = g.army.arriveAt <= now;
      for (const s of g.soldiers) {
        s.img.setVisible(arrived || g.army.arriveAt - now < APPROACH_MS);
        if (breached && !s.dead) [s.tx, s.ty] = [s.inside[0], s.inside[1] - push * 5];
      }
    }
    for (const s of this.garrison) {
      if (s.dead || s.onWall) continue;
      if (winner === 'attack' || this.outcome === 'attack') [s.tx, s.ty] = [CASTLE_C.x + 1, CASTLE_C.y + 2.5];
      else if (breached && s.kind !== 'banner') [s.tx, s.ty] = [s.inside[0], Math.min(s.inside[1], WALL_MAX - 1.9) - push * 5];
    }

    const all = [...this.garrison, ...[...this.groups.values()].flatMap((g) => g.soldiers)];
    let engagedAny = false;
    for (const s of all) {
      if (s.dead) {
        const f = Math.floor((time - s.diedAt) / 110);
        if (f <= 6) setFigure(s.img, s.kind, s.color, f, 'die', s.back);
        continue;
      }
      const [wx, wy] = s.onWall ? [s.tx, s.ty] : this.waypoint(s, s.tx, s.ty);
      const dx = wx - s.gx;
      const dy = wy - s.gy;
      const d = Math.hypot(dx, dy);
      const moving = d > 0.05;
      if (moving) {
        // Si va muy retrasado (llegada acelerada o persecución), aprieta el paso.
        const sp = fighting && !s.onWall ? Math.max(s.speed, d / 3) : s.speed;
        const k = Math.min(1, (sp * dt) / 1000 / d);
        s.gx += dx * k;
        s.gy += dy * k;
        // Hacia arriba en la pantalla (x-y crece) = mirando a la derecha.
        const sx = dx - dy;
        if (Math.abs(sx) > 0.01) s.img.setFlipX(sx < 0);
        // Hacia arriba en la pantalla (x+y decrece) = de espaldas.
        if (Math.abs(dx + dy) > 0.01) s.back = dx + dy < 0;
      } else if (!s.onWall) {
        s.img.setFlipX(s.side === 'defense');
        s.back = s.side === 'attack' && winner !== 'defense';
      }
      this.place(s);
      const melee = s.kind === 'spearman' || s.kind === 'cavalry';
      const atFront = breached ? Math.abs(s.gy - (WALL_MAX - 1.6 - push * 5)) < 1.4 : s.side === 'attack' ? s.gy < WALL_MAX + 1.6 : false;
      const engaged = fighting && melee && !moving && atFront;
      if (engaged) {
        engagedAny = true;
        s.img.x += Math.sin(time * 0.012 + s.phase * 1.7) * 6 * (s.side === 'attack' ? -1 : 1);
      }
      const shooting = fighting && s.kind === 'archer' && !moving && (s.onWall || s.side === 'attack' || breached);
      const cheering = !fighting && !moving && winner !== null && (winner === s.side);
      const pose: Pose = s.kind === 'banner' ? 'walk' : moving ? 'walk' : engaged || shooting ? 'attack' : cheering ? 'cheer' : 'idle';
      setFigure(s.img, s.kind, s.color, step + s.phase, pose, s.back);
    }

    if (fighting) {
      // Choque de armas cuerpo a cuerpo (dentro) y chispas.
      if (breached && engagedAny && time > this.nextClash) {
        this.nextClash = time + 160 + Math.random() * 260;
        audio.play('clash');
        const [cx, cy] = toWorld(GATE.x + (Math.random() - 0.5) * 3.5, WALL_MAX - 1.6 - push * 5);
        this.sparks.emitParticleAt(cx, cy - 22, 4);
      }
      // Ariete contra la puerta (hasta que cae).
      if (this.ram && !this.breached) {
        this.ram.hit += dt;
        const cyc = (this.ram.hit % 1400) / 1400;
        const swing = cyc < 0.75 ? -Math.sin((cyc / 0.75) * Math.PI) * 18 : 0;
        const [lx, ly] = [this.ram.body.x - 10, this.ram.body.y - 40];
        this.ram.log.setPosition(lx + swing * Math.cos(Phaser.Math.DegToRad(-152)), ly + swing * Math.sin(Phaser.Math.DegToRad(-152)));
        if (cyc > 0.74 && cyc < 0.76 + dt / 1400) {
          const [gx, gy] = toWorld(GATE.x, GATE.y);
          audio.play('ram');
          this.sparks.emitParticleAt(gx + 10, gy - 20, 6);
          this.dust.emitParticleAt(gx + 10, gy - 10, 3);
          this.debris.emitParticleAt(gx + 10, gy - 30, 3);
          this.scene.mainGate?.setX(this.scene.mainGate.x + (Math.random() - 0.5) * 3);
        }
      }
      // Catapultas (solo mientras queda muralla que derribar).
      if (!this.breached) {
        const t = performance.now();
        for (const e of this.engines) {
          if (t >= e.next) {
            e.next = t + 3000 + Math.random() * 1600;
            this.fireEngine(e);
          }
        }
        // Escaladores: suben por una escala y los derriban desde el adarve.
        if (this.ladders.length && time > this.nextClimb) {
          this.nextClimb = time + 1600 + Math.random() * 1400;
          this.climb();
        }
      }
      if (time > this.nextArrow) {
        this.nextArrow = time + 110 + Math.random() * 140;
        this.shootArrow();
      }
    }
  }

  private climb() {
    const l = this.ladders[Math.floor(Math.random() * this.ladders.length)];
    const g = [...this.groups.values()].find((x) => x.side === 'attack' && !x.done);
    if (!l || !g) return;
    const img = this.scene.add
      .image(l.x, l.y, figure(this.scene, 'spearman', g.army.color, 0))
      .setScale(FIG_SCALE)
      .setDepth(l.depth + 0.05);
    setFigure(img, 'spearman', g.army.color, 0, 'walk', true);
    const top = l.y - WALL_TOP * 0.95;
    this.scene.tweens.add({
      targets: img,
      y: top,
      duration: 1500,
      ease: 'Sine.easeIn',
      onUpdate: () => setFigure(img, 'spearman', g.army.color, Math.floor(this.scene.time.now / 120), 'walk', true),
      onComplete: () => {
        this.sparks.emitParticleAt(img.x, img.y - 30, 6);
        audio.play('clash');
        // Rechazado desde el adarve: cae.
        this.scene.tweens.add({
          targets: img,
          y: l.y + 6,
          angle: -90,
          duration: 520,
          delay: 250,
          ease: 'Quad.easeIn',
          onComplete: () => {
            this.dust.emitParticleAt(img.x, img.y, 3);
            this.scene.tweens.add({ targets: img, alpha: 0, delay: 600, duration: 500, onComplete: () => img.destroy() });
          },
        });
      },
    });
  }

  private shootArrow() {
    const att = [...this.groups.values()].filter((g) => g.side === 'attack' && !g.done).flatMap((g) => g.soldiers.filter((s) => !s.dead && s.img.visible));
    const def = this.defenders().filter((s) => !s.dead);
    // Mientras aguanta la muralla, disparan sobre todo los del adarve.
    const fromAtt = Math.random() < (this.breached ? 0.5 : 0.35);
    const shooters = (fromAtt ? att : def).filter((s) => s.kind === 'archer');
    const targets = (fromAtt ? def : att).filter((s) => s.kind !== 'banner');
    const s = shooters[Math.floor(Math.random() * shooters.length)];
    if (!s) return;
    if (Math.random() < 0.15) audio.play('arrows');
    const t = targets[Math.floor(Math.random() * targets.length)];
    const [sx, sy] = [s.img.x, s.img.y - 34];
    const [tx, ty] = t ? [t.img.x + (Math.random() - 0.5) * 30, t.img.y - 18] : toWorld(GATE.x + (Math.random() - 0.5) * 6, GATE.y);
    const arrow = this.scene.add.image(sx, sy, 'fx:arrow').setScale(1.6).setDepth(19_500);
    const h = 90 + Math.random() * 70;
    this.scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: 700 + Math.random() * 250,
      onUpdate: (tw) => {
        const k = tw.getValue() ?? 0;
        const x = sx + (tx - sx) * k;
        const y = sy + (ty - sy) * k - Math.sin(Math.PI * k) * h;
        const k2 = Math.min(1, k + 0.02);
        const x2 = sx + (tx - sx) * k2;
        const y2 = sy + (ty - sy) * k2 - Math.sin(Math.PI * k2) * h;
        arrow.setPosition(x, y).setRotation(Math.atan2(y2 - y, x2 - x));
      },
      onComplete: () => {
        this.dust.emitParticleAt(tx, ty + 8, 1);
        this.scene.tweens.add({ targets: arrow, alpha: 0, delay: 500, duration: 400, onComplete: () => arrow.destroy() });
      },
    });
  }
}
