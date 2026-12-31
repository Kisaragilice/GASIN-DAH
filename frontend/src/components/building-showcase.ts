/**
 * Pratinjau 3D eksterior bangunan per proyek (eksperimental, untuk pamer).
 *
 * Dimuat dinamis (`import()`), sehingga Three.js tetap chunk terpisah dan
 * tidak membebani bundle utama maupun alur RAB/AI.
 *
 * Prinsip:
 * - Hanya luaran bangunan (massa, fasad, atap, halaman), BUKAN denah interior
 *   dan bukan gambar kerja teknis. Jumlah lantai mengikuti denah proyek.
 * - Tiga gaya deterministik dari `building_type` bebas (jenis bangunan tidak
 *   dibatasi daftar tetap):
 *     `house`    — rumah/bangunan tempat tinggal, atap miring (pelana).
 *     `building` — gedung/hotel/sekolah/gudang/rumah sakit/ruko/kantor, atap
 *                  cor datar dengan parapet dan perangkat atap.
 *     `hall`     — bangunan lain (selain kategori di atas), satu hall besar
 *                  beratap lengkung dengan portal kaca menonjol.
 * - Orbit + zoom sederhana, auto-putar pelan bila tidak ada interaksi dan
 *   pengguna tidak memilih `prefers-reduced-motion`.
 * - Tekstur prosedural CanvasTexture; tanpa aset eksternal/permintaan jaringan.
 * - `dispose()` melepas geometri, material, tekstur, renderer, observer, dan
 *   listener.
 */

export type ShowcaseStyle = 'house' | 'building' | 'hall';

export interface ShowcaseOpening {
  kind: 'door' | 'window';
  role?: string;
  orient: 'h' | 'v';
  coord: number;
  center: number;
  width: number;
  a?: number;
  b?: number;
  exterior?: boolean;
  height_m?: number;
  sill_m?: number;
  panes?: number;
  rows?: number;
  design?: string;
}

export interface ShowcaseFloorPlan {
  floor_index?: number;
  width_m?: number;
  depth_m?: number;
  ceiling_height_m?: number;
  openings?: { doors?: ShowcaseOpening[]; windows?: ShowcaseOpening[] };
}

export interface ShowcaseOptions {
  buildingType?: string | null;
  floors?: number;
  width?: number;
  depth?: number;
  floorHeight?: number;
  /** Denah + bukaan Building Model yang sama dengan gambar kerja. */
  floorPlans?: ShowcaseFloorPlan[];
}

const STYLE_META: Record<ShowcaseStyle, { label: string; note: string }> = {
  house: { label: 'Rumah', note: 'Atap miring' },
  building: { label: 'Gedung', note: 'Atap cor datar' },
  hall: { label: 'Bangunan lain', note: 'Hall beratap lengkung' },
};

/** Kategori gedung dicek sebelum rumah karena "rumah sakit" juga memuat "rumah". */
const BUILDING_PATTERN = /(gedung|hotel|sekolah|kampus|universitas|gudang|rumah\s*sakit|puskesmas|klinik|ruko|rumah\s*toko|kantor|mall|\bmal\b|pusat\s*perbelanjaan|supermarket|\bpasar\b|apartemen|pabrik|bank|perpustakaan|auditorium|terminal|stasiun|konvensi)/i;
const HOUSE_PATTERN = /(rumah|tempat\s*tinggal|hunian|residential|\bhouse\b|\bhome\b|villa|\bvila\b|kos|kost|kontrakan|bungalow|cottage|paviliun)/i;

/** Tentukan gaya pratinjau dari teks jenis bangunan bebas pengguna. */
export function classifyBuildingShowcase(buildingType: string | null | undefined): ShowcaseStyle {
  const raw = String(buildingType ?? '').trim();
  if (!raw) return 'house';
  if (BUILDING_PATTERN.test(raw)) return 'building';
  if (HOUSE_PATTERN.test(raw)) return 'house';
  return 'hall';
}

type TexFn = (
  key: string,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  rx?: number,
  ry?: number,
) => import('three').Texture;

type Side = 'front' | 'back' | 'left' | 'right';

interface MaterialOptions {
  color?: number;
  roughness?: number;
  metalness?: number;
  emissive?: number;
  emissiveIntensity?: number;
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  side?: number;
}

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function speckle(
  ctx: CanvasRenderingContext2D,
  size: number,
  count: number,
  seed: number,
  dark: string,
  light: string,
): void {
  const rand = seeded(seed);
  for (let i = 0; i < count; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const s = 1 + rand() * 2.2;
    ctx.fillStyle = rand() > 0.5 ? dark : light;
    ctx.fillRect(x, y, s, s);
  }
}

function drawPlaster(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#ece7dc';
  ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, 1400, 11, 'rgba(60,50,35,.05)', 'rgba(255,255,255,.12)');
  const rand = seeded(23);
  ctx.strokeStyle = 'rgba(120,108,88,.045)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 16; i += 1) {
    const y = rand() * h;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y + (rand() - 0.5) * 10);
    ctx.stroke();
  }
}

function drawBrick(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#cfc5b4';
  ctx.fillRect(0, 0, w, h);
  const rows = 8;
  const cols = 4;
  const bh = h / rows;
  const bw = w / cols;
  const rand = seeded(31);
  const palette = ['#b78a6b', '#ac7e5f', '#c09474', '#a9785a'];
  for (let row = 0; row < rows; row += 1) {
    const offset = row % 2 === 0 ? 0 : -bw / 2;
    for (let col = -1; col <= cols; col += 1) {
      const x = col * bw + offset;
      ctx.fillStyle = palette[Math.floor(rand() * palette.length)] ?? palette[0]!;
      ctx.fillRect(x + 1.5, row * bh + 1.5, bw - 3, bh - 3);
      ctx.fillStyle = 'rgba(255,255,255,.08)';
      ctx.fillRect(x + 1.5, row * bh + 1.5, bw - 3, 2);
    }
  }
  speckle(ctx, w, 420, 37, 'rgba(0,0,0,.05)', 'rgba(255,255,255,.05)');
}

function drawWood(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#8f6238';
  ctx.fillRect(0, 0, w, h);
  const slats = 8;
  const sw = w / slats;
  const rand = seeded(41);
  const palette = ['#a9784b', '#b48453', '#9d6d42', '#ad7c4d', '#a17145'];
  for (let i = 0; i < slats; i += 1) {
    const x = i * sw;
    ctx.fillStyle = palette[Math.floor(rand() * palette.length)] ?? palette[0]!;
    ctx.fillRect(x + 1, 0, sw - 2, h);
    ctx.strokeStyle = 'rgba(60,35,15,.16)';
    ctx.lineWidth = 1;
    for (let g = 0; g < 4; g += 1) {
      const gx = x + 3 + rand() * (sw - 6);
      const gy = rand() * h;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx + (rand() - 0.5) * 2, gy + 30 + rand() * 80);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(40,25,12,.55)';
    ctx.fillRect(x, 0, 1.5, h);
    ctx.fillStyle = 'rgba(255,235,205,.08)';
    ctx.fillRect(x + 2, 0, 1.5, h);
  }
}

function drawConcrete(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#b8b3a8';
  ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, 1500, 53, 'rgba(0,0,0,.06)', 'rgba(255,255,255,.07)');
  ctx.strokeStyle = 'rgba(50,48,42,.15)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
}

function drawRoofDeck(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#8a8780';
  ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, 1200, 61, 'rgba(0,0,0,.07)', 'rgba(255,255,255,.06)');
  for (let x = 0; x <= w; x += 48) {
    ctx.fillStyle = 'rgba(30,30,26,.18)';
    ctx.fillRect(x, 0, 2, h);
  }
  for (let y = 0; y <= h; y += 128) {
    ctx.fillStyle = 'rgba(30,30,26,.12)';
    ctx.fillRect(0, y, w, 2);
  }
}

function drawRoofTile(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#9b4b32';
  ctx.fillRect(0, 0, w, h);
  const rows = 10;
  const cols = 8;
  const bh = h / rows;
  const bw = w / cols;
  const rand = seeded(67);
  const palette = ['#a85438', '#97452e', '#b05d3f', '#8e412b', '#a04d33'];
  for (let row = 0; row < rows; row += 1) {
    const offset = row % 2 === 0 ? 0 : -bw / 2;
    for (let col = -1; col <= cols; col += 1) {
      const x = col * bw + offset;
      ctx.fillStyle = palette[Math.floor(rand() * palette.length)] ?? palette[0]!;
      ctx.beginPath();
      ctx.moveTo(x + 1, row * bh);
      ctx.lineTo(x + bw - 1, row * bh);
      ctx.lineTo(x + bw - 1, row * bh + bh * 0.7);
      ctx.quadraticCurveTo(x + bw / 2, row * bh + bh * 1.05, x + 1, row * bh + bh * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(30,12,8,.18)';
      ctx.fillRect(x + 1, row * bh + bh - 2, bw - 2, 2);
    }
  }
  speckle(ctx, w, 500, 71, 'rgba(30,12,8,.08)', 'rgba(255,205,180,.08)');
}

function drawStandingSeam(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#4f6661';
  ctx.fillRect(0, 0, w, h);
  for (let x = 0; x <= w; x += 32) {
    ctx.fillStyle = 'rgba(10,22,20,.45)';
    ctx.fillRect(x, 0, 3, h);
    ctx.fillStyle = 'rgba(220,240,235,.12)';
    ctx.fillRect(x + 3, 0, 1.5, h);
  }
  speckle(ctx, w, 700, 79, 'rgba(10,20,18,.08)', 'rgba(210,235,230,.06)');
}

function drawPaving(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#cfc7b5';
  ctx.fillRect(0, 0, w, h);
  const rows = 8;
  const cols = 4;
  const bh = h / rows;
  const bw = w / cols;
  const rand = seeded(83);
  for (let row = 0; row < rows; row += 1) {
    const offset = row % 2 === 0 ? 0 : -bw / 2;
    for (let col = -1; col <= cols; col += 1) {
      const x = col * bw + offset;
      const shade = 198 + Math.floor(rand() * 20);
      ctx.fillStyle = `rgb(${shade},${shade - 7},${shade - 22})`;
      ctx.fillRect(x + 1.5, row * bh + 1.5, bw - 3, bh - 3);
    }
  }
  speckle(ctx, w, 500, 87, 'rgba(0,0,0,.05)', 'rgba(255,255,255,.08)');
}

function drawGrass(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#7f9662';
  ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, 2200, 91, 'rgba(35,60,25,.16)', 'rgba(185,210,140,.16)');
  const rand = seeded(97);
  ctx.strokeStyle = 'rgba(40,72,30,.18)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 180; i += 1) {
    const x = rand() * w;
    const y = rand() * h;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * 3, y - 2 - rand() * 4);
    ctx.stroke();
  }
}

function drawGlass(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#a9c7d8');
  grad.addColorStop(0.45, '#7fa5ba');
  grad.addColorStop(1, '#5d8298');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255,255,255,.22)';
  ctx.beginPath();
  ctx.moveTo(w * 0.08, 0);
  ctx.lineTo(w * 0.32, 0);
  ctx.lineTo(w * 0.62, h);
  ctx.lineTo(w * 0.38, h);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.09)';
  ctx.beginPath();
  ctx.moveTo(w * 0.42, 0);
  ctx.lineTo(w * 0.52, 0);
  ctx.lineTo(w * 0.82, h);
  ctx.lineTo(w * 0.72, h);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#38444c';
  ctx.lineWidth = 10;
  ctx.strokeRect(0, 0, w, h);
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2, h);
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();
}

const SKY_COLOR = 0xf2efe7;
const YELLOW = 0xffc400;
const DARK_METAL = 0x33322d;

export class BuildingShowcase {
  private host: HTMLElement;

  private style: ShowcaseStyle;

  private floors: number;

  private width: number;

  private depth: number;

  private floorHeight: number;

  private floorHeights: number[];

  private floorPlans: ShowcaseFloorPlan[];

  private useModelOpenings: boolean;

  private compact: boolean;

  private renderer?: import('three').WebGLRenderer;

  private scene?: import('three').Scene;

  private camera?: import('three').PerspectiveCamera;

  private three?: typeof import('three');

  private texFn?: TexFn;

  private canvases = new Map<string, HTMLCanvasElement>();

  private textures: import('three').Texture[] = [];

  private rafId: number | null = null;

  private disposed = false;

  private visible = true;

  private needsRender = true;

  private lastRender = 0;

  private lastInteraction = 0;

  private dragging = false;

  private canvasWidth = 1;

  private canvasHeight = 1;

  private azimuth = 0.62;

  private elevation = 0.36;

  private zoom = 1;

  private modelHeight = 6;

  private modelRadius = 8;

  private pointers = new Map<number, { x: number; y: number }>();

  private pinchDistance = 0;

  private resizeObserver?: ResizeObserver;

  private intersectionObserver?: IntersectionObserver;

  private detachInteraction?: () => void;

  constructor(host: HTMLElement, options: ShowcaseOptions = {}) {
    this.host = host;
    this.style = classifyBuildingShowcase(options.buildingType);
    this.floorPlans = Array.isArray(options.floorPlans) ? options.floorPlans : [];
    const firstPlan = this.floorPlans[0];
    this.floors = Math.max(
      1,
      Math.min(8, this.floorPlans.length || Math.round(Number(options.floors) || 1)),
    );
    const rawW = Number(firstPlan?.width_m) || Number(options.width) || 10;
    const rawD = Number(firstPlan?.depth_m) || Number(options.depth) || 8;
    // Tapak memakai dimensi denah yang sama dengan gambar kerja (tidak
    // dibulatkan ke rentang lama yang menggeser posisi bukaan).
    this.width = Math.max(3, Math.min(60, rawW));
    this.depth = Math.max(3, Math.min(60, rawD));
    const defaultFloorHeight = this.style === 'house' ? 3.05 : this.style === 'building' ? 3.35 : 3.5;
    const baseHeight = Math.max(
      2.2,
      Math.min(4.5, Number(options.floorHeight) || defaultFloorHeight),
    );
    this.floorHeight = baseHeight;
    this.floorHeights = Array.from({ length: this.floors }, (_, index) => {
      const height = Number(this.floorPlans[index]?.ceiling_height_m);
      return Number.isFinite(height) && height > 2
        ? Math.max(2.2, Math.min(4.5, height))
        : baseHeight;
    });
    this.useModelOpenings = this.floorPlans.some((plan) => Boolean(plan?.openings));
    this.compact = window.matchMedia('(max-width: 760px)').matches
      || window.matchMedia('(pointer: coarse)').matches;
    this.host.dataset.showcaseStyle = this.style;
    this.host.dataset.showcaseFloors = String(this.floors);
    this.host.dataset.showcaseOpenings = this.useModelOpenings ? 'model' : 'fallback';
    let modelOpeningCount = 0;
    if (this.useModelOpenings) {
      for (let index = 0; index < this.floors; index += 1) {
        for (const side of ['front', 'back', 'left', 'right'] as Side[]) {
          modelOpeningCount += this.openingsOnSide(index, side).length;
        }
      }
    }
    this.host.dataset.showcaseOpeningCount = String(modelOpeningCount);
    void this.init();
  }

  private floorBase(index: number): number {
    let total = 0;
    for (let i = 0; i < index; i += 1) total += this.floorHeights[i] ?? this.floorHeight;
    return total;
  }

  private buildingHeight(): number {
    return this.floorHeights.reduce((sum, height) => sum + height, 0);
  }

  private async init(): Promise<void> {
    let THREE: typeof import('three');
    try {
      THREE = await import('three');
    } catch {
      this.showUnavailable('Modul visualisasi 3D belum dapat dimuat. Denah 2D tetap dapat digunakan.');
      return;
    }
    if (this.disposed) return;
    this.three = THREE;

    this.host.innerHTML = '';
    const canvas = document.createElement('canvas');
    canvas.className = 'fp-3d-canvas';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute(
      'aria-label',
      `Pratinjau eksterior 3D ${STYLE_META[this.style].label.toLowerCase()} ${this.floors} lantai — seret untuk memutar, roda atau pinch untuk zoom`,
    );
    this.host.appendChild(canvas);

    let renderer: import('three').WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: !this.compact,
        alpha: false,
        preserveDrawingBuffer: this.compact,
        powerPreference: 'low-power',
      });
    } catch {
      this.showUnavailable('Perangkat ini tidak mendukung visualisasi 3D. Denah 2D tetap dapat digunakan.');
      return;
    }
    this.renderer = renderer;
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(Math.min(dpr, this.compact ? 1.25 : 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(SKY_COLOR);

    const width = Math.max(1, Math.round(this.host.clientWidth || 720));
    const height = Math.max(1, Math.round(this.host.clientHeight || 440));
    this.canvasWidth = width;
    this.canvasHeight = height;
    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 400);
    this.renderer.setSize(width, height, false);

    const hemi = new THREE.HemisphereLight(0xfffdf7, 0x8f8a7c, 1.2);
    const sun = new THREE.DirectionalLight(0xfff2dd, 2.25);
    sun.position.set(16, 25, 14);
    const fill = new THREE.DirectionalLight(0xc7dbff, 0.55);
    fill.position.set(-14, 10, -11);
    const ambient = new THREE.AmbientLight(0xffffff, 0.24);
    this.scene.add(hemi, sun, fill, ambient);

    this.texFn = this.makeTextureFactory(THREE);
    this.buildYard();
    if (this.style === 'house') this.buildHouse();
    else if (this.style === 'building') this.buildBuilding();
    else this.buildHall();

    this.addOverlay();
    this.bindInteraction(canvas);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.host);
    if (typeof IntersectionObserver !== 'undefined') {
      this.intersectionObserver = new IntersectionObserver((entries) => {
        this.visible = entries.some((entry) => entry.isIntersecting);
      }, { threshold: 0.05 });
      this.intersectionObserver.observe(this.host);
    }

    this.needsRender = true;
    this.lastRender = performance.now();
    this.startLoop();
  }

  private showUnavailable(message: string): void {
    if (this.disposed) return;
    this.host.innerHTML = `<div class="fp-viewer-status">${message}</div>`;
  }

  private makeTextureFactory(THREE: typeof import('three')): TexFn {
    return (key, draw, rx = 1, ry = 1) => {
      let canvas = this.canvases.get(key);
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 256;
        const ctx = canvas.getContext('2d');
        if (ctx) draw(ctx, 256, 256);
        this.canvases.set(key, canvas);
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(rx, ry);
      texture.anisotropy = 4;
      texture.needsUpdate = true;
      this.textures.push(texture);
      return texture;
    };
  }

  private mat(map: import('three').Texture | undefined, options: MaterialOptions = {}): import('three').MeshStandardMaterial {
    const THREE = this.three!;
    const params: import('three').MeshStandardMaterialParameters = {
      color: options.color ?? 0xffffff,
      roughness: options.roughness ?? 0.88,
      metalness: options.metalness ?? 0,
    };
    if (map) params.map = map;
    if (options.emissive !== undefined) params.emissive = options.emissive;
    if (options.emissiveIntensity !== undefined) params.emissiveIntensity = options.emissiveIntensity;
    if (options.transparent !== undefined) params.transparent = options.transparent;
    if (options.opacity !== undefined) params.opacity = options.opacity;
    if (options.depthWrite !== undefined) params.depthWrite = options.depthWrite;
    if (options.side !== undefined) params.side = options.side;
    return new THREE.MeshStandardMaterial(params);
  }

  private addBox(
    parent: import('three').Object3D,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material: import('three').Material,
  ): import('three').Mesh {
    const THREE = this.three!;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  /** Jendela: kusen gelap + panel kaca bertekstur mullion. */
  private addWindow(
    parent: import('three').Object3D,
    side: Side,
    along: number,
    centerY: number,
    width: number,
    height: number,
    frame: import('three').Material,
    glass: import('three').Material,
  ): void {
    const THREE = this.three!;
    const group = new THREE.Group();
    const outer = new THREE.Mesh(new THREE.BoxGeometry(width + 0.16, height + 0.16, 0.09), frame);
    group.add(outer);
    const pane = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.06), glass);
    pane.position.z = 0.035;
    group.add(pane);
    const halfW = this.width / 2;
    const halfD = this.depth / 2;
    if (side === 'front') {
      group.position.set(along, centerY, halfD + 0.05);
    } else if (side === 'back') {
      group.position.set(along, centerY, -halfD - 0.05);
      group.rotation.y = Math.PI;
    } else if (side === 'right') {
      group.position.set(halfW + 0.05, centerY, along);
      group.rotation.y = Math.PI / 2;
    } else {
      group.position.set(-halfW - 0.05, centerY, along);
      group.rotation.y = -Math.PI / 2;
    }
    parent.add(group);
  }

  /** Sebar jendela merata di satu sisi fasad. */
  private spreadWindows(
    parent: import('three').Object3D,
    side: Side,
    span: number,
    centerY: number,
    winWidth: number,
    winHeight: number,
    frame: import('three').Material,
    glass: import('three').Material,
    skip?: (along: number) => boolean,
  ): void {
    const usable = Math.max(span - 1.5, 1);
    const step = winWidth + 1.25;
    const count = Math.max(1, Math.floor(usable / step));
    const spacing = count > 1 ? (usable - winWidth) / (count - 1) : 0;
    const start = count > 1 ? -(usable - winWidth) / 2 : 0;
    for (let i = 0; i < count; i += 1) {
      const along = count > 1 ? start + i * spacing : 0;
      if (skip?.(along)) continue;
      this.addWindow(parent, side, along, centerY, winWidth, winHeight, frame, glass);
    }
  }

  /** Daftar bukaan pada satu fasad lantai, urutan & koordinat sama dengan gambar kerja. */
  private openingsOnSide(floorIndex: number, side: Side): Array<ShowcaseOpening & { along: number }> {
    const plan = this.floorPlans[floorIndex];
    if (!plan?.openings) return [];
    const width = this.width;
    const depth = this.depth;
    const all = [
      ...(plan.openings.doors || []),
      ...(plan.openings.windows || []),
    ];
    const matches = all.filter((opening) => {
      if (!opening || !Number.isFinite(Number(opening.center)) || !Number.isFinite(Number(opening.coord))) return false;
      if (side === 'front') return opening.orient === 'h' && Math.abs(opening.coord - depth) < 0.06;
      if (side === 'back') return opening.orient === 'h' && Math.abs(opening.coord) < 0.06;
      if (side === 'left') return opening.orient === 'v' && Math.abs(opening.coord) < 0.06;
      if (side === 'right') return opening.orient === 'v' && Math.abs(opening.coord - width) < 0.06;
      return false;
    });
    const span = side === 'front' || side === 'back' ? width : depth;
    return matches.map((opening) => ({
      ...opening,
      // Koordinat dunia 3D: pusat tapak di titik nol; sisi belakang/kanan
      // otomatis terlihat tercermin dari kamera, sama seperti gambar tampak.
      along: Number(opening.center) - span / 2,
    }));
  }

  private placeOnFacade(
    group: import('three').Object3D,
    side: Side,
    along: number,
    centerY: number,
  ): void {
    const halfW = this.width / 2;
    const halfD = this.depth / 2;
    if (side === 'front') {
      group.position.set(along, centerY, halfD + 0.05);
    } else if (side === 'back') {
      group.position.set(along, centerY, -halfD - 0.05);
      group.rotation.y = Math.PI;
    } else if (side === 'right') {
      group.position.set(halfW + 0.05, centerY, along);
      group.rotation.y = Math.PI / 2;
    } else {
      group.position.set(-halfW - 0.05, centerY, along);
      group.rotation.y = -Math.PI / 2;
    }
  }

  /** Jendela dari bukaan Building Model: desain sama dengan gambar tampak. */
  private addModelWindow(
    parent: import('three').Object3D,
    side: Side,
    opening: ShowcaseOpening & { along: number },
    frame: import('three').Material,
    glass: import('three').Material,
  ): void {
    const THREE = this.three!;
    const width = Math.max(0.45, Number(opening.width) || 1.2);
    const height = Math.max(0.45, Number(opening.height_m) || 1.25);
    const sill = Math.max(0, Number(opening.sill_m) || 0.78);
    const panes = Math.max(1, Math.round(Number(opening.panes) || (width >= 1.5 ? 3 : width >= 0.9 ? 2 : 1)));
    const rows = Math.max(0, Math.round(Number(opening.rows ?? 1)));
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.09), frame));
    const pane = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(width - 0.14, 0.12), Math.max(height - 0.14, 0.12), 0.06),
      glass,
    );
    pane.position.z = 0.038;
    group.add(pane);
    for (let i = 1; i < panes; i += 1) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, Math.max(height - 0.1, 0.1), 0.115), frame);
      bar.position.set(-width / 2 + (width * i) / panes, 0, 0.052);
      group.add(bar);
    }
    for (let i = 1; i <= rows; i += 1) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(Math.max(width - 0.1, 0.1), 0.05, 0.115), frame);
      bar.position.set(0, -height / 2 + (height * i) / (rows + 1), 0.052);
      group.add(bar);
    }
    const sillBar = new THREE.Mesh(new THREE.BoxGeometry(width + 0.16, 0.06, 0.14), frame);
    sillBar.position.set(0, -height / 2 - 0.03, 0.04);
    group.add(sillBar);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(width + 0.12, 0.05, 0.12), frame);
    lintel.position.set(0, height / 2 + 0.025, 0.035);
    group.add(lintel);
    this.placeOnFacade(group, side, opening.along, sill + height / 2);
    parent.add(group);
  }

  /** Pintu dari bukaan Building Model: desain sama dengan gambar tampak. */
  private addModelDoor(
    parent: import('three').Object3D,
    side: Side,
    opening: ShowcaseOpening & { along: number },
    mats: {
      frame: import('three').Material;
      glass: import('three').Material;
      door: import('three').Material;
      accent: import('three').Material;
    },
  ): void {
    const THREE = this.three!;
    const width = Math.max(0.7, Number(opening.width) || 0.95);
    const height = Math.max(1.8, Math.min(2.6, Number(opening.height_m) || 2.1));
    const design = opening.design
      || (this.style === 'house' ? 'panel-slit' : this.style === 'building' ? 'glass-double' : 'glass-portal');
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.1), mats.frame));
    if (design === 'panel-slit') {
      const leaf = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(width - 0.12, 0.4), Math.max(height - 0.1, 1.2), 0.13),
        mats.door,
      );
      leaf.position.z = 0.035;
      group.add(leaf);
      const slit = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(width * 0.22, 0.12), height * 0.52, 0.15),
        mats.glass,
      );
      slit.position.set(width * 0.22, height * 0.1, 0.055);
      group.add(slit);
      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(0.05, width * 0.05), 0.26, 0.16),
        mats.accent,
      );
      handle.position.set(-width * 0.28, 0, 0.09);
      group.add(handle);
    } else if (design === 'panel') {
      // Pintu panel standar (sama dengan simbol pintu pada gambar tampak).
      const leaf = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(width - 0.12, 0.4), Math.max(height - 0.1, 1.2), 0.13),
        mats.door,
      );
      leaf.position.z = 0.035;
      group.add(leaf);
      const leafH = Math.max(height - 0.1, 1.2);
      const panelH = (leafH - 0.22) / 2;
      for (const dir of [-1, 1]) {
        const panel = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(width - 0.34, 0.2), Math.max(panelH, 0.2), 0.02),
          mats.frame,
        );
        panel.position.set(0, dir * (panelH / 2 + 0.04), 0.105);
        group.add(panel);
      }
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, 0.14), mats.accent);
      handle.position.set(width / 2 - 0.14, 0, 0.1);
      group.add(handle);
    } else {
      const pane = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(width - 0.12, 0.4), Math.max(height - 0.1, 1.2), 0.11),
        mats.glass,
      );
      pane.position.z = 0.035;
      group.add(pane);
      const centerBar = new THREE.Mesh(
        new THREE.BoxGeometry(design === 'glass-portal' ? 0.09 : 0.06, height, 0.14),
        design === 'glass-portal' ? mats.accent : mats.frame,
      );
      centerBar.position.z = 0.08;
      group.add(centerBar);
      const midRail = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(width - 0.1, 0.3), 0.05, 0.13),
        mats.frame,
      );
      midRail.position.z = 0.075;
      group.add(midRail);
      for (const dir of [-1, 1]) {
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.28, 0.14), mats.accent);
        handle.position.set(dir * width * 0.1, 0, 0.1);
        group.add(handle);
      }
      if (design === 'glass-portal') {
        const postW = 0.18;
        for (const dir of [-1, 1]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(postW, height + 0.28, 0.3), mats.accent);
          post.position.set(dir * (width / 2 + postW / 2 - 0.02), 0.07, 0.06);
          group.add(post);
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.07, height, 0.18), mats.frame);
          fin.position.set(dir * width * 0.25, 0, 0.1);
          group.add(fin);
        }
        const top = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, 0.24, 0.3), mats.accent);
        top.position.set(0, height / 2 + 0.14, 0.06);
        group.add(top);
      }
    }
    this.placeOnFacade(group, side, opening.along, height / 2);
    parent.add(group);
  }

  /** Pasang seluruh bukaan fasad lantai dari Building Model (sumber sama dengan gambar kerja). */
  private addFacadeOpenings(
    parent: import('three').Object3D,
    floorIndex: number,
    mats: {
      frame: import('three').Material;
      glass: import('three').Material;
      door: import('three').Material;
      accent: import('three').Material;
    },
  ): void {
    const sides: Side[] = ['front', 'back', 'left', 'right'];
    for (const side of sides) {
      for (const opening of this.openingsOnSide(floorIndex, side)) {
        if (opening.kind === 'door') {
          this.addModelDoor(parent, side, opening, mats);
        } else {
          this.addModelWindow(parent, side, opening, mats.frame, mats.glass);
        }
      }
    }
  }

  private addTriangle(
    parent: import('three').Object3D,
    vertices: number[],
    material: import('three').Material,
  ): void {
    const THREE = this.three!;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.computeVertexNormals();
    parent.add(new THREE.Mesh(geometry, material));
  }

  /* ------------------------------- Halaman ------------------------------- */

  private buildYard(): void {
    const THREE = this.three!;
    const tex = this.texFn!;
    const scene = this.scene!;
    const W = this.width;
    const D = this.depth;
    const style = this.style;

    const groundMat = style === 'house'
      ? this.mat(tex('grass-far', drawGrass, 26, 26), { roughness: 1 })
      : this.mat(tex('paving-far', drawPaving, 22, 22), { color: 0xe3dfd4, roughness: 0.96 });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 64), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    scene.add(ground);

    const parcelW = W + 7.5;
    const parcelD = D + 7.5;
    const parcelMat = style === 'house'
      ? this.mat(tex('grass-parcel', drawGrass, Math.max(4, Math.round(parcelW / 2)), Math.max(4, Math.round(parcelD / 2))), { roughness: 1 })
      : this.mat(tex('paving-parcel', drawPaving, Math.max(4, Math.round(parcelW / 2)), Math.max(4, Math.round(parcelD / 2))), { color: 0xe7e3d9, roughness: 0.95 });
    const parcel = new THREE.Mesh(new THREE.BoxGeometry(parcelW, 0.08, parcelD), parcelMat);
    parcel.position.y = 0;
    scene.add(parcel);

    const lineGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(parcelW + 0.1, 0.09, parcelD + 0.1), 1);
    const lines = new THREE.LineSegments(
      lineGeo,
      new THREE.LineBasicMaterial({ color: 0x9b9684, transparent: true, opacity: 0.55 }),
    );
    lines.position.y = 0.06;
    scene.add(lines);

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(W + 3.4, D + 3.4),
      new THREE.MeshBasicMaterial({ color: 0x1d1c16, transparent: true, opacity: 0.14, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0.35, 0.046, 0.35);
    scene.add(shadow);

    // Jalan masuk ke pintu/portal depan (+z).
    const pathWidth = style === 'house' ? 2.2 : Math.min(7, W * 0.55);
    const pathLength = parcelD / 2 - D / 2 - 0.3;
    if (style === 'house') {
      const path = this.addBox(
        scene,
        pathWidth,
        0.07,
        Math.max(1.6, pathLength),
        -W * 0.24,
        0.07,
        D / 2 + Math.max(1.6, pathLength) / 2 + 0.35,
        this.mat(tex('paving-path', drawPaving, 2, 3), { roughness: 0.95 }),
      );
      path.rotation.y = 0;
    } else {
      this.addBox(
        scene,
        pathWidth,
        0.07,
        Math.max(2, pathLength),
        0,
        0.07,
        D / 2 + Math.max(2, pathLength) / 2 + 0.45,
        this.mat(tex('paving-path', drawPaving, 3, 3), { color: 0xdcd7cb, roughness: 0.95 }),
      );
    }

    // Pohon sudut; jumlah & posisi menyesuaikan ukuran tapak.
    const leaf = this.mat(undefined, { color: 0x5d7a4a, roughness: 1 });
    const leafLight = this.mat(undefined, { color: 0x75915a, roughness: 1 });
    const trunk = this.mat(undefined, { color: 0x6d5138, roughness: 1 });
    const treeSpots: Array<[number, number, number]> = [
      [-parcelW / 2 + 1.5, -parcelD / 2 + 1.6, 1],
      [parcelW / 2 - 1.5, -parcelD / 2 + 1.8, 0.86],
      [parcelW / 2 - 1.5, parcelD / 2 - 1.8, 0.8],
    ];
    if (style === 'house') treeSpots.push([-parcelW / 2 + 1.6, parcelD / 2 - 1.7, 0.78]);
    for (const [x, z, scale] of treeSpots) {
      const tree = new THREE.Group();
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.6, 6), trunk);
      stem.position.y = 0.8;
      tree.add(stem);
      const crown = new THREE.Mesh(new THREE.SphereGeometry(1.0, 8, 6), leaf);
      crown.position.y = 2.15;
      crown.scale.set(1, 1.12, 1);
      tree.add(crown);
      const crownTop = new THREE.Mesh(new THREE.SphereGeometry(0.65, 8, 6), leafLight);
      crownTop.position.set(0.32, 2.9, -0.22);
      tree.add(crownTop);
      tree.position.set(x, 0.04, z);
      tree.scale.set(scale, scale, scale);
      scene.add(tree);
    }

    // Semak/planter di sisi depan untuk gedung & hall.
    if (style !== 'house') {
      const planterMat = this.mat(tex('wood', drawWood, 2, 1), { roughness: 0.84 });
      const shrubMat = this.mat(undefined, { color: 0x6f8a57, roughness: 1 });
      const planterW = Math.min(3.2, W * 0.24);
      for (const side of [-1, 1]) {
        const x = side * (W / 2 + 1.05);
        const z = D / 2 - 0.8;
        this.addBox(scene, planterW, 0.42, 0.7, x, 0.25, z, planterMat);
        for (let s = 0; s < 3; s += 1) {
          const shrub = new THREE.Mesh(new THREE.SphereGeometry(0.28, 7, 5), shrubMat);
          shrub.position.set(x - planterW / 3 + s * (planterW / 3), 0.58, z);
          scene.add(shrub);
        }
      }
    }
  }

  /* ------------------------------- Rumah -------------------------------- */

  private buildHouse(): void {
    const THREE = this.three!;
    const tex = this.texFn!;
    const scene = this.scene!;
    const W = this.width;
    const D = this.depth;
    const floors = this.floors;
    const slabH = 0.24;
    const baseY = 0.34;
    const groups: import('three').Group[] = [];

    const foundationMat = this.mat(tex('concrete', drawConcrete, Math.max(2, W / 3), 1), { roughness: 0.94 });
    this.addBox(scene, W + 0.9, baseY, D + 0.9, 0, baseY / 2, 0, foundationMat);

    const xDoor = -W * 0.24;
    this.addBox(
      scene,
      Math.min(5.2, W * 0.58),
      0.16,
      1.7,
      xDoor + 0.25,
      0.1,
      D / 2 + 0.92,
      this.mat(tex('concrete', drawConcrete, 2, 1), { roughness: 0.94 }),
    );
    this.addBox(
      scene,
      1.9,
      0.12,
      0.55,
      xDoor + 0.25,
      0.06,
      D / 2 + 2.0,
      this.mat(tex('concrete', drawConcrete, 1, 1), { roughness: 0.94 }),
    );

    const building = new THREE.Group();
    building.position.y = baseY;
    scene.add(building);

    const slabMat = this.mat(tex('slab', drawConcrete, Math.max(2, W / 3), Math.max(2, D / 3)), { roughness: 0.92 });
    const glassMat = this.mat(tex('glass', drawGlass, 1, 1), {
      roughness: 0.16,
      metalness: 0.4,
      emissive: 0x1c2a34,
      emissiveIntensity: 0.2,
    });
    const frameMat = this.mat(undefined, { color: DARK_METAL, roughness: 0.45, metalness: 0.55 });
    const accentMat = this.mat(undefined, { color: YELLOW, roughness: 0.42, metalness: 0.15 });
    const doorMat = this.mat(tex('wood', drawWood, 1, 2), { roughness: 0.72 });
    const woodSlat = this.mat(tex('wood', drawWood, 2, 2), { roughness: 0.78 });
    const brickMat = this.mat(tex('brick', drawBrick, Math.max(2, W / 2.5), 1), { roughness: 0.92 });
    const openingMats = { frame: frameMat, glass: glassMat, door: doorMat, accent: accentMat };

    for (let i = 0; i < floors; i += 1) {
      const height = this.floorHeights[i] ?? this.floorHeight;
      const wallH = height - slabH;
      const group = new THREE.Group();
      group.position.y = this.floorBase(i);
      building.add(group);
      groups.push(group);

      // Pelat berada di bawah muka lantai (base = muka lantai selesai), agar
      // elevasi bukaan 3D = elevasi bukaan gambar kerja.
      this.addBox(group, W + 0.28, slabH, D + 0.28, 0, -slabH / 2, 0, slabMat);
      const wallMat = this.mat(tex('plaster', drawPlaster, Math.max(2, W / 2.6), 1.3), {
        color: i % 2 === 0 ? 0xf5efe3 : 0xf8f4eb,
        roughness: 0.9,
      });
      this.addBox(group, W, wallH, D, 0, wallH / 2, 0, wallMat);

      if (i === 0) {
        this.addBox(group, W + 0.08, 0.46, D + 0.08, 0, 0.23, 0, brickMat);
      }
      if (i > 0) {
        this.addBox(group, W + 0.3, 0.075, 0.09, 0, 0, D / 2 + 0.045, accentMat);
      }

      if (this.useModelOpenings) {
        this.addFacadeOpenings(group, i, openingMats);
      } else {
        const winW = Math.min(1.9, Math.max(1.25, W * 0.17));
        const winH = Math.min(1.6, wallH * 0.56);
        const centerY = wallH * 0.52;
        this.spreadWindows(
          group,
          'front',
          W,
          centerY,
          winW,
          winH,
          frameMat,
          glassMat,
          i === 0 ? (along) => Math.abs(along - xDoor) < winW / 2 + 0.95 : undefined,
        );
        if (i === 0) {
          const door = new THREE.Group();
          const frame = new THREE.Mesh(new THREE.BoxGeometry(1.35, 2.34, 0.09), frameMat);
          frame.position.y = 1.17;
          door.add(frame);
          const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.14, 2.18, 0.12), doorMat);
          leaf.position.set(0, 1.15, 0.025);
          door.add(leaf);
          const slit = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.15, 0.14), glassMat);
          slit.position.set(0.28, 1.42, 0.05);
          door.add(slit);
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 0.16), accentMat);
          handle.position.set(-0.4, 1.15, 0.08);
          door.add(handle);
          door.position.set(xDoor, 0.02, D / 2 + 0.06);
          group.add(door);
        }
        this.spreadWindows(group, 'back', W, centerY, winW, winH, frameMat, glassMat);
        this.spreadWindows(group, 'left', D, centerY, winW, winH, frameMat, glassMat);
        this.spreadWindows(group, 'right', D, centerY, winW, winH, frameMat, glassMat);
      }

      // Panel kayu vertikal di salah satu tepi depan (sama dengan gambar tampak).
      const slatSide = i % 2 === 0 ? 1 : -1;
      this.addBox(
        group,
        Math.min(0.9, W * 0.08),
        Math.max(0.4, wallH - 0.14),
        0.08,
        slatSide * (W / 2 - 0.65),
        wallH / 2,
        D / 2 + 0.045,
        woodSlat,
      );

      // Balkon pada lantai 2 bila bangunan bertingkat (sama dengan gambar tampak).
      if (i === 1 && floors > 1) {
        const balconyW = Math.min(5.6, W * 0.56);
        this.addBox(group, balconyW, 0.17, 1.5, 0, 0.085, D / 2 + 0.85, slabMat);
        this.addBox(group, balconyW, 0.065, 0.065, 0, 1.05, D / 2 + 1.55, frameMat);
        this.addBox(group, balconyW, 0.05, 0.05, 0, 0.3, D / 2 + 1.55, frameMat);
        const posts = Math.max(4, Math.round(balconyW / 0.9));
        for (let p = 0; p <= posts; p += 1) {
          const x = -balconyW / 2 + 0.06 + (p * (balconyW - 0.12)) / posts;
          this.addBox(group, 0.055, 0.95, 0.055, x, 0.6, D / 2 + 1.55, frameMat);
        }
        for (const side of [-1, 1]) {
          this.addBox(group, 0.055, 0.07, 1.42, side * (balconyW / 2), 1.05, D / 2 + 0.9, frameMat);
          this.addBox(group, 0.055, 0.95, 0.055, side * (balconyW / 2), 0.6, D / 2 + 0.24, frameMat);
        }
      }
    }

    // Atap pelana (miring) dengan genteng, bubungan, dan dinding segitiga.
    const totalHeight = this.buildingHeight();
    const roof = new THREE.Group();
    roof.position.y = totalHeight;
    building.add(roof);
    groups.push(roof);
    const overhang = 0.5;
    const roofRise = Math.max(1.7, Math.min(3.7, D * 0.38));
    const halfSpan = D / 2 + overhang;
    const slopeLen = Math.hypot(halfSpan, roofRise);
    const angle = Math.atan2(roofRise, halfSpan);
    const roofMat = this.mat(tex('roof-tile', drawRoofTile, Math.max(3, W / 2.2), 2), { roughness: 0.9, side: THREE.DoubleSide });
    const gableMat = this.mat(tex('plaster', drawPlaster, 2, 1), { color: 0xf3ede1, roughness: 0.9, side: THREE.DoubleSide });
    const fasciaMat = this.mat(undefined, { color: 0x5c3b2d, roughness: 0.7 });

    const frontSlope = this.addBox(roof, W + overhang * 2, 0.17, slopeLen, 0, roofRise / 2 + 0.04, halfSpan / 2, roofMat);
    frontSlope.rotation.x = angle;
    const backSlope = this.addBox(roof, W + overhang * 2, 0.17, slopeLen, 0, roofRise / 2 + 0.04, -halfSpan / 2, roofMat);
    backSlope.rotation.x = -angle;
    this.addBox(roof, W + overhang * 2 + 0.12, 0.14, 0.3, 0, roofRise + 0.1, 0, fasciaMat);

    const xGable = W / 2 + 0.025;
    for (const side of [-1, 1]) {
      const x = side * xGable;
      this.addTriangle(roof, [
        x, 0, D / 2,
        x, 0, -D / 2,
        x, roofRise, 0,
      ], gableMat);
    }

    // Talang/eave tipis di depan dan belakang.
    this.addBox(roof, W + overhang * 2, 0.1, 0.1, 0, 0.02, halfSpan, fasciaMat);
    this.addBox(roof, W + overhang * 2, 0.1, 0.1, 0, 0.02, -halfSpan, fasciaMat);

    this.modelHeight = baseY + totalHeight + roofRise + 0.2;
    this.modelRadius = Math.hypot(W * 0.62, D * 0.62, this.modelHeight * 0.56);
  }

  /* ------------------------------- Gedung ------------------------------- */

  private buildBuilding(): void {
    const THREE = this.three!;
    const tex = this.texFn!;
    const scene = this.scene!;
    const W = this.width;
    const D = this.depth;
    const floors = this.floors;
    const slabH = 0.3;
    const baseY = 0.3;

    const concreteMat = this.mat(tex('concrete', drawConcrete, Math.max(2, W / 3), 1), { roughness: 0.94 });
    this.addBox(scene, W + 1.6, baseY, D + 1.6, 0, baseY / 2, 0, concreteMat);

    // Tangga masuk lebar di fasad depan.
    for (let s = 0; s < 2; s += 1) {
      this.addBox(
        scene,
        Math.min(6.6, W * 0.6) - s * 0.5,
        0.14,
        0.85,
        0,
        0.2 - s * 0.07,
        D / 2 + 1.35 + s * 0.45,
        this.mat(tex('concrete', drawConcrete, 2, 1), { color: 0xd8d4c9, roughness: 0.94 }),
      );
    }

    const building = new THREE.Group();
    building.position.y = baseY;
    scene.add(building);

    const slabMat = this.mat(tex('slab', drawConcrete, Math.max(2, W / 3), Math.max(2, D / 3)), { roughness: 0.92 });
    const wallBaseMat = this.mat(tex('plaster', drawPlaster, Math.max(2, W / 2.6), 1.3), { color: 0xe8e5dc, roughness: 0.9 });
    const glassMat = this.mat(tex('glass', drawGlass, 1, 1), {
      roughness: 0.14,
      metalness: 0.45,
      emissive: 0x1c2a34,
      emissiveIntensity: 0.24,
    });
    const frameMat = this.mat(undefined, { color: DARK_METAL, roughness: 0.42, metalness: 0.55 });
    const accentMat = this.mat(undefined, { color: YELLOW, roughness: 0.42, metalness: 0.15 });
    const doorMat = this.mat(undefined, { color: 0x5c4630, roughness: 0.72 });
    const roofDeckMat = this.mat(tex('roof', drawRoofDeck, Math.max(2, W / 3), Math.max(2, D / 3)), { roughness: 0.86 });
    const lightConcrete = this.mat(tex('plaster', drawPlaster, 2, 1), { color: 0xede9df, roughness: 0.9 });
    const openingMats = { frame: frameMat, glass: glassMat, door: doorMat, accent: accentMat };

    for (let i = 0; i < floors; i += 1) {
      const height = this.floorHeights[i] ?? this.floorHeight;
      const wallH = height - slabH;
      const group = new THREE.Group();
      group.position.y = this.floorBase(i);
      building.add(group);

      this.addBox(group, W + 0.36, slabH, D + 0.36, 0, -slabH / 2, 0, slabMat);
      this.addBox(group, W, wallH, D, 0, wallH / 2, 0, wallBaseMat);

      if (this.useModelOpenings) {
        this.addFacadeOpenings(group, i, openingMats);
      } else {
        const winH = Math.min(2.0, wallH * 0.58);
        const winY = wallH * 0.54;
        this.addBox(group, W - 1.15, winH, 0.08, 0, winY, D / 2 + 0.045, glassMat);
        this.addBox(group, W - 1.15, winH, 0.08, 0, winY, -D / 2 - 0.045, glassMat);
        this.addBox(group, 0.08, winH, D - 1.15, W / 2 + 0.045, winY, 0, glassMat);
        this.addBox(group, 0.08, winH, D - 1.15, -W / 2 - 0.045, winY, 0, glassMat);
        const frontCount = Math.max(3, Math.round((W - 1.15) / 1.7));
        for (let k = 0; k <= frontCount; k += 1) {
          const x = -(W - 1.15) / 2 + (k * (W - 1.15)) / frontCount;
          this.addBox(group, 0.075, winH + 0.08, 0.12, x, winY, D / 2 + 0.085, frameMat);
          this.addBox(group, 0.075, winH + 0.08, 0.12, x, winY, -D / 2 - 0.085, frameMat);
        }
        const sideCount = Math.max(2, Math.round((D - 1.15) / 1.7));
        for (let k = 0; k <= sideCount; k += 1) {
          const z = -(D - 1.15) / 2 + (k * (D - 1.15)) / sideCount;
          this.addBox(group, 0.12, winH + 0.08, 0.075, W / 2 + 0.085, winY, z, frameMat);
          this.addBox(group, 0.12, winH + 0.08, 0.075, -W / 2 - 0.085, winY, z, frameMat);
        }
        this.addBox(group, W - 1.1, 0.07, 0.1, 0, winY - winH / 2 - 0.02, D / 2 + 0.085, frameMat);
        this.addBox(group, W - 1.1, 0.07, 0.1, 0, winY + winH / 2 + 0.02, D / 2 + 0.085, frameMat);
      }
    }

    if (!this.useModelOpenings) {
      // Pintu masuk kaca + kanopi di lantai dasar (fallback tanpa data bukaan).
      const gi = new THREE.Group();
      const doorW = Math.min(2.6, W * 0.3);
      const doorH = 2.5;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.24, doorH + 0.2, 0.12), frameMat);
      frame.position.y = (doorH + 0.2) / 2;
      gi.add(frame);
      const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, 0.13), glassMat);
      doorGlass.position.set(0, doorH / 2, 0.03);
      gi.add(doorGlass);
      const doorBar = new THREE.Mesh(new THREE.BoxGeometry(0.07, doorH, 0.15), accentMat);
      doorBar.position.set(0, doorH / 2, 0.05);
      gi.add(doorBar);
      gi.position.set(0, baseY + 0.02, D / 2 + 0.1);
      scene.add(gi);
    }

    const canopyY = baseY + 2.95;
    this.addBox(scene, Math.min(4.8, W * 0.5), 0.17, 2.1, 0, canopyY, D / 2 + 1.0, slabMat);
    this.addBox(scene, Math.min(4.8, W * 0.5) + 0.04, 0.08, 0.08, 0, canopyY - 0.06, D / 2 + 2.06, accentMat);
    for (const side of [-1, 1]) {
      this.addBox(scene, 0.14, canopyY, 0.14, side * Math.min(2.0, W * 0.21), canopyY / 2 + 0.05, D / 2 + 1.85, frameMat);
    }

    // Atap cor datar + parapet + perangkat atap (tinggi total 0,62 m sama
    // dengan gambar tampak/potongan).
    const totalHeight = this.buildingHeight();
    const roof = new THREE.Group();
    roof.position.y = totalHeight;
    building.add(roof);
    const roofTop = 0.3;
    this.addBox(roof, W + 0.62, 0.3, D + 0.62, 0, roofTop / 2, 0, roofDeckMat);
    const parapetH = 0.32;
    const parapetY = roofTop + parapetH / 2;
    this.addBox(roof, W + 0.62, parapetH, 0.22, 0, parapetY, D / 2 + 0.2, lightConcrete);
    this.addBox(roof, W + 0.62, parapetH, 0.22, 0, parapetY, -D / 2 - 0.2, lightConcrete);
    this.addBox(roof, 0.22, parapetH, D + 0.62, W / 2 + 0.2, parapetY, 0, lightConcrete);
    this.addBox(roof, 0.22, parapetH, D + 0.62, -W / 2 - 0.2, parapetY, 0, lightConcrete);
    this.addBox(roof, W + 0.66, 0.08, 0.08, 0, roofTop + parapetH - 0.02, D / 2 + 0.32, accentMat);

    const bulk = this.addBox(roof, 2.7, 2.15, 2.3, W * 0.24, roofTop + 1.075, -D * 0.22, lightConcrete);
    bulk.name = 'bulkhead';
    this.addBox(roof, 2.95, 0.15, 2.55, W * 0.24, roofTop + 2.22, -D * 0.22, roofDeckMat);
    this.addBox(roof, 0.85, 1.8, 0.08, W * 0.24, roofTop + 0.96, -D * 0.22 + 1.17, frameMat);

    const tankMat = this.mat(undefined, { color: 0xd8d6cf, roughness: 0.55, metalness: 0.2 });
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.15, 14), tankMat);
    tank.position.set(-W * 0.26, roofTop + 0.95, -D * 0.25);
    roof.add(tank);
    this.addBox(roof, 0.95, 0.36, 0.95, -W * 0.26, roofTop + 0.18, -D * 0.25, frameMat);
    this.addBox(roof, 1.18, 0.1, 1.18, -W * 0.26, roofTop + 1.55, -D * 0.25, frameMat);

    const acMat = this.mat(undefined, { color: 0xd9d8d2, roughness: 0.6, metalness: 0.25 });
    for (let a = 0; a < 2; a += 1) {
      this.addBox(roof, 1.0, 0.62, 0.46, -W * 0.06 + a * 1.2, roofTop + 0.34, D * 0.26, acMat);
    }

    this.modelHeight = baseY + totalHeight + 0.62 + 2.2;
    this.modelRadius = Math.hypot(W * 0.62, D * 0.62, this.modelHeight * 0.55);
  }

  /* ------------------------------- Hall --------------------------------- */

  private buildHall(): void {
    const THREE = this.three!;
    const tex = this.texFn!;
    const scene = this.scene!;
    const W = this.width;
    const D = this.depth;
    const floors = this.floors;
    const slabH = 0.28;
    const baseY = 0.34;

    const concreteMat = this.mat(tex('concrete', drawConcrete, Math.max(2, W / 3), 1), { roughness: 0.94 });
    this.addBox(scene, W + 2.4, baseY, D + 2.4, 0, baseY / 2, 0, concreteMat);

    // Teras lebar khas hall.
    this.addBox(scene, Math.min(9, W * 0.72), 0.16, 2.0, 0, 0.1, D / 2 + 1.75, this.mat(tex('concrete', drawConcrete, 3, 1), { color: 0xdcd8cc, roughness: 0.94 }));
    this.addBox(scene, Math.min(7.2, W * 0.58), 0.12, 0.65, 0, 0.05, D / 2 + 2.85, this.mat(tex('concrete', drawConcrete, 2, 1), { color: 0xd4cfc2, roughness: 0.94 }));

    const building = new THREE.Group();
    building.position.y = baseY;
    scene.add(building);

    const slabMat = this.mat(tex('slab', drawConcrete, Math.max(2, W / 3), Math.max(2, D / 3)), { color: 0xb9b3a6, roughness: 0.92 });
    const wallMat = this.mat(tex('plaster', drawPlaster, Math.max(2, W / 2.6), 1.3), { color: 0xebe4d5, roughness: 0.9 });
    const glassMat = this.mat(tex('glass', drawGlass, 1, 1), {
      roughness: 0.14,
      metalness: 0.45,
      emissive: 0x1c2a34,
      emissiveIntensity: 0.22,
    });
    const frameMat = this.mat(undefined, { color: DARK_METAL, roughness: 0.42, metalness: 0.55 });
    const accentMat = this.mat(undefined, { color: YELLOW, roughness: 0.42, metalness: 0.15 });
    const woodMat = this.mat(tex('wood', drawWood, 2, 2), { roughness: 0.78 });
    const doorMat = this.mat(undefined, { color: 0x5c4630, roughness: 0.72 });
    const roofMat = this.mat(tex('seam', drawStandingSeam, Math.max(3, W / 2.5), 1), {
      roughness: 0.45,
      metalness: 0.35,
      side: THREE.DoubleSide,
    });
    const openingMats = { frame: frameMat, glass: glassMat, door: doorMat, accent: accentMat };

    for (let i = 0; i < floors; i += 1) {
      const height = this.floorHeights[i] ?? this.floorHeight;
      const wallH = height - slabH;
      const group = new THREE.Group();
      group.position.y = this.floorBase(i);
      building.add(group);

      this.addBox(group, W + 0.34, slabH, D + 0.34, 0, -slabH / 2, 0, slabMat);
      this.addBox(group, W, wallH, D, 0, wallH / 2, 0, wallMat);

      if (this.useModelOpenings) {
        this.addFacadeOpenings(group, i, openingMats);
      } else {
        const winW = 0.62;
        const winH = Math.min(2.15, wallH * 0.68);
        const winY = wallH * 0.52;
        this.spreadWindows(group, 'left', D, winY, winW, winH, frameMat, glassMat);
        this.spreadWindows(group, 'right', D, winY, winW, winH, frameMat, glassMat);
        this.spreadWindows(group, 'back', W, winY, winW, winH, frameMat, glassMat);
      }

      // Panel kayu vertikal di sisi fasad depan (sama dengan gambar tampak).
      for (const side of [-1, 1]) {
        const panelW = Math.min(1.1, W * 0.9 * 0.12);
        this.addBox(
          group,
          panelW,
          Math.max(0.4, wallH - 0.14),
          0.08,
          side * W * 0.36,
          wallH / 2,
          D / 2 + 0.045,
          woodMat,
        );
      }
    }

    if (!this.useModelOpenings) {
      // Portal kaca tinggi (fallback tanpa data bukaan model).
      const totalWall = this.buildingHeight();
      const portalH = Math.min(totalWall - 0.35, (this.floorHeights[0] ?? this.floorHeight) * 2.15);
      const portalW = Math.min(6.2, Math.max(3.2, W * 0.42));
      const portalZ = D / 2 + 0.16;
      const portal = new THREE.Group();
      portal.position.set(0, 0, portalZ);
      building.add(portal);
      this.addBox(portal, portalW, portalH, 0.14, 0, portalH / 2, 0, glassMat);
      this.addBox(portal, 0.2, portalH + 0.28, 0.34, -portalW / 2, (portalH + 0.28) / 2, 0.05, accentMat);
      this.addBox(portal, 0.2, portalH + 0.28, 0.34, portalW / 2, (portalH + 0.28) / 2, 0.05, accentMat);
      this.addBox(portal, portalW + 0.4, 0.24, 0.34, 0, portalH + 0.12, 0.05, accentMat);
      const verticalBars = Math.max(2, Math.round(portalW / 1.35));
      for (let k = 1; k < verticalBars; k += 1) {
        const x = -portalW / 2 + (k * portalW) / verticalBars;
        this.addBox(portal, 0.08, portalH, 0.2, x, portalH / 2, 0.09, frameMat);
      }
      for (let f = 1; f < floors; f += 1) {
        const y = this.floorBase(f);
        if (y < portalH - 0.2) {
          this.addBox(portal, portalW, 0.09, 0.2, 0, y, 0.09, frameMat);
        }
      }
      this.addBox(portal, 0.1, portalH, 0.22, 0, portalH / 2, 0.1, frameMat);
    }

    // Atap lengkung (vault) berpanel standing seam.
    const totalWall = this.buildingHeight();
    const roof = new THREE.Group();
    roof.position.y = totalWall;
    building.add(roof);
    const overhang = 0.5;
    const halfSpan = D / 2 + overhang;
    const archRise = Math.max(1.8, Math.min(3.6, D * 0.34));
    const segments = 10;
    const points: Array<{ y: number; z: number }> = [];
    for (let i = 0; i <= segments; i += 1) {
      const t = (i / segments) * Math.PI;
      points.push({ y: Math.sin(t) * archRise, z: Math.cos(t) * halfSpan });
    }
    for (let i = 0; i < segments; i += 1) {
      const p1 = points[i]!;
      const p2 = points[i + 1]!;
      const dz = p2.z - p1.z;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dz, dy);
      const panel = this.addBox(
        roof,
        W + overhang * 2,
        0.16,
        len + 0.05,
        0,
        (p1.y + p2.y) / 2,
        (p1.z + p2.z) / 2,
        roofMat,
      );
      panel.rotation.x = Math.atan2(-dy, dz);
    }
    this.addBox(roof, W + overhang * 2 + 0.1, 0.12, 0.34, 0, archRise + 0.06, 0, frameMat);
    const gableMat = this.mat(tex('plaster', drawPlaster, 2, 1), { color: 0xe5decf, roughness: 0.9, side: THREE.DoubleSide });
    for (const side of [-1, 1]) {
      const x = side * (W / 2 + 0.02);
      for (let i = 0; i < segments; i += 1) {
        const p1 = points[i]!;
        const p2 = points[i + 1]!;
        this.addTriangle(roof, [
          x, 0, 0,
          x, p1.y, p1.z,
          x, p2.y, p2.z,
        ], gableMat);
      }
    }

    this.modelHeight = baseY + totalWall + archRise + 0.2;
    this.modelRadius = Math.hypot(W * 0.62, D * 0.62, this.modelHeight * 0.56);
  }

  /* ---------------------------- Overlay & orbit ---------------------------- */

  private addOverlay(): void {
    const meta = STYLE_META[this.style];
    const help = document.createElement('div');
    help.className = 'fp-3d-help';
    const title = document.createElement('span');
    title.textContent = `${meta.label} · ${meta.note} · ${this.floors} lantai`;
    const note = document.createElement('span');
    note.textContent = 'Pratinjau eksterior eksperimental — ilustrasi, bukan gambar kerja';
    const hint = document.createElement('span');
    hint.textContent = 'Seret: putar · Roda/pinch: zoom';
    help.append(title, note, hint);
    this.host.appendChild(help);
  }

  private bindInteraction(canvas: HTMLCanvasElement): void {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const onPointerDown = (event: PointerEvent): void => {
      event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      this.dragging = true;
      this.lastInteraction = performance.now();
      if (this.pointers.size === 2) this.pinchDistance = this.pinchGap();
    };

    const onPointerMove = (event: PointerEvent): void => {
      const prev = this.pointers.get(event.pointerId);
      if (!prev) return;
      const dx = event.clientX - prev.x;
      const dy = event.clientY - prev.y;
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      this.lastInteraction = performance.now();
      if (this.pointers.size === 2) {
        const gap = this.pinchGap();
        if (this.pinchDistance > 0 && gap > 0) {
          const raw = this.pinchDistance / gap;
          this.zoom = Math.max(0.55, Math.min(2.4, this.zoom * (1 + (raw - 1) * 0.5)));
          this.pinchDistance = gap;
          this.needsRender = true;
        }
        return;
      }
      if (!dx && !dy) return;
      this.azimuth -= dx * 0.008;
      this.elevation = Math.max(0.05, Math.min(1.18, this.elevation - dy * 0.006));
      this.needsRender = true;
    };

    const release = (event: PointerEvent): void => {
      this.pointers.delete(event.pointerId);
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      if (this.pointers.size < 2) this.pinchDistance = 0;
      if (this.pointers.size === 0) this.dragging = false;
    };

    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const delta = Math.sign(event.deltaY);
      this.zoom = Math.max(0.55, Math.min(2.4, this.zoom * (delta > 0 ? 1.1 : 0.9)));
      this.lastInteraction = performance.now();
      this.needsRender = true;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    this.detachInteraction = () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', release);
      canvas.removeEventListener('pointercancel', release);
      canvas.removeEventListener('wheel', onWheel);
    };
    this.autoRotate = !reduced;
  }

  private autoRotate = true;

  private pinchGap(): number {
    const [a, b] = Array.from(this.pointers.values());
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  private startLoop(): void {
    const frameMs = this.compact ? 42 : 16;
    const step = (now: number): void => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(step);
      if (!this.visible || document.hidden) return;
      const elapsed = now - this.lastRender;
      if (elapsed < frameMs) return;
      const dt = Math.min(0.1, elapsed / 1000);
      this.lastRender = now;
      const idle = !this.dragging && this.pointers.size === 0 && now - this.lastInteraction > 900;
      if (this.autoRotate && idle) {
        this.azimuth += dt * 0.14;
        this.needsRender = true;
      }
      if (this.needsRender) {
        this.needsRender = false;
        this.renderFrame();
      }
    };
    this.rafId = requestAnimationFrame(step);
  }

  private renderFrame(): void {
    if (!this.renderer || !this.scene || !this.camera || this.disposed) return;
    const aspect = Math.max(0.2, this.canvasWidth / Math.max(1, this.canvasHeight));
    const vFov = (this.camera.fov * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    const halfMin = Math.min(vFov, hFov) / 2;
    const baseDistance = (this.modelRadius / Math.max(0.2, Math.sin(halfMin))) * 1.04;
    const distance = baseDistance * this.zoom;
    const targetY = this.modelHeight * 0.46;
    const horizontal = Math.cos(this.elevation) * distance;
    this.camera.position.set(
      Math.sin(this.azimuth) * horizontal,
      Math.max(0.5, targetY + Math.sin(this.elevation) * distance * 0.55),
      Math.cos(this.azimuth) * horizontal,
    );
    this.camera.lookAt(0, targetY, 0);
    this.renderer.render(this.scene, this.camera);
  }

  private resize(): void {
    if (this.disposed || !this.renderer || !this.camera) return;
    const width = Math.max(1, Math.round(this.host.clientWidth || 1));
    const height = Math.max(1, Math.round(this.host.clientHeight || 1));
    if (width === this.canvasWidth && height === this.canvasHeight) return;
    this.canvasWidth = width;
    this.canvasHeight = height;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.needsRender = true;
  }

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this.detachInteraction?.();
    this.detachInteraction = undefined;
    this.resizeObserver?.disconnect();
    this.intersectionObserver?.disconnect();
    this.resizeObserver = undefined;
    this.intersectionObserver = undefined;
    if (this.scene) {
      this.scene.traverse((object) => {
        const item = object as import('three').Object3D & {
          geometry?: import('three').BufferGeometry;
          material?: import('three').Material | import('three').Material[];
        };
        item.geometry?.dispose();
        const materials = Array.isArray(item.material)
          ? item.material
          : (item.material ? [item.material] : []);
        for (const material of materials) {
          const mapped = material as import('three').Material & {
            map?: import('three').Texture | null;
          };
          mapped.map?.dispose();
          material.dispose();
        }
      });
    }
    for (const texture of this.textures) texture.dispose();
    this.textures = [];
    this.canvases.clear();
    this.renderer?.dispose();
    this.renderer = undefined;
    this.scene = undefined;
    this.camera = undefined;
    this.three = undefined;
    this.texFn = undefined;
  }
}
