import Phaser from 'phaser';
import { totalTroops, type UnitType } from '@imperium/shared';
import { WALK_FRAMES, addFire, ensureFx, figure, figureOrigin, type FigureKind } from '../world/troopArt';
import { figuresFor, mixOf, splitFigures, type PlaceArmy, type PlaceBattle, type PlaceModel } from '../battle/place';
import type { CityScene } from './CityScene';
import { WALL_MAX } from './layout';
import { toWorld } from './terrain';

/**
 * Asedio dentro del castillo REAL (mismo plano y aspecto de sus edificios).
 *
 * Los atacantes llegan por el camino del sur y cruzan el puente; el ariete
 * golpea la puerta principal mientras los arqueros se disparan desde el campo
 * y desde lo alto de la muralla. Todo lo que pasa sigue los datos del
 * servidor: la puerta cede cuando a las defensas les queda poca fuerza, las
 * bajas de cada bando siguen la fracción que sigue viva ronda a ronda, y el
 * final (entran y la ciudad arde, o se retiran) es el resultado real.
 */

const APPROACH_MS = 40_000;
const RESOLVE_MS = 5200;
const FIG_SCALE = 1.55;
/** Altura (px de mundo) del adarve sobre el suelo. */
const WALL_TOP = 78;
/** Puerta principal (rejilla). */
const GATE = { x: 24, y: WALL_MAX };

type Side = 'attack' | 'defense';

interface Soldier {
  img: Phaser.GameObjects.Image;
  kind: FigureKind;
  color: string;
  side: Side;
  gx: number;
  gy: number;
  tx: number;
  ty: number;
  /** Puesto de ataque (ante la puerta) y de reserva. */
  post: [number, number];
  home: [number, number];
  onWall: boolean;
  dead: boolean;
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

export class SiegeBattle {
  private model: PlaceModel;
  private clockOffset: number;
  private groups = new Map<string, Group>();
  private garrison: Soldier[] = [];
  private ram: { body: Phaser.GameObjects.Image; log: Phaser.GameObjects.Image; hit: number } | null = null;
  private breached = false;
  private fires: Phaser.GameObjects.GameObject[] = [];
  private gateFire: Phaser.GameObjects.GameObject[] = [];
  private sparks: Phaser.GameObjects.Particles.ParticleEmitter;
  private dust: Phaser.GameObjects.Particles.ParticleEmitter;
  private nextArrow = 0;
  private openedAt: number;
  private outcome: 'attack' | 'defense' | null = null;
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

  // ── Figuras ──────────────────────────────────────────────────────────
  private soldier(kind: FigureKind, color: string, side: Side, gx: number, gy: number, post: [number, number], onWall = false): Soldier {
    const [ox, oy] = figureOrigin(kind);
    const img = this.scene.add
      .image(0, 0, figure(this.scene, kind, color, 0))
      .setOrigin(ox, oy)
      .setScale(kind === 'banner' ? FIG_SCALE * 1.15 : FIG_SCALE)
      .setFlipX(side === 'defense');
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
      onWall,
      dead: false,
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
      ? splitFigures(Math.min(22, figuresFor(totalTroops(m.garrison))), mixOf(m.garrison))
      : ['archer', 'spearman', 'archer', 'spearman', 'archer', 'spearman', 'archer', 'spearman', 'cavalry', 'archer'];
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
      this.garrison.push(this.soldier(k, m.color, 'defense', x, y, [x, y]));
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
        // Reserva en el campo (fuera del río) y puesto de asalto ante la puerta (los arqueros disparan desde la orilla).
        const home: [number, number] = [21.5 + col * 0.68 + (idx % 2) * 0.35, 40.7 + row * 0.75 + idx * 1.6];
        const post: [number, number] =
          k === 'archer' ? [21.3 + (i % 7) * 0.8, 40.2 + (idx % 2) * 0.6] : [21.8 + (i % 6) * 0.85, WALL_MAX + 0.9 + Math.floor(i / 6) * 0.7];
        const s = this.soldier(k, a.color, 'attack', 24 + (col - 4) * 0.3, 52 + row * 0.8, home);
        s.post = post;
        soldiers.push(s);
      });
      const banner = this.soldier('banner', a.color, 'attack', 24, 53, [24.8, 42.6 + idx * 1.6]);
      banner.post = [24.8, 39.9];
      soldiers.push(banner);
    } else {
      // Refuerzo aliado: entra por la puerta y forma detrás de la guarnición.
      kinds.forEach((k, i) => {
        const x = 21.6 + (i % 6) * 0.95;
        const y = WALL_MAX - 3 - Math.floor(i / 6) * 0.8 - idx * 1.5;
        const s = this.soldier(k, a.color, 'defense', 24, 46 + i * 0.2, [x, y]);
        s.post = [x, y];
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
    for (const [list, side] of [[m.attackers, 'attack'], [m.allies, 'defense']] as const) {
      for (const a of list) {
        const g = this.groups.get(a.id);
        if (!g) this.createGroup(a, side);
        else g.army = { ...g.army, arriveAt: a.arriveAt, departAt: a.departAt };
      }
    }
    // Quien ya combate en el asedio ha llegado (aunque el mapa aún no lo diga).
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
          if (b.attackerWon) this.aftermath(true, false);
          continue;
        }
        gs = [this.createGroup(this.armyFromBattle(b), 'attack')];
      }
      for (const g of gs) {
        if (g.battle) continue;
        g.battle = b;
        g.resolveStart = recent ? performance.now() : -1;
        if (!recent) this.finish(g, 1);
      }
    }
    // Llamas sobre la ciudad saqueada (también al abrir el visor).
    if ((m.burningUntil ?? 0) > this.now() && this.fires.length === 0) this.aftermath(true, false);
  }

  private armyFromBattle(b: PlaceBattle): PlaceArmy {
    const sent = b.report?.attackerSent;
    return {
      id: b.marchId,
      name: b.attackerName,
      color: b.attackerColor,
      size: sent ? totalTroops(sent) : 40,
      approx: !sent,
      mix: sent ? mixOf(sent) : { spearman: 0.5, archer: 0.3, cavalry: 0.2 },
      departAt: b.at - APPROACH_MS,
      arriveAt: (b.startAt ?? b.at) - 1,
      isOwn: false,
      againstMe: false,
    };
  }

  replay(battleId: string) {
    const b = this.model.battles.find((x) => x.id === battleId);
    if (!b) return;
    // Todo a cero: guarnición en pie, puerta intacta, sin fuego.
    for (const g of this.groups.values()) g.soldiers.forEach((s) => s.img.destroy());
    this.groups.clear();
    this.garrison.forEach((s) => s.img.destroy());
    this.garrison = [];
    this.fires.forEach((f) => f.destroy());
    this.fires = [];
    this.gateFire.forEach((f) => f.destroy());
    this.gateFire = [];
    this.ram?.body.destroy();
    this.ram?.log.destroy();
    this.ram = null;
    this.breached = false;
    this.outcome = null;
    this.scene.mainGate?.clearTint().setAlpha(1).setScale(1);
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

  // ── Bajas, brecha y final ────────────────────────────────────────────
  /** Fracción viva de cada bando según el servidor (o la repetición). */
  private alive(): { attack: Map<string, number>; defense: number; fort: number; winner: Side | null } | null {
    const now = this.now();
    const rp = this.replayState;
    if (rp) {
      const rounds = Math.max(3, rp.battle.rounds);
      const p = Phaser.Math.Clamp((now - rp.start) / (rounds * 3500), 0, 1);
      const att = new Map<string, number>();
      for (const a of rp.battle.armies.filter((x) => x.side === 'attack')) att.set(rp.battle.marchId, 1 - a.loss * p);
      if (!att.size) att.set(rp.battle.marchId, 1 - rp.battle.attackerLoss * p);
      const winner = p >= 1 ? (rp.battle.attackerWon ? 'attack' : 'defense') : null;
      return { attack: att, defense: 1 - rp.battle.defenderLoss * p, fort: rp.battle.attackerWon ? 1 - 0.8 * p : 1 - 0.4 * p, winner };
    }
    const s = this.model.siege;
    if (!s) return null;
    const att = new Map(s.armies.filter((a) => a.side === 'attack').map((a) => [a.marchId, a.alive] as const));
    const sup = s.armies.filter((a) => a.side === 'defense');
    for (const a of sup) att.set(a.marchId, a.alive);
    return { attack: att, defense: s.garrisonAlive, fort: s.fortAlive, winner: s.winner };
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
    const dir = s.side === 'defense' ? 1 : -1;
    if (s.onWall) {
      // Cae del adarve.
      this.scene.tweens.add({ targets: s.img, angle: 90 * dir, y: s.img.y + WALL_TOP * 0.9, duration: 520, ease: 'Quad.easeIn' });
    } else {
      this.scene.tweens.add({ targets: s.img, angle: 90 * dir, y: s.img.y + 8, duration: 420, ease: 'Quad.easeIn' });
    }
    s.img.setTint(0x8a7a6a);
    s.img.setDepth(s.img.depth - 0.4);
    this.dust.emitParticleAt(s.img.x, s.img.y, 2);
  }

  private ensureRam(_color: string) {
    if (this.ram) return;
    const key = 'siege:ram';
    if (!this.scene.textures.exists(key)) {
      const c = document.createElement('canvas');
      c.width = 150;
      c.height = 96;
      const g = c.getContext('2d')!;
      // Ruedas
      g.fillStyle = '#3a2614';
      for (const x of [34, 72, 110]) {
        g.beginPath();
        g.arc(x, 82, 11, 0, Math.PI * 2);
        g.fill();
      }
      // Bastidor y tejado de pieles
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
      this.scene.textures.addCanvas(key, c);
      const l = document.createElement('canvas');
      l.width = 120;
      l.height = 22;
      const lg = l.getContext('2d')!;
      lg.fillStyle = '#6b4423';
      lg.fillRect(0, 5, 104, 12);
      lg.fillStyle = '#4a4a50';
      lg.beginPath();
      lg.moveTo(100, 0);
      lg.lineTo(120, 11);
      lg.lineTo(100, 22);
      lg.closePath();
      lg.fill();
      this.scene.textures.addCanvas('siege:log', l);
    }
    const [wx, wy] = toWorld(GATE.x + 0.4, GATE.y + 1.9);
    const body = this.scene.add.image(wx, wy, key).setOrigin(0.5, 0.9).setScale(1.25).setDepth(GATE.x + GATE.y + 2.6);
    // El ariete apunta a la puerta (arriba a la izquierda en pantalla).
    const log = this.scene.add.image(wx - 10, wy - 40, 'siege:log').setOrigin(0.15, 0.5).setAngle(-152).setScale(1.25).setDepth(GATE.x + GATE.y + 2.55);
    this.ram = { body, log, hit: 0 };
  }

  private breach() {
    if (this.breached) return;
    this.breached = true;
    const gate = this.scene.mainGate;
    const [gx, gy] = toWorld(GATE.x, GATE.y);
    if (gate) {
      gate.setTint(0x6a5a4c);
      this.scene.tweens.add({ targets: gate, scaleY: 0.55, alpha: 0.85, duration: 700, ease: 'Bounce.easeOut' });
    }
    for (let i = 0; i < 6; i++) this.dust.emitParticleAt(gx + (Math.random() - 0.5) * 160, gy - Math.random() * 60, 4);
    this.sparks.emitParticleAt(gx, gy - 40, 30);
    this.scene.cameras.main.shake(380, 0.006);
    this.gateFire.push(...addFire(this.scene, gx - 50, gy - 30, 1.3, GATE.x + GATE.y + 1.2));
  }

  /** Secuelas: la ciudad arde (si ganaron los atacantes). */
  private aftermath(attackWon: boolean, animate: boolean) {
    if (!attackWon || this.fires.length) return;
    this.breach();
    const spots = this.scene.buildingSpots().sort((a, b) => b.gy - a.gy).slice(0, 5);
    spots.forEach((sp, i) => {
      const go = () => {
        const [x, y] = toWorld(sp.gx, sp.gy);
        this.fires.push(...addFire(this.scene, x, y - 30, 1.4 + sp.tier * 0.25, sp.gx + sp.gy + 6));
      };
      if (animate) this.scene.time.delayedCall(600 + i * 700, go);
      else go();
    });
  }

  private finish(g: Group, p: number) {
    const b = g.battle!;
    const mine = b.armies.find((a) => a.marchId === g.army.id);
    const loss = mine ? mine.loss : b.attackerWon ? b.attackerLoss : 1;
    this.killTo(g.soldiers, 1 - loss * p);
    if (g.side === 'attack') this.killTo(this.defenders(), 1 - b.defenderLoss * p);
    if (p >= 1 && !g.done) {
      g.done = true;
      this.outcome = b.attackerWon ? 'attack' : 'defense';
      if (b.attackerWon) {
        this.defenders().filter((s) => s.kind === 'banner').forEach((s) => this.kill(s));
        this.aftermath(true, true);
      } else {
        g.soldiers.filter((s) => s.kind === 'banner').forEach((s) => this.kill(s));
        if (this.ram) this.gateFire.push(...addFire(this.scene, this.ram.body.x, this.ram.body.y - 40, 1.1, this.ram.body.depth + 0.1));
      }
    }
  }

  private defenders() {
    return [...this.garrison, ...[...this.groups.values()].filter((g) => g.side === 'defense').flatMap((g) => g.soldiers)];
  }

  // ── Bucle ────────────────────────────────────────────────────────────
  private update(time: number, dt: number) {
    const now = this.now();
    const step = Math.floor(time / 120);
    const live = this.alive();
    const attackers = [...this.groups.values()].filter((g) => g.side === 'attack');
    const fighting = attackers.some((g) => g.army.arriveAt <= now && !g.done) && this.outcome === null;
    const winner = live?.winner ?? this.outcome;

    // Estado del combate según el servidor.
    if (live && fighting) {
      for (const g of attackers) this.killTo(g.soldiers, live.attack.get(g.army.id) ?? 1);
      for (const g of this.groups.values()) if (g.side === 'defense') this.killTo(g.soldiers, live.attack.get(g.army.id) ?? 1);
      this.killTo(this.garrison, live.defense);
      if (live.fort < 0.45 || winner === 'attack') this.breach();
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
    if (fighting) this.ensureRam(attackers[0]!.army.color);

    // Movimiento de cada ejército.
    for (const g of attackers) {
      const left = g.army.arriveAt - now;
      const arrived = left <= 0;
      const won = g.done && g.battle?.attackerWon;
      const lost = g.done && !g.battle?.attackerWon;
      for (const s of g.soldiers) {
        if (s.dead) continue;
        let t: [number, number];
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
          // Entran por la brecha hasta la plaza y el castillo.
          const k = s.kind === 'archer' ? 0.5 : 1;
          t = [22 + ((s.phase * 7 + s.home[0] * 3) % 6), 24 + ((s.home[1] * 5) % 6) * k];
        } else if (lost) {
          t = [s.home[0], s.home[1] + 10];
        } else if (s.kind !== 'archer' && s.kind !== 'banner' && this.breached) {
          // Asaltan la brecha.
          t = [s.post[0], s.post[1] - 1.6];
        } else t = s.post;
        s.tx = t[0];
        s.ty = t[1];
      }
      if (lost) g.soldiers.forEach((s) => !s.dead && s.img.setAlpha(Math.max(0, s.img.alpha - dt / 6000)));
    }
    for (const g of this.groups.values()) {
      if (g.side !== 'defense') continue;
      const arrived = g.army.arriveAt <= now;
      for (const s of g.soldiers) s.img.setVisible(arrived || g.army.arriveAt - now < APPROACH_MS);
    }
    if (winner === 'attack' || this.outcome === 'attack') {
      // La guarnición superviviente se refugia en el castillo.
      for (const s of this.garrison) if (!s.dead && !s.onWall) [s.tx, s.ty] = [19.5, 22.5];
    }

    const all = [...this.garrison, ...[...this.groups.values()].flatMap((g) => g.soldiers)];
    for (const s of all) {
      if (s.dead) continue;
      const dx = s.tx - s.gx;
      const dy = s.ty - s.gy;
      const d = Math.hypot(dx, dy);
      const moving = d > 0.05;
      if (moving) {
        // Si va muy retrasado respecto a la batalla (llegada acelerada), aprieta el paso.
        const sp = fighting && !s.onWall ? Math.max(s.speed, d / 3) : s.speed;
        const k = Math.min(1, (sp * dt) / 1000 / d);
        s.gx += dx * k;
        s.gy += dy * k;
        // Hacia arriba en la pantalla (x-y crece) = mirando a la derecha.
        const sx = dx - dy;
        if (Math.abs(sx) > 0.01) s.img.setFlipX(sx < 0);
      } else if (!s.onWall) s.img.setFlipX(s.side === 'defense');
      this.place(s);
      const melee = s.kind === 'spearman' || s.kind === 'cavalry';
      const engaged = fighting && melee && !moving && (s.side === 'attack' ? s.gy < WALL_MAX + 2.5 : s.gy > WALL_MAX - 2.2);
      if (engaged) s.img.x += Math.sin(time * 0.012 + s.phase * 1.7) * 6 * (s.side === 'attack' ? -1 : 1);
      s.img.setTexture(figure(this.scene, s.kind, s.color, moving || engaged ? step + s.phase : s.kind === 'banner' ? step : 0));
    }

    if (fighting) {
      // Ariete contra la puerta.
      if (this.ram && !this.breached) {
        this.ram.hit += dt;
        const cyc = (this.ram.hit % 1400) / 1400;
        const swing = cyc < 0.75 ? -Math.sin((cyc / 0.75) * Math.PI) * 18 : 0;
        const [lx, ly] = [this.ram.body.x - 10, this.ram.body.y - 40];
        this.ram.log.setPosition(lx + swing * Math.cos(Phaser.Math.DegToRad(-152)), ly + swing * Math.sin(Phaser.Math.DegToRad(-152)));
        if (cyc > 0.74 && cyc < 0.76 + dt / 1400) {
          const [gx, gy] = toWorld(GATE.x, GATE.y);
          this.sparks.emitParticleAt(gx + 10, gy - 20, 6);
          this.dust.emitParticleAt(gx + 10, gy - 10, 3);
          this.scene.mainGate?.setX(this.scene.mainGate.x + (Math.random() - 0.5) * 3);
        }
      }
      if (Math.random() < 0.25) {
        const [gx, gy] = toWorld(GATE.x + (Math.random() - 0.5) * 4, GATE.y + 1.2 + Math.random());
        this.sparks.emitParticleAt(gx, gy - 20, 2);
      }
      if (time > this.nextArrow) {
        this.nextArrow = time + 110 + Math.random() * 140;
        this.shootArrow();
      }
    }
  }

  private shootArrow() {
    const att = [...this.groups.values()].filter((g) => g.side === 'attack' && !g.done).flatMap((g) => g.soldiers.filter((s) => !s.dead));
    const def = this.defenders().filter((s) => !s.dead);
    const fromAtt = Math.random() < 0.5;
    const shooters = (fromAtt ? att : def).filter((s) => s.kind === 'archer');
    const targets = (fromAtt ? def : att).filter((s) => s.kind !== 'banner');
    const s = shooters[Math.floor(Math.random() * shooters.length)];
    if (!s) return;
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
