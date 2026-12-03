import Phaser from 'phaser';
import { BUILDINGS, BUILDING_TYPES, type BuildingType, type CityDTO } from '@imperium/shared';
import { fromScene, toScene } from '../bridge';
import { BUILDING_PAINTERS, constructionPlot, scaffold, tierForLevel } from '../art/buildings';
import type { IsoCanvas } from '../art/iso';
import { rng } from '../art/iso';
import { LABEL_RES, PLATE_H, PLATE_W, badgeTexture, plateTexture } from '../art/labels';
import {
  bridge as bridgeArt,
  bush,
  fountain,
  gatehouse,
  house,
  mountain,
  oak,
  person,
  pine,
  rock,
  smokePuff,
  sparkle,
  wallSegment,
  wallTower,
  waterfallTexture,
  windmillBody,
  windmillSails,
  type PersonKind,
} from '../art/props';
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

export class CityScene extends Phaser.Scene {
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
  private sails: Phaser.GameObjects.Image | null = null;

  constructor() {
    super('city');
  }

  create() {
    this.cameras.main.setBackgroundColor('#4d6b34');
    this.unsub.push(
      toScene.on('city', ({ city, clockOffset }) => {
        this.clockOffset = clockOffset;
        if (this.built) this.applyCity(city);
        else this.pendingCity = city;
      }),
      toScene.on('focus', (t) => this.focusBuilding(t)),
      toScene.on('labels', (v) => {
        this.labelsVisible = v;
        this.entities.forEach((e) => e.label.setVisible(v));
      }),
      toScene.on('zoom', (dz) => this.zoomBy(dz, this.scale.width / 2, this.scale.height / 2)),
    );
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.unsub.forEach((u) => u()));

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
        if (this.pendingCity) this.applyCity(this.pendingCity);
        fromScene.emit('ready', undefined);
        return;
      }
      step[1]();
      fromScene.emit('progress', step[0]);
      this.time.delayedCall(16, next);
    };
    next();
  }

  // ── Utilidades ───────────────────────────────────────────────────────
  private addIsoImage(key: string, ic: IsoCanvas, gx: number, gy: number, depth: number) {
    if (!this.textures.exists(key)) this.textures.addCanvas(key, ic.canvas);
    const [wx, wy] = toWorld(gx, gy);
    const img = this.add.image(wx, wy, key);
    img.setOrigin(ic.ox / ic.canvas.width, ic.oy / ic.canvas.height);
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
    const ranges: [number, number, number, number, boolean][] = [
      // gx, gy, ancho, alto, nieve
      [-2, 8, 1300, 760, true],
      [6, 1, 1200, 820, true],
      [14, -4, 1400, 880, true],
      [24, -6, 1300, 840, true],
      [34, -4, 1200, 800, true],
      [44, 0, 1100, 760, true],
      [52, 8, 1000, 700, true],
      [4, 10, 900, 420, false],
      [16, 4, 1000, 460, false],
      [28, 2, 1000, 440, false],
      [40, 5, 900, 470, false],
      [46, 9, 700, 420, false],
    ];
    ranges.forEach(([gx, gy, w, h, snow], i) => {
      const key = this.canvasTexture(`mtn${i}`, () => mountain(900 + i * 17, w, h, snow));
      const [wx, wy] = toWorld(gx, gy);
      this.add.image(wx, wy + 40, key).setOrigin(0.5, 1).setDepth(gx + gy - (snow ? 40 : 10));
    });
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
    const h = 64;
    const segX = wallSegment('x', h, 301);
    const segY = wallSegment('y', h, 302);
    this.textures.addCanvas('wallX', segX.canvas);
    this.textures.addCanvas('wallY', segY.canvas);
    const tower = wallTower(h + 34, 303, true);
    this.textures.addCanvas('wallTower', tower.canvas);
    const parts: Phaser.GameObjects.Image[] = [];
    const gateMain = { from: 22.5, to: 25.5 };
    const gateEast = { from: 22.5, to: 25.5 };
    for (let i = WALL_MIN; i < WALL_MAX; i++) {
      // Lienzos del eje x (traseros y=MIN, frontales y=MAX)
      parts.push(this.addIsoImage('wallX', segX, i, WALL_MIN - 0.5, i + 1 + WALL_MIN + 0.5));
      if (!(i + 1 > gateMain.from && i < gateMain.to)) parts.push(this.addIsoImage('wallX', segX, i, WALL_MAX - 0.5, i + 1 + WALL_MAX + 0.5));
      parts.push(this.addIsoImage('wallY', segY, WALL_MIN - 0.5, i, WALL_MIN + 0.5 + i + 1));
      if (!(i + 1 > gateEast.from && i < gateEast.to)) parts.push(this.addIsoImage('wallY', segY, WALL_MAX - 0.5, i, WALL_MAX + 0.5 + i + 1));
    }
    const towerAt = (x: number, y: number) => parts.push(this.addIsoImage('wallTower', tower, x - 1, y - 1, x + y + 0.6));
    for (const t of [WALL_MIN, WALL_MIN + 5, WALL_MIN + 10, WALL_MIN + 15, WALL_MAX]) {
      towerAt(t, WALL_MIN);
      towerAt(WALL_MIN, t);
      if (t !== WALL_MIN + 10) {
        towerAt(t, WALL_MAX);
        towerAt(WALL_MAX, t);
      }
    }
    const gMain = gatehouse(h, 'x');
    const gEast = gatehouse(h, 'y');
    parts.push(this.addIsoImage('gateMain', gMain, 22.5, WALL_MAX - 1.5, 24 + WALL_MAX + 1.4));
    parts.push(this.addIsoImage('gateEast', gEast, WALL_MAX - 1.5, 22.5, WALL_MAX + 24 + 1.4));
    // Puente sobre el río
    const br = bridgeArt(RIVER.y1 - RIVER.y0 + 0.8);
    this.addIsoImage('bridge', br, 23.2, RIVER.y0 - 0.4, 23.2 + RIVER.y0 - 0.4 + 0.2);

    // La muralla es un "edificio" más: todas sus piezas seleccionan 'wall'.
    const [lx, ly] = toWorld(24, WALL_MAX);
    this.createEntity('wall', { x: 22.5, y: WALL_MAX - 1.5, w: 3, d: 3 }, null, [lx, ly - h - 150], parts);
  }

  private buildBuildingEntities() {
    for (const type of BUILDING_TYPES) {
      if (type === 'wall') continue;
      const plot = BUILDING_PLOTS[type];
      this.createEntity(type, plot, null, null, []);
    }
    // Molino y fuente (decorativos, asociados visualmente a granja y plaza)
    const wm = windmillBody();
    this.addIsoImage('windmill', wm, WINDMILL.x, WINDMILL.y, WINDMILL.x + WINDMILL.y + 3);
    this.canvasTexture('sails', windmillSails);
    const hub = toWorld(WINDMILL.x + 1, WINDMILL.y + 1);
    this.sails = this.add.image(hub[0] - 18, hub[1] - 104, 'sails').setDepth(WINDMILL.x + WINDMILL.y + 3.1).setScale(1, 0.92);
    const fo = fountain();
    this.addIsoImage('fountain', fo, FOUNTAIN.x, FOUNTAIN.y, FOUNTAIN.x + FOUNTAIN.y + 2);
    const fc = toWorld(FOUNTAIN.x + 1, FOUNTAIN.y + 1);
    this.add.particles(fc[0], fc[1] - 62, 'puff', {
      speedX: { min: -16, max: 16 },
      speedY: { min: -40, max: -10 },
      gravityY: 90,
      scale: { start: 0.25, end: 0.05 },
      alpha: { start: 0.8, end: 0 },
      tint: 0xcfefff,
      lifespan: 700,
      frequency: 50,
    }).setDepth(FOUNTAIN.x + FOUNTAIN.y + 2.1);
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
    label.setInteractive({ useHandCursor: true });
    label.on('pointerup', () => this.trySelect(type));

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

  private trySelect(type: BuildingType) {
    if (this.dragged) return;
    // Solo clics que empiezan y terminan sobre el lienzo: un clic en un panel
    // HTML superpuesto no debe seleccionar el edificio que hay debajo.
    const ptr = this.input.activePointer;
    if (ptr.downElement !== this.game.canvas || ptr.upElement !== this.game.canvas) return;
    fromScene.emit('select', type);
  }

  /** Regenera la textura de un edificio si cambia su nivel visual. */
  private renderEntity(ent: BuildingEntity, level: number, constructing: boolean) {
    if (ent.type === 'wall') return;
    const tier = level === 0 ? 0 : tierForLevel(level);
    if (tier !== ent.tier || !ent.sprite) {
      ent.sprite?.destroy();
      const key = `b:${ent.type}:${tier}`;
      let ic: IsoCanvas;
      let art: ReturnType<NonNullable<(typeof BUILDING_PAINTERS)[BuildingType]>> | null = null;
      if (tier === 0) {
        ic = constructionPlot(ent.plot.w, ent.plot.d);
      } else {
        art = BUILDING_PAINTERS[ent.type]!(tier);
        ic = art.iso;
      }
      const depth = ent.plot.x + ent.plot.w + ent.plot.y + ent.plot.d;
      const img = this.addIsoImage(key, ic, ent.plot.x, ent.plot.y, depth);
      this.makeSelectable(img, ent.type);
      ent.sprite = img;
      ent.tier = tier;
      // Posición del rótulo
      const lx = img.x - ic.ox + ic.labelAnchor[0];
      const ly = img.y - ic.oy + ic.labelAnchor[1];
      ent.label.setPosition(lx, Math.max(ly, img.y - ic.oy + 30));
      // Efectos (humo, fuego)
      ent.extras.forEach((e) => e.destroy());
      ent.extras = [];
      if (art?.smoke) {
        for (const s of art.smoke) {
          const p = this.add.particles(img.x - ic.ox + s[0], img.y - ic.oy + s[1], 'puff', {
            speedX: { min: 6, max: 18 },
            speedY: { min: -40, max: -24 },
            scale: { start: 0.5, end: 1.8 },
            alpha: { start: 0.5, end: 0 },
            tint: 0x9a9a9a,
            lifespan: 2600,
            frequency: 260,
          });
          p.setDepth(depth + 0.2);
          ent.extras.push(p);
        }
      }
      if (art?.fire) {
        for (const f of art.fire) {
          const glow = this.add.circle(img.x - ic.ox + f[0], img.y - ic.oy + f[1], 14, 0xffa040, 0.5).setDepth(depth + 0.1);
          glow.setBlendMode(Phaser.BlendModes.ADD);
          this.tweens.add({ targets: glow, alpha: { from: 0.25, to: 0.65 }, scale: { from: 0.85, to: 1.15 }, duration: 260, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
          ent.extras.push(glow);
        }
      }
    }
    // Andamio durante obras
    if (constructing && !ent.scaffold && ent.sprite) {
      const h = Math.min(160, Math.max(60, ent.plot.w * 30));
      const sc = scaffold(ent.plot.w, ent.plot.d, h);
      ent.scaffold = this.addIsoImage(`scaffold:${ent.plot.w}x${ent.plot.d}`, sc, ent.plot.x, ent.plot.y, ent.sprite.depth + 0.05);
    } else if (!constructing && ent.scaffold) {
      ent.scaffold.destroy();
      ent.scaffold = null;
    }
  }

  private applyCity(city: CityDTO) {
    for (const type of BUILDING_TYPES) {
      const ent = this.entities.get(type);
      const b = city.buildings[type];
      if (!ent || !b) continue;
      const constructing = b.construction !== null;
      this.renderEntity(ent, b.level, constructing);
      if (ent.level !== -1 && b.level > ent.level) this.celebrate(ent);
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
    // Texturas de vegetación
    for (let i = 0; i < 6; i++) {
      this.canvasTexture(`pine${i}`, () => pine(100 + i));
      this.canvasTexture(`oak${i}`, () => oak(200 + i));
      this.canvasTexture(`bush${i}`, () => bush(300 + i));
    }
    for (let i = 0; i < 3; i++) this.canvasTexture(`rock${i}`, () => rock(400 + i));
    const houseKeys: { key: string; ic: IsoCanvas; big: boolean }[] = [];
    for (let i = 0; i < 6; i++) {
      for (const big of [false, true]) {
        const ic = house(i, big);
        const key = `house${i}${big ? 'b' : ''}`;
        this.textures.addCanvas(key, ic.canvas);
        houseKeys.push({ key, ic, big });
      }
    }
    const placeImg = (key: string, gx: number, gy: number, originY = 1) => {
      const [wx, wy] = toWorld(gx, gy);
      const tex = this.textures.get(key).getSourceImage() as HTMLCanvasElement;
      const isTree = key.startsWith('pine') || key.startsWith('oak');
      const ox = isTree ? (key.startsWith('pine') ? (tex.width - 30) / 2 / tex.width + 0.0 : 0.42) : 0.5;
      this.add.image(wx, wy, key).setOrigin(ox, originY).setDepth(gx + gy);
    };
    const free = (x: number, y: number) =>
      !occupied(x + 0.5, y + 0.5) && !occupied(x + 0.1, y + 0.1) && !occupied(x + 0.9, y + 0.9) && !occupied(x + 0.9, y + 0.1) && !occupied(x + 0.1, y + 0.9);

    // Casas intramuros
    const taken = new Set<string>();
    for (let x = WALL_MIN + 1; x < WALL_MAX - 1; x++) {
      for (let y = WALL_MIN + 1; y < WALL_MAX - 1; y++) {
        if (!free(x, y) || r() > 0.62) continue;
        const big = r() < 0.3 && free(x + 1, y) && !taken.has(`${x + 1},${y}`);
        if (taken.has(`${x},${y}`)) continue;
        const pick = houseKeys.filter((h) => h.big === big)[Math.floor(r() * 6)]!;
        this.addIsoImage(pick.key, pick.ic, x, y, x + (big ? 2 : 1) + y + 1);
        taken.add(`${x},${y}`);
        if (big) taken.add(`${x + 1},${y}`);
      }
    }
    // Aldea exterior junto al camino
    for (let x = 4; x < 22; x++) {
      for (let y = 33; y < 37; y++) {
        if (insideWalls(x, y, -1) || !free(x, y) || !onRoad(x + 0.5, y + 0.5, 1.4) || r() > 0.6) continue;
        const pick = houseKeys.filter((h) => !h.big)[Math.floor(r() * 6)]!;
        this.addIsoImage(pick.key, pick.ic, x, y, x + y + 2);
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
          if (insideWalls(x, y, 0.8) && !occupied(x, y, 0.5) && r() < 0.05) placeImg(`oak${Math.floor(r() * 6)}`, x, y);
          continue;
        }
        if (occupied(x, y, 0.4) || isWater(x, y) || isWater(x, y + 0.6) || onRoad(x, y, 0.5)) continue;
        if (y > RIVER.y0 - 2 && y < RIVER.y1 + 1 && Math.abs(x - 24) < 3) continue;
        const mtn = isMountain(x, y);
        const dens = mtn ? 0.12 : forest(x, y) * 0.95;
        if (r() > dens) {
          if (!mtn && r() < 0.05) placeImg(`bush${Math.floor(r() * 6)}`, x, y);
          else if (mtn && r() < 0.05) placeImg(`rock${Math.floor(r() * 3)}`, x, y);
          continue;
        }
        const usePine = mtn || r() < 0.55;
        placeImg(`${usePine ? 'pine' : 'oak'}${Math.floor(r() * 6)}`, x, y);
      }
    }
    // Arbustos junto a la muralla interior
    for (let i = 0; i < 40; i++) {
      const x = WALL_MIN + 1 + r() * (WALL_MAX - WALL_MIN - 2);
      const y = WALL_MIN + 1 + r() * (WALL_MAX - WALL_MIN - 2);
      if (!occupied(x, y, 0.2)) placeImg(`bush${Math.floor(r() * 6)}`, x, y);
    }
  }

  private buildLife() {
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
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 9; col++) {
        const gx = bp.x + 0.45 + col * 0.36;
        const gy = bp.y + 1.85 + row * 0.33;
        const [wx, wy] = toWorld(gx, gy);
        const s = this.add.image(wx, wy, `p:soldierRed:${(row * 9 + col) % 24}`).setOrigin(0.5, 0.92).setDepth(bp.x + bp.w + bp.y + bp.d + 0.3);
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
    const cam = this.cameras.main;
    cam.setBounds(VIEW.minX, VIEW.minY, VIEW.maxX - VIEW.minX, VIEW.maxY - VIEW.minY);
    const fit = Math.max(0.38, Math.min(0.75, this.scale.width / 3000));
    cam.setZoom(fit);
    const [cx, cy] = toWorld(25, 23);
    cam.centerOn(cx, cy - 60);
    this.onZoomChanged();

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.dragStart = { x: p.x, y: p.y, sx: cam.scrollX, sy: cam.scrollY };
      this.dragged = false;
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const p1 = this.input.pointer1;
      const p2 = this.input.pointer2;
      if (p1.isDown && p2.isDown) {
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
    this.entities.forEach((e) => e.label.setScale(s));
  }

  private emitView() {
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
    if (this.sails) this.sails.rotation += dt * 0.0009;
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

