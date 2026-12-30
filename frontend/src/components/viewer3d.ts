/**
 * Tahap 4 — visualisasi 3D denah (Three.js, di-vendor).
 *
 * Dimuat dinamis (`import('./viewer3d.js')`) hanya saat pengguna menekan
 * tombol 3D, sehingga bundle utama dan alur RAB/AI tidak terdampak.
 *
 * Perilaku:
 * - Hanya lantai yang sedang dipilih di tab Denah yang digambar (tidak
 *   menumpuk semua lantai), sehingga ruang dan partisi terbaca jelas.
 * - Ruang digambar sebagai pelat lantai berwarna + dinding partisi 3D
 *   (dinding luar lebih tebal, dinding antar-ruang lebih tipis) setinggi
 *   plafon lantai, tanpa plafon agar interior terlihat dari atas.
 * - Bangunan dan pelat tapak dipusatkan di titik nol sehingga komposisi
 *   selalu di tengah kanvas.
 * - Tekstur prosedural (lantai, dinding, beton, tapak) tanpa aset eksternal,
 *   plus pintu dan jendela dari bukaan Building Model deterministik yang
 *   sama dengan gambar kerja.
 * - Kamera orbit manual: drag kiri = putar, roda/pinch = zoom, drag kanan
 *   atau Shift+drag = geser (pan) sesuai skala layar.
 *
 * Performa:
 * - Render hanya saat ada perubahan atau interaksi (on-demand).
 * - `dispose()` melepas geometri, material, renderer, dan listener.
 */

import type { FloorOpening, FloorPlan, FloorRoom, RoomCategory } from '../types.js';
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

const WALL_COLOR = 0xf4f0e4;
const WALL_EXTERIOR_COLOR = 0xe6e1d2;
const SLAB_COLOR = 0xcfcabb;
const EDGE_COLOR = 0x2b2b2b;
const DOOR_COLOR = 0x9a6338;
const DOOR_FRAME_COLOR = 0x5c4630;
const WINDOW_FRAME_COLOR = 0x4f5559;
const WINDOW_GLASS_COLOR = 0x8ec5df;
const MIN_DISTANCE = 3;
const MAX_DISTANCE = 90;

/** Pelat ruang + referensinya, dipakai untuk hover/klik via Raycaster. */
interface RoomMeshEntry {
  mesh: import('three').Mesh;
  material: import('three').MeshStandardMaterial;
  baseColor: number;
  room: FloorRoom;
}

interface WallSegment {
  orient: 'h' | 'v';
  coord: number;
  a: number;
  b: number;
  exterior: boolean;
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

  // Orbit state (azimuth, polar, jarak) + target pan dalam koordinat dunia.
  private azimuth = -0.6;

  private polar = 0.92;

  private distance = 20;

  /** Titik fokus kamera (x,z) relatif terhadap pusat denah. */
  private target = { x: 0, z: 0 };

  private pointers = new Map<number, { x: number; y: number }>();

  private pinchDistance = 0;

  /** Faktor zoom terakhir agar gesture pinch Android tidak tumbuh eksponensial. */
  private pinchZoom = 1;

  private mode: 'orbit' | 'pan' = 'orbit';

  /** Pelat ruang lantai aktif, daftar target raycast hover/klik. */
  private roomMeshes: RoomMeshEntry[] = [];

  private raycaster?: import('three').Raycaster;

  private tooltip?: HTMLElement;

  private hoverEntry: RoomMeshEntry | null = null;

  private pinnedEntry: RoomMeshEntry | null = null;

  private dragDistance = 0;

  private wallHeight = 3;

  /** Namespace Three.js dari impor dinamis (dipakai Raycaster/Vector2). */
  private threeNs?: typeof import('three');

  /** Melepas listener interaksi; diisi di bindInteraction, dipakai dispose(). */
  private detachInteraction?: () => void;

  private resizeObserver?: ResizeObserver;

  /**
   * @param floors semua lantai proyek (urutan `floor_index` menaik)
   * @param activeIndex lantai yang dipilih di tab Denah
   */
  constructor(host: HTMLElement, floors: FloorPlan[], activeIndex = 0) {
    this.host = host;
    this.floors = floors.length ? floors : [];
    this.activeIndex = Math.min(Math.max(activeIndex, 0), Math.max(this.floors.length - 1, 0));
    this.active = this.floors[this.activeIndex];
    this.wallHeight = Math.max(2.2, Number(this.active?.ceiling_height_m) || 3);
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
      `Visualisasi 3D lantai ${this.active.floor_index} dengan dinding partisi ruang — seret untuk memutar, gulir untuk zoom, Shift atau klik kanan untuk menggeser, klik ruang untuk detail`,
    );
    this.host.appendChild(canvas);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf4f2ea);

    const width = this.host.clientWidth || 640;
    const height = this.host.clientHeight || 420;
    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 500);
    this.renderer.setSize(width, height, false);

    // Pencahayaan sederhana dan murah: hemisphere + directional.
    const hemi = new THREE.HemisphereLight(0xffffff, 0x8d8a7c, 1.0);
    const dir = new THREE.DirectionalLight(0xffffff, 0.95);
    dir.position.set(14, 24, 10);
    const fill = new THREE.DirectionalLight(0xffffff, 0.35);
    fill.position.set(-16, 12, -12);
    this.scene.add(hemi, dir, fill);

    // Alas diganti grid teknis satu-meter agar tidak terasa seperti tanah/lahan.
    // Bidang dan garis berada di titik pusat yang sama dengan bangunan.
    const gridPlotWidth = Number(this.active.width_m) || 10;
    const gridPlotDepth = Number(this.active.depth_m) || 8;
    const margin = 2;
    const gridWidth = gridPlotWidth + margin * 2;
    const gridDepth = gridPlotDepth + margin * 2;
    const gridBase = new THREE.Mesh(
      new THREE.PlaneGeometry(gridWidth, gridDepth),
      new THREE.MeshLambertMaterial({ color: 0xf8f7f2 }),
    );
    gridBase.rotation.x = -Math.PI / 2;
    gridBase.position.set(0, -0.24, 0);
    this.scene.add(gridBase);

    const gridGroup = new THREE.Group();
    gridGroup.position.set(0, -0.225, 0);
    const minor = new THREE.LineBasicMaterial({ color: 0xd4d0c5, transparent: true, opacity: 0.75 });
    const major = new THREE.LineBasicMaterial({ color: 0x99958a, transparent: true, opacity: 0.9 });
    const startX = -gridWidth / 2;
    const endX = gridWidth / 2;
    const startZ = -gridDepth / 2;
    const endZ = gridDepth / 2;
    for (let x = startX; x <= endX + 0.001; x += 1) {
      const majorLine = Math.abs(Math.round(x) - x) < 0.001 && Math.round(x) % 5 === 0;
      const geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(x, 0, startZ),
        new THREE.Vector3(x, 0, endZ),
      ]);
      gridGroup.add(new THREE.Line(geometry, majorLine ? major : minor));
    }
    for (let z = startZ; z <= endZ + 0.001; z += 1) {
      const majorLine = Math.abs(Math.round(z) - z) < 0.001 && Math.round(z) % 5 === 0;
      const geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(startX, 0, z),
        new THREE.Vector3(endX, 0, z),
      ]);
      gridGroup.add(new THREE.Line(geometry, majorLine ? major : minor));
    }
    this.scene.add(gridGroup);

    // Grup bangunan digeser setengah lebar/kedalaman agar pusat denah berada
    // di (0, 0); kamera, pan, dan pelat tanah memakai titik nol yang sama.
    const root = new THREE.Group();
    root.position.set(
      -(Number(this.active.width_m) || 10) / 2,
      0,
      -(Number(this.active.depth_m) || 8) / 2,
    );
    this.scene.add(root);
    this.buildFloor(THREE, root);
    this.frameModel();
    this.applyCamera();
    this.bindInteraction(canvas);
    this.createTooltip();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.host);

    this.addOverlay();
    this.scheduleRender();
  }

  /** Jarak kamera mengikuti ukuran tapak lantai agar seluruh ruang masuk frame. */
  private frameModel(): void {
    const diagonal = Math.hypot(this.active.width_m, this.active.depth_m);
    this.distance = Math.max(8, diagonal * 1.25);
    this.polar = 0.92;
    this.target = { x: 0, z: 0 };
  }

  /**
   * Bangun lantai aktif saja: pelat lantai, pelat warna tiap ruang, dinding
   * partisi 3D, pintu, dan jendela dari bukaan Building Model.
   * Semua geometri ditambahkan ke `root` yang sudah dipusatkan di (0, 0).
   */
  private buildFloor(THREE: typeof import('three'), root: import('three').Group): void {
    const width = Number(this.active.width_m) || 10;
    const depth = Number(this.active.depth_m) || 8;
    const slabThickness = 0.22;
    const floorTile = 0.04;
    const wallHeight = this.wallHeight;

    // Pelat lantai dengan tekstur beton halus.
    const slabMat = new THREE.MeshStandardMaterial({
      color: SLAB_COLOR,
      map: makeConcreteTexture(THREE, Math.max(1, width / 1.6), Math.max(1, depth / 1.6)),
      roughness: 0.92,
      metalness: 0,
    });
    const slabGeometry = new THREE.BoxGeometry(width, slabThickness, depth);
    const slab = new THREE.Mesh(slabGeometry, slabMat);
    const slabPosition = new THREE.Vector3(width / 2, -slabThickness / 2, depth / 2);
    slab.position.copy(slabPosition);
    root.add(slab);
    addEdges(THREE, root, slabGeometry, slabPosition, 0.35);

    // Ruang: pelat lantai berwarna + tekstur keramik + target raycast.
    const validRooms: FloorRoom[] = [];
    for (const room of this.active.rooms) {
      if (room.x < -0.01 || room.y < -0.01) continue;
      if (room.x + room.width > width + 0.05) continue;
      if (room.y + room.depth > depth + 0.05) continue;
      validRooms.push(room);

      const baseColor = CATEGORY_COLOR[room.category || 'other'];
      const boxMat = new THREE.MeshStandardMaterial({
        color: baseColor,
        map: makeTileTexture(
          THREE,
          Math.max(1, room.width / 0.6),
          Math.max(1, room.depth / 0.6),
          room.category === 'bathroom',
        ),
        roughness: 0.78,
        metalness: 0,
      });
      const boxGeometry = new THREE.BoxGeometry(
        Math.max(room.width - 0.02, 0.1),
        floorTile,
        Math.max(room.depth - 0.02, 0.1),
      );
      const box = new THREE.Mesh(boxGeometry, boxMat);
      const boxPosition = new THREE.Vector3(
        room.x + room.width / 2,
        floorTile / 2,
        room.y + room.depth / 2,
      );
      box.position.copy(boxPosition);
      root.add(box);
      this.roomMeshes.push({ mesh: box, material: boxMat, baseColor, room });

      if (room.label && room.width >= 2.4 && room.depth >= 2.0) {
        const sprite = makeLabel(THREE, room.label);
        sprite.position.set(room.x + room.width / 2, wallHeight + 0.35, room.y + room.depth / 2);
        root.add(sprite);
      }
    }

    // Dinding partisi: gabungkan sisi ruang menjadi segmen unik (sama seperti
    // generator denah 2D), lalu tebalkan sesuai jenis (luar / dalam).
    const walls = collectWallSegments(validRooms, width, depth);
    const exteriorT = 0.17;
    const interiorT = 0.1;

    for (const wall of walls) {
      const t = wall.exterior ? exteriorT : interiorT;
      const length = Math.max(wall.b - wall.a, 0.08) + t;
      const geometry = wall.orient === 'h'
        ? new THREE.BoxGeometry(length, wallHeight, t)
        : new THREE.BoxGeometry(t, wallHeight, length);
      const material = new THREE.MeshStandardMaterial({
        color: wall.exterior ? WALL_EXTERIOR_COLOR : WALL_COLOR,
        map: makeWallTexture(THREE, wall.exterior, length, wallHeight),
        roughness: wall.exterior ? 0.86 : 0.9,
        metalness: 0,
      });
      const mesh = new THREE.Mesh(geometry, material);
      const position = wall.orient === 'h'
        ? new THREE.Vector3((wall.a + wall.b) / 2, wallHeight / 2, wall.coord)
        : new THREE.Vector3(wall.coord, wallHeight / 2, (wall.a + wall.b) / 2);
      mesh.position.copy(position);
      root.add(mesh);
      addEdges(THREE, root, geometry, position, 0.42);
    }

    // Pintu & jendela: panel tipis di bidang dinding, memakai bukaan yang
    // diturunkan backend dari geometri ruang (sama dengan gambar kerja).
    const openings = this.active.openings;
    for (const door of openings?.doors || []) {
      addOpeningPanel(THREE, root, door, door.exterior ? exteriorT : interiorT, wallHeight);
    }
    for (const window of openings?.windows || []) {
      addOpeningPanel(THREE, root, window, window.exterior ? exteriorT : interiorT, wallHeight);
    }

    // Anak tangga 3D hanya dibuat pada ruang berlabel/berkunci tangga.
    // Ini ilustrasi vertikal skematik, bukan dimensi undakan DED.
    for (const room of validRooms) {
      if (/tangga|stair/i.test(`${room.label || ''} ${room.key || ''}`)) {
        addStaircase(THREE, root, room, wallHeight);
      }
    }
  }

  private addOverlay(): void {
    const overlay = document.createElement('div');
    overlay.className = 'fp-3d-help';
    const floorLabel = `Lantai ${this.active.floor_index} · dinding, pintu & jendela 3D`;
    const total = this.floors.length;
    const scope = total > 1 ? `hanya lantai ini (dari ${total})` : 'satu lantai';
    overlay.innerHTML =
      `<span>${iconSafe('i-cube')} ${floorLabel}</span>` +
      `<span>${scope} · Denah skematik — bukan gambar arsitektur atau DED</span>` +
      `<span>Seret kiri: putar · Roda: zoom · Seret kanan / Shift: geser</span>`;
    this.host.appendChild(overlay);
  }

  private applyCamera(): void {
    if (!this.camera) return;
    // Bangunan sudah dipusatkan di titik nol; target pan langsung koordinat dunia.
    const lookX = this.target.x;
    const lookZ = this.target.z;
    const lookY = Math.min(this.wallHeight * 0.42, 1.4);
    const sinP = Math.sin(this.polar);
    this.camera.position.set(
      lookX + this.distance * sinP * Math.sin(this.azimuth),
      lookY + this.distance * Math.cos(this.polar),
      lookZ + this.distance * sinP * Math.cos(this.azimuth),
    );
    this.camera.lookAt(lookX, lookY, lookZ);
    this.needsRender = true;
  }

  private bindInteraction(canvas: HTMLCanvasElement): void {
    const onContextMenu = (event: Event): void => event.preventDefault();
    canvas.addEventListener('contextmenu', onContextMenu);

    const onPointerDown = (event: PointerEvent): void => {
      event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.pointers.size === 1) {
        this.mode = event.button === 2 || event.shiftKey ? 'pan' : 'orbit';
        this.dragDistance = 0;
      } else if (this.pointers.size === 2) {
        this.pinchDistance = this.pinchGap();
        this.pinchZoom = 1;
        this.dragDistance = 999;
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
        if (this.pinchDistance > 0 && gap > 0) {
          const raw = this.pinchDistance / gap;
          const softened = 1 + (raw - 1) * 0.42;
          this.pinchZoom *= softened;
          this.pinchZoom = clamp(this.pinchZoom, 0.55, 1.8);
          this.zoomBy(softened);
        }
        this.pinchDistance = gap;
        this.applyCamera();
        this.scheduleRender();
        return;
      }
      if (!dx && !dy) return;
      if (this.mode === 'pan') {
        this.panBy(dx, dy);
      } else {
        this.rotateBy(dx, dy);
      }
      this.applyCamera();
      this.scheduleRender();
    };

    const release = (event: PointerEvent): void => {
      const had = this.pointers.delete(event.pointerId);
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      if (this.pointers.size < 2) {
        this.pinchDistance = 0;
        this.pinchZoom = 1;
      }
      // Tap singkat = klik pilih ruang; drag = hanya mengubah kamera.
      if (had && event.type === 'pointerup' && this.dragDistance < 6) {
        this.handlePick(event);
      }
      if (this.pointers.size === 0) this.dragDistance = 0;
    };

    const onPointerLeave = (): void => {
      this.setHover(null);
      this.canvasCursor(false);
      this.hideTooltip();
    };

    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const delta = Math.abs(event.deltaY) > 0 ? Math.sign(event.deltaY) : 0;
      this.zoomBy(delta > 0 ? 1.1 : 0.9);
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

  private rotateBy(dx: number, dy: number): void {
    const rect = this.renderer?.domElement.getBoundingClientRect();
    const height = Math.max(rect?.height || 420, 200);
    // Putar mengelilingi target; sensitivitas mengikuti tinggi canvas agar
    // terasa sama di desktop dan layar sentuh.
    this.azimuth -= (dx / height) * Math.PI * 1.15;
    this.polar = clamp(this.polar - (dy / height) * Math.PI * 0.9, 0.08, 1.48);
  }

  private panBy(dx: number, dy: number): void {
    if (!this.camera) return;
    const rect = this.renderer?.domElement.getBoundingClientRect();
    const height = Math.max(rect?.height || 420, 200);
    // Konversi piksel ke satuan dunia pada bidang fokus kamera.
    const worldPerPixel = (2 * this.distance * Math.tan((this.camera.fov * Math.PI / 180) / 2)) / height;
    // Vektor kanan & depan kamera yang diproyeksikan ke bidang lantai.
    const sinA = Math.sin(this.azimuth);
    const cosA = Math.cos(this.azimuth);
    const rightX = cosA;
    const rightZ = -sinA;
    const forwardX = -sinA;
    const forwardZ = -cosA;
    // Tarik konten mengikuti kursor: kamera bergerak berlawanan arah.
    const moveX = (-dx * rightX + dy * forwardX) * worldPerPixel;
    const moveZ = (-dx * rightZ + dy * forwardZ) * worldPerPixel;
    // Batasi pan agar bangunan tidak hilang jauh dari layar.
    this.target.x = clamp(this.target.x + moveX, -this.active.width_m * 0.55, this.active.width_m * 0.55);
    this.target.z = clamp(this.target.z + moveZ, -this.active.depth_m * 0.55, this.active.depth_m * 0.55);
  }

  private zoomBy(factor: number): void {
    this.distance = clamp(this.distance * factor, MIN_DISTANCE, MAX_DISTANCE);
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
    if (entry) this.showTooltip(entry, event);
    else if (!this.pinnedEntry) this.hideTooltip();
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

  /** Tooltip di dalam host viewer, mengikuti kursor. */
  private showTooltip(entry: RoomMeshEntry, event: PointerEvent): void {
    if (!this.tooltip) return;
    const name = entry.room.label || entry.room.key;
    const category = CATEGORY_NAME[entry.room.category || 'other'];
    const area = Number(entry.room.area) || entry.room.width * entry.room.depth;
    this.tooltip.innerHTML =
      `<strong>${escapeHtml(name)}</strong>` +
      `<span>${formatNumber(area, 1)} m² · ${escapeHtml(category)}</span>`;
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
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      if (this.disposed || !this.renderer || !this.scene || !this.camera) return;
      if (this.needsRender) {
        this.renderer.render(this.scene, this.camera);
        this.needsRender = false;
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
 * Segmen dinding unik dari batas ruang: sisi yang berhimpit digabung,
 * ditandai dinding luar bila berada di tepi tapak.
 */
function collectWallSegments(rooms: FloorRoom[], width: number, depth: number): WallSegment[] {
  const intervals = new Map<string, { orient: 'h' | 'v'; coord: number; list: Array<[number, number]> }>();
  const add = (orient: 'h' | 'v', coord: number, a: number, b: number): void => {
    if (Math.abs(b - a) < 0.05) return;
    const c = Math.round(coord * 100) / 100;
    const key = `${orient}:${c}`;
    if (!intervals.has(key)) intervals.set(key, { orient, coord: c, list: [] });
    intervals.get(key)!.list.push([
      Math.round(Math.min(a, b) * 100) / 100,
      Math.round(Math.max(a, b) * 100) / 100,
    ]);
  };
  for (const room of rooms) {
    add('h', room.y, room.x, room.x + room.width);
    add('h', room.y + room.depth, room.x, room.x + room.width);
    add('v', room.x, room.y, room.y + room.depth);
    add('v', room.x + room.width, room.y, room.y + room.depth);
  }
  const segments: WallSegment[] = [];
  for (const group of intervals.values()) {
    group.list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let current: [number, number] | null = null;
    for (const pair of group.list) {
      if (!current) current = [...pair];
      else if (pair[0] <= current[1] + 0.03) current[1] = Math.max(current[1], pair[1]);
      else {
        segments.push(makeWall(group.orient, group.coord, current[0], current[1], width, depth));
        current = [...pair];
      }
    }
    if (current) segments.push(makeWall(group.orient, group.coord, current[0], current[1], width, depth));
  }
  return segments;
}

function makeWall(
  orient: 'h' | 'v',
  coord: number,
  a: number,
  b: number,
  width: number,
  depth: number,
): WallSegment {
  const exterior = orient === 'h'
    ? (Math.abs(coord) < 0.03 || Math.abs(coord - depth) < 0.03)
    : (Math.abs(coord) < 0.03 || Math.abs(coord - width) < 0.03);
  return { orient, coord, a, b, exterior };
}

/**
 * Garis tepi tipis di sekeliling sebuah massa agar bentuk ruang/dinding terbaca
 * tanpa perlu shadow map (mahal) — cukup EdgesGeometry + LineSegments.
 */
function addEdges(
  THREE: typeof import('three'),
  parent: import('three').Object3D,
  geometry: import('three').BufferGeometry,
  position: import('three').Vector3,
  opacity = 0.5,
): void {
  const lines = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry, 25),
    new THREE.LineBasicMaterial({ color: EDGE_COLOR, transparent: true, opacity }),
  );
  lines.position.set(position.x, position.y, position.z);
  parent.add(lines);
}

/* --------------------- Tekstur prosedural (tanpa aset) ------------------- */

function createCanvasTexture(
  THREE: typeof import('three'),
  draw: (context: CanvasRenderingContext2D, size: number) => void,
  size = 96,
): import('three').CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (context) draw(context, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

/** Keramik/ubin lantai: warna dasar material dikalikan pola abu terang. */
function makeTileTexture(
  THREE: typeof import('three'),
  repeatX: number,
  repeatY: number,
  bathroom: boolean,
): import('three').CanvasTexture {
  const texture = createCanvasTexture(THREE, (context, size) => {
    context.fillStyle = bathroom ? '#e9eef0' : '#f3f2ef';
    context.fillRect(0, 0, size, size);
    const cell = size / 2;
    for (let row = 0; row < 2; row += 1) {
      for (let col = 0; col < 2; col += 1) {
        const shade = (row + col) % 2 === 0 ? '#fafafa' : '#ececec';
        context.fillStyle = shade;
        context.fillRect(col * cell + 2, row * cell + 2, cell - 4, cell - 4);
      }
    }
    context.strokeStyle = bathroom ? '#c3ced2' : '#cfcac0';
    context.lineWidth = 3;
    for (let i = 0; i <= 2; i += 1) {
      const p = i * cell;
      context.beginPath();
      context.moveTo(p, 0);
      context.lineTo(p, size);
      context.stroke();
      context.beginPath();
      context.moveTo(0, p);
      context.lineTo(size, p);
      context.stroke();
    }
  });
  texture.repeat.set(Math.max(1, repeatX), Math.max(1, repeatY));
  return texture;
}

/** Dinding: plester halus di dalam, susunan bata tipis di luar. */
function makeWallTexture(
  THREE: typeof import('three'),
  exterior: boolean,
  length: number,
  height: number,
): import('three').CanvasTexture {
  const texture = createCanvasTexture(THREE, (context, size) => {
    context.fillStyle = '#faf9f5';
    context.fillRect(0, 0, size, size);
    if (exterior) {
      const rows = 4;
      const rowH = size / rows;
      context.strokeStyle = '#d5d0c6';
      context.lineWidth = 2;
      for (let row = 0; row < rows; row += 1) {
        const y = row * rowH;
        context.beginPath();
        context.moveTo(0, y);
        context.lineTo(size, y);
        context.stroke();
        const offset = row % 2 === 0 ? 0 : size / 4;
        for (let x = offset; x <= size; x += size / 2) {
          context.beginPath();
          context.moveTo(x, y);
          context.lineTo(x, y + rowH);
          context.stroke();
        }
      }
    } else {
      context.strokeStyle = '#e6e2d9';
      context.lineWidth = 1;
      for (let i = 0; i < 8; i += 1) {
        const y = (i * 13) % size;
        context.beginPath();
        context.moveTo(0, y);
        context.lineTo(size, y + ((i % 3) - 1) * 2);
        context.stroke();
      }
    }
  }, 64);
  texture.repeat.set(Math.max(1, length / 1.3), Math.max(1, height / 1.3));
  return texture;
}

function makeConcreteTexture(
  THREE: typeof import('three'),
  repeatX: number,
  repeatY: number,
): import('three').CanvasTexture {
  const texture = createCanvasTexture(THREE, (context, size) => {
    context.fillStyle = '#f1f0ec';
    context.fillRect(0, 0, size, size);
    for (let i = 0; i < 90; i += 1) {
      const x = (i * 37) % size;
      const y = (i * 61) % size;
      const shade = 214 + ((i * 17) % 28);
      context.fillStyle = `rgb(${shade},${shade},${shade - 4})`;
      context.fillRect(x, y, 2, 2);
    }
  }, 64);
  texture.repeat.set(Math.max(1, repeatX), Math.max(1, repeatY));
  return texture;
}

/* ------------------------------ Tangga 3D ------------------------------- */

/** Anak tangga skematik dalam ruang tangga, mengikuti lebar × kedalaman denah. */
function addStaircase(
  THREE: typeof import('three'),
  root: import('three').Object3D,
  room: FloorRoom,
  wallHeight: number,
): void {
  const x = Number(room.x) || 0;
  const z = Number(room.y) || 0;
  const width = Math.max(0.8, Number(room.width) || 1);
  const depth = Math.max(0.8, Number(room.depth) || 1);
  const vertical = depth >= width;
  const steps = clamp(Math.floor((vertical ? depth : width) * 3), 6, 14);
  const rise = Math.max(1.8, Math.min(wallHeight, 3.2)) / steps;
  const stairMat = new THREE.MeshStandardMaterial({
    color: 0xc7c2b4,
    roughness: 0.82,
    metalness: 0,
  });

  for (let index = 0; index < steps; index += 1) {
    const height = rise * (index + 1);
    const stepDepth = (vertical ? depth : width) / steps;
    const geometry = vertical
      ? new THREE.BoxGeometry(width * 0.82, height, stepDepth * 0.92)
      : new THREE.BoxGeometry(stepDepth * 0.92, height, depth * 0.82);
    const step = new THREE.Mesh(geometry, stairMat);
    if (vertical) {
      step.position.set(x + width / 2, height / 2 + 0.02, z + stepDepth * (index + 0.5));
    } else {
      step.position.set(x + stepDepth * (index + 0.5), height / 2 + 0.02, z + depth / 2);
    }
    root.add(step);
    addEdges(THREE, root, geometry, step.position, 0.38);
  }

  // Tanpa bordes penutup/mesh tambahan: anak tangga tetap terbuka dan terlihat
  // jelas dari atas maupun isometrik.
}

/* ------------------------ Pintu & jendela 3D ----------------------------- */

/**
 * Panel pintu/jendela tipis di bidang dinding. Bingkai dan panel sedikit lebih
 * tebal dari dinding agar terbaca dari dalam maupun luar tanpa memotong mesh
 * dinding. Dimensi mengikuti lebar bukaan dari Building Model; tinggi
 * pintu/jendela adalah tampilan skematik, bukan detail kusen DED.
 */
function addOpeningPanel(
  THREE: typeof import('three'),
  root: import('three').Object3D,
  opening: FloorOpening,
  wallThickness: number,
  wallHeight: number,
): void {
  const isDoor = opening.kind === 'door';
  const center = Number(opening.center) || 0;
  const coord = Number(opening.coord) || 0;
  const width = Math.max(0.5, Number(opening.width) || 0.8);
  const frameMat = new THREE.MeshStandardMaterial({
    color: isDoor ? DOOR_FRAME_COLOR : WINDOW_FRAME_COLOR,
    roughness: 0.68,
    metalness: isDoor ? 0 : 0.3,
  });
  const panelMat = new THREE.MeshStandardMaterial({
    color: isDoor ? DOOR_COLOR : WINDOW_GLASS_COLOR,
    roughness: isDoor ? 0.72 : 0.22,
    metalness: isDoor ? 0 : 0.15,
  });

  const addBox = (
    alongCenter: number,
    yCenter: number,
    alongLength: number,
    height: number,
    thickness: number,
    material: import('three').Material,
  ): import('three').Mesh => {
    const geometry = opening.orient === 'h'
      ? new THREE.BoxGeometry(alongLength, height, thickness)
      : new THREE.BoxGeometry(thickness, height, alongLength);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(
      opening.orient === 'h' ? alongCenter : coord,
      yCenter,
      opening.orient === 'h' ? coord : alongCenter,
    );
    root.add(mesh);
    return mesh;
  };

  if (isDoor) {
    const doorHeight = Math.min(2.1, Math.max(1.8, wallHeight - 0.25));
    const frameHeight = doorHeight + 0.06;
    addBox(center, frameHeight / 2, width + 0.06, frameHeight, wallThickness + 0.045, frameMat);
    const panelHeight = Math.max(1.5, doorHeight - 0.08);
    addBox(center, panelHeight / 2 + 0.02, Math.max(0.42, width - 0.12), panelHeight, wallThickness + 0.075, panelMat);

    // Pegangan pintu kecil di kedua sisi agar terbaca sebagai pintu.
    const knobMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.35, metalness: 0.65 });
    const knobGeometry = new THREE.SphereGeometry(0.035, 10, 8);
    const along = center + Math.max(0.12, width * 0.3);
    for (const side of [-1, 1]) {
      const offset = side * (wallThickness / 2 + 0.07);
      const knob = new THREE.Mesh(knobGeometry, knobMat);
      knob.position.set(
        opening.orient === 'h' ? along : coord + offset,
        1.02,
        opening.orient === 'h' ? coord + offset : along,
      );
      root.add(knob);
    }
    return;
  }

  const windowHeight = Math.min(1.25, Math.max(0.75, wallHeight * 0.42));
  const sill = Math.min(0.95, Math.max(0.55, wallHeight - windowHeight - 0.35));
  const centerY = sill + windowHeight / 2;
  addBox(center, centerY, width + 0.06, windowHeight + 0.12, wallThickness + 0.045, frameMat);
  addBox(center, centerY, Math.max(0.35, width - 0.12), Math.max(0.5, windowHeight - 0.12), wallThickness + 0.075, panelMat);
  // Kusen tengah (mullion) vertikal & horizontal.
  addBox(center, centerY, 0.055, Math.max(0.5, windowHeight - 0.1), wallThickness + 0.095, frameMat);
  addBox(center, centerY, Math.max(0.35, width - 0.1), 0.055, wallThickness + 0.095, frameMat);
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

/** Label teks sebagai sprite di atas dinding lantai aktif. */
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
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true }));
  const scale = canvas.width / canvas.height;
  sprite.scale.set(1.05 * scale, 1.05, 1);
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
