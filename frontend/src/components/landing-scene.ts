/**
 * Landing — bangunan 3D yang tumbuh mengikuti scroll.
 *
 * Konsep: rumah 3 lantai tumbuh dari lahan kosong. Kamera mengorbit, pondasi
 * muncul, lalu lantai demi lantai naik sementara pengguna menggulir (di-drive
 * oleh ScrollTrigger scrub di `animations.ts`, termasuk di mobile). Semua
 * tekstur (plester, bata, kayu, kaca, beton, atap, paving, rumput) dibuat
 * prosedural lewat CanvasTexture — tanpa aset eksternal maupun permintaan
 * jaringan tambahan.
 *
 * Performa & kebersihan:
 * - Di-impor dinamis (`import()`), sehingga Three.js tetap chunk terpisah dan
 *   bundle utama tidak menanggungnya.
 * - Render on-demand: satu frame hanya saat `update(progress)` dipanggil atau
 *   saat ukuran berubah, bukan requestAnimationFrame terus-menerus.
 * - Tanpa shadow map agar ringan di GPU mobile; kontak bayangan memakai plane
 *   transparan sederhana.
 * - Fallback canvas 2D (isometrik) bila WebGL tidak tersedia, sehingga
 *   bangunan tetap tampil di perangkat tanpa WebGL.
 * - `dispose()` melepas geometri, material, tekstur, renderer, dan observer.
 */

const COLOR = {
  sky: 0xf2efe7,
  front: 0xffc400,
  metal: 0x35342f,
  glassLight: 0x8fb0c4,
  leaf: 0x5d7a4a,
  leafLight: 0x75915a,
  trunk: 0x6d5138,
  tank: 0xd8d6cf,
  solar: 0x1f2f45,
};

const FLOORS = 3;
const SLAB_W = 11;
const SLAB_D = 9;
const FLOOR_H = 3.05;
const SLAB_H = 0.26;
const FOUNDATION_H = 0.32;
const PARCEL_TOP = 0.04;

type TexFn = (
  key: string,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  rx?: number,
  ry?: number,
) => import('three').Texture;

/** PRNG deterministik supaya tekstur prosedural konsisten antar-render. */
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
  speckle(ctx, w, 1600, 11, 'rgba(60,50,35,.05)', 'rgba(255,255,255,.12)');
  // Sapuan tipis horizontal agar terasa seperti plester, bukan bidang datar.
  const rand = seeded(23);
  ctx.strokeStyle = 'rgba(120,108,88,.045)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 18; i += 1) {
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
  speckle(ctx, w, 500, 37, 'rgba(0,0,0,.05)', 'rgba(255,255,255,.05)');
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
    // Serat kayu vertikal.
    ctx.strokeStyle = 'rgba(60,35,15,.16)';
    ctx.lineWidth = 1;
    for (let g = 0; g < 5; g += 1) {
      const gx = x + 3 + rand() * (sw - 6);
      const gy = rand() * h;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx + (rand() - 0.5) * 2, gy + 30 + rand() * 80);
      ctx.stroke();
    }
    // Celah antar slat.
    ctx.fillStyle = 'rgba(40,25,12,.55)';
    ctx.fillRect(x, 0, 1.5, h);
    ctx.fillStyle = 'rgba(255,235,205,.08)';
    ctx.fillRect(x + 2, 0, 1.5, h);
  }
}

function drawConcrete(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#7a776f';
  ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, 1800, 53, 'rgba(0,0,0,.06)', 'rgba(255,255,255,.07)');
  ctx.strokeStyle = 'rgba(30,30,26,.16)';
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

function drawRoof(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#66645d';
  ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, 1400, 61, 'rgba(0,0,0,.07)', 'rgba(255,255,255,.06)');
  // Standing seam atap dak.
  for (let x = 0; x <= w; x += 32) {
    ctx.fillStyle = 'rgba(20,20,18,.35)';
    ctx.fillRect(x, 0, 2, h);
    ctx.fillStyle = 'rgba(255,255,255,.1)';
    ctx.fillRect(x + 2, 0, 1.5, h);
  }
  for (let y = 0; y <= h; y += 128) {
    ctx.fillStyle = 'rgba(20,20,18,.2)';
    ctx.fillRect(0, y, w, 2);
  }
}

function drawPaving(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#cfc7b5';
  ctx.fillRect(0, 0, w, h);
  const rows = 8;
  const cols = 4;
  const bh = h / rows;
  const bw = w / cols;
  const rand = seeded(71);
  for (let row = 0; row < rows; row += 1) {
    const offset = row % 2 === 0 ? 0 : -bw / 2;
    for (let col = -1; col <= cols; col += 1) {
      const x = col * bw + offset;
      const shade = 205 + Math.floor(rand() * 18);
      ctx.fillStyle = `rgb(${shade},${shade - 7},${shade - 22})`;
      ctx.fillRect(x + 1.5, row * bh + 1.5, bw - 3, bh - 3);
    }
  }
  speckle(ctx, w, 600, 73, 'rgba(0,0,0,.05)', 'rgba(255,255,255,.08)');
}

function drawGrass(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#7f9662';
  ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, 2600, 83, 'rgba(35,60,25,.16)', 'rgba(185,210,140,.16)');
  const rand = seeded(89);
  ctx.strokeStyle = 'rgba(40,72,30,.18)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 220; i += 1) {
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
  grad.addColorStop(0, '#a9c8da');
  grad.addColorStop(0.45, '#7ea2bb');
  grad.addColorStop(1, '#4f6f86');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  // Pantulan diagonal.
  ctx.fillStyle = 'rgba(255,255,255,.20)';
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
  // Kusen/mullion bawaan tekstur kaca (2 x 2 panel).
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

export class LandingScene {
  private host: HTMLElement;

  private onReady?: () => void;

  private renderer?: import('three').WebGLRenderer;

  private scene?: import('three').Scene;

  private camera?: import('three').PerspectiveCamera;

  private resizeObserver?: ResizeObserver;

  private rafId: number | null = null;

  private disposed = false;

  private ready = false;

  /** Progres normalisasi 0..1; di-set dari luar (ScrollTrigger scrub). */
  private progress = 0;

  /** Grup tahap yang tumbuh mengikuti progres. */
  private stages: Array<{ group: import('three').Object3D; from: number; to: number }> = [];

  private parcelLines?: import('three').LineSegments;

  private textures: import('three').Texture[] = [];

  private canvases = new Map<string, HTMLCanvasElement>();

  /** Ukuran terakhir kanvas; mencegah setSize berulang saat address bar mobile. */
  private lastWidth = 0;

  private lastHeight = 0;

  /** Fallback 2D bila WebGL tidak tersedia. */
  private ctx2d: CanvasRenderingContext2D | null = null;

  private fallbackCanvas: HTMLCanvasElement | null = null;

  constructor(host: HTMLElement, onReady?: () => void) {
    this.host = host;
    this.onReady = onReady;
    void this.init();
  }

  /** true setelah scene siap; pemanggil boleh menunggu ini sebelum scrub. */
  isReady(): boolean {
    return this.ready;
  }

  private async init(): Promise<void> {
    let THREE: typeof import('three');
    try {
      THREE = await import('three');
    } catch {
      this.initFallback();
      return;
    }
    if (this.disposed) return;

    this.host.innerHTML = '';
    const canvas = document.createElement('canvas');
    canvas.className = 'land3d-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    this.host.appendChild(canvas);

    const compact = window.matchMedia('(max-width: 760px)').matches;
    const mobileContext = window.matchMedia('(pointer: coarse)').matches || compact;
    let renderer: import('three').WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        // Kanvas selalu menutup penuh scene berwarna solid: tanpa alpha dan
        // tanpa MSAA di mobile agar kompositor tidak berkedip saat scroll.
        antialias: !mobileContext,
        alpha: false,
        // Android/Safari bisa membersihkan drawing buffer di antara frame saat
        // kanvas bergulir; pertahankan buffer di perangkat sentuh.
        preserveDrawingBuffer: mobileContext,
        powerPreference: 'low-power',
      });
    } catch {
      // WebGL tidak tersedia/terblokir: gambar isometrik 2D.
      this.initFallback(canvas);
      return;
    }
    this.renderer = renderer;
    // Android: DPR tinggi mudah memicu flush/repaint dan flicker saat scroll.
    // 1x–1.15x sudah cukup tajam untuk bangunan landing dan jauh lebih stabil.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, compact ? (mobileContext ? 1.05 : 1.15) : 1.35));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(COLOR.sky);
    this.scene = scene;

    const width = Math.max(1, Math.round(this.host.clientWidth || 960));
    const height = Math.max(1, Math.round(this.host.clientHeight || 640));
    this.lastWidth = width;
    this.lastHeight = height;
    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 400);
    this.renderer.setSize(width, height, false);

    // Cahaya: hemisphere lembut + directional matahari + fill dingin.
    const hemi = new THREE.HemisphereLight(0xfffdf7, 0x8f8a7c, 1.25);
    const sun = new THREE.DirectionalLight(0xfff2dd, 2.35);
    sun.position.set(15, 24, 13);
    const fill = new THREE.DirectionalLight(0xc7dbff, 0.55);
    fill.position.set(-14, 10, -10);
    const ambient = new THREE.AmbientLight(0xffffff, 0.22);
    scene.add(hemi, sun, fill, ambient);

    const tex = this.makeTextureFactory(THREE);
    this.buildParcel(THREE, scene, tex);
    this.buildBuilding(THREE, scene, tex);
    this.ready = true;
    // Terapkan progres aktif (bisa sudah di-scroll sebelum scene siap).
    this.update(this.progress);
    this.onReady?.();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.host);
  }

  /** Buat CanvasTexture prosedural; canvas per pola di-cache, tekstur per repeat. */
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

  /** Lahan, jalan setapak, rumput, pepohonan, dan pondasi bangunan. */
  private buildParcel(
    THREE: typeof import('three'),
    scene: import('three').Scene,
    tex: TexFn,
  ): void {
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(60, 64),
      new THREE.MeshStandardMaterial({
        map: tex('grass-far', drawGrass, 26, 26),
        roughness: 1,
        metalness: 0,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.04;
    scene.add(ground);

    const parcel = new THREE.Mesh(
      new THREE.BoxGeometry(17.4, 0.08, 15.4),
      new THREE.MeshStandardMaterial({
        map: tex('grass-parcel', drawGrass, 8, 7),
        roughness: 1,
        metalness: 0,
      }),
    );
    parcel.position.y = 0;
    scene.add(parcel);

    // Jalan setapak dari batas lahan depan ke teras.
    const path = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.07, 4.8),
      new THREE.MeshStandardMaterial({
        map: tex('paving', drawPaving, 2, 4),
        roughness: 0.95,
        metalness: 0,
      }),
    );
    path.position.set(-3.5, 0.075, 6.0);
    scene.add(path);

    // Teras/step di depan pintu masuk.
    const porch = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 0.16, 1.5),
      new THREE.MeshStandardMaterial({
        map: tex('concrete', drawConcrete, 3, 1.5),
        roughness: 0.94,
        metalness: 0,
      }),
    );
    porch.position.set(-2.2, 0.1, SLAB_D / 2 + 0.85);
    scene.add(porch);

    // Garis batas lahan.
    const ringGeometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(17.5, 0.09, 15.5), 1);
    const lines = new THREE.LineSegments(
      ringGeometry,
      new THREE.LineBasicMaterial({ color: 0x8f8a74, transparent: true, opacity: 0.7 }),
    );
    lines.position.y = 0.055;
    scene.add(lines);
    this.parcelLines = lines;

    // Kontak bayangan lembut di bawah massa bangunan.
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(SLAB_W + 3.2, SLAB_D + 3.0),
      new THREE.MeshBasicMaterial({
        color: 0x1d1c16,
        transparent: true,
        opacity: 0.13,
        depthWrite: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0.35, 0.046, 0.4);
    scene.add(shadow);

    // Pondasi/tapak bangunan: selalu terlihat sejak tahap "Lahan".
    const foundation = new THREE.Mesh(
      new THREE.BoxGeometry(SLAB_W + 0.8, FOUNDATION_H, SLAB_D + 0.8),
      new THREE.MeshStandardMaterial({
        map: tex('foundation', drawConcrete, 4, 0.4),
        roughness: 0.95,
        metalness: 0,
      }),
    );
    foundation.position.y = PARCEL_TOP + FOUNDATION_H / 2;
    scene.add(foundation);

    // Pohon-pohon sederhana di sudut lahan.
    const leaf = new THREE.MeshStandardMaterial({ color: COLOR.leaf, roughness: 1, metalness: 0 });
    const leafLight = new THREE.MeshStandardMaterial({ color: COLOR.leafLight, roughness: 1, metalness: 0 });
    const trunk = new THREE.MeshStandardMaterial({ color: COLOR.trunk, roughness: 1, metalness: 0 });
    const trees: Array<[number, number, number]> = [
      [-7.2, -5.6, 1.0],
      [-7.8, 4.6, 0.85],
      [7.5, -5.4, 0.9],
      [7.4, 5.3, 0.8],
    ];
    for (const [x, z, scale] of trees) {
      const tree = new THREE.Group();
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.17, 1.5, 6), trunk);
      stem.position.y = 0.75;
      tree.add(stem);
      const crown = new THREE.Mesh(new THREE.SphereGeometry(0.95, 8, 6), leaf);
      crown.position.y = 2.0;
      crown.scale.set(1, 1.15, 1);
      tree.add(crown);
      const crownTop = new THREE.Mesh(new THREE.SphereGeometry(0.62, 8, 6), leafLight);
      crownTop.position.set(0.3, 2.75, -0.2);
      tree.add(crownTop);
      tree.position.set(x, 0.04, z);
      tree.scale.set(scale, scale, scale);
      scene.add(tree);
    }
  }

  /** Massa bangunan 3 lantai: tiap lantai = slab + dinding + jendela + aksen. */
  private buildBuilding(
    THREE: typeof import('three'),
    scene: import('three').Scene,
    tex: TexFn,
  ): void {
    const buildingRoot = new THREE.Group();
    buildingRoot.position.y = PARCEL_TOP + FOUNDATION_H;
    scene.add(buildingRoot);

    const wallHeight = FLOOR_H - SLAB_H;
    const std = (
      map: import('three').Texture | undefined,
      options: {
        color?: number;
        roughness?: number;
        metalness?: number;
        emissive?: number;
        emissiveIntensity?: number;
        transparent?: boolean;
        opacity?: number;
        depthWrite?: boolean;
      } = {},
    ) => {
      const params: import('three').MeshStandardMaterialParameters = {
        color: options.color ?? 0xffffff,
        roughness: options.roughness ?? 0.88,
        metalness: options.metalness ?? 0,
      };
      if (map) params.map = map;
      if (options.emissive !== undefined) params.emissive = options.emissive;
      if (options.emissiveIntensity !== undefined) {
        params.emissiveIntensity = options.emissiveIntensity;
      }
      if (options.transparent !== undefined) params.transparent = options.transparent;
      if (options.opacity !== undefined) params.opacity = options.opacity;
      if (options.depthWrite !== undefined) params.depthWrite = options.depthWrite;
      return new THREE.MeshStandardMaterial(params);
    };

    const slabMat = std(tex('slab', drawConcrete, 3, 3), { roughness: 0.92 });
    const roofDeckMat = std(tex('roof', drawRoof, 3, 3), { roughness: 0.86 });
    const glassMat = std(tex('glass', drawGlass, 1, 1), {
      roughness: 0.16,
      metalness: 0.4,
      emissive: 0x1c2a34,
      emissiveIntensity: 0.22,
    });
    const frameDarkMat = std(undefined, { color: COLOR.metal, roughness: 0.45, metalness: 0.55 });
    const accentMat = std(undefined, { color: COLOR.front, roughness: 0.42, metalness: 0.15 });
    const doorMat = std(tex('wood', drawWood, 1, 2), { roughness: 0.72 });
    const woodSlatMat = (rx: number, ry: number) =>
      std(tex('wood', drawWood, rx, ry), { roughness: 0.76 });

    /** Jendela = kusen tipis + panel kaca bertekstur mullion. */
    const addWindow = (
      parent: import('three').Object3D,
      orientation: 'front' | 'back' | 'left' | 'right',
      along: number,
      centerY: number,
      width: number,
      height: number,
      frame: import('three').Material = frameDarkMat,
    ): void => {
      const win = new THREE.Group();
      const outer = new THREE.Mesh(
        new THREE.BoxGeometry(width + 0.18, height + 0.18, 0.09),
        frame,
      );
      win.add(outer);
      const pane = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.06), glassMat);
      pane.position.z = 0.035;
      win.add(pane);

      if (orientation === 'front') {
        win.position.set(along, centerY, SLAB_D / 2 + 0.05);
      } else if (orientation === 'back') {
        win.position.set(along, centerY, -SLAB_D / 2 - 0.05);
        win.rotation.y = Math.PI;
      } else if (orientation === 'right') {
        win.position.set(SLAB_W / 2 + 0.05, centerY, along);
        win.rotation.y = Math.PI / 2;
      } else {
        win.position.set(-SLAB_W / 2 - 0.05, centerY, along);
        win.rotation.y = -Math.PI / 2;
      }
      parent.add(win);
    };

    for (let index = 0; index < FLOORS; index += 1) {
      const group = new THREE.Group();
      group.position.y = index * FLOOR_H;
      buildingRoot.add(group);

      // Slab pelat lantai dengan tekstur beton.
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(SLAB_W + 0.36, SLAB_H, SLAB_D + 0.36),
        slabMat,
      );
      slab.position.set(0, SLAB_H / 2, 0);
      group.add(slab);

      // Dinding plester: tapak konsisten tiap lantai (bukan piramida).
      const wallMat = std(tex('plaster', drawPlaster, 4, 1.4), {
        color: index === 0 ? 0xf5efe3 : index === 1 ? 0xf7f3ea : 0xf2ede3,
        roughness: 0.9,
      });
      const walls = new THREE.Mesh(new THREE.BoxGeometry(SLAB_W, wallHeight, SLAB_D), wallMat);
      walls.position.set(0, SLAB_H + wallHeight / 2, 0);
      group.add(walls);

      // Plinth bata hangat di lantai dasar.
      if (index === 0) {
        const plinth = new THREE.Mesh(
          new THREE.BoxGeometry(SLAB_W + 0.08, 0.46, SLAB_D + 0.08),
          std(tex('brick', drawBrick, 4, 1), { roughness: 0.92 }),
        );
        plinth.position.set(0, SLAB_H + 0.23, 0);
        group.add(plinth);
      }

      // Aksen kuning CAT tipis di tepi depan slab lantai atas.
      if (index > 0) {
        const accent = new THREE.Mesh(
          new THREE.BoxGeometry(SLAB_W + 0.38, 0.075, 0.09),
          accentMat,
        );
        accent.position.set(0, SLAB_H / 2, SLAB_D / 2 + 0.2);
        group.add(accent);
      }

      if (index === 0) {
        // Lantai 1: pintu utama kayu + jendela besar + panel kayu vertikal.
        const doorGroup = new THREE.Group();
        const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.48, 0.1), frameDarkMat);
        doorFrame.position.y = 1.48;
        doorGroup.add(doorFrame);
        const door = new THREE.Mesh(new THREE.BoxGeometry(1.28, 2.32, 0.12), doorMat);
        door.position.y = 1.48;
        door.position.z = 0.03;
        doorGroup.add(door);
        const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.25, 0.14), glassMat);
        doorGlass.position.set(0.3, 1.72, 0.04);
        doorGroup.add(doorGlass);
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.3, 0.16), accentMat);
        handle.position.set(-0.46, 1.38, 0.08);
        doorGroup.add(handle);
        doorGroup.position.set(-3.5, 0, SLAB_D / 2 + 0.05);
        group.add(doorGroup);

        addWindow(group, 'front', -1.15, SLAB_H + 1.62, 1.9, 1.62);
        addWindow(group, 'front', 1.25, SLAB_H + 1.62, 2.15, 1.62);

        const slatPanel = new THREE.Mesh(
          new THREE.BoxGeometry(2.05, wallHeight - 0.12, 0.08),
          woodSlatMat(2, 2),
        );
        slatPanel.position.set(4.15, SLAB_H + wallHeight / 2, SLAB_D / 2 + 0.045);
        group.add(slatPanel);

        addWindow(group, 'right', -2.0, SLAB_H + 1.65, 1.8, 1.55);
        addWindow(group, 'right', 1.9, SLAB_H + 1.65, 1.8, 1.55);
        addWindow(group, 'left', -2.0, SLAB_H + 1.65, 1.8, 1.55);
        addWindow(group, 'left', 1.9, SLAB_H + 1.65, 1.8, 1.55);
        addWindow(group, 'back', -3.2, SLAB_H + 1.65, 1.75, 1.5);
        addWindow(group, 'back', 0, SLAB_H + 1.65, 1.9, 1.5);
        addWindow(group, 'back', 3.2, SLAB_H + 1.65, 1.75, 1.5);
      } else if (index === 1) {
        // Lantai 2: pintu geser kaca tengah, balkon, dan panel kayu di tepi.
        addWindow(group, 'front', 0, SLAB_H + 1.38, 3.0, 2.25, frameDarkMat);
        addWindow(group, 'front', -3.3, SLAB_H + 1.62, 1.7, 1.55);
        addWindow(group, 'front', 3.3, SLAB_H + 1.62, 1.7, 1.55);
        const slatLeft = new THREE.Mesh(
          new THREE.BoxGeometry(0.85, wallHeight - 0.12, 0.08),
          woodSlatMat(1, 2),
        );
        slatLeft.position.set(-5.0, SLAB_H + wallHeight / 2, SLAB_D / 2 + 0.045);
        group.add(slatLeft);

        // Balkon menjorok ke depan.
        const balcony = new THREE.Mesh(
          new THREE.BoxGeometry(5.7, 0.18, 1.5),
          slabMat,
        );
        balcony.position.set(0, 0.09, SLAB_D / 2 + 0.9);
        group.add(balcony);
        // Railing balkon: tiang + rel atas + rel bawah.
        const railTop = new THREE.Mesh(new THREE.BoxGeometry(5.7, 0.07, 0.07), frameDarkMat);
        railTop.position.set(0, 1.05, SLAB_D / 2 + 1.62);
        group.add(railTop);
        const railBottom = new THREE.Mesh(new THREE.BoxGeometry(5.7, 0.05, 0.05), frameDarkMat);
        railBottom.position.set(0, 0.28, SLAB_D / 2 + 1.62);
        group.add(railBottom);
        for (let p = 0; p <= 6; p += 1) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.95, 0.055), frameDarkMat);
          post.position.set(-2.82 + p * 0.94, 0.6, SLAB_D / 2 + 1.62);
          group.add(post);
        }
        // Sisi railing pendek kiri/kanan.
        for (const side of [-1, 1]) {
          const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.07, 1.45), frameDarkMat);
          sideRail.position.set(side * 2.84, 1.05, SLAB_D / 2 + 0.9);
          group.add(sideRail);
          const sidePost = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.95, 0.055), frameDarkMat);
          sidePost.position.set(side * 2.84, 0.6, SLAB_D / 2 + 0.2);
          group.add(sidePost);
        }
        // Planter balkon.
        const planter = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.34, 0.34), woodSlatMat(1, 1));
        planter.position.set(-1.5, 0.35, SLAB_D / 2 + 1.35);
        group.add(planter);
        const shrubMat = std(undefined, { color: COLOR.leafLight, roughness: 1 });
        for (let s = 0; s < 3; s += 1) {
          const shrub = new THREE.Mesh(new THREE.SphereGeometry(0.24, 6, 5), shrubMat);
          shrub.position.set(-1.95 + s * 0.45, 0.6, SLAB_D / 2 + 1.35);
          group.add(shrub);
        }

        addWindow(group, 'right', -2.1, SLAB_H + 1.65, 1.8, 1.55);
        addWindow(group, 'right', 1.9, SLAB_H + 1.65, 1.8, 1.55);
        addWindow(group, 'left', -2.1, SLAB_H + 1.65, 1.8, 1.55);
        addWindow(group, 'left', 1.9, SLAB_H + 1.65, 1.8, 1.55);
        addWindow(group, 'back', -3.2, SLAB_H + 1.65, 1.75, 1.5);
        addWindow(group, 'back', 0, SLAB_H + 1.65, 1.9, 1.5);
        addWindow(group, 'back', 3.2, SLAB_H + 1.65, 1.75, 1.5);
      } else {
        // Lantai 3: jendela rapat dan panel kayu di tepi kanan.
        addWindow(group, 'front', 0, SLAB_H + 1.62, 2.5, 1.55);
        addWindow(group, 'front', -3.35, SLAB_H + 1.62, 1.65, 1.55);
        addWindow(group, 'front', 3.35, SLAB_H + 1.62, 1.65, 1.55);
        const slatRight = new THREE.Mesh(
          new THREE.BoxGeometry(0.8, wallHeight - 0.12, 0.08),
          woodSlatMat(1, 2),
        );
        slatRight.position.set(5.02, SLAB_H + wallHeight / 2, SLAB_D / 2 + 0.045);
        group.add(slatRight);

        addWindow(group, 'right', -2.1, SLAB_H + 1.65, 1.8, 1.55);
        addWindow(group, 'right', 1.9, SLAB_H + 1.65, 1.8, 1.55);
        addWindow(group, 'left', -2.1, SLAB_H + 1.65, 1.8, 1.55);
        addWindow(group, 'left', 1.9, SLAB_H + 1.65, 1.8, 1.55);
        addWindow(group, 'back', -3.2, SLAB_H + 1.65, 1.75, 1.5);
        addWindow(group, 'back', 0, SLAB_H + 1.65, 1.9, 1.5);
        addWindow(group, 'back', 3.2, SLAB_H + 1.65, 1.75, 1.5);
      }

      const from = 0.02 + index * 0.24;
      this.stages.push({ group, from, to: from + 0.2 });
    }

    // Atap dak + parapet.
    const roof = new THREE.Group();
    roof.position.y = FLOORS * FLOOR_H;
    buildingRoot.add(roof);
    const roofSlab = new THREE.Mesh(
      new THREE.BoxGeometry(SLAB_W + 0.5, 0.3, SLAB_D + 0.5),
      roofDeckMat,
    );
    roofSlab.position.y = 0.15;
    roof.add(roofSlab);
    const parapetMat = std(tex('plaster', drawPlaster, 4, 0.6), {
      color: 0xf0ebe0,
      roughness: 0.9,
    });
    const parapets: Array<[number, number, number, number, number, number]> = [
      [SLAB_W + 0.5, 0.52, 0.2, 0, 0.56, SLAB_D / 2 + 0.15],
      [SLAB_W + 0.5, 0.52, 0.2, 0, 0.56, -SLAB_D / 2 - 0.15],
      [0.2, 0.52, SLAB_D + 0.1, SLAB_W / 2 + 0.15, 0.56, 0],
      [0.2, 0.52, SLAB_D + 0.1, -SLAB_W / 2 - 0.15, 0.56, 0],
    ];
    for (const [w, h, d, x, y, z] of parapets) {
      const parapet = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), parapetMat);
      parapet.position.set(x, y, z);
      roof.add(parapet);
    }
    const roofAccent = new THREE.Mesh(
      new THREE.BoxGeometry(SLAB_W + 0.52, 0.07, 0.07),
      accentMat,
    );
    roofAccent.position.set(0, 0.3, SLAB_D / 2 + 0.27);
    roof.add(roofAccent);
    this.stages.push({ group: roof, from: 0.72, to: 0.86 });

    // Rooftop: tangga/bulkhead, tandon air, AC, dan panel surya.
    const roofUnit = new THREE.Group();
    roofUnit.position.y = FLOORS * FLOOR_H + 0.3;
    buildingRoot.add(roofUnit);

    const bulkhead = new THREE.Mesh(
      new THREE.BoxGeometry(2.8, 2.25, 2.4),
      std(tex('plaster', drawPlaster, 2, 1), { color: 0xf1ece2, roughness: 0.9 }),
    );
    bulkhead.position.set(2.9, 1.125, -1.9);
    roofUnit.add(bulkhead);
    const bulkheadCap = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.14, 2.65), roofDeckMat);
    bulkheadCap.position.set(2.9, 2.32, -1.9);
    roofUnit.add(bulkheadCap);
    const bulkDoor = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.85, 0.07), frameDarkMat);
    bulkDoor.position.set(2.9, 0.98, -0.66);
    roofUnit.add(bulkDoor);

    const tankMat = std(undefined, { color: COLOR.tank, roughness: 0.55, metalness: 0.2 });
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.15, 14), tankMat);
    tank.position.set(-2.7, 1.05, -2.3);
    roofUnit.add(tank);
    const tankCap = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.1, 14), frameDarkMat);
    tankCap.position.set(-2.7, 1.67, -2.3);
    roofUnit.add(tankCap);
    const tankStand = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 0.95), frameDarkMat);
    tankStand.position.set(-2.7, 0.21, -2.3);
    roofUnit.add(tankStand);

    const acMat = std(undefined, { color: 0xd9d8d2, roughness: 0.6, metalness: 0.25 });
    for (const x of [-2.4, -1.2]) {
      const ac = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.6, 0.42), acMat);
      ac.position.set(x, 0.34, 2.4);
      roofUnit.add(ac);
      const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.04, 10), frameDarkMat);
      fan.rotation.x = Math.PI / 2;
      fan.position.set(x, 0.34, 2.62);
      roofUnit.add(fan);
    }

    const solarMat = std(undefined, { color: COLOR.solar, roughness: 0.28, metalness: 0.5 });
    for (let i = 0; i < 2; i += 1) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.06, 1.0), solarMat);
      panel.position.set(2.1 + i * 1.85, 0.62, 2.4);
      panel.rotation.x = -0.38;
      roofUnit.add(panel);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.5, 0.07), frameDarkMat);
      leg.position.set(2.1 + i * 1.85, 0.25, 2.85);
      roofUnit.add(leg);
    }

    this.stages.push({ group: roofUnit, from: 0.85, to: 0.99 });
  }

  /** Terapkan `progress` 0..1: skala pertumbuhan per tahap + posisi kamera. */
  update(progress: number, immediate = false): void {
    this.progress = Math.max(0, Math.min(1, progress));
    if (!this.ready || this.disposed) return;
    if (this.ctx2d) {
      this.drawFallback();
      return;
    }

    for (const stage of this.stages) {
      const { group, from, to } = stage;
      const span = to - from;
      const t = span <= 0 ? 1 : Math.max(0, Math.min(1, (this.progress - from) / span));
      group.visible = t > 0.001;
      group.scale.y = Math.max(0.001, t);
    }

    // Framing kamera: hitung jarak dari bounding sphere bangunan terhadap
    // FOV terkecil (vertikal atau horizontal) supaya seluruh massa selalu
    // masuk frame di desktop maupun potret mobile.
    const camera = this.camera;
    if (camera) {
      const aspect = camera.aspect || 1;
      const portrait = aspect < 0.8;
      const vFov = (camera.fov * Math.PI) / 180;
      const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
      const halfMin = Math.min(vFov, hFov) / 2;
      // Radius membesar seiring bangunan tumbuh (lantai + rooftop) supaya
      // puncak atap tidak terpotong pada progres 1, terutama di layar potret.
      const radius = portrait
        ? 8.6 + this.progress * 1.6
        : 8.8 + this.progress * 1.5;
      const distance = (radius / Math.max(0.2, Math.sin(halfMin))) * 1.02;

      // Rentang sudut dijaga di sisi depan (+z) agar muka berjendela selalu
      // terlihat di semua tahap, sambil tetap terasa mengorbit.
      const angle = 0.62 + this.progress * 1.25;
      const elevation = ((25 - this.progress * 6) * Math.PI) / 180;
      // Target naik bertahap mengikuti tinggi bangunan yang sedang tumbuh.
      // Di mobile kartu teks menempati bagian bawah, jadi target diturunkan
      // sedikit agar bangunan berada lebih tinggi di layar.
      const targetY = 1.4 + this.progress * 4.2 - (portrait ? 0.35 : 0);
      const horizontal = Math.cos(elevation) * distance;
      camera.position.set(
        Math.cos(angle) * horizontal,
        targetY + Math.sin(elevation) * distance,
        Math.sin(angle) * horizontal,
      );
      camera.lookAt(0, targetY, 0);
    }

    // Batas lahan memudar saat bangunan tumbuh penuh.
    if (this.parcelLines) {
      const lineMat = this.parcelLines.material as import('three').LineBasicMaterial;
      lineMat.opacity = 0.7 - this.progress * 0.45;
    }

    if (immediate) {
      // Dipanggil dari rAF scroll mobile: gambar di frame yang sama sebelum
      // kompositor melukis, tanpa menunggu rAF kedua.
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.renderNow();
    } else {
      this.scheduleRender();
    }
  }

  private renderNow(): void {
    if (this.disposed || !this.scene || !this.camera) return;
    this.renderer?.render(this.scene, this.camera);
  }

  private scheduleRender(): void {
    if (this.rafId !== null || this.disposed) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.renderNow();
    });
  }

  private resize(): void {
    if (this.disposed) return;
    if (this.ctx2d) {
      this.resizeFallback();
      this.drawFallback();
      return;
    }
    if (!this.renderer || !this.camera) return;
    const width = Math.max(1, Math.round(this.host.clientWidth || 1));
    const height = Math.max(1, Math.round(this.host.clientHeight || 1));
    if (width === this.lastWidth && height === this.lastHeight) return;
    this.lastWidth = width;
    this.lastHeight = height;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    // Posisi kamera bergantung pada aspect; hitung ulang tanpa menunggu update.
    this.update(this.progress);
  }

  // ---------------------------------------------------------------------------
  // Fallback 2D isometrik untuk perangkat tanpa WebGL.
  // ---------------------------------------------------------------------------

  private initFallback(canvas?: HTMLCanvasElement): void {
    if (this.disposed) return;
    this.host.innerHTML = '';
    const c = canvas ?? document.createElement('canvas');
    c.className = 'land3d-canvas';
    c.setAttribute('aria-hidden', 'true');
    if (!c.parentElement) this.host.appendChild(c);
    const context = c.getContext('2d', { alpha: false });
    if (!context) {
      this.ready = true;
      this.onReady?.();
      return;
    }
    this.fallbackCanvas = c;
    this.ctx2d = context;
    this.ready = true;
    this.resizeFallback();
    this.update(this.progress);
    this.onReady?.();
    this.resizeObserver = new ResizeObserver(() => {
      this.resizeFallback();
      this.drawFallback();
    });
    this.resizeObserver.observe(this.host);
  }

  private resizeFallback(): void {
    if (!this.fallbackCanvas) return;
    const width = this.host.clientWidth || 1;
    const height = this.host.clientHeight || 1;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.fallbackCanvas.width = Math.round(width * dpr);
    this.fallbackCanvas.height = Math.round(height * dpr);
    this.ctx2d?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private drawFallback(): void {
    const ctx = this.ctx2d;
    const canvas = this.fallbackCanvas;
    if (!ctx || !canvas) return;
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#f2efe7';
    ctx.fillRect(0, 0, w, h);

    const scale = Math.min(w / 27, h / 18);
    const cx = w / 2;
    const groundY = h * 0.72;
    const progress = this.progress;

    const project = (x: number, y: number, z: number): [number, number] => [
      cx + (x - z) * scale * 0.95,
      groundY + (x + z) * scale * 0.5 - y * scale * 0.82,
    ];
    const poly = (points: Array<[number, number, number]>, fill: string): void => {
      ctx.beginPath();
      points.forEach(([x, y, z], i) => {
        const [px, py] = project(x, y, z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };
    // Tanah (belah ketupat) lalu lahan.
    poly([[-15, 0, -15], [15, 0, -15], [15, 0, 15], [-15, 0, 15]], '#e7e4d8');
    poly([[-8.7, 0.01, -8.7], [8.7, 0.01, -8.7], [8.7, 0.01, 8.7], [-8.7, 0.01, 8.7]], '#7f9662');

    const drawBox = (baseY: number, height: number, width: number, depth: number, colors: { top: string; right: string; front: string }): void => {
      if (height <= 0.001) return;
      const top = baseY + height;
      const x1 = -width / 2;
      const x2 = width / 2;
      const z1 = -depth / 2;
      const z2 = depth / 2;
      // Muka kanan (x = x2) dan muka depan (z = z2), lalu atap.
      poly([[x2, baseY, z1], [x2, baseY, z2], [x2, top, z2], [x2, top, z1]], colors.right);
      poly([[x1, baseY, z2], [x2, baseY, z2], [x2, top, z2], [x1, top, z2]], colors.front);
      poly([[x1, top, z1], [x2, top, z1], [x2, top, z2], [x1, top, z2]], colors.top);
    };

    // Pondasi.
    drawBox(0, FOUNDATION_H, SLAB_W + 0.8, SLAB_D + 0.8, {
      top: '#8a877e',
      right: '#6f6c64',
      front: '#7a776f',
    });

    for (let index = 0; index < FLOORS; index += 1) {
      const from = 0.02 + index * 0.24;
      const t = Math.max(0, Math.min(1, (progress - from) / 0.2));
      if (t <= 0.001) continue;
      const base = FOUNDATION_H + index * FLOOR_H;
      // Slab gelap.
      drawBox(base, SLAB_H, SLAB_W, SLAB_D, {
        top: '#3d3d39',
        right: '#242422',
        front: '#2d2d2a',
      });
      // Dinding (tumbuh dari slab).
      const wallBase = base + 0.2;
      const wallHeight = (FLOOR_H - SLAB_H) * t;
      drawBox(wallBase, wallHeight, SLAB_W, SLAB_D, {
        top: '#f4efe4',
        right: '#d9d3c4',
        front: '#e9e3d5',
      });
      // Jendela sederhana di muka depan (hanya saat dinding cukup tinggi).
      if (t > 0.55) {
        const frontZ = SLAB_D / 2 + 0.01;
        const spacing = SLAB_W / 5;
        for (let w = 0; w < 4; w += 1) {
          const wx = -SLAB_W / 2 + spacing * (w + 1);
          const y0 = wallBase + 0.55 * t;
          const y1 = y0 + 1.15 * t;
          poly(
            [
              [wx - 0.62, y0, frontZ],
              [wx + 0.62, y0, frontZ],
              [wx + 0.62, y1, frontZ],
              [wx - 0.62, y1, frontZ],
            ],
            '#7ea2bb',
          );
        }
      }
      // Aksen kuning di tepi slab atas.
      if (index > 0 && t > 0.05) {
        poly(
          [
            [-SLAB_W / 2, base - 0.06, SLAB_D / 2 + 0.02],
            [SLAB_W / 2, base - 0.06, SLAB_D / 2 + 0.02],
            [SLAB_W / 2, base + 0.08, SLAB_D / 2 + 0.02],
            [-SLAB_W / 2, base + 0.08, SLAB_D / 2 + 0.02],
          ],
          '#ffc400',
        );
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    if (this.scene) {
      this.scene.traverse((object) => {
        const mesh = object as import('three').Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const material = mesh.material;
        const materials = Array.isArray(material) ? material : material ? [material] : [];
        for (const entry of materials) {
          entry.dispose();
        }
      });
    }
    for (const texture of this.textures) texture.dispose();
    this.textures = [];
    this.canvases.clear();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.forceContextLoss();
    }
    this.renderer = undefined;
    this.scene = undefined;
    this.camera = undefined;
    this.ctx2d = null;
    this.fallbackCanvas = null;
    this.ready = false;
  }
}
