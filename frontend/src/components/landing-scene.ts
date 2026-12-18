/**
 * Landing — denah 3D interaktif yang bergerak mengikuti scroll.
 *
 * Konsep: bangunan tumbuh dari lahan kosong. Kamera mengorbit, denah lahan
 * muncul, lalu lantai demi lantai naik sementara pengguna menggulir (di-drive
 * oleh ScrollTrigger scrub di `landing.ts`, bukan loop internal). Bentuk rumah
 * provokatif deskriptif: tapak 12 × 10 m, 3 lantai, dengan massa bertingkat —
 * bukan rendering teknis, hanya visual penanda produk.
 *
 * Performa & kebersihan:
 * - Di-impor dinamis (`import()`), sehingga Three.js tetap chunk terpisah dan
 *   bundle utama tidak menanggungnya.
 * - Render on-demand: satu frame hanya saat `update(progress)` dipanggil atau
 *   saat ukuran berubah, bukan requestAnimationFrame terus-menerus.
 * - `dispose()` melepas geometri, material, renderer, dan ResizeObserver.
 * - `prefers-reduced-motion` membuat pemanggil tidak memasang scene ini sama
 *   sekali (lihat `landing.ts`); modul ini sendiri tetap defensive.
 */

const COLOR = {
  sky: 0xf3f1ea,
  ground: 0xe7e4d8,
  parcel: 0xefe9d6,
  line: 0x8f8a74,
  slab: 0x2b2b28,
  wall: 0xf0ede4,
  glass: 0x9aa7b8,
  accent: 0xffc400,
  core: 0xb9b4a4,
};

export class LandingScene {
  private host: HTMLElement;

  private renderer?: import('three').WebGLRenderer;

  private scene?: import('three').Scene;

  private camera?: import('three').PerspectiveCamera;

  private resizeObserver?: ResizeObserver;

  private rafId: number | null = null;

  private disposed = false;

  private ready = false;

  /** Progres normalisasi 0..1; di-set dari luar (ScrollTrigger scrub). */
  private progress = 0;

  /** Elemen yang opacity/terkait progresnya dihitung per tahap. */
  private stages: Array<{ group: import('three').Group; from: number; to: number; baseY: number }> = [];

  private parcelLines?: import('three').LineSegments;

  private orbitRadius = 26;

  constructor(host: HTMLElement) {
    this.host = host;
    void this.init();
  }

  /** true setelah scene siap; pemanggil boleh menunggu ini sebelum scrub. */
  isReady(): boolean {
    return this.ready;
  }

  private async init(): Promise<void> {
    const THREE = await import('three');
    if (this.disposed) return;

    this.host.innerHTML = '';
    const canvas = document.createElement('canvas');
    canvas.className = 'land3d-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    this.host.appendChild(canvas);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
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
    this.frame();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.host);
    this.ready = true;
    // Frame awal agar lahan terlihat sebelum scroll pertama.
    this.update(this.progress);
  }

  /** Lahan + garis batas (parcel) yang menjadi alas cerita "tumbuh". */
  private buildParcel(THREE: typeof import('three'), scene: import('three').Scene): void {
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(34, 48),
      new THREE.MeshLambertMaterial({ color: COLOR.ground }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    scene.add(ground);

    const parcel = new THREE.Mesh(
      new THREE.CircleGeometry(15, 6),
      new THREE.MeshLambertMaterial({ color: COLOR.parcel }),
    );
    parcel.rotation.x = -Math.PI / 2;
    parcel.position.y = 0.0;
    scene.add(parcel);

    // Batas lahan digambar sebagai lingkaran heksagon tipis (LineSegments
    // dari EdgesGeometry) — murah dan terbaca sebagai "site boundary".
    const ringGeometry = new THREE.EdgesGeometry(new THREE.CircleGeometry(13, 6), 1);
    const lines = new THREE.LineSegments(
      ringGeometry,
      new THREE.LineBasicMaterial({ color: COLOR.line }),
    );
    lines.rotation.x = -Math.PI / 2;
    lines.position.y = 0.03;
    scene.add(lines);
    this.parcelLines = lines;
  }

  /** Massa bangunan 3 lantai: tiap lantai = slab tipis + dinding + jendela. */
  private buildBuilding(THREE: typeof import('three'), scene: import('three').Scene): void {
    const floors = 3;
    const slabW = 12;
    const slabD = 10;
    const floorHeight = 3;
    // Offset vertikal per lantai; lantainya tumbuh berurutan dari tanah.
    const startY = 0.05;
    // Grup pembungkus: anak-anak lantai pada koordinat relatif; hanya grup
    // ini yang ikut transform saat tumbuh.
    const buildingRoot = new THREE.Group();
    buildingRoot.position.y = startY;
    scene.add(buildingRoot);

    for (let index = 0; index < floors; index += 1) {
      const group = new THREE.Group();
      // Koordinat relatif terhadap buildingRoot (titik asal di level tanah).
      const baseY = index * floorHeight;
      // Sedikit recede per lantai supaya siluet bertingkat terbaca.
      const inset = index === 0 ? 0 : index * 0.6;

      // Slab pelat lantai (tipis, gelap).
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(slabW, 0.35, slabD),
        new THREE.MeshLambertMaterial({ color: COLOR.slab }),
      );
      slab.position.set(0, baseY, 0);
      group.add(slab);

      // Dinding (kotak pelat dengan warna terang, sedikit mengecil).
      const walls = new THREE.Mesh(
        new THREE.BoxGeometry(slabW - inset, floorHeight - 0.4, slabD - inset),
        new THREE.MeshLambertMaterial({ color: COLOR.wall }),
      );
      walls.position.set(inset / 2, baseY + floorHeight / 2, inset / 2);
      group.add(walls);

      // Jendela: baris kotak biru-abu di sisi depan. Sekali per lantai.
      const windowCount = Math.max(2, 4 - index);
      for (let w = 0; w < windowCount; w += 1) {
        const win = new THREE.Mesh(
          new THREE.BoxGeometry(1.4, 1.2, 0.12),
          new THREE.MeshLambertMaterial({ color: COLOR.glass }),
        );
        const spacing = (slabW - inset) / (windowCount + 1);
        win.position.set(-((slabW - inset) / 2) + spacing * (w + 1) + inset / 2, baseY + floorHeight / 2, (slabD - inset) / 2 + 0.01);
        group.add(win);
      }

      // Aksen kuning CAT pada tepi slab lantai atas.
      if (index > 0) {
        const accent = new THREE.Mesh(
          new THREE.BoxGeometry(slabW, 0.12, 0.3),
          new THREE.MeshLambertMaterial({ color: COLOR.accent }),
        );
        accent.position.set(0, baseY - 0.05, slabD / 2 + 0.02);
        group.add(accent);
      }

      buildingRoot.add(group);
      // Tahap muncul bertahap: lantai 0 di progres 0.05-0.3, l1 0.35-0.6, l2 0.65-0.9.
      const from = 0.05 + index * 0.3;
      this.stages.push({ group, from, to: from + 0.25, baseY });
    }

    // Inti/services vertikal (menara kecil) yang muncul paling akhir sebagai
    // penanda "sistem" di dalam bangunan.
    const core = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, floors * floorHeight, 1.6),
      new THREE.MeshLambertMaterial({ color: COLOR.core }),
    );
    core.position.set(-slabW / 2 + 1.4, (floors * floorHeight) / 2, -slabD / 2 + 1.4);
    buildingRoot.add(core);
    this.stages.push({ group: core, from: 0.8, to: 1.0, baseY: core.position.y });
  }

  /** Jarak kamera mengikuti ukuran bangunan agar seluruhnya masuk frame. */
  private frame(): void {
    this.orbitRadius = 30;
  }

  /** Terapkan `progress` 0..1: opacity per tahap + posisi kamera. */
  update(progress: number): void {
    this.progress = Math.max(0, Math.min(1, progress));
    if (!this.ready || this.disposed) return;

    for (const stage of this.stages) {
      const { group, from, to } = stage;
      const span = to - from;
      const t = span <= 0 ? 1 : Math.max(0, Math.min(1, (this.progress - from) / span));
      // Grup tertekan scale.y dari 0 (masih di level parent) menuju 1 sehingga
      // tampak "menanjak" dari tanah.
      group.visible = t > 0.001;
      group.scale.y = Math.max(0.001, t);
      group.traverse((object) => {
        const mesh = object as import('three').Mesh;
        const material = mesh.material;
        if (!material) return;
        const mat = material as import('three').MeshLambertMaterial & { opacity?: number; transparent?: boolean };
        mat.transparent = true;
        mat.opacity = t;
      });
    }

    // Kamera mengorbit otomatis + zoom mendekat saat progres naik. Pada
    // viewport potret (mobile) aspect sempit membuat bangunan terpotong; jauhkan
    // kamera proporsional terhadap aspect agar seluruh massa masuk frame.
    const aspect = this.camera?.aspect || 1;
    const fit = Math.max(1, 1.2 / Math.max(aspect, 0.4));
    const angle = -0.6 + this.progress * Math.PI * 0.9;
    const distance = (this.orbitRadius - this.progress * 6) * fit;
    const height = 9 + this.progress * 4;
    this.camera?.position.set(
      Math.cos(angle) * distance,
      height,
      Math.sin(angle) * distance,
    );
    this.camera?.lookAt(0, 4 + this.progress * 2, 0);

    // Batas lahan memudar saat bangunan tumbuh penuh.
    if (this.parcelLines) {
      const lineMat = this.parcelLines.material as import('three').LineBasicMaterial & { opacity?: number; transparent?: boolean };
      lineMat.transparent = true;
      lineMat.opacity = 0.8 - this.progress * 0.5;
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
    if (this.disposed || !this.renderer || !this.camera) return;
    const width = this.host.clientWidth || 1;
    const height = this.host.clientHeight || 1;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.scheduleRender();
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
    this.renderer?.dispose();
    this.renderer = undefined;
    this.scene = undefined;
    this.camera = undefined;
    this.ready = false;
  }
}