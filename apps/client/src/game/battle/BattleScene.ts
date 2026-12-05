import Phaser from 'phaser';
import { totalTroops, type UnitType } from '@imperium/shared';
import { Channel } from '../bridge';
import { SPRITES, spriteUrl } from '../art/sprites';
import { rng } from '../art/iso';
import { WALK_FRAMES, addFire, ensureFx, hasUnitArt, loadUnits, setFigure, type FigureKind, type Pose } from '../world/troopArt';
import { figuresFor, mixOf, splitFigures, type PlaceArmy, type PlaceBattle, type PlaceModel } from './place';

/**
 * Visor de un lugar: ciudad, campamento o ejército en campo abierto.
 *
 * Tranquilo → la guarnición en calma. Ejércitos en camino → se les ve llegar
 * (cuenta atrás real del servidor). Al llegar → combate en curso hasta que el
 * servidor lo resuelve; entonces se representa el resultado REAL (quién gana y
 * la proporción de bajas). Es una recreación visual: el combate se calcula una
 * sola vez en el servidor.
 */

export interface ToBattle {
  model: PlaceModel;
  clock: number;
  /** Repetir un combate ya resuelto. */
  replay: string;
}
export const toBattle = new Channel<ToBattle>();

export const VIEW_W = 1280;
export const VIEW_H = 720;
/** Segundos de aproximación visibles antes de llegar. */
export const APPROACH_MS = 40_000;
const RESOLVE_MS = 5200;
const FRONT_A = 560;
const FRONT_D = 700;
const GROUND_Y = 470;
/** En las islas, el mar llega hasta aquí (x): los barcos se quedan en el agua. */
const SHORE_X = 470;

interface Soldier {
  img: Phaser.GameObjects.Image;
  kind: FigureKind;
  color: string;
  phase: number;
  hx: number;
  hy: number;
  dead: boolean;
  /** Mira a la izquierda (defensores). */
  left: boolean;
  melee: boolean;
  diedAt: number;
}

/** Escala de las figuras: personaje real (hoja 3D) o figura dibujada. */
const ART_SCALE = 0.78;
const DRAW_SCALE = 1.15;

interface Group {
  army: PlaceArmy;
  soldiers: Soldier[];
  battle: PlaceBattle | null;
  /** Instante local en que empezó a representarse el resultado. */
  resolveStart: number | null;
  synthetic: boolean;
  fx: Phaser.GameObjects.GameObject[];
  done: boolean;
}

export class BattleScene extends Phaser.Scene {
  private model!: PlaceModel;
  private clockOffset = 0;
  private openedAt = 0;
  private fort: Phaser.GameObjects.Image | null = null;
  private defenders: Soldier[] = [];
  private groups = new Map<string, Group>();
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
  private dust!: Phaser.GameObjects.Particles.ParticleEmitter;
  private fortFire: Phaser.GameObjects.GameObject[] = [];
  private nextArrow = 0;
  private offs: (() => void)[] = [];
  private builtKey = '';
  private defenderFallen = 0;

  constructor() {
    super('battle');
  }

  init(data: { model: PlaceModel; clockOffset: number }) {
    this.model = data.model;
    this.clockOffset = data.clockOffset;
  }

  private now() {
    return Date.now() + this.clockOffset;
  }

  preload() {
    for (const name of Object.keys(SPRITES)) {
      if (name.startsWith('bt_') || /^(tree|grove|rock)_/.test(name)) this.load.image(`s:${name}`, spriteUrl(name));
    }
  }

  create() {
    if (import.meta.env.DEV) (globalThis as unknown as { __battle: unknown }).__battle = this;
    ensureFx(this);
    loadUnits(this);
    this.openedAt = this.now();
    this.cameras.main.setBackgroundColor('#4f7a35');
    this.sparks = this.add.particles(0, 0, 'fx:spark', {
      lifespan: 360,
      speed: { min: 60, max: 170 },
      scale: { start: 0.7, end: 0 },
      tint: [0xfff2b0, 0xffb347, 0xffffff],
      blendMode: Phaser.BlendModes.ADD,
      emitting: false,
    });
    this.sparks.setDepth(5000);
    this.dust = this.add.particles(0, 0, 'fx:dust', {
      lifespan: 1100,
      speedY: { min: -18, max: -4 },
      speedX: { min: -20, max: 20 },
      scale: { start: 0.6, end: 2 },
      alpha: { start: 0.55, end: 0 },
      emitting: false,
    });
    this.dust.setDepth(4000);
    this.build();
    this.offs.push(
      toBattle.on('model', (m) => {
        const rebuild = m.key !== this.model.key;
        this.model = m;
        if (rebuild) this.build();
        else this.sync();
      }),
      toBattle.on('clock', (c) => (this.clockOffset = c)),
      toBattle.on('replay', (id) => this.replay(id)),
    );
    const off = () => this.offs.forEach((o) => o());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, off);
    this.events.once(Phaser.Scenes.Events.DESTROY, off);
  }

  // ── Escenario ─────────────────────────────────────────────────────────
  private build() {
    this.children.list.filter((c) => c !== this.sparks && c !== this.dust).forEach((c) => c.destroy());
    this.groups.clear();
    this.defenders = [];
    this.fortFire = [];
    this.fort = null;
    this.defenderFallen = 0;
    this.builtKey = this.model.key;
    this.paintGround();
    const m = this.model;
    if (m.kind !== 'field') {
      const key = m.kind === 'camp' ? 'bt_camp' : `bt_fort_${m.spriteColor}_${m.tier}`;
      const info = SPRITES[key];
      if (info) {
        const sc = (m.kind === 'camp' ? 520 : 560) / info.w;
        this.fort = this.add
          .image(980, 400, `s:${key}`)
          .setOrigin(info.ax / info.w, info.ay / info.h)
          .setScale(sc)
          .setDepth(400);
        if (m.looted) this.fort.setTint(0x6a6058);
      }
    }
    this.buildDefenders();
    this.sync();
  }

  private paintGround() {
    const isle = !!this.model.island;
    const key = `bt:ground:${this.model.kind}${isle ? ':isle' : ''}`;
    if (!this.textures.exists(key)) {
      const c = document.createElement('canvas');
      c.width = VIEW_W;
      c.height = VIEW_H;
      const g = c.getContext('2d')!;
      const grd = g.createLinearGradient(0, 0, 0, VIEW_H);
      grd.addColorStop(0, '#5f8a3e');
      grd.addColorStop(1, '#46702e');
      g.fillStyle = grd;
      g.fillRect(0, 0, VIEW_W, VIEW_H);
      const r = rng(this.model.kind.length * 97 + 5);
      for (let i = 0; i < 2600; i++) {
        g.fillStyle = r() < 0.5 ? 'rgba(130,170,80,0.25)' : 'rgba(40,70,25,0.22)';
        const x = r() * VIEW_W;
        const y = r() * VIEW_H;
        g.beginPath();
        g.ellipse(x, y, 4 + r() * 16, 2 + r() * 6, 0, 0, Math.PI * 2);
        g.fill();
      }
      // Camino de tierra hacia la puerta (o cruzando el campo).
      g.lineCap = 'round';
      const road = (w: number, col: string) => {
        g.strokeStyle = col;
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(-40, GROUND_Y + 30);
        g.bezierCurveTo(300, GROUND_Y + 70, 600, GROUND_Y - 10, this.model.kind === 'field' ? VIEW_W + 40 : 960, this.model.kind === 'field' ? GROUND_Y - 30 : GROUND_Y - 40);
        g.stroke();
      };
      road(110, 'rgba(90,64,36,0.35)');
      road(90, '#b09068');
      road(60, '#c3a57a');
      for (let i = 0; i < 400; i++) {
        g.fillStyle = 'rgba(110,84,52,0.35)';
        g.fillRect(r() * VIEW_W, GROUND_Y - 40 + r() * 110, 2, 2);
      }
      if (isle) {
        // Mar a la izquierda, playa y espuma: el desembarco.
        const sea = g.createLinearGradient(0, 0, SHORE_X, 0);
        sea.addColorStop(0, '#1d4f73');
        sea.addColorStop(1, '#2f7a97');
        const shore = (dx: number) => {
          g.beginPath();
          g.moveTo(-10, -10);
          for (let y = -10; y <= VIEW_H + 10; y += 20) g.lineTo(SHORE_X + dx + Math.sin(y * 0.021) * 26 + Math.sin(y * 0.057) * 10, y);
          g.lineTo(-10, VIEW_H + 10);
          g.closePath();
        };
        g.fillStyle = '#d8c48e';
        shore(46);
        g.fill();
        g.fillStyle = sea;
        shore(0);
        g.fill();
        g.strokeStyle = 'rgba(235,248,245,0.7)';
        g.lineWidth = 4;
        shore(0);
        g.stroke();
        g.strokeStyle = 'rgba(220,240,240,0.28)';
        g.lineWidth = 2;
        for (let i = 0; i < 160; i++) {
          const x = r() * (SHORE_X - 40);
          const y = r() * VIEW_H;
          g.beginPath();
          g.moveTo(x - 8, y);
          g.quadraticCurveTo(x, y - 3, x + 8, y);
          g.stroke();
        }
      }
      const v = g.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.4, VIEW_W / 2, VIEW_H / 2, VIEW_W * 0.75);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(1, 'rgba(0,0,0,0.45)');
      g.fillStyle = v;
      g.fillRect(0, 0, VIEW_W, VIEW_H);
      this.textures.addCanvas(key, c);
    }
    this.add.image(0, 0, key).setOrigin(0).setDepth(-100);
    // Arboleda en los bordes.
    const r = rng(1234);
    for (let i = 0; i < 46; i++) {
      const top = i % 2 === 0;
      const x = r() * VIEW_W;
      const y = top ? 40 + r() * 170 : 640 + r() * 110;
      if (!top && x > 700 && this.model.kind !== 'field') continue;
      if (this.model.island && x < SHORE_X + 80) continue;
      if (top && x > 760 && x < 1240 && this.model.kind !== 'field') continue;
      const name = r() < 0.3 ? `grove_${Math.floor(r() * 4)}` : `tree_${Math.floor(r() * 2)}`;
      const info = SPRITES[name];
      if (!info) continue;
      this.add
        .image(x, y, `s:${name}`)
        .setOrigin(info.ax / info.w, info.ay / info.h)
        .setScale(0.85 + r() * 0.4)
        .setDepth(y)
        .setFlipX(r() < 0.5);
    }
  }

  private addSoldier(kind: FigureKind, color: string, x: number, y: number, left: boolean, seed: number): Soldier {
    const img = this.add.image(x, y, '__DEFAULT').setDepth(y);
    const s: Soldier = { img, kind, color, phase: seed % WALK_FRAMES, hx: x, hy: y, dead: false, left, melee: !['archer', 'banner', 'cart', 'catapult', 'transport', 'warship'].includes(kind), diedAt: 0 };
    this.pose(s, 'idle', 0);
    return s;
  }

  /** Fotograma y escala de una figura (personaje real si ya cargó). */
  private pose(s: Soldier, pose: Pose, frame: number) {
    setFigure(s.img, s.kind, s.color, frame, pose);
    const unit = s.img.getData('fig') === 'unit';
    s.img.setScale(s.kind === 'banner' ? 1.3 : unit ? ART_SCALE : DRAW_SCALE).setFlipX(s.left);
  }

  private formation(kinds: UnitType[], frontX: number, dir: 1 | -1, laneY: number) {
    // Columnas: caballería delante, después lanceros y arqueros detrás.
    const order: UnitType[] = ['cavalry', 'swordsman', 'spearman', 'archer', 'catapult', 'warship', 'transport'];
    const sorted = [...kinds].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    const perCol = 6;
    const r = rng(kinds.length * 31 + Math.round(frontX));
    return sorted.map((k, i) => {
      const col = Math.floor(i / perCol);
      const row = i % perCol;
      const rowsInCol = Math.min(perCol, sorted.length - col * perCol);
      return {
        kind: k,
        x: frontX - dir * (col * 40 + (k === 'cavalry' ? 0 : 6)) + (r() - 0.5) * 8,
        y: laneY + (row - (rowsInCol - 1) / 2) * 30 + (col % 2) * 8 + (r() - 0.5) * 4,
      };
    });
  }

  private buildDefenders() {
    const m = this.model;
    let kinds: UnitType[] = [];
    if (m.kind === 'field' && m.defender) kinds = splitFigures(figuresFor(m.defender.size), m.defender.mix);
    else if (m.garrison) kinds = splitFigures(figuresFor(totalTroops(m.garrison)), mixOf(m.garrison));
    else if (m.kind === 'city') kinds = ['spearman', 'spearman', 'archer', 'spearman', 'archer']; // guardia visible; el total es secreto
    const color = m.color;
    const front = m.kind === 'field' ? 760 : FRONT_D;
    this.formation(kinds, front, -1, GROUND_Y - 10).forEach((p, i) => {
      this.defenders.push(this.addSoldier(p.kind, color, p.x, p.y, true, i));
    });
    if (m.kind === 'field' && m.defender) {
      this.defenders.push(this.addSoldier('banner', color, front + 50, GROUND_Y - 70, true, 1));
    } else if (m.kind === 'city') {
      this.defenders.push(this.addSoldier('banner', color, FRONT_D + 70, GROUND_Y - 90, true, 2));
    }
  }

  // ── Sincronización con el modelo ─────────────────────────────────────
  private sync() {
    const m = this.model;
    const now = this.now();
    // Fuego en la ciudad saqueada.
    const burning = (m.burningUntil ?? 0) > now || (m.kind === 'camp' && m.looted);
    if (burning && this.fortFire.length === 0 && this.fort) this.igniteFort();
    // Ejércitos que llegan.
    for (const a of m.attackers) {
      const g = this.groups.get(a.id);
      if (!g) this.createGroup(a, false);
      else if (!g.battle) g.army = { ...g.army, departAt: a.departAt, arriveAt: a.arriveAt }; // aceleraciones
    }
    // Combates: enlaza cada resultado con su ejército (o muestra las secuelas).
    for (const sa of m.siege?.armies ?? []) {
      if (sa.side === 'attack' && !this.groups.has(sa.marchId)) {
        this.createGroup({ id: sa.marchId, name: sa.ownerName, color: sa.color, size: sa.size, approx: !sa.isOwn, mix: sa.mix, departAt: 0, arriveAt: m.siege!.startAt, isOwn: sa.isOwn, againstMe: false }, false);
      }
    }
    for (const b of m.battles) {
      let g = this.groups.get(b.marchId);
      if (!g) {
        // Combate anterior a abrir el visor: secuelas, sin animación.
        if (b.at < this.openedAt - 5000 && b !== m.battles[m.battles.length - 1]) continue;
        g = this.createGroup(this.armyFromBattle(b), true);
      }
      const linked = [g, ...b.armies.map((a) => this.groups.get(a.marchId)).filter((x): x is Group => !!x && x !== g)];
      for (const gg of linked) {
        if (gg.battle) continue;
        gg.battle = b;
        const old = b.at < this.openedAt - 8000 && !gg.resolveStart;
        gg.resolveStart = old ? -1 : performance.now();
        if (old) this.applyOutcome(gg, 1);
      }
    }
  }

  private armyFromBattle(b: PlaceBattle): PlaceArmy {
    const sent = b.report?.attackerSent;
    const size = sent ? totalTroops(sent) : 40;
    return {
      id: b.marchId,
      name: b.attackerName,
      color: b.attackerColor,
      size,
      approx: !sent,
      mix: sent ? mixOf(sent) : { spearman: 0.4, swordsman: 0.1, archer: 0.3, cavalry: 0.2, catapult: 0, transport: 0, warship: 0 },
      departAt: b.at - APPROACH_MS,
      arriveAt: b.at,
      isOwn: false,
      againstMe: false,
    };
  }

  private createGroup(a: PlaceArmy, synthetic: boolean): Group {
    const lane = GROUND_Y + 10 + (this.groups.size % 3) * 34;
    const kinds = splitFigures(figuresFor(a.size), a.mix);
    const soldiers = this.formation(kinds, FRONT_A, 1, lane).map((p, i) => this.addSoldier(p.kind, a.color, p.x, p.y, false, i + 3));
    const banner = this.addSoldier('banner', a.color, FRONT_A - 26, lane - 90, false, 0);
    banner.melee = false;
    soldiers.push(banner);
    const g: Group = { army: a, soldiers, battle: null, resolveStart: null, synthetic, fx: [], done: false };
    this.groups.set(a.id, g);
    return g;
  }

  private replay(battleId: string) {
    const b = this.model.battles.find((x) => x.id === battleId);
    if (!b) return;
    const ex = this.groups.get(b.marchId);
    if (ex) {
      ex.soldiers.forEach((s) => s.img.destroy());
      ex.fx.forEach((f) => f.destroy());
      this.groups.delete(b.marchId);
    }
    // Revive a los defensores y apaga el fuego para volver a empezar.
    for (const d of this.defenders) {
      d.dead = false;
      d.img.setAngle(0).clearTint().setAlpha(1).setPosition(d.hx, d.hy).setDepth(d.hy);
    }
    this.defenderFallen = 0;
    this.fortFire.forEach((f) => f.destroy());
    this.fortFire = [];
    const now = this.now();
    const army = { ...this.armyFromBattle(b), arriveAt: now + 7000, departAt: now + 7000 - APPROACH_MS };
    const g = this.createGroup(army, true);
    // El resultado se representa tras unos segundos de combate.
    this.time.delayedCall(7000 + 3500, () => {
      if (this.groups.get(army.id) !== g) return;
      g.battle = b;
      g.resolveStart = performance.now();
    });
  }

  private igniteFort() {
    if (!this.fort) return;
    const x = this.fort.x;
    const y = this.fort.y;
    this.fortFire = [
      ...addFire(this, x - 90, y - 40, 1.6, y + 10),
      ...addFire(this, x + 60, y - 10, 1.3, y + 20),
      ...addFire(this, x - 10, y + 50, 1.1, y + 60),
    ];
  }

  /** Aplica el resultado (p = 0..1 del avance de la resolución). */
  private applyOutcome(g: Group, p: number) {
    const b = g.battle!;
    const aLoss = b.report ? totalTroops(b.report.attackerLost) / Math.max(1, totalTroops(b.report.attackerSent)) : b.attackerLoss;
    const dLoss = b.report ? totalTroops(b.report.defenderLost) / Math.max(1, totalTroops(b.report.defenderTroops)) : b.defenderLoss;
    const attackerLoss = b.attackerWon ? aLoss : 1;
    const defenderLoss = b.attackerWon ? Math.max(dLoss, this.model.kind === 'city' ? dLoss : 1) : dLoss;
    const fighters = g.soldiers.filter((s) => s.kind !== 'banner');
    const killA = Math.round(fighters.length * attackerLoss * p);
    fighters.filter((s) => !s.dead).slice(0, Math.max(0, killA - fighters.filter((s) => s.dead).length)).forEach((s) => this.kill(s));
    const defs = this.defenders.filter((s) => s.kind !== 'banner');
    const killD = Math.round(defs.length * defenderLoss * p);
    while (this.defenderFallen < killD) {
      const alive = defs.filter((s) => !s.dead);
      if (!alive.length) break;
      this.kill(alive[Math.floor(Math.random() * alive.length)]!);
      this.defenderFallen++;
    }
    if (p >= 1 && !g.done) {
      g.done = true;
      const banner = g.soldiers.find((s) => s.kind === 'banner');
      if (!b.attackerWon && banner) this.kill(banner);
      if (b.attackerWon) {
        const dBanner = this.defenders.find((s) => s.kind === 'banner');
        if (dBanner) this.kill(dBanner);
        if (this.model.kind !== 'field' && this.fortFire.length === 0) this.igniteFort();
        if (this.model.kind === 'field') g.fx.push(...addFire(this, 820, GROUND_Y + 20, 0.9, GROUND_Y + 30));
      }
    }
  }

  private killFraction(list: Soldier[], alive: number) {
    const fighters = list.filter((s) => s.kind !== 'banner');
    const target = Math.round(fighters.length * (1 - Phaser.Math.Clamp(alive, 0, 1)));
    let dead = fighters.filter((s) => s.dead).length;
    for (const s of fighters) {
      if (dead >= target) break;
      if (s.dead) continue;
      this.kill(s);
      dead++;
    }
    if (list === this.defenders) this.defenderFallen = Math.max(this.defenderFallen, dead);
  }

  private kill(s: Soldier) {
    if (s.dead) return;
    s.dead = true;
    s.diedAt = this.time.now;
    if (hasUnitArt(this, s.kind)) {
      // El personaje real tiene su propia animación de caída.
      s.img.setTint(0xb8aa9a).setDepth(s.img.y - 30);
    } else {
      const dir = s.left ? 1 : -1;
      this.tweens.add({ targets: s.img, angle: 90 * dir, y: s.img.y + 8, duration: 420, ease: 'Quad.easeIn' });
      s.img.setTint(0x8a7a6a).setDepth(s.img.y - 30);
    }
    this.dust.emitParticleAt(s.img.x, s.img.y, 2);
  }

  // ── Bucle ─────────────────────────────────────────────────────────────
  override update(time: number) {
    if (!this.model || this.builtKey !== this.model.key) return;
    const now = this.now();
    const step = Math.floor(time / 120);
    let fighting = false;

    for (const g of this.groups.values()) {
      const left = g.army.arriveAt - now;
      // Aproximación: desde fuera de la pantalla hasta su posición.
      const prog = Phaser.Math.Clamp(1 - left / APPROACH_MS, 0, 1);
      const shift = (1 - prog) * (FRONT_A + 320);
      const arrived = left <= 0;
      const resolving = g.resolveStart !== null;
      const inFight = arrived && !g.done;
      if (inFight) fighting = true;
      for (const s of g.soldiers) {
        if (s.dead) {
          if (s.kind !== 'banner') this.pose(s, 'die', Math.floor((time - s.diedAt) / 110));
          continue;
        }
        const lunge = inFight && s.melee ? 26 + Math.sin(time * 0.012 + s.phase * 1.7) * 14 : 0;
        const ship = s.kind === 'transport' || s.kind === 'warship';
        if (ship && this.model.island) {
          // Los barcos fondean junto a la playa y se mecen con las olas.
          const i = s.phase % 4;
          s.img.setDepth(Math.max(-50, s.hy - 400));
          s.img.setPosition(Math.min(s.hx - shift, SHORE_X - 120 - (i % 2) * 150), s.hy - 150 + i * 70 + Math.sin(time * 0.003 + s.phase) * 3);
        } else s.img.setPosition(s.hx - shift + lunge, s.hy);
        s.img.setVisible(prog > 0);
        const won = g.done && g.battle?.attackerWon;
        const pose: Pose = s.kind === 'banner' || !arrived ? 'walk' : inFight ? 'attack' : won ? 'cheer' : 'idle';
        this.pose(s, pose, pose === 'idle' ? 0 : step + s.phase);
        if (ship && this.model.island) s.img.setScale(1.6);
        if (won && !hasUnitArt(this, s.kind)) s.img.y = s.hy - Math.abs(Math.sin(time * 0.008 + s.phase)) * 6;
      }
      if (resolving && g.resolveStart! > 0 && !g.done) {
        const p = Phaser.Math.Clamp((performance.now() - g.resolveStart!) / RESOLVE_MS, 0, 1);
        this.applyOutcome(g, p);
      }
    }
    // Defensores: en guardia o combatiendo.
    for (const d of this.defenders) {
      if (d.dead) {
        if (d.kind !== 'banner') this.pose(d, 'die', Math.floor((time - d.diedAt) / 110));
        continue;
      }
      const lunge = fighting && d.melee ? -(22 + Math.sin(time * 0.011 + d.phase * 2.1) * 12) : 0;
      d.img.setPosition(d.hx + lunge, d.hy);
      const marching = this.model.kind === 'field' && !!this.model.defender;
      const pose: Pose = d.kind === 'banner' ? 'walk' : fighting ? 'attack' : marching ? 'walk' : 'idle';
      this.pose(d, pose, pose === 'idle' ? 0 : step + d.phase);
    }
    // Batalla por rondas en curso: las bajas siguen lo que calcula el servidor.
    const siege = this.model.siege;
    if (fighting && siege) {
      for (const g of this.groups.values()) {
        const a = siege.armies.find((x) => x.marchId === g.army.id);
        if (a && !g.battle) this.killFraction(g.soldiers, a.alive);
      }
      this.killFraction(this.defenders, siege.garrisonAlive);
    }
    if (fighting) {
      if (Math.random() < 0.35) this.sparks.emitParticleAt(620 + Math.random() * 70, GROUND_Y - 30 + Math.random() * 110, 3);
      if (Math.random() < 0.08) this.dust.emitParticleAt(600 + Math.random() * 120, GROUND_Y + Math.random() * 90, 1);
      if (time > this.nextArrow) {
        this.nextArrow = time + 140 + Math.random() * 160;
        this.shootArrow();
      }
    }
  }

  private shootArrow() {
    const attackers = [...this.groups.values()].filter((g) => !g.done && g.army.arriveAt <= this.now()).flatMap((g) => g.soldiers.filter((s) => !s.dead));
    const defenders = this.defenders.filter((s) => !s.dead);
    const fromAtt = Math.random() < 0.5;
    const shooters = (fromAtt ? attackers : defenders).filter((s) => s.kind === 'archer');
    const targets = (fromAtt ? defenders : attackers).filter((s) => s.kind !== 'banner');
    let sx: number, sy: number;
    if (shooters.length) {
      const s = shooters[Math.floor(Math.random() * shooters.length)]!;
      sx = s.img.x;
      sy = s.img.y - 30;
    } else if (!fromAtt && this.fort && this.model.kind === 'city' && this.model.tier > 0) {
      // Arqueros en las almenas.
      sx = this.fort.x - 160 + Math.random() * 60;
      sy = this.fort.y - 120 + Math.random() * 40;
    } else return;
    const t = targets.length ? targets[Math.floor(Math.random() * targets.length)]! : null;
    const tx = (t ? t.img.x : fromAtt ? 760 : 520) + (Math.random() - 0.5) * 30;
    const ty = (t ? t.img.y - 14 : GROUND_Y + 20) + (Math.random() - 0.5) * 20;
    const arrow = this.add.image(sx, sy, 'fx:arrow').setScale(1.3).setDepth(4500);
    const h = 80 + Math.random() * 60;
    this.tweens.addCounter({
      from: 0,
      to: 1,
      duration: 620 + Math.random() * 200,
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
        this.dust.emitParticleAt(tx, ty + 10, 1);
        this.tweens.add({ targets: arrow, alpha: 0, delay: 600, duration: 400, onComplete: () => arrow.destroy() });
      },
    });
  }
}
