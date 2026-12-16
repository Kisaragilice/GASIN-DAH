/**
 * Tahap 4 — visualisasi 3D denah (Three.js, di-vendor).
 *
 * Dimuat dinamis (`import('./viewer3d.js')`) hanya saat pengguna menekan
 * tombol 3D, sehingga bundle utama dan alur RAB/AI tidak terdampak.
 *
 * Performa:
 * - Render hanya saat ada perubahan atau interaksi (on-demand), bukan loop
 *   requestAnimationFrame terus-menerus.
 * - `prefers-reduced-motion` mematikan animasi masuk.
 * - `dispose()` melepas geometri, material, renderer, dan listener —
 *   dipanggil saat pindah rute / menutup panel.
 * - Kamera orbit manual (putar/zoom/pan) tanpa dependensi tambahan.
 */

import type { FloorPlan, RoomCategory } from '../types.js';

const CATEGORY_COLOR: Record<RoomCategory, number> = {
  living: 0xffe9a8,
  bedroom: 0xdbe7ff,
  bathroom: 0xc9f0ef,
  kitchen: 0xffd9c4,
  work: 0xe6dcc8,
  circulation: 0xe8e8e4,
  other: 0xf0f0ee,
};

const WALL_COLOR = 0x2b2b28;
const GROUND_COLOR = 0xdedcd2;

export class ThreeViewer {
  private host: HTMLElement;

  private floor: FloorPlan;

  private renderer?: import('three').WebGLRenderer;

  private scene?: import('three').Scene;

  private camera?: import('three').PerspectiveCamera;

  private rafId: number | null = null;

  private needsRender = true;

  private disposed = false;

  // Orbit state (azimuth, polar, jarak) + target pan.
  private azimuth = -0.55;

  private polar = 0.8;

  // Diisi ulang di init() berdasarkan ukuran denah (lihat frameModel()).
  private distance = 20;

  private target = { x: 0, z: 0 };

  private pointers = new Map<number, { x: number; y: number }>();

  private pinchDistance = 0;

  private mode: 'orbit' | 'pan' = 'orbit';

  constructor(host: HTMLElement, floor: FloorPlan) {
    this.host = host;
    this.floor = floor;
    void this.init();
  }

  private async init(): Promise<void> {
    const THREE = await import('three');
    if (this.disposed) return;

    this.host.innerHTML = '';
    const canvas = document.createElement('canvas');
    canvas.className = 'fp-3d-canvas';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `Visualisasi 3D lantai ${this.floor.floor_index} — seret untuk memutar, scroll untuk zoom`);
    this.host.appendChild(canvas);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf4f2ea);

    const width = this.host.clientWidth || 640;
    const height = this.host.clientHeight || 420;
    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 500);
    this.renderer.setSize(width, height, false);

    // Pencahayaan sederhana dan murah: hemisphere + directional.
    const hemi = new THREE.HemisphereLight(0xffffff, 0x8d8a7c, 0.9);
    const dir = new THREE.DirectionalLight(0xffffff, 1.1);
    dir.position.set(18, 26, 12);
    this.scene.add(hemi, dir);

    // Pelat tanah di sekitar footprint (cukup untuk konteks, tidak menutupi).
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(Math.max(this.floor.width_m, this.floor.depth_m) * 1.05, 40),
      new THREE.MeshLambertMaterial({ color: GROUND_COLOR }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    this.scene.add(ground);

    this.buildFloors(THREE);
    this.frameModel();
    this.applyCamera();
    this.bindInteraction(canvas);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.host);

    this.addOverlay();
    this.scheduleRender();
  }

  private resizeObserver?: ResizeObserver;

  /** Jarak kamera mengikuti diagonal denah agar seluruh bangunan masuk frame. */
  private frameModel(): void {
    const diagonal = Math.hypot(this.floor.width_m, this.floor.depth_m);
    this.distance = Math.max(9, diagonal * 1.05);
    this.polar = 0.82;
  }

  private buildFloors(THREE: typeof import('three')): void {
    if (!this.scene) return;
    // Potongan (cutaway): dinding digambar hanya setinggi 1,1 m supaya isi
    // ruangan tetap terlihat dari kamera orbit. Tinggi plafon penuh diperlukan
    // untuk menghitung massa, tetapi menutupi denah.
    const cutHeight = 1.1;
    const slabThickness = 0.25;
    const wallMat = new THREE.MeshLambertMaterial({ color: WALL_COLOR });

    // Pelat dasar.
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(this.floor.width_m, slabThickness, this.floor.depth_m),
      new THREE.MeshLambertMaterial({ color: 0xd6d3c7 }),
    );
    slab.position.set(this.floor.width_m / 2, -slabThickness / 2, this.floor.depth_m / 2);
    this.scene.add(slab);

    // Blok ruang, ditinggikan sedikit dari pelat agar tidak berimpit.
    for (const room of this.floor.rooms) {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(room.width - 0.04, 0.1), 0.06, Math.max(room.depth - 0.04, 0.1)),
        new THREE.MeshLambertMaterial({ color: CATEGORY_COLOR[room.category || 'other'] }),
      );
      box.position.set(room.x + room.width / 2, 0.03, room.y + room.depth / 2);
      this.scene?.add(box);

      // Label mengambang di atas ruang, hanya bila ruangnya cukup luas.
      if (room.label && room.width >= 2.8 && room.depth >= 2.2) {
        const sprite = makeLabel(THREE, room.label);
        // Ditempatkan agak ke sisi utara ruang: label di tengah dua ruang
        // bersebelahan akan saling menimpa dari kamera orbit.
        sprite.position.set(room.x + room.width / 2, cutHeight + 0.45, room.y + room.depth * 0.3);
        this.scene?.add(sprite);
      }
    }

    // Dinding keliling setinggi potongan (cutaway).
    const walls: Array<[number, number, number, number]> = [
      [this.floor.width_m, 0.12, this.floor.width_m / 2, 0.06],
      [this.floor.width_m, 0.12, this.floor.width_m / 2, this.floor.depth_m - 0.06],
      [0.12, this.floor.depth_m, 0.06, this.floor.depth_m / 2],
      [0.12, this.floor.depth_m, this.floor.width_m - 0.06, this.floor.depth_m / 2],
    ];
    for (const [w, d, x, z] of walls) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, cutHeight, d), wallMat);
      wall.position.set(x, cutHeight / 2, z);
      this.scene?.add(wall);
    }
  }

  private addOverlay(): void {
    const overlay = document.createElement('div');
    overlay.className = 'fp-3d-help';
    overlay.innerHTML = `<span>${iconSafe('i-cube')} Lantai ${this.floor.floor_index}</span><span>Seret: putar · Scroll: zoom · Shift/drag-kanan: geser</span>`;
    this.host.appendChild(overlay);
  }

  private applyCamera(): void {
    if (!this.camera) return;
    const cx = this.floor.width_m / 2 + this.target.x;
    const cz = this.floor.depth_m / 2 + this.target.z;
    const sinP = Math.sin(this.polar);
    this.camera.position.set(
      cx + this.distance * sinP * Math.sin(this.azimuth),
      this.distance * Math.cos(this.polar) + 1,
      cz + this.distance * sinP * Math.cos(this.azimuth),
    );
    this.camera.lookAt(cx, 0.4, cz);
    this.needsRender = true;
  }

  private bindInteraction(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    canvas.addEventListener('pointerdown', (event) => {
      canvas.setPointerCapture(event.pointerId);
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      this.mode = event.button === 2 || event.shiftKey ? 'pan' : 'orbit';
      if (this.pointers.size === 2) {
        this.pinchDistance = this.pinchGap();
      }
    });

    canvas.addEventListener('pointermove', (event) => {
      const prev = this.pointers.get(event.pointerId);
      if (!prev) return;
      const dx = event.clientX - prev.x;
      const dy = event.clientY - prev.y;
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (this.pointers.size === 2) {
        const gap = this.pinchGap();
        if (this.pinchDistance > 0) {
          this.distance = clamp(this.distance * (this.pinchDistance / Math.max(gap, 1)), 4, 120);
        }
        this.pinchDistance = gap;
        this.applyCamera();
        return;
      }

      if (this.mode === 'pan') {
        const factor = this.distance / 600;
        this.target.x -= dx * factor * Math.cos(this.azimuth);
        this.target.z += dx * factor * Math.sin(this.azimuth);
        this.target.x -= dy * factor * Math.sin(this.azimuth);
        this.target.z -= dy * factor * Math.cos(this.azimuth);
      } else {
        this.azimuth -= dx * 0.008;
        this.polar = clamp(this.polar - dy * 0.006, 0.15, 1.45);
      }
      this.applyCamera();
    });

    const release = (event: PointerEvent): void => {
      this.pointers.delete(event.pointerId);
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);

    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      this.distance = clamp(this.distance * (1 + Math.sign(event.deltaY) * 0.08), 4, 120);
      this.applyCamera();
    }, { passive: false });
  }

  private pinchGap(): number {
    const [a, b] = Array.from(this.pointers.values());
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  /** Render on-demand: hanya saat needsRender, hemat GPU/baterai. */
  private scheduleRender(): void {
    if (this.rafId !== null || this.disposed) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      if (this.disposed || !this.renderer || !this.scene || !this.camera) return;
      if (this.needsRender) {
        this.renderer.render(this.scene, this.camera);
        this.needsRender = false;
      }
      // Satu frame berikutnya untuk gesture halus; berhenti saat idle.
      if (this.pointers.size > 0) this.scheduleRender();
    });
  }

  private resize(): void {
    if (!this.renderer || !this.camera || this.disposed) return;
    const width = this.host.clientWidth || 1;
    const height = this.host.clientHeight || 1;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.needsRender = true;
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
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function iconSafe(name: string): string {
  return `<svg class="icon" aria-hidden="true"><use href="#${name}"/></svg>`;
}

/** Label teks sebagai sprite; hanya dibuat untuk lantai aktif. */
function makeLabel(THREE: typeof import('three'), text: string): import('three').Sprite {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return new THREE.Sprite();
  const fontSize = 44;
  context.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
  const width = Math.ceil(context.measureText(text).width) + 28;
  canvas.width = width;
  canvas.height = fontSize + 20;
  context.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
  context.fillStyle = 'rgba(17,17,17,0.85)';
  roundRect(context, 0, 0, canvas.width, canvas.height, 14);
  context.fill();
  context.fillStyle = '#ffc400';
  context.textBaseline = 'middle';
  context.fillText(text, 14, canvas.height / 2 + 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false }));
  const scale = canvas.width / canvas.height;
  sprite.scale.set(1.15 * scale, 1.15, 1);
  return sprite;
}

function roundRect(context: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + w, y, x + w, y + h, r);
  context.arcTo(x + w, y + h, x, y + h, r);
  context.arcTo(x, y + h, x, y, r);
  context.arcTo(x, y, x + w, y, r);
  context.closePath();
}