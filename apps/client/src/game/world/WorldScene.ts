import Phaser from 'phaser';
import { UNIT_TYPES, type CampDTO, type MapBattleDTO, type MapCityDTO, type MapDTO, type UnitType, type VillageDTO, type WorldDTO, type WorldMarchDTO } from '@imperium/shared';
import { fromWorld, toWorld, type WorldPick } from '../bridge';
import { SPRITES, spriteUrl, tierForLevel } from '../art/sprites';
import { hexToRgb, rng } from '../art/iso';
import { TERRAIN_SCALE, TERRAIN_SIZE, paintWorld, terrainOrigin, tileToWorld } from './terrain';
import { WALK_FRAMES, addFire, ensureFx, loadUnits, setFigure, type FigureKind } from './troopArt';

/**
 * Mapa del mundo en Phaser: terreno isométrico, castillos por nivel y color de
 * reino, campamentos, ejércitos y carros de botín que avanzan en tiempo real,
 * fuego en ciudades saqueadas y combates recientes.
 *
 * Solo representa el MapDTO del servidor; los ataques se piden desde el HUD.
 */

export interface WorldSceneData {
  map: MapDTO;
  world: WorldDTO;
  clockOffset: number;
}

const PALETTE: Record<string, [number, number, number]> = {
  red: [192, 57, 43],
  blue: [46, 100, 176],
  green: [63, 143, 58],
  yellow: [216, 169, 43],
};
export function castleColor(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  let best = 'red';
  let bd = Infinity;
  for (const [n, [pr, pg, pb]] of Object.entries(PALETTE)) {
    const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (d < bd) (bd = d), (best = n);
  }
  return best;
}

const DECOR = /^(mountain|hill|grove|tree|rock)_/;
const LABEL_DEPTH = 1_000_000;
const FX_DEPTH = 900_000;
const CLOUD_DEPTH = 2_000_000;
const DRAG = 6;

interface CityEnt {
  data: MapCityDTO;
  key: string;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Container;
  shield: Phaser.GameObjects.Image | null;
  fire: Phaser.GameObjects.GameObject[];
}
interface CampEnt {
  data: CampDTO;
  key: string;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Container;
  smoke: Phaser.GameObjects.Particles.ParticleEmitter | null;
}
interface VillageEnt {
  data: VillageDTO;
  key: string;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Container;
}
interface Fig {
  img: Phaser.GameObjects.Image;
  kind: FigureKind;
  /** Posición en la formación: a lo largo de la marcha y de lado. */
  along: number;
  side: number;
  phase: number;
  scale: number;
}
interface ArmyEnt {
  data: WorldMarchDTO;
  root: Phaser.GameObjects.Container;
  figs: Fig[];
  label: Phaser.GameObjects.Container;
  dust: Phaser.GameObjects.Particles.ParticleEmitter;
  clash: Phaser.GameObjects.Particles.ParticleEmitter | null;
  color: string;
}
interface BattleEnt {
  data: MapBattleDTO;
  icon: Phaser.GameObjects.Image;
  fx: Phaser.GameObjects.GameObject[];
}

export class WorldScene extends Phaser.Scene {
  private map!: MapDTO;
  private world!: WorldDTO;
  private clockOffset = 0;
  private cities = new Map<string, CityEnt>();
  private camps = new Map<string, CampEnt>();
  private villages = new Map<string, VillageEnt>();
  private armies = new Map<string, ArmyEnt>();
  private battles = new Map<string, BattleEnt>();
  private paths!: Phaser.GameObjects.Graphics;
  private ring!: Phaser.GameObjects.Image;
  private selected: WorldPick = null;
  private clouds: { img: Phaser.GameObjects.Image; shadow: Phaser.GameObjects.Image; v: number }[] = [];
  private kingdomLabels: Phaser.GameObjects.Text[] = [];
  private dragStart: { x: number; y: number; sx: number; sy: number } | null = null;
  private dragged = false;
  private pinch: { dist: number; zoom: number } | null = null;
  private offs: (() => void)[] = [];
  private built = false;

  constructor() {
    super('world');
  }

  init(data: WorldSceneData) {
    this.map = data.map;
    this.world = data.world;
    this.clockOffset = data.clockOffset;
  }

  private now() {
    return Date.now() + this.clockOffset;
  }

  preload() {
    for (const name of Object.keys(SPRITES)) {
      if (name.startsWith('w_') || DECOR.test(name)) this.load.image(`s:${name}`, spriteUrl(name));
    }
    this.load.on('progress', (v: number) => fromWorld.emit('progress', Math.round(v * 80)));
  }

  create() {
    ensureFx(this);
    loadUnits(this);
    this.cameras.main.setBackgroundColor('#122a40');
    // Terreno: se pinta una vez (determinista) con los reinos del mundo.
    const pois = [...this.map.cities.map((c) => ({ x: c.x, y: c.y })), ...this.map.camps.map((c) => ({ x: c.x, y: c.y })), ...(this.map.villages ?? []).map((v) => ({ x: v.x, y: v.y }))];
    const terrain = paintWorld({
      kingdoms: this.world.kingdoms,
      pois,
      image: (n) => (this.textures.exists(`s:${n}`) ? (this.textures.get(`s:${n}`).getSourceImage() as CanvasImageSource) : null),
    });
    if (this.textures.exists('world:terrain')) this.textures.remove('world:terrain');
    this.textures.addCanvas('world:terrain', terrain);
    const [ox, oy] = terrainOrigin();
    this.add.image(ox, oy, 'world:terrain').setOrigin(0, 0).setScale(TERRAIN_SCALE).setDepth(-10);
    fromWorld.emit('progress', 92);

    this.addWaterSparkles();
    this.addKingdomLabels();
    this.paths = this.add.graphics().setDepth(-1);
    this.ring = this.add.image(0, 0, 'fx:ring').setVisible(false).setDepth(-2);
    this.tweens.add({ targets: this.ring, alpha: { from: 0.55, to: 1 }, duration: 700, yoyo: true, repeat: -1 });
    this.addClouds();
    this.setupCamera();
    this.applyMap(this.map);

    this.offs.push(
      toWorld.on('map', (m) => this.applyMap(m)),
      toWorld.on('clock', (c) => (this.clockOffset = c)),
      toWorld.on('selected', (s) => this.select(s)),
      toWorld.on('zoom', (f) => {
        const cam = this.cameras.main;
        const from = cam.zoom;
        const to = Phaser.Math.Clamp(from * f, 0.28, 1.8);
        this.tweens.addCounter({ from, to, duration: 220, ease: 'Sine.easeOut', onUpdate: (tw) => this.setZoom(tw.getValue() ?? to, this.scale.width / 2, this.scale.height / 2) });
      }),
      toWorld.on('focus', ({ x, y }) => {
        const [wx, wy] = tileToWorld(x, y);
        this.cameras.main.pan(wx, wy, 700, 'Sine.easeInOut');
      }),
    );
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.offs.forEach((o) => o()));
    this.events.once(Phaser.Scenes.Events.DESTROY, () => this.offs.forEach((o) => o()));
    this.built = true;
    fromWorld.emit('ready', undefined);
  }

  // ── Ambiente ───────────────────────────────────────────────────────────
  private addWaterSparkles() {
    const r = rng(77);
    const [ox, oy] = terrainOrigin();
    for (let i = 0; i < 70; i++) {
      const x = ox + r() * TERRAIN_SIZE.w;
      const y = oy + r() * TERRAIN_SIZE.h;
      // Solo en el mar: fuera del rombo de tierra aproximado.
      const [tx, ty] = [(x / 48 + y / 24) / 2, (y / 24 - x / 48) / 2];
      const nx = (tx / 64 - 0.5) * 2;
      const ny = (ty / 64 - 0.5) * 2;
      if (Math.hypot(nx * 0.95, ny * 1.05) < 1.02) continue;
      const s = this.add.image(x, y, 'fx:dot').setScale(0.35 + r() * 0.3, 0.12).setAlpha(0).setDepth(-5).setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({ targets: s, alpha: 0.7, duration: 900 + r() * 900, yoyo: true, repeat: -1, delay: r() * 4000, repeatDelay: r() * 3000 });
    }
  }

  private addKingdomLabels() {
    for (const k of this.world.kingdoms) {
      const [wx, wy] = tileToWorld(k.x * 64 - 0.5, k.y * 64 - 0.5);
      const t = this.add
        .text(wx, wy + 150, k.name.toUpperCase(), {
          fontFamily: 'Cinzel, Georgia, serif',
          fontSize: '30px',
          fontStyle: '700',
          color: k.isOwn ? '#ffe9a8' : '#f4ead2',
          stroke: '#1b1006',
          strokeThickness: 6,
        })
        .setOrigin(0.5)
        .setAlpha(0.55)
        .setDepth(LABEL_DEPTH - 10)
        .setResolution(2);
      t.setLetterSpacing(4);
      this.kingdomLabels.push(t);
    }
  }

  private addClouds() {
    const r = rng(31);
    const [ox, oy] = terrainOrigin();
    for (let i = 0; i < 9; i++) {
      const key = `s:w_cloud_${i % 2}`;
      if (!this.textures.exists(key)) continue;
      const x = ox + r() * TERRAIN_SIZE.w;
      const y = oy + r() * TERRAIN_SIZE.h;
      const sc = 0.6 + r() * 0.6;
      const shadow = this.add.image(x + 140, y + 260, key).setScale(sc).setTint(0x000000).setAlpha(0.12).setDepth(CLOUD_DEPTH - 1);
      const img = this.add.image(x, y, key).setScale(sc).setAlpha(0.4).setDepth(CLOUD_DEPTH);
      this.clouds.push({ img, shadow, v: 8 + r() * 10 });
    }
  }

  // ── Cámara ─────────────────────────────────────────────────────────────
  private setupCamera() {
    const cam = this.cameras.main;
    const [ox, oy] = terrainOrigin();
    cam.setBounds(ox, oy, TERRAIN_SIZE.w, TERRAIN_SIZE.h);
    cam.setZoom(Phaser.Math.Clamp(this.scale.width / 2200, 0.42, 0.8));
    const own = this.map.cities.find((c) => c.isOwn);
    const [cx, cy] = tileToWorld(own?.x ?? 32, own?.y ?? 32);
    cam.centerOn(cx, cy);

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
      if (!this.dragged && Math.hypot(dx, dy) < DRAG) return;
      this.dragged = true;
      cam.setScroll(this.dragStart.sx - dx / cam.zoom, this.dragStart.sy - dy / cam.zoom);
    });
    this.input.on('pointerup', (_p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
      this.dragStart = null;
      this.pinch = null;
      if (!this.dragged && over.length === 0) fromWorld.emit('pick', null);
      this.time.delayedCall(0, () => (this.dragged = false));
    });
    this.input.on('wheel', (p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      this.setZoom(cam.zoom * (dy > 0 ? 0.9 : 1.1), p.x, p.y);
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
  }

  private setZoom(z: number, px: number, py: number) {
    const cam = this.cameras.main;
    const before = cam.getWorldPoint(px, py);
    cam.setZoom(Phaser.Math.Clamp(z, 0.28, 1.8));
    const after = cam.getWorldPoint(px, py);
    cam.scrollX += before.x - after.x;
    cam.scrollY += before.y - after.y;
  }

  /** Escala de rótulos y ejércitos para que se lean con cualquier zoom. */
  private uiScale() {
    return Phaser.Math.Clamp(0.85 / this.cameras.main.zoom, 0.8, 2.6);
  }

  // ── Selección ─────────────────────────────────────────────────────────
  private clickable(obj: Phaser.GameObjects.GameObject, pick: NonNullable<WorldPick>) {
    obj.on('pointerup', () => {
      if (this.dragged) return;
      fromWorld.emit('pick', pick);
    });
    obj.on('pointerover', () => this.input.setDefaultCursor('pointer'));
    obj.on('pointerout', () => this.input.setDefaultCursor('default'));
  }

  private select(s: WorldPick) {
    this.selected = s;
    this.ring.setVisible(!!s);
  }

  private selectedPos(): [number, number, number] | null {
    const s = this.selected;
    if (!s) return null;
    if (s.kind === 'city') {
      const e = this.cities.get(s.id);
      return e ? [e.sprite.x, e.sprite.y, 1.5] : null;
    }
    if (s.kind === 'camp') {
      const e = this.camps.get(s.id);
      return e ? [e.sprite.x, e.sprite.y, 1] : null;
    }
    if (s.kind === 'village') {
      const e = this.villages.get(s.id);
      return e ? [e.sprite.x, e.sprite.y, 0.9] : null;
    }
    if (s.kind === 'battle') {
      const b = this.battles.get(s.id);
      if (!b) return null;
      const [wx, wy] = tileToWorld(b.data.x, b.data.y);
      return [wx, wy, 1];
    }
    const a = this.armies.get(s.id);
    return a ? [a.root.x, a.root.y, 0.55 * this.uiScale()] : null;
  }

  // ── Datos del servidor ───────────────────────────────────────────────
  private applyMap(map: MapDTO) {
    this.map = map;
    const seenC = new Set<string>();
    for (const c of map.cities) {
      seenC.add(c.playerId);
      this.upsertCity(c);
    }
    for (const [id, e] of this.cities) if (!seenC.has(id)) this.destroyCity(e), this.cities.delete(id);

    for (const c of map.camps) this.upsertCamp(c);
    for (const v of map.villages ?? []) this.upsertVillage(v);

    const seenM = new Set<string>();
    for (const m of map.marches) {
      seenM.add(m.id);
      const ex = this.armies.get(m.id);
      if (ex && (ex.data.state !== m.state || ex.data.carrying !== m.carrying)) {
        this.destroyArmy(ex);
        this.armies.delete(m.id);
      }
      const cur = this.armies.get(m.id);
      if (cur) cur.data = m;
      else this.armies.set(m.id, this.createArmy(m));
    }
    for (const [id, a] of this.armies) if (!seenM.has(id)) this.destroyArmy(a), this.armies.delete(id);

    const seenB = new Set<string>();
    for (const b of map.battles) {
      seenB.add(b.id);
      if (!this.battles.has(b.id)) this.battles.set(b.id, this.createBattle(b));
    }
    for (const [id, b] of this.battles) if (!seenB.has(id)) this.destroyBattle(b), this.battles.delete(id);
  }

  private plate(text: string, color: string, own: boolean, sub?: string) {
    const t = this.add
      .text(0, 0, text, {
        fontFamily: 'Cinzel, Georgia, serif',
        fontSize: '15px',
        fontStyle: '700',
        color: own ? '#ffe27a' : '#fbf1da',
        stroke: '#140c04',
        strokeThickness: 4,
      })
      .setOrigin(0.5, 1)
      .setResolution(2);
    const w = t.width + 18;
    const bg = this.add.graphics();
    bg.fillStyle(0x140c04, 0.78);
    bg.fillRoundedRect(-w / 2, -t.height - 3, w, t.height + 6, 6);
    bg.lineStyle(2, Phaser.Display.Color.HexStringToColor(color).color, 1);
    bg.strokeRoundedRect(-w / 2, -t.height - 3, w, t.height + 6, 6);
    const parts: Phaser.GameObjects.GameObject[] = [bg, t];
    if (sub) {
      const s = this.add
        .text(0, 4, sub, { fontFamily: 'system-ui, sans-serif', fontSize: '12px', fontStyle: '700', color: '#f3e3bd', stroke: '#140c04', strokeThickness: 3 })
        .setOrigin(0.5, 0)
        .setResolution(2);
      parts.push(s);
    }
    return this.add.container(0, 0, parts).setDepth(LABEL_DEPTH);
  }

  private upsertCity(c: MapCityDTO) {
    const key = `s:w_castle_${castleColor(c.color)}_${tierForLevel(c.castleLevel)}`;
    const now = this.now();
    const burning = c.burningUntil !== null && c.burningUntil > now;
    let e = this.cities.get(c.playerId);
    if (e && e.key !== key) {
      this.destroyCity(e);
      this.cities.delete(c.playerId);
      e = undefined;
    }
    const [wx, wy] = tileToWorld(c.x, c.y);
    if (!e) {
      const info = SPRITES[key.slice(2)]!;
      const sprite = this.add
        .image(wx, wy, key)
        .setOrigin(info.ax / info.w, info.ay / info.h)
        .setScale(0.62)
        .setDepth(wy)
        .setInteractive({ pixelPerfect: true, alphaTolerance: 30, useHandCursor: true });
      this.clickable(sprite, { kind: 'city', id: c.playerId });
      const label = this.plate(c.isOwn ? `${c.name} (tú)` : c.name, c.color, c.isOwn, `Castillo ${c.castleLevel}`);
      label.setPosition(wx, wy - info.ay * 0.62 - 6);
      e = { data: c, key, sprite, label, shield: null, fire: [] };
      this.cities.set(c.playerId, e);
    }
    e.data = c;
    if (c.protected && !e.shield) {
      e.shield = this.add.image(wx, wy + 18, 'fx:shield').setScale(0.95, 0.9).setOrigin(0.5, 0.75).setDepth(wy + 1).setAlpha(0.85);
      this.tweens.add({ targets: e.shield, alpha: { from: 0.55, to: 0.95 }, duration: 1600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    } else if (!c.protected && e.shield) {
      e.shield.destroy();
      e.shield = null;
    }
    if (burning && e.fire.length === 0) {
      e.fire = [...addFire(this, wx - 18, wy - 8, 1.05, wy + 2), ...addFire(this, wx + 26, wy + 4, 0.75, wy + 3)];
      this.time.delayedCall(Math.max(0, c.burningUntil! - now), () => this.upsertCity(this.cities.get(c.playerId)?.data ?? c));
    } else if (!burning && e.fire.length) {
      e.fire.forEach((f) => f.destroy());
      e.fire = [];
    }
  }

  private destroyCity(e: CityEnt) {
    e.sprite.destroy();
    e.label.destroy();
    e.shield?.destroy();
    e.fire.forEach((f) => f.destroy());
  }

  private upsertCamp(c: CampDTO) {
    const now = this.now();
    const looted = c.respawnAt !== null && c.respawnAt > now;
    const tier = c.level <= 3 ? 1 : c.level <= 7 ? 2 : 3;
    const key = looted ? 's:w_camp_ruin' : `s:w_camp_${tier}`;
    let e = this.camps.get(c.id);
    if (e && e.key !== key) {
      e.sprite.destroy();
      e.label.destroy();
      e.smoke?.destroy();
      this.camps.delete(c.id);
      e = undefined;
    }
    const [wx, wy] = tileToWorld(c.x, c.y);
    if (!e) {
      const info = SPRITES[key.slice(2)]!;
      const sc = looted ? 0.62 : tier === 1 ? 0.75 : 0.55;
      const sprite = this.add
        .image(wx, wy, key)
        .setOrigin(info.ax / info.w, info.ay / info.h)
        .setScale(sc)
        .setDepth(wy)
        .setInteractive({ pixelPerfect: true, alphaTolerance: 30, useHandCursor: true });
      this.clickable(sprite, { kind: 'camp', id: c.id });
      const label = this.plate(`Nv. ${c.level}`, looted ? '#77706a' : '#b2402a', false);
      label.setPosition(wx, wy - info.ay * sc - 2);
      let smoke: CampEnt['smoke'] = null;
      if (looted) {
        smoke = this.add.particles(wx, wy - 10, 'fx:smoke', {
          lifespan: 3000,
          frequency: 260,
          speedY: { min: -26, max: -14 },
          speedX: { min: 2, max: 10 },
          scale: { start: 0.3, end: 1.4 },
          alpha: { start: 0.45, end: 0 },
        });
        smoke.setDepth(FX_DEPTH);
        this.time.delayedCall(Math.max(0, c.respawnAt! - now) + 50, () => this.upsertCamp(c));
      }
      e = { data: c, key, sprite, label, smoke };
      this.camps.set(c.id, e);
    }
    e.data = c;
  }

  /** Aldea: castillito con el color de su señor (gris si es libre). */
  private upsertVillage(v: VillageDTO) {
    const key = `s:w_castle_${v.color ? castleColor(v.color) : 'yellow'}_1|${v.ownerId ?? ''}|${v.isOwn}`;
    let e = this.villages.get(v.id);
    if (e && e.key !== key) {
      e.sprite.destroy();
      e.label.destroy();
      this.villages.delete(v.id);
      e = undefined;
    }
    if (!e) {
      const tex = key.split('|')[0]!;
      const info = SPRITES[tex.slice(2)]!;
      const [wx, wy] = tileToWorld(v.x, v.y);
      const sc = 0.4;
      const sprite = this.add
        .image(wx, wy, tex)
        .setOrigin(info.ax / info.w, info.ay / info.h)
        .setScale(sc)
        .setDepth(wy)
        .setInteractive({ pixelPerfect: true, alphaTolerance: 30, useHandCursor: true });
      if (!v.ownerId) sprite.setTint(0xb9ad94);
      this.clickable(sprite, { kind: 'village', id: v.id });
      const label = this.plate(v.isOwn ? `${v.name} (tuya)` : v.name, v.color ?? '#7d6f52', v.isOwn, `Aldea ${v.level}${v.island ? ' · isla' : ''}`);
      label.setPosition(wx, wy - info.ay * sc - 4);
      e = { data: v, key, sprite, label };
      this.villages.set(v.id, e);
    }
    e.data = v;
  }

  // ── Ejércitos ─────────────────────────────────────────────────────────
  private createArmy(m: WorldMarchDTO): ArmyEnt {
    const r = rng(parseInt(m.id.replace(/[^0-9a-f]/g, '').slice(0, 8), 16) || 1);
    const color = m.color;
    const n = Math.max(2, Math.min(11, Math.round(Math.log2(m.size + 1) * 1.6)));
    // Reparte las figuras según la proporción de cada tipo.
    const kinds: FigureKind[] = [];
    const order: UnitType[] = ['cavalry', 'swordsman', 'spearman', 'archer', 'catapult', 'warship', 'transport'];
    for (const u of order) {
      const c = Math.round((m.mix[u] ?? 0) * n);
      for (let i = 0; i < c; i++) kinds.push(u);
    }
    if (kinds.length === 0) kinds.push(UNIT_TYPES.find((u) => (m.mix[u] ?? 0) > 0) ?? 'spearman');
    const figs: Fig[] = [];
    const root = this.add.container(0, 0);
    const add = (kind: FigureKind, along: number, side: number, scale: number) => {
      const img = this.add.image(0, 0, '__DEFAULT');
      setFigure(img, kind, color, 0, 'walk');
      // Los personajes reales (hojas 3D) son más grandes que las figuras dibujadas.
      figs.push({ img, kind, along, side, phase: Math.floor(r() * WALK_FRAMES), scale });
      root.add(img);
    };
    add('banner', 14, 0, 0.42);
    const perRow = 3;
    kinds.forEach((k, i) => {
      const row = Math.floor(i / perRow);
      const col = (i % perRow) - (Math.min(perRow, kinds.length - row * perRow) - 1) / 2;
      add(k, -row * 13 + (r() - 0.5) * 3, col * 11 + (r() - 0.5) * 2, k === 'cavalry' ? 0.42 : 0.42);
    });
    if (m.carrying) add('cart', -Math.ceil(kinds.length / perRow) * 13 - 14, 0, 0.42);
    const tag = m.isOwn ? `${m.size}` : `~${m.size}`;
    const label = this.plate(`⚔ ${tag}`, m.againstMe ? '#e0453a' : color, m.isOwn);
    const dust = this.add.particles(0, 0, 'fx:dust', {
      lifespan: 900,
      frequency: 120,
      speedY: { min: -8, max: -2 },
      speedX: { min: -6, max: 6 },
      scale: { start: 0.35, end: 1.1 },
      alpha: { start: 0.5, end: 0 },
    });
    // Zona táctil (coordenadas locales desde la esquina del tamaño del contenedor).
    root.setSize(80, 60);
    root.setInteractive(new Phaser.Geom.Rectangle(0, -20, 80, 64), Phaser.Geom.Rectangle.Contains);
    this.clickable(root, { kind: 'march', id: m.id });
    if (m.againstMe) this.tweens.add({ targets: label, alpha: { from: 1, to: 0.55 }, duration: 500, yoyo: true, repeat: -1 });
    return { data: m, root, figs, label, dust, clash: null, color };
  }

  private destroyArmy(a: ArmyEnt) {
    a.root.destroy(true);
    a.label.destroy();
    a.dust.destroy();
    a.clash?.destroy();
  }

  /** Tramo actual de la marcha en coordenadas del mundo. */
  private leg(m: WorldMarchDTO) {
    const back = m.state === 'returning';
    const t0 = back ? Math.max(m.departAt, m.arriveAt) : m.departAt;
    const t1 = back ? m.returnAt : m.arriveAt;
    const [ax, ay] = back ? tileToWorld(m.targetX, m.targetY) : tileToWorld(m.originX, m.originY);
    const [bx, by] = back ? tileToWorld(m.originX, m.originY) : tileToWorld(m.targetX, m.targetY);
    return { t0, t1, ax, ay, bx, by };
  }

  private updateArmies(now: number, time: number) {
    const s = this.uiScale();
    const g = this.paths;
    g.clear();
    const dashOffset = (time / 40) % 24;
    for (const a of this.armies.values()) {
      const m = a.data;
      const { t0, t1, ax, ay, bx, by } = this.leg(m);
      const p = Phaser.Math.Clamp((now - t0) / Math.max(1, t1 - t0), 0, 1);
      const x = ax + (bx - ax) * p;
      const y = ay + (by - ay) * p;
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      // Camino restante: trazo discontinuo animado hacia el destino.
      const col = m.againstMe ? 0xe0453a : m.isOwn ? (m.state === 'returning' ? 0x9fd0ff : 0xffd678) : Phaser.Display.Color.HexStringToColor(m.color).color;
      const alpha = m.isOwn || m.againstMe ? 0.95 : 0.55;
      const remain = Math.hypot(bx - x, by - y);
      g.lineStyle(7, 0x140c04, alpha * 0.35);
      g.lineBetween(x, y, bx, by);
      g.lineStyle(3, col, alpha);
      for (let d = -dashOffset; d < remain; d += 24) {
        const d0 = Math.max(0, d);
        const d1 = Math.min(remain, d + 13);
        if (d1 <= d0) continue;
        g.lineBetween(x + ux * d0, y + uy * d0, x + ux * d1, y + uy * d1);
      }
      // Punta de flecha en el destino.
      g.fillStyle(col, alpha);
      g.fillTriangle(bx, by, bx - ux * 18 - uy * 9, by - uy * 18 + ux * 9, bx - ux * 18 + uy * 9, by - uy * 18 - ux * 9);

      const arrived = p >= 1;
      a.root.setPosition(x, y).setDepth(y + 2).setScale(s);
      a.label.setPosition(x, y - 46 * s).setScale(s * 0.85);
      a.dust.setPosition(x - ux * 20 * s, y - uy * 20 * s).setDepth(y + 1);
      a.dust.emitting = !arrived;
      // Formación: "along" en la dirección de marcha, "side" perpendicular en pantalla.
      const flip = ux < 0;
      const back = uy < -0.2;
      const step = Math.floor(time / 130);
      const fighting = arrived && m.state === 'outbound';
      for (const f of a.figs) {
        const fx = ux * f.along + -uy * f.side * 0.6;
        const fy = uy * f.along * 0.5 + ux * f.side * 0.5;
        f.img.setPosition(fx, fy);
        const pose = f.kind === 'banner' || f.kind === 'cart' ? 'walk' : fighting ? 'attack' : arrived ? 'idle' : 'walk';
        if (f.kind !== 'cart' || !arrived) setFigure(f.img, f.kind, a.color, pose === 'idle' ? 0 : step + f.phase, pose, back);
        // Los personajes reales (hojas 3D) son más grandes que las figuras dibujadas.
        f.img.setFlipX(flip).setScale(f.img.getData('fig') === 'unit' ? f.scale * 0.62 : f.scale);
      }
      a.root.sort('y');
      // Llegada: combate hasta que el servidor lo resuelva y llegue el mapa nuevo.
      if (arrived && m.state === 'outbound' && !a.clash) {
        a.clash = this.add.particles(bx, by - 18, 'fx:spark', {
          lifespan: 380,
          frequency: 70,
          speed: { min: 40, max: 120 },
          scale: { start: 0.55, end: 0 },
          alpha: { start: 1, end: 0 },
          tint: [0xfff2b0, 0xffb347, 0xffffff],
          blendMode: Phaser.BlendModes.ADD,
        });
        a.clash.setDepth(FX_DEPTH);
      }
    }
  }

  // ── Combates recientes ───────────────────────────────────────────────
  private createBattle(b: MapBattleDTO): BattleEnt {
    const [wx, wy] = tileToWorld(b.x, b.y);
    const now = this.now();
    const age = now - b.at;
    const fx: Phaser.GameObjects.GameObject[] = [];
    const icon = this.add.image(wx + 34, wy - 66, 'fx:swords').setScale(0.8).setDepth(LABEL_DEPTH + 1).setAlpha(b.involvesMe ? 1 : 0.8);
    icon.setInteractive({ useHandCursor: true });
    this.clickable(icon, { kind: 'battle', id: b.id });
    this.tweens.add({ targets: icon, scale: { from: 0.75, to: 0.92 }, duration: 650, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    // Destello inicial si la batalla acaba de ocurrir.
    if (age < 90_000) {
      const flash = this.add.image(wx, wy - 20, 'fx:glow').setScale(4).setBlendMode(Phaser.BlendModes.ADD).setDepth(FX_DEPTH);
      this.tweens.add({ targets: flash, alpha: { from: 1, to: 0 }, scale: 7, duration: 900, onComplete: () => flash.destroy() });
      const sparks = this.add.particles(wx, wy - 24, 'fx:spark', {
        lifespan: 500,
        frequency: 90,
        speed: { min: 50, max: 140 },
        scale: { start: 0.6, end: 0 },
        tint: [0xfff2b0, 0xffb347],
        blendMode: Phaser.BlendModes.ADD,
        duration: Math.max(1000, 90_000 - age),
      });
      sparks.setDepth(FX_DEPTH);
      fx.push(sparks);
    }
    // Ejército derrotado en campo abierto o campamento arrasado: restos en llamas.
    if (b.kind !== 'city' && age < 10 * 60_000) {
      fx.push(...addFire(this, wx + 6, wy - 4, b.kind === 'camp' ? 0.8 : 0.55, wy + 4));
    }
    return { data: b, icon, fx };
  }

  private destroyBattle(b: BattleEnt) {
    b.icon.destroy();
    b.fx.forEach((f) => f.destroy());
  }

  override update(time: number, dt: number) {
    if (!this.built) return;
    const now = this.now();
    this.updateArmies(now, time);
    const s = this.uiScale();
    for (const e of this.cities.values()) e.label.setScale(s * 0.8);
    for (const e of this.camps.values()) e.label.setScale(s * 0.75);
    for (const e of this.villages.values()) e.label.setScale(s * 0.7);
    const z = this.cameras.main.zoom;
    const ka = Phaser.Math.Clamp((0.75 - z) * 1.6, 0, 0.6);
    for (const t of this.kingdomLabels) t.setAlpha(ka).setScale(Phaser.Math.Clamp(0.6 / z, 1, 2.2));
    const sel = this.selectedPos();
    if (sel) this.ring.setPosition(sel[0], sel[1]).setScale(sel[2]);
    const [ox] = terrainOrigin();
    const cloudA = Phaser.Math.Clamp(0.9 - z, 0.06, 0.4);
    for (const c of this.clouds) {
      c.img.x += (c.v * dt) / 1000;
      c.shadow.x += (c.v * dt) / 1000;
      if (c.img.x > ox + TERRAIN_SIZE.w + 300) {
        c.img.x -= TERRAIN_SIZE.w + 600;
        c.shadow.x -= TERRAIN_SIZE.w + 600;
      }
      c.img.setAlpha(cloudA);
      c.shadow.setAlpha(cloudA * 0.2);
    }
  }
}
