import Phaser from 'phaser';
import {
  BUILDINGS,
  harvestCap,
  isProducer,
  pendingHarvest,
  type BuildingType,
  type CityDTO,
  type ResourceKey,
} from '@imperium/shared';

/**
 * Efectos de la ciudad que no forman parte del estado de juego:
 * burbujas de recolección, ciclo de día y noche, polvo de obras.
 * La escena solo muestra; las acciones se envían al servidor desde el HUD.
 */

/** Por encima de los rótulos (10 000) para que nunca queden tapadas. */
const BUBBLE_DEPTH = 10_002;
const LIGHT_DEPTH = 9_600;
const SHADE_DEPTH = 9_500;

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  return c;
}

function ensureTextures(scene: Phaser.Scene) {
  if (!scene.textures.exists('bubble')) {
    scene.textures.addCanvas(
      'bubble',
      canvas(96, 108, (g) => {
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.beginPath();
        g.ellipse(48, 102, 16, 5, 0, 0, Math.PI * 2);
        g.fill();
        // cola
        g.fillStyle = '#f7ecd0';
        g.strokeStyle = '#7a5222';
        g.lineWidth = 5;
        g.beginPath();
        g.moveTo(36, 78);
        g.lineTo(48, 96);
        g.lineTo(60, 78);
        g.closePath();
        g.fill();
        g.stroke();
        const grd = g.createLinearGradient(0, 6, 0, 86);
        grd.addColorStop(0, '#fffaf0');
        grd.addColorStop(1, '#ecd9ad');
        g.fillStyle = grd;
        g.beginPath();
        g.arc(48, 46, 40, 0, Math.PI * 2);
        g.fill();
        g.lineWidth = 6;
        g.strokeStyle = '#7a5222';
        g.stroke();
        g.lineWidth = 3;
        g.strokeStyle = '#e8c35a';
        g.beginPath();
        g.arc(48, 46, 34, 0, Math.PI * 2);
        g.stroke();
      }),
    );
  }
  if (!scene.textures.exists('glow')) {
    scene.textures.addCanvas(
      'glow',
      canvas(128, 128, (g) => {
        const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
        grd.addColorStop(0, 'rgba(255,214,140,0.95)');
        grd.addColorStop(0.35, 'rgba(255,170,80,0.45)');
        grd.addColorStop(1, 'rgba(255,140,40,0)');
        g.fillStyle = grd;
        g.fillRect(0, 0, 128, 128);
      }),
    );
  }
}

// ── Recolección ─────────────────────────────────────────────────────────
interface Bubble {
  type: BuildingType;
  box: Phaser.GameObjects.Container;
  bg: Phaser.GameObjects.Image;
  baseY: number;
  scale: number;
  hover: boolean;
  hiddenUntil: number;
}

export class HarvestBubbles {
  private bubbles = new Map<BuildingType, Bubble>();
  private t = 0;

  constructor(
    private scene: Phaser.Scene,
    private canClick: () => boolean,
    private onCollect: (t: BuildingType) => void,
  ) {
    ensureTextures(scene);
  }

  /** Coloca (o mueve) la burbuja de un edificio productor. */
  place(type: BuildingType, x: number, y: number, scale = 1) {
    if (!isProducer(type)) return;
    const resource = BUILDINGS[type].production!.resource;
    let b = this.bubbles.get(type);
    if (!b) {
      const bg = this.scene.add.image(0, 0, 'bubble').setOrigin(0.5, 0.9).setScale(0.62);
      const icon = this.scene.add.image(0, -36, `ico:${resource}`).setScale(0.62);
      const box = this.scene.add.container(x, y, [bg, icon]).setDepth(BUBBLE_DEPTH).setVisible(false);
      box.setSize(64, 72);
      bg.setInteractive({ useHandCursor: true });
      bg.on('pointerup', () => {
        if (this.canClick()) this.onCollect(type);
      });
      bg.on('pointerover', () => {
        b!.hover = true;
        box.setScale(b!.scale * 1.12);
      });
      bg.on('pointerout', () => {
        b!.hover = false;
        box.setScale(b!.scale);
      });
      b = { type, box, bg, baseY: y, scale, hover: false, hiddenUntil: 0 };
      this.bubbles.set(type, b);
    }
    b.box.setPosition(x, y);
    b.baseY = y;
    b.scale = scale;
    b.box.setScale(b.hover ? scale * 1.12 : scale);
  }

  /** Visibilidad según lo acumulado: aparece al llegar al 5 % de la capacidad. */
  update(city: CityDTO | null, serverNow: number, gameSpeed: number, dt: number) {
    this.t += dt;
    for (const b of this.bubbles.values()) {
      const st = city?.buildings[b.type];
      if (!st || st.level <= 0 || serverNow < b.hiddenUntil) {
        b.box.setVisible(false);
        continue;
      }
      const cap = harvestCap(b.type, st.level);
      const pending = pendingHarvest(st, serverNow, gameSpeed);
      const show = pending >= Math.max(1, cap * 0.05);
      b.box.setVisible(show);
      if (!show) continue;
      const full = pending >= cap - 0.5;
      const bob = Math.sin(this.t / 380 + b.baseY) * 5 * b.scale;
      b.box.y = b.baseY + bob;
      b.bg.setTint(full ? 0xffd27a : 0xffffff);
    }
  }

  /** Feedback tras una recolección confirmada por el servidor. */
  collected(type: BuildingType, amount: number, serverNow: number) {
    const b = this.bubbles.get(type);
    if (!b) return;
    b.hiddenUntil = serverNow + 1500;
    b.box.setVisible(false);
    const resource = BUILDINGS[type].production!.resource;
    floatGain(this.scene, b.box.x, b.baseY - 30, resource, amount);
  }

  /** Oculta un momento la burbuja mientras se espera respuesta. */
  hideFor(type: BuildingType, ms: number, serverNow: number) {
    const b = this.bubbles.get(type);
    if (b) b.hiddenUntil = serverNow + ms;
  }
}

export function floatGain(scene: Phaser.Scene, x: number, y: number, resource: ResourceKey, amount: number) {
  const icon = scene.add.image(-28, 0, `ico:${resource}`).setScale(0.5);
  const txt = scene.add
    .text(-8, 0, `+${Math.floor(amount).toLocaleString('es-ES')}`, {
      fontFamily: 'Cinzel, Georgia, serif',
      fontSize: '26px',
      fontStyle: 'bold',
      color: '#fff3c4',
      stroke: '#3b2410',
      strokeThickness: 6,
    })
    .setOrigin(0, 0.5)
    .setResolution(2);
  const box = scene.add.container(x, y, [icon, txt]).setDepth(BUBBLE_DEPTH + 1);
  scene.tweens.add({ targets: box, y: y - 90, alpha: { from: 1, to: 0 }, duration: 1500, ease: 'Cubic.out', onComplete: () => box.destroy() });
  const burst = scene.add.particles(x, y, 'puff', {
    speed: { min: 80, max: 200 },
    angle: { min: 200, max: 340 },
    scale: { start: 0.28, end: 0 },
    tint: [0xffd36b, 0xfff2c0, 0xffffff],
    blendMode: 'ADD',
    lifespan: 700,
    emitting: false,
  });
  burst.setDepth(BUBBLE_DEPTH + 1);
  burst.explode(22);
  scene.time.delayedCall(900, () => burst.destroy());
}

// ── Día y noche ─────────────────────────────────────────────────────────
/** Duración de un día completo del juego (solo visual). */
export const DAY_MS = 12 * 60_000;

/** 0 = pleno día, 1 = noche cerrada. */
export function nightFactor(now: number): number {
  const p = (now % DAY_MS) / DAY_MS;
  // día 0–0.5, atardecer 0.5–0.62, noche 0.62–0.88, amanecer 0.88–1
  if (p < 0.5) return 0;
  if (p < 0.62) return (p - 0.5) / 0.12;
  if (p < 0.88) return 1;
  return 1 - (p - 0.88) / 0.12;
}

/** Tono crepuscular: máximo a mitad del atardecer/amanecer. */
function duskFactor(now: number): number {
  const n = nightFactor(now);
  return n > 0 && n < 1 ? Math.sin(n * Math.PI) : 0;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function mixColor(a: number, b: number, t: number) {
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, t));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, t));
  const bl = Math.round(lerp(a & 255, b & 255, t));
  return (r << 16) | (g << 8) | bl;
}

export class DayNight {
  private shade: Phaser.GameObjects.Rectangle;
  private lights: Phaser.GameObjects.Image[] = [];
  private enabled = true;
  private flicker = 0;

  constructor(private scene: Phaser.Scene) {
    ensureTextures(scene);
    this.shade = scene.add
      .rectangle(0, 0, 10, 10, 0xffffff)
      .setScrollFactor(0)
      .setDepth(SHADE_DEPTH)
      .setBlendMode(Phaser.BlendModes.MULTIPLY);
    this.resize();
    scene.scale.on('resize', () => this.resize());
  }

  private resize() {
    // Cubre la vista a cualquier zoom (los objetos fijos también se escalan).
    const w = this.scene.scale.width / 0.25;
    const h = this.scene.scale.height / 0.25;
    this.shade.setPosition(this.scene.scale.width / 2, this.scene.scale.height / 2).setSize(w, h);
    this.shade.setDisplaySize(w, h);
  }

  addLight(x: number, y: number, scale = 1) {
    const img = this.scene.add
      .image(x, y, 'glow')
      .setScale(scale)
      .setDepth(LIGHT_DEPTH)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0);
    this.lights.push(img);
  }

  setEnabled(v: boolean) {
    this.enabled = v;
  }

  update(now: number, dt: number) {
    const night = this.enabled ? nightFactor(now) : 0;
    const dusk = this.enabled ? duskFactor(now) : 0;
    const base = mixColor(0xffffff, 0x4a5a8f, night);
    const color = mixColor(base, 0xffb27a, dusk * 0.55);
    this.shade.setFillStyle(color, 1);
    this.shade.setVisible(night > 0.01 || dusk > 0.01);
    this.flicker += dt;
    const lit = Math.max(0, (night - 0.25) / 0.75);
    this.lights.forEach((l, i) => l.setAlpha(lit * (0.75 + Math.sin(this.flicker / 90 + i * 1.7) * 0.08)).setVisible(lit > 0.01));
  }
}
