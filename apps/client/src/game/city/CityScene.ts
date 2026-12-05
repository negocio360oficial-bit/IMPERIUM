import Phaser from 'phaser';
import { BUILDINGS, BUILDING_TYPES, type BuildingType, type CityDTO } from '@imperium/shared';
import { fromScene, toScene } from '../bridge';
import { SPRITES, spriteUrl, tierForLevel } from '../art/sprites';
import { rng } from '../art/iso';
import { LABEL_RES, PLATE_H, PLATE_W, badgeTexture, plateTexture } from '../art/labels';
import { person, smokePuff, sparkle, waterfallTexture, type PersonKind } from '../art/props';
import {
  BUILDING_PLOTS,
  FOUNTAIN,
  RIVER,
  STREAM,
  WALK_ROUTES,
  WALL_MAX,
  WALL_MIN,
  WINDMILL,
  insideWalls,
  isMountain,
  isWater,
  occupied,
  onRoad,
  type Plot,
  type Polyline,
} from './layout';
import { VIEW, paintGround, toWorld } from './terrain';
import { DayNight, HarvestBubbles } from './effects';

/**
 * Escena principal de la ciudad.
 *
 * Cada edificio es una entidad independiente (sprite interactivo + rótulo +
 * estado de obra) que se actualiza a partir del CityDTO autoritativo recibido
 * del servidor. La escena NUNCA modifica el estado de juego: solo lo muestra y
 * notifica selecciones al HUD.
 */

interface BuildingEntity {
  type: BuildingType;
  plot: Plot;
  sprite: Phaser.GameObjects.Image | null;
  tier: number;
  level: number;
  label: Phaser.GameObjects.Container;
  levelText: Phaser.GameObjects.Text;
  progress: Phaser.GameObjects.Container;
  progressFill: Phaser.GameObjects.Rectangle;
  progressText: Phaser.GameObjects.Text;
  scaffold: Phaser.GameObjects.Image | null;
  extras: Phaser.GameObjects.GameObject[];
  endsAt: number | null;
  startedAt: number;
  parts: Phaser.GameObjects.Image[];
}

interface Walker {
  sprite: Phaser.GameObjects.Image;
  route: Polyline;
  seg: number;
  t: number;
  dir: 1 | -1;
  speed: number;
  offset: number;
  bob: number;
}

const DRAG_THRESHOLD = 6;

/** Posición del humo (fracción del sprite) por edificio. */
/** Edificio que produce cada recurso recolectable. */
const PRODUCER_OF = { food: 'farm', wood: 'sawmill', stone: 'quarry', iron: 'iron_mine', gold: 'town_hall' } as const;

const SMOKE: Partial<Record<BuildingType, [number, number]>> = {
  smithy: [0.6, 0.06],
  town_hall: [0.54, 0.04],
};

/**
 * Modo asedio: la MISMA ciudad (mismo plano y el aspecto real de cada
 * edificio) como escenario de una batalla en el visor. Sin interacción ni
 * conexión con el HUD de la ciudad propia.
 */
export interface SiegeInit {
  look: Record<BuildingType, 0 | 1 | 2 | 3>;
  onReady: (scene: CityScene) => void;
}

const TIER_LEVEL = [0, 1, 10, 20] as const;

export class CityScene extends Phaser.Scene {
  /** Puerta principal (la que da al camino y al puente). */
  mainGate: Phaser.GameObjects.Image | null = null;
  /** Piezas de la muralla frontal (la de la puerta), con su posición en la rejilla. */
  frontWall: { img: Phaser.GameObjects.Image; gx: number; tower: boolean }[] = [];
  private siege: SiegeInit | null = null;
  private entities = new Map<BuildingType, BuildingEntity>();
  private walkers: Walker[] = [];
  private clockOffset = 0;
  private dragStart: { x: number; y: number; sx: number; sy: number } | null = null;
  private dragged = false;
  private pinch: { dist: number; zoom: number } | null = null;
  private labelsVisible = true;
  private unsub: (() => void)[] = [];
  private pendingCity: CityDTO | null = null;
  private built = false;
  private fan: Phaser.GameObjects.Image | null = null;
  private fanClock = 0;
  private city: CityDTO | null = null;
  private gameSpeed = 1;
  private bubbles!: HarvestBubbles;
  private dayNight: DayNight | null = null;
  private dayNightOn = true;
  private dustClock = 0;
  private lightSpots: [number, number, number][] = [];

  constructor() {
    super('city');
  }

  init(data?: { siege?: SiegeInit }) {
    this.siege = data?.siege ?? null;
  }

  get siegeMode() {
    return this.siege !== null;
  }

  /** Sprite de un edificio (el castillo, para el asalto final). */
  buildingSprite(type: BuildingType): Phaser.GameObjects.Image | null {
    return this.entities.get(type)?.sprite ?? null;
  }

  /** Centro (rejilla) y nivel visual de cada edificio construido. */
  buildingSpots(): { type: BuildingType; gx: number; gy: number; tier: number }[] {
    return [...this.entities.values()]
      .filter((e) => e.type !== 'wall' && e.tier > 0)
      .map((e) => ({ type: e.type, gx: e.plot.x + e.plot.w / 2, gy: e.plot.y + e.plot.d / 2, tier: e.tier }));
  }

  preload() {
    for (const name of Object.keys(SPRITES)) this.load.image(`s:${name}`, spriteUrl(name));
    const icons = (this.registry.get('resourceIcons') ?? {}) as Record<string, string>;
    for (const [k, url] of Object.entries(icons)) this.load.image(`ico:${k}`, url);
    if (!this.siege) this.load.on('progress', (v: number) => fromScene.emit('progress', Math.round(v * 8)));
  }

  create() {
    this.cameras.main.setBackgroundColor('#6a9a43');
    if (!this.siege) this.unsub.push(
      toScene.on('city', ({ city, clockOffset, gameSpeed }) => {
        this.clockOffset = clockOffset;
        this.gameSpeed = gameSpeed;
        this.city = city;
        if (this.built) this.applyCity(city);
        else this.pendingCity = city;
      }),
      toScene.on('focus', (t) => this.focusBuilding(t)),
      toScene.on('collected', ({ gained }) => {
        const now = Date.now() + this.clockOffset;
        for (const [res, amount] of Object.entries(gained)) {
          const type = PRODUCER_OF[res as keyof typeof PRODUCER_OF];
          if (type && amount) this.bubbles.collected(type, amount, now);
        }
      }),
      toScene.on('dayNight', (v) => {
        this.dayNightOn = v;
        this.dayNight?.setEnabled(v);
      }),
      toScene.on('labels', (v) => {
        this.labelsVisible = v;
        this.entities.forEach((e) => e.label.setVisible(v));
      }),
      toScene.on('zoom', (dz) => this.zoomBy(dz, this.scale.width / 2, this.scale.height / 2)),
    );
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.unsub.forEach((u) => u()));
    this.bubbles = new HarvestBubbles(
      this,
      () => this.clickAllowed(),
      (t) => {
        this.bubbles.hideFor(t, 4000, Date.now() + this.clockOffset);
        fromScene.emit('collect', t);
      },
    );

    // La generación procedural se reparte en pasos para no bloquear el primer frame.
    const steps: [number, () => void][] = [
      [10, () => this.buildGround()],
      [35, () => this.buildMountains()],
      [55, () => this.buildWalls()],
      [70, () => this.buildBuildingEntities()],
      [85, () => this.buildDecor()],
      [95, () => this.buildLife()],
      [100, () => this.setupCamera()],
    ];
    let i = 0;
    const next = () => {
      const step = steps[i++];
      if (!step) {
        this.built = true;
        if (this.siege) {
          this.applyLook(this.siege.look);
          this.siege.onReady(this);
          return;
        }
        if (this.pendingCity) this.applyCity(this.pendingCity);
        fromScene.emit('ready', undefined);
        return;
      }
      step[1]();
      if (!this.siege) fromScene.emit('progress', step[0]);
      this.time.delayedCall(16, next);
    };
    next();
  }

  // ── Utilidades ───────────────────────────────────────────────────────
  /** Coloca un sprite KayKit con su ancla en la casilla (gx, gy) de la rejilla. */
  private addSprite(name: string, gx: number, gy: number, depth: number) {
    const info = SPRITES[name];
    const [wx, wy] = toWorld(gx, gy);
    const img = this.add.image(wx, wy, `s:${name}`);
    if (info) img.setOrigin(info.ax / info.w, info.ay / info.h);
    img.setDepth(depth);
    return img;
  }

  private canvasTexture(key: string, make: () => HTMLCanvasElement) {
    if (!this.textures.exists(key)) this.textures.addCanvas(key, make());
    return key;
  }

  // ── Construcción del mundo ───────────────────────────────────────────
  private buildGround() {
    const quality = window.devicePixelRatio > 1.5 || window.innerWidth < 900 ? 0.5 : 0.62;
    const { canvas, scale } = paintGround(quality);
    this.textures.addCanvas('ground', canvas);
    this.add.image(VIEW.minX, VIEW.minY, 'ground').setOrigin(0).setScale(1 / scale).setDepth(-1000);
  }

  private buildMountains() {
    // Cordillera del fondo: rocas desnudas detrás, laderas con bosque delante.
    const ranges: [number, number, string][] = [
      [-4, 6, 'mountain_0'], [3, -1, 'mountain_1'], [11, -5, 'mountain_2'], [20, -7, 'mountain_0'],
      [29, -6, 'mountain_1'], [38, -4, 'mountain_2'], [47, -1, 'mountain_0'], [54, 6, 'mountain_1'],
      [2, 9, 'mountain_0_g'], [10, 4, 'mountain_1_g'], [18, 1, 'mountain_2_g'], [27, 0, 'mountain_0_g'],
      [36, 2, 'mountain_1_g'], [45, 5, 'mountain_2_g'], [51, 11, 'mountain_0_g'], [-3, 15, 'mountain_2_g'],
      [6, 12, 'hill_0'], [14, 7, 'hill_1'], [31, 6, 'hill_2'], [46, 12, 'hill_0'], [24, 5, 'hill_1'],
    ];
    for (const [gx, gy, key] of ranges) this.addSprite(key, gx, gy, gx + gy - 30);
    // Cascada
    this.canvasTexture('waterfall', waterfallTexture);
    const top = toWorld((STREAM.x0 + STREAM.x1) / 2, STREAM.yTop);
    const fall = this.add.tileSprite(top[0], top[1] + 8, 64, 210, 'waterfall').setOrigin(0.5, 1).setDepth(STREAM.x1 + STREAM.yTop + 2);
    this.tweens.add({ targets: fall, tilePositionY: { from: 0, to: -128 }, duration: 900, repeat: -1 });
    this.canvasTexture('puff', smokePuff);
    this.add.particles(top[0], top[1] + 4, 'puff', {
      speedX: { min: -30, max: 30 },
      speedY: { min: -20, max: 5 },
      scale: { start: 0.6, end: 1.6 },
      alpha: { start: 0.55, end: 0 },
      lifespan: 1200,
      frequency: 90,
    }).setDepth(STREAM.x1 + STREAM.yTop + 3);
  }

  private buildWalls() {
    // Torres en las esquinas, a media distancia y flanqueando las puertas.
    const T = [WALL_MIN, 18.25, 22.5, 25.5, 29.75, WALL_MAX];
    const parts: Phaser.GameObjects.Image[] = [];
    for (let i = 0; i < T.length - 1; i++) {
      const a = T[i]!;
      const len = T[i + 1]! - a;
      const gap = len < 4; // tramo central (puerta en los lados frontales)
      const xs = gap ? 'wall_x3' : 'wall_x';
      const ys = gap ? 'wall_y3' : 'wall_y';
      parts.push(this.addSprite(xs, a, WALL_MIN, a + len + WALL_MIN + 0.6));
      parts.push(this.addSprite(ys, WALL_MIN, a, WALL_MIN + a + len + 0.6));
      if (gap) {
        this.mainGate = this.addSprite('gate_x', a, WALL_MAX, a + len + WALL_MAX + 0.7);
        parts.push(this.mainGate);
      } else {
        const seg = this.addSprite(xs, a, WALL_MAX, a + len + WALL_MAX + 0.6);
        parts.push(seg);
        this.frontWall.push({ img: seg, gx: a + len / 2, tower: false });
      }
      parts.push(gap ? this.addSprite('gate_y', WALL_MAX, a, WALL_MAX + a + len + 0.7) : this.addSprite(ys, WALL_MAX, a, WALL_MAX + a + len + 0.6));
    }
    const corner = (t: number) => t === WALL_MIN || t === WALL_MAX;
    const towerAt = (x: number, y: number) => {
      const tw = this.addSprite(corner(x) && corner(y) ? 'wall_tower_flag' : 'wall_tower', x, y, x + y + 0.9);
      parts.push(tw);
      if (y === WALL_MAX && x !== WALL_MAX) this.frontWall.push({ img: tw, gx: x, tower: true });
      const [lx, ly] = toWorld(x, y);
      this.lightSpots.push([lx, ly - 120, 1.1]);
    };
    // Torres solo en esquinas y flanqueando las puertas (y su simétrico trasero).
    for (const t of [WALL_MIN, 22.5, 25.5, WALL_MAX]) {
      towerAt(t, WALL_MIN);
      if (t !== WALL_MIN) towerAt(WALL_MIN, t);
      towerAt(t, WALL_MAX);
      if (t !== WALL_MAX) towerAt(WALL_MAX, t);
    }
    // Barandillas del puente (los tablones están pintados en el terreno)
    for (const x of [23.3, 24.7]) this.addSprite('bridge_rail', x, RIVER.y0 - 0.3, x + RIVER.y1 + 0.5);

    // La muralla es un "edificio" más: todas sus piezas seleccionan 'wall'.
    const [lx, ly] = toWorld(24, WALL_MAX);
    this.createEntity('wall', { x: 22.5, y: WALL_MAX - 1.5, w: 3, d: 3 }, null, [lx, ly - 260], parts);
  }

  private buildBuildingEntities() {
    for (const type of BUILDING_TYPES) {
      if (type === 'wall') continue;
      const plot = BUILDING_PLOTS[type];
      this.createEntity(type, plot, null, null, []);
    }
    // Molino (aspas animadas) y pozo de la plaza, decorativos.
    const d = WINDMILL.x + WINDMILL.y + 2.5;
    this.addSprite('windmill', WINDMILL.x, WINDMILL.y, d);
    this.fan = this.addSprite('windmill_fan_0', WINDMILL.x, WINDMILL.y, d + 0.05);
    this.addSprite('fountain', FOUNTAIN.x, FOUNTAIN.y, FOUNTAIN.x + FOUNTAIN.y + 2);
  }

  private createEntity(
    type: BuildingType,
    plot: Plot,
    sprite: Phaser.GameObjects.Image | null,
    labelPos: [number, number] | null,
    parts: Phaser.GameObjects.Image[],
  ) {
    if (!this.textures.exists('plate')) {
      this.textures.addCanvas('plate', plateTexture());
    }
    this.canvasTexture(`badge:${type}`, () => badgeTexture(type));
    const plate = this.add.image(0, 0, 'plate').setScale(1 / LABEL_RES);
    const badge = this.add.image(-PLATE_W / 2 + 22, 0, `badge:${type}`).setScale(0.92 / LABEL_RES);
    const name = this.add
      .text(-PLATE_W / 2 + 50, -10, BUILDINGS[type].name, {
        fontFamily: 'Cinzel, Georgia, serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#f3e6c4',
      })
      .setOrigin(0, 0.5)
      .setResolution(2)
      .setShadow(1, 1, '#000', 2, true, true);
    const levelText = this.add
      .text(-PLATE_W / 2 + 50, 10, '', {
        fontFamily: '"Alegreya Sans", sans-serif',
        fontSize: '14px',
        color: '#e2c27a',
      })
      .setOrigin(0, 0.5)
      .setResolution(2);
    const progressBg = this.add.rectangle(0, PLATE_H / 2 + 6, PLATE_W - 40, 10, 0x1b1611, 0.92).setStrokeStyle(1, 0xb8924a);
    const progressFill = this.add.rectangle(-(PLATE_W - 44) / 2, PLATE_H / 2 + 6, 0, 6, 0x6fbf4a).setOrigin(0, 0.5);
    const progressText = this.add
      .text(0, PLATE_H / 2 + 20, '', { fontFamily: '"Alegreya Sans", sans-serif', fontSize: '13px', color: '#ffffff' })
      .setOrigin(0.5)
      .setResolution(2)
      .setShadow(1, 1, '#000', 3, true, true);
    const progress = this.add.container(12, 0, [progressBg, progressFill, progressText]).setVisible(false);
    const label = this.add.container(0, 0, [plate, badge, name, levelText, progress]);
    label.setDepth(10_000);
    label.setSize(PLATE_W, PLATE_H);
    if (this.siege) label.setVisible(false);
    else {
      label.setInteractive({ useHandCursor: true });
      label.on('pointerup', () => this.trySelect(type));
    }

    const ent: BuildingEntity = {
      type,
      plot,
      sprite,
      tier: 0,
      level: -1,
      label,
      levelText,
      progress,
      progressFill,
      progressText,
      scaffold: null,
      extras: [],
      endsAt: null,
      startedAt: 0,
      parts,
    };
    if (labelPos) label.setPosition(labelPos[0], labelPos[1]);
    for (const p of parts) this.makeSelectable(p, type);
    this.entities.set(type, ent);
  }

  private makeSelectable(img: Phaser.GameObjects.Image, type: BuildingType) {
    if (this.siege) return;
    img.setInteractive({ pixelPerfect: true, alphaTolerance: 40, useHandCursor: true });
    img.on('pointerover', () => this.hover(type, true));
    img.on('pointerout', () => this.hover(type, false));
    img.on('pointerup', () => this.trySelect(type));
  }

  private hover(type: BuildingType, on: boolean) {
    const ent = this.entities.get(type);
    if (!ent) return;
    const targets = ent.sprite ? [ent.sprite] : ent.parts;
    for (const t of targets) {
      if (on) t.setTint(0xfff3d6);
      else t.clearTint();
    }
    if (on && ent.sprite?.preFX && !ent.sprite.getData('glow')) {
      ent.sprite.setData('glow', ent.sprite.preFX.addGlow(0xffd98a, 3, 0, false, 0.1, 12));
    } else if (!on && ent.sprite?.getData('glow')) {
      ent.sprite.preFX?.remove(ent.sprite.getData('glow'));
      ent.sprite.setData('glow', null);
    }
  }

  /** Solo clics sin arrastre que empiezan y terminan sobre el lienzo (no sobre el HUD). */
  private clickAllowed() {
    if (this.dragged) return false;
    const ptr = this.input.activePointer;
    return ptr.downElement === this.game.canvas && ptr.upElement === this.game.canvas;
  }

  private trySelect(type: BuildingType) {
    if (this.clickAllowed()) fromScene.emit('select', type);
  }

  /** Regenera la textura de un edificio si cambia su nivel visual. */
  /** Cambia el sprite de un edificio si cambia su nivel visual. */
  private renderEntity(ent: BuildingEntity, level: number, constructing: boolean) {
    if (ent.type === 'wall') return;
    const { plot } = ent;
    const size = `${plot.w}x${plot.d}`;
    const tier = level === 0 ? 0 : tierForLevel(level);
    const depth = plot.x + plot.w + plot.y + plot.d;
    if (tier !== ent.tier || !ent.sprite) {
      ent.sprite?.destroy();
      const key = tier === 0 ? `plot_${size}` : `b_${ent.type}_${tier}`;
      const img = this.addSprite(key, plot.x, plot.y, depth);
      this.makeSelectable(img, ent.type);
      ent.sprite = img;
      ent.tier = tier;
      const info = SPRITES[key]!;
      const left = img.x - info.ax;
      const top = img.y - info.ay;
      // Rótulo sobre el punto más alto del edificio
      ent.label.setPosition(left + info.tx, top + Math.max(info.ty, info.h * (ent.type === 'castle' ? 0.35 : 0.16)));
      this.placeBubble(ent);
      // Humo de chimeneas/forja
      ent.extras.forEach((e) => e.destroy());
      ent.extras = [];
      const smoke = tier > 0 ? SMOKE[ent.type] : undefined;
      if (smoke) {
        const p = this.add.particles(left + smoke[0] * info.w, top + smoke[1] * info.h, 'puff', {
          speedX: { min: 6, max: 18 },
          speedY: { min: -40, max: -24 },
          scale: { start: 0.45, end: 1.6 },
          alpha: { start: 0.45, end: 0 },
          tint: 0xb8b8b8,
          lifespan: 2600,
          frequency: 280,
        });
        p.setDepth(depth + 0.2);
        ent.extras.push(p);
      }
    }
    // Andamio durante obras
    if (constructing && !ent.scaffold && ent.sprite) {
      ent.scaffold = this.addSprite(`scaffold_${size}`, plot.x, plot.y, depth + 0.05);
    } else if (!constructing && ent.scaffold) {
      ent.scaffold.destroy();
      ent.scaffold = null;
    }
  }

  /** Modo asedio: aplica solo el aspecto (sin niveles exactos ni obras). */
  private applyLook(look: Record<BuildingType, 0 | 1 | 2 | 3>) {
    for (const type of BUILDING_TYPES) {
      const ent = this.entities.get(type);
      if (ent) this.renderEntity(ent, TIER_LEVEL[look[type] ?? 0], false);
    }
  }

  private applyCity(city: CityDTO) {
    for (const type of BUILDING_TYPES) {
      const ent = this.entities.get(type);
      const b = city.buildings[type];
      if (!ent || !b) continue;
      const constructing = b.construction !== null;
      this.renderEntity(ent, b.level, constructing);
      if (ent.level !== -1 && b.level > ent.level) {
        this.celebrate(ent);
        if (ent.sprite) {
          ent.sprite.setScale(1.06, 0.88);
          this.tweens.add({ targets: ent.sprite, scaleX: 1, scaleY: 1, duration: 650, ease: 'Back.out' });
        }
      }
      ent.level = b.level;
      ent.levelText.setText(b.level === 0 ? (constructing ? 'En construcción' : 'Sin construir') : `Nv. ${b.level}`);
      ent.levelText.setColor(b.level === 0 ? '#bfb39a' : '#e2c27a');
      ent.endsAt = b.construction?.endsAt ?? null;
      ent.startedAt = b.construction?.startedAt ?? 0;
      ent.progress.setVisible(constructing);
      if (ent.type === 'wall') {
        for (const p of ent.parts) p.setAlpha(1);
      }
    }
  }

  private celebrate(ent: BuildingEntity) {
    const { x, y } = ent.label;
    const burst = this.add.particles(x, y + 40, 'puff', {
      speed: { min: 60, max: 160 },
      angle: { min: 200, max: 340 },
      scale: { start: 0.35, end: 0 },
      tint: [0xffd36b, 0xfff2c0, 0xffb347],
      blendMode: 'ADD',
      lifespan: 900,
      quantity: 40,
      emitting: false,
    });
    burst.setDepth(10_001);
    burst.explode(40);
    this.time.delayedCall(1200, () => burst.destroy());
  }

  private buildDecor() {
    const r = rng(2024);
    const TREES = ['tree_0', 'tree_0_s', 'tree_1', 'tree_1_s'];
    const pick = <T,>(list: T[]) => list[Math.floor(r() * list.length)]!;
    const place = (key: string, gx: number, gy: number) => this.addSprite(key, gx, gy, gx + gy);
    const free = (x: number, y: number) =>
      !occupied(x + 0.5, y + 0.5) && !occupied(x + 0.1, y + 0.1) && !occupied(x + 0.9, y + 0.9) && !occupied(x + 0.9, y + 0.1) && !occupied(x + 0.1, y + 0.9);

    // Casas intramuros
    const taken = new Set<string>();
    const houses = ['house_0', 'house_1', 'house_2', 'house_0', 'house_1', 'house_2', 'house_3', 'house_4', 'house_5'];
    for (let x = WALL_MIN + 1; x < WALL_MAX - 1; x++) {
      for (let y = WALL_MIN + 1; y < WALL_MAX - 1; y++) {
        if (!free(x, y) || r() > 0.62 || taken.has(`${x},${y}`)) continue;
        const big = r() < 0.22 && free(x + 1, y) && !taken.has(`${x + 1},${y}`);
        this.addSprite(big ? pick(['house_big_0', 'house_big_1']) : pick(houses), x, y, x + (big ? 2 : 1) + y + 1);
        const [hx, hy] = toWorld(x + (big ? 1 : 0.5), y + 0.5);
        this.lightSpots.push([hx, hy - 30, 0.9]);
        taken.add(`${x},${y}`);
        if (big) taken.add(`${x + 1},${y}`);
      }
    }
    // Aldea exterior junto al camino
    for (let x = 4; x < 22; x++) {
      for (let y = 33; y < 37; y++) {
        if (insideWalls(x, y, -1) || !free(x, y) || !onRoad(x + 0.5, y + 0.5, 1.4) || r() > 0.6) continue;
        this.addSprite(pick(houses), x, y, x + y + 2);
        const [hx, hy] = toWorld(x + 0.5, y + 0.5);
        this.lightSpots.push([hx, hy - 30, 0.8]);
        if (r() < 0.3) place(`prop_${Math.floor(r() * 6)}`, x + 1.1, y + 0.3);
      }
    }
    // Bosques y vegetación
    const forest = (x: number, y: number) =>
      0.5 + 0.5 * Math.sin(x * 0.31 + Math.cos(y * 0.23) * 2) * Math.cos(y * 0.27 - x * 0.08);
    for (let gx = -14; gx < 62; gx += 0.85) {
      for (let gy = -14; gy < 62; gy += 0.85) {
        const x = gx + (r() - 0.5) * 0.6;
        const y = gy + (r() - 0.5) * 0.6;
        const [wx, wy] = toWorld(x, y);
        if (wx < VIEW.minX - 60 || wx > VIEW.maxX + 60 || wy < VIEW.minY + 200 || wy > VIEW.maxY + 120) continue;
        if (insideWalls(x, y, -1.2)) {
          if (insideWalls(x, y, 0.8) && !occupied(x, y, 0.5) && r() < 0.05) place(pick(TREES), x, y);
          continue;
        }
        if (occupied(x, y, 0.4) || isWater(x, y) || isWater(x, y + 0.6) || onRoad(x, y, 0.5)) continue;
        if (y > RIVER.y0 - 2 && y < RIVER.y1 + 1 && Math.abs(x - 24) < 3) continue;
        const mtn = isMountain(x, y);
        const dens = mtn ? 0.12 : forest(x, y) * 0.95;
        if (r() > dens) {
          if (r() < 0.04) place(`rock_${Math.floor(r() * 5)}`, x, y);
          continue;
        }
        if (!mtn && dens > 0.7 && r() < 0.12) place(`grove_${Math.floor(r() * 4)}`, x, y);
        else place(pick(TREES), x, y);
      }
    }
    // Pequeños detalles junto a la muralla interior
    for (let i = 0; i < 24; i++) {
      const x = WALL_MIN + 1 + r() * (WALL_MAX - WALL_MIN - 2);
      const y = WALL_MIN + 1 + r() * (WALL_MAX - WALL_MIN - 2);
      if (!occupied(x, y, 0.2)) place(r() < 0.5 ? `prop_${Math.floor(r() * 6)}` : `rock_${Math.floor(r() * 5)}`, x, y);
    }
  }

  private buildLife() {
    // Durante un asedio la gente se ha refugiado: no hay paseantes.
    if (this.siege) return;
    const r = rng(77);
    const kinds: PersonKind[] = ['peasant', 'peasant', 'peasant', 'merchant', 'soldierRed', 'noble', 'soldierBlue'];
    for (let i = 0; i < 24; i++) {
      for (const k of kinds) this.canvasTexture(`p:${k}:${i}`, () => person(k, i * 31 + k.length));
    }
    // Paseantes
    for (let i = 0; i < 70; i++) {
      const route = WALK_ROUTES[i % WALK_ROUTES.length]!;
      const kind = kinds[Math.floor(r() * kinds.length)]!;
      const sprite = this.add.image(0, 0, `p:${kind}:${Math.floor(r() * 24)}`).setOrigin(0.5, 0.92).setScale(0.95);
      this.walkers.push({
        sprite,
        route,
        seg: Math.floor(r() * (route.length - 1)),
        t: r(),
        dir: r() < 0.5 ? 1 : -1,
        speed: 0.45 + r() * 0.35,
        offset: (r() - 0.5) * 0.5,
        bob: r() * Math.PI * 2,
      });
    }
    // Formaciones en el patio del cuartel
    const bp = BUILDING_PLOTS.barracks;
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 7; col++) {
        const gx = bp.x + 0.35 + col * 0.36;
        const gy = bp.y + 2.55 + row * 0.3;
        const [wx, wy] = toWorld(gx, gy);
        const s = this.add.image(wx, wy, `p:soldierRed:${(row * 7 + col) % 24}`).setOrigin(0.5, 0.92).setDepth(bp.x + bp.w + bp.y + bp.d + 0.3);
        this.tweens.add({ targets: s, y: wy - 1.5, duration: 500 + r() * 300, yoyo: true, repeat: -1, delay: r() * 500 });
      }
    }
    // Tropas frente a la puerta principal
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 6; col++) {
        const gx = 22.2 + col * 0.32;
        const gy = 35.4 + row * 0.3;
        const [wx, wy] = toWorld(gx, gy);
        this.add.image(wx, wy, `p:soldierBlue:${(row * 6 + col) % 24}`).setOrigin(0.5, 0.92).setDepth(gx + gy + 0.5);
      }
    }
    // Brillos del agua
    this.canvasTexture('sparkle', sparkle);
    for (let i = 0; i < 40; i++) {
      const onStream = r() < 0.3;
      const gx = onStream ? STREAM.x0 + r() * (STREAM.x1 - STREAM.x0) : -6 + r() * 60;
      const gy = onStream ? STREAM.yTop + 2 + r() * (RIVER.y0 - STREAM.yTop - 2) : RIVER.y0 + 0.2 + r() * (RIVER.y1 - RIVER.y0 - 0.4);
      const [wx, wy] = toWorld(gx, gy);
      const sp = this.add.image(wx, wy, 'sparkle').setDepth(gx + gy - 1).setAlpha(0).setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({ targets: sp, alpha: { from: 0, to: 0.8 }, x: wx + 16, duration: 1400 + r() * 1400, yoyo: true, repeat: -1, delay: r() * 3000 });
    }
    // Sombras de nubes
    for (let i = 0; i < 4; i++) {
      const cloud = this.add.ellipse(VIEW.minX + r() * 5000, 300 + r() * 2200, 900 + r() * 500, 380 + r() * 200, 0x0b1a06, 0.1).setDepth(9_000);
      this.tweens.add({ targets: cloud, x: cloud.x + 2400, duration: 160_000 + r() * 60_000, repeat: -1, onRepeat: () => cloud.setX(VIEW.minX - 900) });
    }
  }

  // ── Cámara e interacción ─────────────────────────────────────────────
  private setupCamera() {
    // Luces nocturnas: edificios, torres y casas.
    this.dayNight = new DayNight(this);
    this.dayNight.setEnabled(this.dayNightOn && !this.siege);
    for (const ent of this.entities.values()) {
      const [lx, ly] = toWorld(ent.plot.x + ent.plot.w / 2, ent.plot.y + ent.plot.d / 2);
      this.dayNight.addLight(lx, ly - 30, Math.min(2.6, 0.6 + ent.plot.w * 0.35));
    }
    for (const [x, y, s] of this.lightSpots) this.dayNight.addLight(x, y, s);
    const cam = this.cameras.main;
    cam.setBounds(VIEW.minX, VIEW.minY, VIEW.maxX - VIEW.minX, VIEW.maxY - VIEW.minY);
    const fit = Math.max(0.38, Math.min(0.75, this.scale.width / 3000));
    cam.setZoom(fit);
    if (this.siege) {
      // Asedio: la puerta principal, el puente y el campo de fuera.
      cam.setZoom(Math.max(0.5, Math.min(0.95, this.scale.width / 1450)));
      const [gx, gy] = toWorld(24, 35.6);
      cam.centerOn(gx, gy);
    } else {
      const [cx, cy] = toWorld(25, 23);
      cam.centerOn(cx, cy - 60);
    }
    this.onZoomChanged();

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.dragStart = { x: p.x, y: p.y, sx: cam.scrollX, sy: cam.scrollY };
      this.dragged = false;
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const p1 = this.input.pointer1;
      const p2 = this.input.pointer2;
      if (p1?.isDown && p2?.isDown) {
        const dist = Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y);
        if (!this.pinch) this.pinch = { dist, zoom: cam.zoom };
        else this.setZoom(this.pinch.zoom * (dist / this.pinch.dist), (p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
        this.dragged = true;
        return;
      }
      if (!p.isDown || !this.dragStart) return;
      const dx = p.x - this.dragStart.x;
      const dy = p.y - this.dragStart.y;
      if (!this.dragged && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      this.dragged = true;
      cam.setScroll(this.dragStart.sx - dx / cam.zoom, this.dragStart.sy - dy / cam.zoom);
      this.emitView();
    });
    this.input.on('pointerup', () => {
      this.dragStart = null;
      this.pinch = null;
      // `dragged` se reinicia en el siguiente pointerdown para que el click lo consulte.
      this.time.delayedCall(0, () => (this.dragged = false));
    });
    this.input.on('wheel', (p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      this.zoomBy(dy > 0 ? -0.08 : 0.08, p.x, p.y);
    });
    const keys = this.input.keyboard?.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT') as Record<string, Phaser.Input.Keyboard.Key> | undefined;
    this.events.on('update', (_t: number, dt: number) => {
      if (!keys) return;
      const sp = (0.9 * dt) / cam.zoom;
      const k = (n: string) => keys[n]?.isDown;
      if (k('A') || k('LEFT')) cam.scrollX -= sp;
      if (k('D') || k('RIGHT')) cam.scrollX += sp;
      if (k('W') || k('UP')) cam.scrollY -= sp;
      if (k('S') || k('DOWN')) cam.scrollY += sp;
    });
    this.scale.on('resize', () => this.emitView());
    this.emitView();
  }

  private zoomBy(delta: number, px: number, py: number) {
    this.setZoom(this.cameras.main.zoom * (1 + delta), px, py);
  }

  private setZoom(z: number, px: number, py: number) {
    const cam = this.cameras.main;
    const before = cam.getWorldPoint(px, py);
    cam.setZoom(Phaser.Math.Clamp(z, 0.3, 1.4));
    const after = cam.getWorldPoint(px, py);
    cam.scrollX += before.x - after.x;
    cam.scrollY += before.y - after.y;
    this.onZoomChanged();
    this.emitView();
  }

  private onZoomChanged() {
    const z = this.cameras.main.zoom;
    const s = Phaser.Math.Clamp(0.82 / z, 0.9, 2.4);
    this.entities.forEach((e) => {
      e.label.setScale(s);
      this.placeBubble(e);
    });
  }

  /** Burbuja de recolección justo encima del rótulo (sigue su escala). */
  private placeBubble(ent: { type: BuildingType; label: Phaser.GameObjects.Container }) {
    if (this.siege) return;
    const s = ent.label.scaleX;
    this.bubbles.place(ent.type, ent.label.x, ent.label.y - PLATE_H * 0.5 * s, s);
  }

  private emitView() {
    if (this.siege) return;
    const v = this.cameras.main.worldView;
    fromScene.emit('view', { x: v.x, y: v.y, w: v.width, h: v.height });
  }

  private focusBuilding(type: BuildingType) {
    const ent = this.entities.get(type);
    if (!ent) return;
    const [wx, wy] = toWorld(ent.plot.x + ent.plot.w / 2, ent.plot.y + ent.plot.d / 2);
    this.cameras.main.pan(wx, wy - 80, 600, 'Sine.easeInOut', false, (_c, prog) => {
      if (prog === 1) this.emitView();
    });
  }

  override update(_time: number, dt: number) {
    if (!this.built) return;
    const serverNow = Date.now() + this.clockOffset;
    if (!this.siege) this.bubbles.update(this.city, serverNow, this.gameSpeed, dt);
    this.dayNight?.update(serverNow, dt);
    // Polvo de obra en los edificios en construcción
    this.dustClock += dt;
    if (this.dustClock > 650) {
      this.dustClock = 0;
      this.entities.forEach((ent) => {
        if (!ent.scaffold) return;
        const [dx, dy] = toWorld(ent.plot.x + Math.random() * ent.plot.w, ent.plot.y + Math.random() * ent.plot.d);
        const p = this.add.particles(dx, dy, 'puff', {
          speedX: { min: -25, max: 25 },
          speedY: { min: -30, max: -8 },
          scale: { start: 0.35, end: 0.9 },
          alpha: { start: 0.5, end: 0 },
          tint: 0xc9a777,
          lifespan: 900,
          emitting: false,
        });
        p.setDepth(ent.scaffold.depth + 0.1);
        p.explode(4);
        this.time.delayedCall(1000, () => p.destroy());
      });
    }
    if (this.fan) {
      this.fanClock += dt;
      const f = Math.floor(this.fanClock / 110) % 6;
      this.fan.setTexture(`s:windmill_fan_${f}`);
    }
    // Habitantes
    for (const w of this.walkers) {
      const a = w.route[w.seg]!;
      const b = w.route[w.seg + 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      w.t += (w.dir * w.speed * dt) / 1000 / len;
      if (w.t > 1) {
        if (w.seg < w.route.length - 2) { w.seg++; w.t = 0; } else { w.dir = -1; w.t = 1; }
      } else if (w.t < 0) {
        if (w.seg > 0) { w.seg--; w.t = 1; } else { w.dir = 1; w.t = 0; }
      }
      const s = w.route[w.seg]!;
      const e = w.route[w.seg + 1]!;
      const gx = s[0] + (e[0] - s[0]) * w.t;
      const gy = s[1] + (e[1] - s[1]) * w.t;
      const nx = -(e[1] - s[1]) / len;
      const ny = (e[0] - s[0]) / len;
      const [wx, wy] = toWorld(gx + nx * w.offset, gy + ny * w.offset);
      w.bob += dt * 0.012;
      w.sprite.setPosition(wx, wy - Math.abs(Math.sin(w.bob)) * 1.6);
      w.sprite.setDepth(gx + gy + 0.4);
      const sx = (e[0] - s[0]) - (e[1] - s[1]);
      w.sprite.setFlipX(sx * w.dir < 0);
    }
    // Progreso de obras
    const now = Date.now() + this.clockOffset;
    this.entities.forEach((ent) => {
      if (!ent.endsAt) return;
      const total = Math.max(1, ent.endsAt - ent.startedAt);
      const left = Math.max(0, ent.endsAt - now);
      const pct = Phaser.Math.Clamp(1 - left / total, 0, 1);
      ent.progressFill.width = (PLATE_W - 44) * pct;
      ent.progressText.setText(left > 0 ? formatDuration(left) : 'Finalizando…');
    });
  }
}

export function formatDuration(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, '0')}s`;
  return `${sec}s`;
}

