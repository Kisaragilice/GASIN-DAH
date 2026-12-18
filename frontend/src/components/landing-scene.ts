/**
 * Landing — denah 3D interaktif yang bergerak mengikuti scroll.
 *
 * Konsep: bangunan tumbuh dari lahan kosong. Kamera mengorbit, pondasi
 * muncul, lalu lantai demi lantai naik sementara pengguna menggulir (di-drive
 * oleh ScrollTrigger scrub di `animations.ts`, bukan loop internal). Bentuk
 * rumah deskriptif: tapak 12 × 10 m, 3 lantai bertingkat — bukan rendering
 * teknis, hanya visual penanda produk.
 *
 * Performa & kebersihan:
 * - Di-impor dinamis (`import()`), sehingga Three.js tetap chunk terpisah dan
 *   bundle utama tidak menanggungnya.
 * - Render on-demand: satu frame hanya saat `update(progress)` dipanggil atau
 *   saat ukuran berubah, bukan requestAnimationFrame terus-menerus.
 * - Semua material opaque: tidak ada isu depth-sorting/transparansi, dan
 *   geometri tidak saling menembus (tanpa z-fighting).
 * - Fallback canvas 2D (isometrik) bila WebGL tidak tersedia, sehingga
 *   bangunan tetap tampil di perangkat tanpa WebGL.
 * - `dispose()` melepas geometri, material, renderer, dan ResizeObserver.
 */

const COLOR = {
  sky: 0xf3f1ea,
  ground: 0xe7e4d8,
  parcel: 0xefe9d6,
  line: 0x8f8a74,
  foundation: 0xc8c4b6,
  slab: 0x343431,
  wall: 0xf0ede4,
  wallShade: 0xdcd8cd,
  glass: 0x8195ad,
  accent: 0xffc400,
  roofUnit: 0xd8d4c8,
};

const FLOORS = 3;
const SLAB_W = 12;
const SLAB_D = 10;
const FLOOR_H = 3;
const FOUNDATION_H = 0.3;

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

    let renderer: import('three').WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'low-power',
      });
    } catch {
      // WebGL tidak tersedia/terblokir: gambar isometrik 2D.
      this.initFallback(canvas);
      return;
    }
    this.renderer = renderer;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(COLOR.sky);
    this.scene = scene;

    const width = this.host.clientWidth || 960;
    const height = this.host.clientHeight || 640;
    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 400);
    this.renderer.setSize(width, height, false);

    // Cahaya murah: hemisphere + satu directional. Tidak ada shadow map
    // (biaya GPU terlalu besar untuk landing publik).
    const hemi = new THREE.HemisphereLight(0xffffff, 0x8d8a7c, 0.95);
    const dir = new THREE.DirectionalLight(0xffffff, 1.05);
    dir.position.set(16, 26, 10);
    scene.add(hemi, dir);

    this.buildParcel(THREE, scene);
    this.buildBuilding(THREE, scene);
    this.ready = true;
    // Terapkan progres aktif (bisa sudah di-scroll sebelum scene siap).
    this.update(this.progress);
    this.onReady?.();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.host);
  }

  /** Lahan + garis batas (parcel) yang menjadi alas cerita "tumbuh". */
  private buildParcel(THREE: typeof import('three'), scene: import('three').Scene): void {
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(42, 64),
      new THREE.MeshLambertMaterial({ color: COLOR.ground }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.03;
    scene.add(ground);

    const parcel = new THREE.Mesh(
      new THREE.CircleGeometry(15, 6),
      new THREE.MeshLambertMaterial({ color: COLOR.parcel }),
    );
    parcel.rotation.x = -Math.PI / 2;
    parcel.position.y = 0.0;
    scene.add(parcel);

    const ringGeometry = new THREE.EdgesGeometry(new THREE.CircleGeometry(13.5, 6), 1);
    const lines = new THREE.LineSegments(
      ringGeometry,
      new THREE.LineBasicMaterial({ color: COLOR.line, transparent: true, opacity: 0.75 }),
    );
    lines.rotation.x = -Math.PI / 2;
    lines.position.y = 0.02;
    scene.add(lines);
    this.parcelLines = lines;

    // Pondasi/tapak bangunan: selalu terlihat sejak tahap "Lahan" agar scene
    // tidak pernah tampak kosong.
    const foundation = new THREE.Mesh(
      new THREE.BoxGeometry(SLAB_W + 0.8, FOUNDATION_H, SLAB_D + 0.8),
      new THREE.MeshLambertMaterial({ color: COLOR.foundation }),
    );
    foundation.position.y = FOUNDATION_H / 2;
    scene.add(foundation);
  }

  /** Massa bangunan 3 lantai: tiap lantai = slab + dinding + jendela + aksen. */
  private buildBuilding(THREE: typeof import('three'), scene: import('three').Scene): void {
    // Akar bangunan diletakkan tepat di atas pondasi.
    const buildingRoot = new THREE.Group();
    buildingRoot.position.y = FOUNDATION_H;
    scene.add(buildingRoot);

    const wallMaterial = () => new THREE.MeshLambertMaterial({ color: COLOR.wall });
    const slabMaterial = () => new THREE.MeshLambertMaterial({ color: COLOR.slab });
    const glassMaterial = () => new THREE.MeshLambertMaterial({ color: COLOR.glass });
    const accentMaterial = () => new THREE.MeshLambertMaterial({ color: COLOR.accent });

    for (let index = 0; index < FLOORS; index += 1) {
      const group = new THREE.Group();
      // Grup diposisikan di level lantai; scale.y tumbuh dari lantai itu
      // sendiri (bukan dari tanah) sehingga tidak ada lompatan posisi.
      group.position.y = index * FLOOR_H;
      const inset = index === 0 ? 0 : index * 0.7;
      const wallW = SLAB_W - inset;
      const wallD = SLAB_D - inset;

      // Slab pelat lantai (tipis, gelap) — sedikit lebih lebar dari dinding
      // agar tepi lantai terbaca sebagai kanopi/teras.
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(SLAB_W, 0.32, SLAB_D),
        slabMaterial(),
      );
      slab.position.set(0, 0, 0);
      group.add(slab);

      // Dinding: mengecil simetris ke dalam tiap lantai (bukan hanya bergeser).
      const walls = new THREE.Mesh(
        new THREE.BoxGeometry(wallW, FLOOR_H - 0.42, wallD),
        wallMaterial(),
      );
      walls.position.set(0, FLOOR_H / 2, 0);
      group.add(walls);

      // Jendela: diletakkan di DEPAN muka dinding (tidak menembus) sehingga
      // tidak ada z-fighting.
      const windowCount = 4;
      const windowW = 1.45;
      const windowH = 1.3;
      const frontZ = wallD / 2;
      const spacing = wallW / (windowCount + 1);
      for (let w = 0; w < windowCount; w += 1) {
        const win = new THREE.Mesh(
          new THREE.BoxGeometry(windowW, windowH, 0.1),
          glassMaterial(),
        );
        win.position.set(
          -wallW / 2 + spacing * (w + 1),
          FLOOR_H / 2 + 0.12,
          frontZ + 0.06,
        );
        group.add(win);
      }

      // Aksen kuning CAT di tepi depan slab lantai atas, sepenuhnya di luar
      // bidang slab agar tidak bertumpuk.
      if (index > 0) {
        const accent = new THREE.Mesh(
          new THREE.BoxGeometry(SLAB_W + 0.04, 0.14, 0.12),
          accentMaterial(),
        );
        accent.position.set(0, -0.02, SLAB_D / 2 + 0.07);
        group.add(accent);
      }

      // Atap pelat lantai teratas.
      if (index === FLOORS - 1) {
        const roof = new THREE.Mesh(
          new THREE.BoxGeometry(SLAB_W, 0.3, SLAB_D),
          slabMaterial(),
        );
        roof.position.set(0, FLOOR_H, 0);
        group.add(roof);
      }

      buildingRoot.add(group);
      // Tahap: lantai 1 selesai sebelum tahap "Lantai 1" (0,25), dst.
      const from = 0.04 + index * 0.24;
      this.stages.push({ group, from, to: from + 0.18 });
    }

    // Rumah tangga atap (menara kecil) muncul paling akhir sebagai penanda
    // "sistem" di dalam bangunan. Berdiri di atas atap, bukan menembus massa.
    const roofUnit = new THREE.Group();
    roofUnit.position.set(-3.4, FLOOR_H * FLOORS + FOUNDATION_H + 0.15, -2.2);
    const unitBox = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 1.6, 1.9),
      new THREE.MeshLambertMaterial({ color: COLOR.roofUnit }),
    );
    unitBox.position.y = 0.8;
    roofUnit.add(unitBox);
    const unitCap = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.16, 2.1),
      new THREE.MeshLambertMaterial({ color: COLOR.slab }),
    );
    unitCap.position.y = 1.68;
    roofUnit.add(unitCap);
    scene.add(roofUnit);
    this.stages.push({ group: roofUnit, from: 0.8, to: 0.95 });
  }

  /** Terapkan `progress` 0..1: skala pertumbuhan per tahap + posisi kamera. */
  update(progress: number): void {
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
      const vFov = (camera.fov * Math.PI) / 180;
      const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
      const halfMin = Math.min(vFov, hFov) / 2;
      const radius = 9.8;
      const distance = (radius / Math.max(0.2, Math.sin(halfMin))) * 1.03;

      // Rentang sudut dijaga di sisi depan (+z) agar muka berjendela selalu
      // terlihat di semua tahap, sambil tetap terasa mengorbit.
      const angle = 0.55 + this.progress * 1.5;
      const elevation = ((24 - this.progress * 7) * Math.PI) / 180;
      // Target naik bertahap mengikuti tinggi bangunan yang sedang tumbuh.
      const targetY = 1.8 + this.progress * 3.2;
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
      lineMat.opacity = 0.75 - this.progress * 0.45;
    }

    this.scheduleRender();
  }

  private scheduleRender(): void {
    if (this.rafId !== null || this.disposed) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      if (this.disposed) return;
      if (this.scene && this.camera) {
        this.renderer?.render(this.scene, this.camera);
      }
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
    const width = this.host.clientWidth || 1;
    const height = this.host.clientHeight || 1;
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
    const context = c.getContext('2d');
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
    ctx.fillStyle = '#f3f1ea';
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
    poly([[-11, 0.01, -11], [11, 0.01, -11], [11, 0.01, 11], [-11, 0.01, 11]], '#efe9d6');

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
      top: '#d3cfc2',
      right: '#b5b1a4',
      front: '#c2beb0',
    });

    for (let index = 0; index < FLOORS; index += 1) {
      const from = 0.04 + index * 0.24;
      const t = Math.max(0, Math.min(1, (progress - from) / 0.18));
      if (t <= 0.001) continue;
      const base = FOUNDATION_H + index * FLOOR_H;
      const inset = index === 0 ? 0 : index * 0.7;
      // Slab gelap.
      drawBox(base, 0.32, SLAB_W, SLAB_D, {
        top: '#3d3d39',
        right: '#242422',
        front: '#2d2d2a',
      });
      // Dinding (tumbuh dari slab).
      const wallBase = base + 0.2;
      const wallHeight = (FLOOR_H - 0.42) * t;
      drawBox(wallBase, wallHeight, SLAB_W - inset, SLAB_D - inset, {
        top: '#e4e1d8',
        right: '#cbc7bd',
        front: '#dbd8ce',
      });
      // Jendela sederhana di muka depan (hanya saat dinding cukup tinggi).
      if (t > 0.55) {
        const frontZ = (SLAB_D - inset) / 2;
        const wallW = SLAB_W - inset;
        const spacing = wallW / 5;
        for (let w = 0; w < 4; w += 1) {
          const wx = -wallW / 2 + spacing * (w + 1);
          const y0 = wallBase + 0.55 * t;
          const y1 = y0 + 1.15 * t;
          poly(
            [
              [wx - 0.62, y0, frontZ + 0.002],
              [wx + 0.62, y0, frontZ + 0.002],
              [wx + 0.62, y1, frontZ + 0.002],
              [wx - 0.62, y1, frontZ + 0.002],
            ],
            '#8195ad',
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
        if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
        else material?.dispose();
      });
    }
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
