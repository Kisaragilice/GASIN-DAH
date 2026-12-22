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

import type { FloorPlan, FloorRoom, RoomCategory } from '../types.js';
import { escapeHtml, formatNumber } from '../utils.js';

const CATEGORY_COLOR: Record<RoomCategory, number> = {
  living: 0xffe9a8,
  bedroom: 0xdbe7ff,
  bathroom: 0xc9f0ef,
  kitchen: 0xffd9c4,
  work: 0xe6dcc8,
  circulation: 0xe8e8e4,
  other: 0xf0f0ee,
};

/** Nama kategori selaras legend denah 2D (floorplan.ts CATEGORY_META). */
const CATEGORY_NAME: Record<RoomCategory, string> = {
  living: 'Publik',
  bedroom: 'Privat',
  bathroom: 'Basah',
  kitchen: 'Servis',
  work: 'Kerja',
  circulation: 'Sirkulasi',
  other: 'Lain',
};

const WALL_COLOR = 0x2b2b28;
const GROUND_COLOR = 0xdedcd2;
/** Warna opa (desaturasi ke arah latar) untuk lantai non-aktif — pengganti transparansi. */
const INACTIVE_SLAB = 0xe3e1d8;
const INACTIVE_WALL = 0x9c9a90;
const INACTIVE_ROOM_MIX = 0.6;
const EDGE_COLOR = 0x2b2b2b;

/** Massa ruang + referensinya, dipakai untuk hover/klik via Raycaster. */
interface RoomMeshEntry {
  mesh: import('three').Mesh;
  material: import('three').MeshStandardMaterial;
  baseColor: number;
  room: FloorRoom;
}

export class ThreeViewer {
  private host: HTMLElement;

  private floors: FloorPlan[];

  private activeIndex: number;

  private active: FloorPlan;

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

  /** Tinggi plafon lantai aktif; dipakai untuk menumpuk massa 3D. */
  private storeyHeight = 3;

  private target = { x: 0, z: 0 };

  private pointers = new Map<number, { x: number; y: number }>();

  private pinchDistance = 0;

  private mode: 'orbit' | 'pan' = 'orbit';

  /** Pelat ruang lantai aktif, daftar target raycast hover/klik. */
  private roomMeshes: RoomMeshEntry[] = [];

  private raycaster?: import('three').Raycaster;

  private tooltip?: HTMLElement;

  private hoverEntry: RoomMeshEntry | null = null;

  private pinnedEntry: RoomMeshEntry | null = null;

  /** Kecepatan sudut (rad/frame) untuk inertia setelah lepas drag. */
  private velocity = { azimuth: 0, polar: 0 };

  private lastFrameTime: number | null = null;

  private dragDistance = 0;

  /** Namespace Three.js dari impor dinamis (dipakai Raycaster/Vector2). */
  private threeNs?: typeof import('three');

  /** Melepas listener interaksi; diisi di bindInteraction, dipakai dispose(). */
  private detachInteraction?: () => void;

  /**
   * @param floors semua lantai proyek (urutan `floor_index` menaik)
   * @param activeIndex lantai yang dipilih di tab Denah
   */
  constructor(host: HTMLElement, floors: FloorPlan[], activeIndex = 0) {
    this.host = host;
    this.floors = floors.length ? floors : [];
    this.activeIndex = Math.min(Math.max(activeIndex, 0), Math.max(this.floors.length - 1, 0));
    this.active = this.floors[this.activeIndex];
    this.storeyHeight = Number(this.active?.ceiling_height_m) || 3;
    void this.init();
  }

  private async init(): Promise<void> {
    const THREE = await import('three');
    if (this.disposed) return;
    this.threeNs = THREE;

    if (!this.active) {
      this.host.innerHTML = '';
      return;
    }

    this.host.innerHTML = '';
    const canvas = document.createElement('canvas');
    canvas.className = 'fp-3d-canvas';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute(
      'aria-label',
      `Visualisasi 3D bangunan ${this.floors.length} lantai — Seret untuk memutar, gulir untuk zoom, klik ruang untuk detail`,
    );
    this.host.appendChild(canvas);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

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
      new THREE.CircleGeometry(Math.max(this.active.width_m, this.active.depth_m) * 1.35, 48),
      new THREE.MeshLambertMaterial({ color: GROUND_COLOR }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    this.scene.add(ground);

    this.buildStoreys(THREE);
    this.frameModel();
    this.applyCamera();
    this.bindInteraction(canvas);
    this.createTooltip();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.host);

    this.addOverlay();
    this.scheduleRender();
  }

  private resizeObserver?: ResizeObserver;

  /** Jarak kamera mengikuti diagonal + tinggi bangunan agar semuanya masuk frame. */
  private frameModel(): void {
    const diagonal = Math.hypot(this.active.width_m, this.active.depth_m);
    const stack = this.storeyHeight * Math.max(this.floors.length, 1);
    this.distance = Math.max(9, (diagonal + stack) * 1.05);
    this.polar = 0.82;
  }

  /**
   * Bangun seluruh lantai sebagai massa berlapis.
   *
   * Sebelumnya hanya lantai aktif digambar sebagai pelat 6 cm + dinding
   * cutaway 1,1 m, jadi bangunan 2 lantai tampak seperti satu lantai datar dan
   * ruang di luar batas tidak terlihat jelas. Sekarang setiap lantai mendapat
   * massa setinggi plafonnya (potongan 45%) sehingga jumlah lantai terbaca,
   * lantai aktif dinaikkan opasitasnya, dan ruang yang keluar batas dibuang
   * agar tidak melayang di luar pelat.
   */
  private buildStoreys(THREE: typeof import('three')): void {
    if (!this.scene) return;
    const cutHeight = 1.1;
    const slabThickness = 0.25;

    this.floors.forEach((floor, index) => {
      const isActive = index === this.activeIndex;
      // Fondasi bangunan di 0; tiap lantai bertumpuk setinggi plafonnya.
      let baseY = 0;
      for (let below = 0; below < index; below += 1) {
        baseY += Number(this.floors[below].ceiling_height_m) || 3;
      }
      const ceiling = Number(floor.ceiling_height_m) || 3;
      const storeyHeight = Math.max(cutHeight, ceiling * 0.45);

      const width = floor.width_m;
      const depth = floor.depth_m;

      // Pelat lantai — MaterialStandard + tone mapping; lantai non-aktif opa
      // (desaturasi), bukan transparan, agar tidak ada artefak urutan transparan.
      const slabMat = new THREE.MeshStandardMaterial({
        color: isActive ? 0xd6d3c7 : INACTIVE_SLAB,
        roughness: 0.9,
        metalness: 0,
      });
      const slabGeometry = new THREE.BoxGeometry(width, slabThickness, depth);
      const slab = new THREE.Mesh(slabGeometry, slabMat);
      slab.position.set(width / 2, baseY - slabThickness / 2, depth / 2);
      this.scene?.add(slab);
      addEdges(THREE, this.scene!, slabGeometry, slab.position);

      // Ruang: hanya yang benar-benar berada di dalam tapak lantai ini.
      for (const room of floor.rooms) {
        if (room.x < -0.01 || room.y < -0.01) continue;
        if (room.x + room.width > width + 0.05) continue;
        if (room.y + room.depth > depth + 0.05) continue;
        const baseColor = isActive
          ? CATEGORY_COLOR[room.category || 'other']
          : mixHex(CATEGORY_COLOR[room.category || 'other'], INACTIVE_SLAB, INACTIVE_ROOM_MIX);
        const boxMat = new THREE.MeshStandardMaterial({
          color: baseColor,
          roughness: 0.82,
          metalness: 0.02,
        });
        const boxGeometry = new THREE.BoxGeometry(
          Math.max(room.width - 0.06, 0.1),
          0.06,
          Math.max(room.depth - 0.06, 0.1),
        );
        const box = new THREE.Mesh(boxGeometry, boxMat);
        box.position.set(room.x + room.width / 2, baseY + 0.03, room.y + room.depth / 2);
        this.scene?.add(box);
        if (isActive) this.roomMeshes.push({ mesh: box, material: boxMat, baseColor, room });
        else addEdges(THREE, this.scene!, boxGeometry, box.position, 0.22);

        if (isActive && room.label && room.width >= 2.8 && room.depth >= 2.2) {
          const sprite = makeLabel(THREE, room.label);
          sprite.position.set(room.x + room.width / 2, baseY + storeyHeight + 0.35, room.y + room.depth * 0.3);
          this.scene?.add(sprite);
        }
      }

      // Dinding keliling potongan; lantai non-aktif memakai warna gelap-opacity
      // (tetap opa) agar massa bangunan tetap terbaca tanpa artefak transparan.
      const wallMat = new THREE.MeshStandardMaterial({
        color: isActive ? WALL_COLOR : INACTIVE_WALL,
        roughness: 0.75,
        metalness: 0.05,
      });
      const walls: Array<[number, number, number, number]> = [
        [width, 0.12, width / 2, 0.06],
        [width, 0.12, width / 2, depth - 0.06],
        [0.12, depth, 0.06, depth / 2],
        [0.12, depth, width - 0.06, depth / 2],
      ];
      for (const [w, d, x, z] of walls) {
        const wallGeometry = new THREE.BoxGeometry(w, storeyHeight, d);
        const wall = new THREE.Mesh(wallGeometry, wallMat);
        wall.position.set(x, baseY + storeyHeight / 2, z);
        this.scene?.add(wall);
        addEdges(THREE, this.scene!, wallGeometry, wall.position);
      }
    });
  }

  private addOverlay(): void {
    const overlay = document.createElement('div');
    overlay.className = 'fp-3d-help';
    const activeLabel = `Lantai ${this.active.floor_index} dari ${this.floors.length}`;
    overlay.innerHTML = `<span>${iconSafe('i-cube')} ${activeLabel}</span><span>Seret: putar · Scroll: zoom · Shift/drag-kanan: geser</span>`;
    this.host.appendChild(overlay);
  }

  private applyCamera(): void {
    if (!this.camera) return;
    const cx = this.active.width_m / 2 + this.target.x;
    const cz = this.active.depth_m / 2 + this.target.z;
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
    const onContextMenu = (event: Event): void => event.preventDefault();
    canvas.addEventListener('contextmenu', onContextMenu);

    const onPointerDown = (event: PointerEvent): void => {
      canvas.setPointerCapture(event.pointerId);
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      this.mode = event.button === 2 || event.shiftKey ? 'pan' : 'orbit';
      this.velocity.azimuth = 0;
      this.velocity.polar = 0;
      this.dragDistance = 0;
      if (this.pointers.size === 2) {
        this.pinchDistance = this.pinchGap();
      }
    };

    const onPointerMove = (event: PointerEvent): void => {
      const prev = this.pointers.get(event.pointerId);
      if (!prev) {
        this.updateHover(event);
        return;
      }
      const dx = event.clientX - prev.x;
      const dy = event.clientY - prev.y;
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      this.dragDistance += Math.abs(dx) + Math.abs(dy);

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
        const stepAz = -dx * 0.008;
        const stepPolar = clamp(this.polar - dy * 0.006, 0.15, 1.45) - this.polar;
        this.azimuth += stepAz;
        this.polar += stepPolar;
        // Simpan kecepatan per frame terakhir untuk inertia saat pointer dilepas.
        this.velocity.azimuth = stepAz;
        this.velocity.polar = stepPolar;
      }
      this.applyCamera();
    };

    const release = (event: PointerEvent): void => {
      this.pointers.delete(event.pointerId);
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      // Tap singkat = klik pilih ruang; drag panjang = hanya orbit.
      if (event.type === 'pointerup' && event.button === 0 && this.dragDistance < 6) {
        this.handlePick(event);
      }
      this.dragDistance = 0;
    };

    const onPointerLeave = (): void => {
      this.setHover(null);
      this.canvasCursor(false);
    };

    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      this.distance = clamp(this.distance * (1 + Math.sign(event.deltaY) * 0.08), 4, 120);
      this.applyCamera();
      this.scheduleRender();
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    this.detachInteraction = () => {
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', release);
      canvas.removeEventListener('pointercancel', release);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('wheel', onWheel);
    };
  }

  /** Raycast posisi kursor terhadap pelat ruang lantai aktif. */
  private pickRoom(event: PointerEvent): RoomMeshEntry | null {
    const THREE = this.threeNs;
    if (!THREE || !this.camera || !this.roomMeshes.length) return null;
    const rect = this.renderer?.domElement.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return null;
    const coords = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -(((event.clientY - rect.top) / rect.height) * 2 - 1),
    );
    if (!this.raycaster) this.raycaster = new THREE.Raycaster();
    this.raycaster.setFromCamera(coords, this.camera);
    const hits = this.raycaster.intersectObjects(
      this.roomMeshes.map((entry) => entry.mesh),
      false,
    );
    if (!hits.length) return null;
    return this.roomMeshes.find((entry) => entry.mesh === hits[0].object) ?? null;
  }

  private updateHover(event: PointerEvent): void {
    const entry = this.pickRoom(event);
    this.setHover(entry);
    this.canvasCursor(Boolean(entry));
  }

  /** Klik: pilih ruang (tooltip menempel), klik ruang kosong = lepas pilihan. */
  private handlePick(event: PointerEvent): void {
    const entry = this.pickRoom(event);
    if (entry) {
      this.setPinned(entry);
      this.showTooltip(entry, event);
    } else if (this.pinnedEntry) {
      this.setPinned(null);
      this.hideTooltip();
    }
  }

  private canvasCursor(hovering: boolean): void {
    if (this.renderer) this.renderer.domElement.style.cursor = hovering ? 'pointer' : 'grab';
  }

  private setHover(entry: RoomMeshEntry | null): void {
    if (this.hoverEntry === entry) return;
    const previous = this.hoverEntry;
    this.hoverEntry = entry;
    if (previous && previous !== this.pinnedEntry) applyRoomHighlight(previous, false);
    if (entry && entry !== this.pinnedEntry) applyRoomHighlight(entry, true);
    this.needsRender = true;
    this.scheduleRender();
  }

  private setPinned(entry: RoomMeshEntry | null): void {
    const previous = this.pinnedEntry;
    this.pinnedEntry = entry;
    if (previous && previous !== this.hoverEntry) applyRoomHighlight(previous, false);
    if (entry) applyRoomHighlight(entry, true);
    this.needsRender = true;
    this.scheduleRender();
  }

  private createTooltip(): void {
    const tip = document.createElement('div');
    tip.className = 'viewer3d-tip';
    tip.style.display = 'none';
    this.host.style.position = 'relative';
    this.host.appendChild(tip);
    this.tooltip = tip;
  }

  /** Tooltip di dalam host viewer, mengikuti kursor (hover) atau posisi klik (pin). */
  private showTooltip(entry: RoomMeshEntry, event: PointerEvent): void {
    if (!this.tooltip) return;
    const name = entry.room.label || entry.room.key;
    const category = CATEGORY_NAME[entry.room.category || 'other'];
    this.tooltip.innerHTML =
      `<strong>${escapeHtml(name)}</strong>` +
      `<span>${formatNumber(entry.room.area, 1)} m² · ${escapeHtml(category)}</span>`;
    this.tooltip.style.display = 'block';
    const rect = this.host.getBoundingClientRect();
    const x = clamp(event.clientX - rect.left + 14, 6, Math.max(rect.width - this.tooltip.offsetWidth - 6, 6));
    const y = clamp(event.clientY - rect.top + 14, 6, Math.max(rect.height - this.tooltip.offsetHeight - 6, 6));
    this.tooltip.style.left = `${x}px`;
    this.tooltip.style.top = `${y}px`;
  }

  private hideTooltip(): void {
    if (this.tooltip) this.tooltip.style.display = 'none';
  }

  private pinchGap(): number {
    const [a, b] = Array.from(this.pointers.values());
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  /** Render on-demand: hanya saat needsRender, hemat GPU/baterai. */
  private scheduleRender(): void {
    if (this.rafId !== null || this.disposed) return;
    this.rafId = requestAnimationFrame((now) => {
      this.rafId = null;
      if (this.disposed || !this.renderer || !this.scene || !this.camera) return;

      // Inertia orbit: laju kecepatan meluruh eksponensial (~0,4 dtk) setelah
      // drag dilepas; berhenti saat kecepatan di bawah ambang atau saat drag.
      const elapsed = this.lastFrameTime === null ? 16 : Math.min(now - this.lastFrameTime, 100);
      this.lastFrameTime = now;
      if (this.pointers.size === 0 && (Math.abs(this.velocity.azimuth) > 1e-4 || Math.abs(this.velocity.polar) > 1e-4)) {
        const decay = Math.exp(-elapsed / 130);
        this.azimuth += this.velocity.azimuth * (elapsed / 16);
        this.polar = clamp(this.polar + this.velocity.polar * (elapsed / 16), 0.15, 1.45);
        this.velocity.azimuth *= decay;
        this.velocity.polar *= decay;
        if (Math.abs(this.velocity.azimuth) < 1e-4 && Math.abs(this.velocity.polar) < 1e-4) {
          this.velocity.azimuth = 0;
          this.velocity.polar = 0;
        }
        this.applyCamera();
      } else {
        this.velocity.azimuth = 0;
        this.velocity.polar = 0;
      }

      if (this.needsRender) {
        this.renderer.render(this.scene, this.camera);
        this.needsRender = false;
      }
      // Lanjutkan frame saat gesture aktif atau inertia masih berjalan.
      if (this.pointers.size > 0 || this.velocity.azimuth !== 0 || this.velocity.polar !== 0) {
        this.scheduleRender();
      } else {
        this.lastFrameTime = null;
      }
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
    this.rafId = null;
    // Lepas listener interaksi, tooltip, dan referensi pick yang tersisa.
    if (this.detachInteraction) this.detachInteraction();
    this.detachInteraction = undefined;
    if (this.tooltip) this.tooltip.remove();
    this.tooltip = undefined;
    this.roomMeshes = [];
    this.hoverEntry = null;
    this.pinnedEntry = null;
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

/**
 * Garis tepi tipis di sekeliling sebuah massa agar bentuk ruang/dinding terbaca
 * tanpa perlu shadow map (mahal) — cukup EdgesGeometry + LineSegments.
 */
function addEdges(
  THREE: typeof import('three'),
  scene: import('three').Scene,
  geometry: import('three').BufferGeometry,
  position: import('three').Vector3,
  opacity = 0.5,
): void {
  const lines = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry, 25),
    new THREE.LineBasicMaterial({ color: EDGE_COLOR, transparent: true, opacity }),
  );
  lines.position.set(position.x, position.y, position.z);
  scene.add(lines);
}

/** Mencampur dua warna hex dengan rasio t (0 = a, 1 = b). */
function mixHex(a: number, b: number, t: number): number {
  const mix = (shift: number): number => {
    const ca = (a >> shift) & 0xff;
    const cb = (b >> shift) & 0xff;
    return Math.round(ca + (cb - ca) * t) & 0xff;
  };
  return (mix(16) << 16) | (mix(8) << 8) | mix(0);
}

/** Menyorot ruang yang di-hover/dipilih dengan menaikkan kecerahan + emissive. */
function applyRoomHighlight(entry: RoomMeshEntry, highlighted: boolean): void {
  entry.material.color.set(highlighted ? mixHex(entry.baseColor, 0xffffff, 0.35) : entry.baseColor);
  entry.material.emissive.set(highlighted ? 0x4a3c00 : 0x000000);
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