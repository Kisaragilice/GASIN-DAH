import { api } from '../api.js';
import type { ApiError } from '../api.js';
import type { FloorPlan, FloorRoom, ProjectDetail, RoomCategory } from '../types.js';
import { emptyState, escapeHtml, formatNumber, icon, qs, qsa, setBusy, skeleton, toast } from '../utils.js';
import { onRouteCleanup } from '../lifecycle.js';
import type { ThreeViewer } from './viewer3d.js';
import type { BuildingShowcase } from './building-showcase.js';

/**
 * Tahap 4 — tab Denah: denah 2D interaktif (SVG) + kustomisasi + 3D.
 *
 * Prinsip:
 * - Denah awal deterministik dari backend (data proyek), bukan digambar liar.
 * - Kustomisasi dikirim ke `PUT /api/projects/:id/floors/:index` dan persist.
 * - Visualisasi 3D memakai Three.js yang di-vendor dan di-impor dinamis
 *   (`import()`), jadi hanya dimuat saat pengguna menekan "3D" — denah 2D dan
 *   alur RAB/AI tidak terdampak.
 * - Semua listener, timer render, dan resource GPU dibersihkan lewat
 *   `onRouteCleanup` + `dispose()`.
 */

const CATEGORY_META: Record<RoomCategory, { label: string; fill: string; stroke: string }> = {
  living: { label: 'Publik', fill: '#ffe9a8', stroke: '#d9a400' },
  bedroom: { label: 'Privat', fill: '#dbe7ff', stroke: '#5b7fd4' },
  bathroom: { label: 'Basah', fill: '#c9f0ef', stroke: '#2a9d99' },
  kitchen: { label: 'Servis', fill: '#ffd9c4', stroke: '#d97440' },
  work: { label: 'Kerja', fill: '#e6dcc8', stroke: '#a08339' },
  circulation: { label: 'Sirkulasi', fill: '#e8e8e4', stroke: '#9a9a92' },
  other: { label: 'Lain', fill: '#f0f0ee', stroke: '#b3b3ac' },
};

const CATEGORY_ORDER: RoomCategory[] = ['living', 'bedroom', 'bathroom', 'kitchen', 'work', 'circulation', 'other'];

interface FloorState {
  floors: FloorPlan[];
  activeIndex: number;
  editMode: boolean;
  dirty: boolean;
  buildingType: string | null;
}

interface DragState {
  roomKey: string;
  mode: 'move' | 'resize';
  startX: number;
  startY: number;
  origin: { x: number; y: number; width: number; depth: number };
}

export function mountFloorPlan(host: HTMLElement, project: ProjectDetail): void {
  const state: FloorState = { floors: [], activeIndex: 0, editMode: false, dirty: false, buildingType: null };
  let viewer: ThreeViewer | null = null;
  let viewerOpen = false;
  let showcase: BuildingShowcase | null = null;
  let showcaseOpen = false;
  let disposed = false;

  // Satu pembersih rute: matikan flag, hentikan GPU/loop 3D, lepas listener.
  onRouteCleanup(() => {
    disposed = true;
    viewer?.dispose();
    viewer = null;
    viewerOpen = false;
    showcase?.dispose();
    showcase = null;
    showcaseOpen = false;
  });

  void load();

  async function load(): Promise<void> {
    host.innerHTML = skeleton(3);
    try {
      const data = await api.getFloors(project.id);
      if (disposed) return;
      state.floors = data.floors;
      state.buildingType = data.building_type || project.building_requirements?.building_type || null;
      state.activeIndex = 0;
      render();
    } catch (error) {
      if (disposed) return;
      const message = error instanceof Error ? error.message : 'Denah gagal dimuat.';
      host.innerHTML = emptyState('Denah tidak dapat dimuat', message);
    }
  }

  function activeFloor(): FloorPlan {
    return state.floors[state.activeIndex];
  }

  function render(): void {
    const floor = activeFloor();
    if (!floor) return;
    host.innerHTML = `
      <div class="fp-toolbar">
        <div class="fp-floors" role="tablist" aria-label="Pilih lantai">
          ${state.floors.map((item, index) => `<button type="button" role="tab" class="fp-floor-btn ${index === state.activeIndex ? 'active' : ''}" data-floor="${index}" aria-selected="${index === state.activeIndex}">Lantai ${item.floor_index}${item.is_custom ? ' ·' : ''}</button>`).join('')}
        </div>
        <div class="fp-actions">
          <button type="button" class="btn btn-secondary" id="fp-edit-toggle">${icon('i-settings')} ${state.editMode ? 'Selesai edit' : 'Kustomisasi'}</button>
          <button type="button" class="btn btn-secondary" id="fp-3d">${icon('i-cube')} Lihat 3D</button>
          <button type="button" class="btn btn-primary" id="fp-showcase-3d">${icon('i-cube')} 3D Pameran</button>
          <button type="button" class="btn btn-ghost" id="fp-regenerate">${icon('i-sparkles')} Generate ulang</button>
        </div>
      </div>
      ${state.editMode ? `<p class="fp-hint">${icon('i-info')} Mode kustomisasi: geser ruang untuk memindahkan, seret sudut kanan-bawah untuk mengubah ukuran. Perubahan disimpan ke server per lantai.</p>` : ''}
      <div class="fp-stage">
        <div class="fp-plan-wrap" id="fp-plan-wrap"></div>
        <aside class="fp-side">
          <div class="fp-stats" id="fp-stats"></div>
          <div class="fp-legend" id="fp-legend"></div>
          <div id="fp-editor" hidden></div>
          <div class="fp-save-row" id="fp-save-row" hidden>
            <button type="button" class="btn btn-primary btn-block" id="fp-save">${icon('i-check')} Simpan denah lantai ${floor.floor_index}</button>
            <button type="button" class="btn btn-ghost btn-block" id="fp-discard">Buang perubahan</button>
          </div>
        </aside>
      </div>
      <div class="fp-viewer" id="fp-viewer" hidden></div>`;

    qsa<HTMLButtonElement>('[data-floor]', host).forEach((button) => {
      button.addEventListener('click', () => {
        const nextIndex = Number(button.dataset.floor);
        if (nextIndex === state.activeIndex) return;
        if (!confirmDiscardDirty()) return;
        closeViewer();
        state.activeIndex = nextIndex;
        state.editMode = false;
        state.dirty = false;
        render();
      });
    });

    qs('#fp-edit-toggle', host)?.addEventListener('click', () => {
      if (state.editMode && !confirmDiscardDirty()) return;
      state.editMode = !state.editMode;
      if (!state.editMode) state.dirty = false;
      render();
    });
    qs('#fp-regenerate', host)?.addEventListener('click', () => void regenerate());
    qs('#fp-3d', host)?.addEventListener('click', () => toggleViewer());
    qs('#fp-showcase-3d', host)?.addEventListener('click', () => toggleShowcase());

    renderPlan();
    renderSide();
    // `render()` membangun ulang seluruh DOM (termasuk wadah tampilan), jadi
    // tampilan yang sedang terbuka dipasang ulang dengan geometri terbaru.
    if (viewerOpen) void openViewer();
    else if (showcaseOpen) void openShowcase();
  }

  function renderPlan(): void {
    const floor = activeFloor();
    const wrap = qs('#fp-plan-wrap', host);
    if (!wrap || !floor) return;
    const pad = 1.2; // meter sisa untuk dimensi & label luar
    const vbW = floor.width_m + pad * 2;
    const vbH = floor.depth_m + pad * 2;

    wrap.innerHTML = `
      <svg class="fp-svg ${state.editMode ? 'editing' : ''}" viewBox="0 0 ${vbW} ${vbH}" role="img" aria-label="Denah lantai ${floor.floor_index}">
        <rect x="${pad}" y="${pad}" width="${floor.width_m}" height="${floor.depth_m}" fill="#fbfaf6" stroke="#111" stroke-width="0.12"/>
        ${floor.rooms.map((room) => roomSvg(room, floor, pad)).join('')}
        ${floor.rooms.filter(isStairRoom).map((room) => stairSvg(room, pad)).join('')}
        ${dimensionMarkup(floor, pad)}
        ${state.editMode ? `<g class="fp-grips">${floor.rooms.map((room) => gripSvg(room, pad)).join('')}</g>` : ''}
      </svg>
      <div class="fp-scale-note">1 kotak grid = 1 m · lebar tapak ${floor.width_m} × ${floor.depth_m} m</div>
      <div class="fp-disclaimer" role="note"><span aria-hidden="true">ⓘ</span> Denah skematik — bukan gambar arsitektur atau DED.</div>`;

    if (state.editMode) bindDrag(wrap, floor, pad);
  }

  function roomSvg(room: FloorRoom, floor: FloorPlan, pad: number): string {
    void floor;
    const meta = CATEGORY_META[room.category || 'other'];
    const x = pad + room.x;
    const y = pad + room.y;
    const derived = room.area_source === 'derived' && !activeFloor().is_custom;
    // Label hanya ditampilkan bila pita cukup lebar/tinggi — teks panjang pada
    // pita sempit akan meluber keluar ruang dan menimpa ruang tetangga.
    // Lebar minimum untuk teks "3,6 × 10,0 m" (±0,45px/char) adalah ~2,2 m.
    const showLabel = room.width >= 2.4 && room.depth >= 1.8;
    const showDim = room.width >= 2.2 && room.depth >= 1.4;
    const fontSize = room.width < 3.5 || room.depth < 2.6 ? 0.4 : 0.52;
    const label = showLabel
      ? `<text x="${x + room.width / 2}" y="${y + room.depth / 2 - (showDim ? 0.15 : -0.1)}" text-anchor="middle" class="fp-room-label" style="font-size:${fontSize}px">${escapeHtml(fitLabel(room.label || room.key, room.width))}</text>`
      : '';
    const dim = showDim
      ? `<text x="${x + room.width / 2}" y="${y + room.depth / 2 + fontSize + 0.3}" text-anchor="middle" class="fp-room-dim">${formatNumber(room.width, 1)} × ${formatNumber(room.depth, 1)} m${derived ? ' ·' : ''}</text>`
      : '';
    return `<g class="fp-room ${state.editMode ? 'draggable' : ''}" data-room="${escapeHtml(room.key)}"${state.editMode ? ' tabindex="0" role="button"' : ''} aria-label="${escapeHtml(room.label || room.key)}">
      <rect x="${x}" y="${y}" width="${room.width}" height="${room.depth}" fill="${meta.fill}" stroke="${meta.stroke}" stroke-width="0.07" rx="0.08"/>
      ${label}
      ${dim}
      <title>${escapeHtml(room.label || room.key)} — ${formatNumber(room.area, 1)} m²${derived ? ' (luas turunan, bukan dari data proyek)' : ''}</title>
    </g>`;
  }

  /**
   * Pegangan resize digambar di lapisan terpisah SETELAH semua ruang. Bila
   * digambar di dalam grup ruang, ruang tetangga yang lebih belakang akan
   * menimpanya dan pegangan tidak bisa diklik.
   */
  function gripSvg(room: FloorRoom, pad: number): string {
    const x = pad + room.x + room.width;
    const y = pad + room.y + room.depth;
    return `<circle class="fp-grip" data-grip="${escapeHtml(room.key)}" cx="${x}" cy="${y}" r="0.3"/>`;
  }

  function isStairRoom(room: FloorRoom): boolean {
    return /tangga|stair/i.test(`${room.label || ''} ${room.key || ''}`);
  }

  function stairSvg(room: FloorRoom, pad: number): string {
    const x = pad + room.x;
    const y = pad + room.y;
    const width = Math.max(room.width, 0.5);
    const depth = Math.max(room.depth, 0.5);
    const count = clamp(Math.floor(Math.min(width, depth) * 2), 4, 10);
    const vertical = depth >= width;

    if (vertical) {
      const step = depth / count;
      return `<g class="fp-stairs" aria-label="Siluet tangga" pointer-events="none">
        <rect x="${x}" y="${y}" width="${width}" height="${depth}" rx="0.04"/>
        ${Array.from({ length: count }, (_, index) => {
          const yy = y + step * (index + 1);
          return `<line x1="${x + width * 0.08}" y1="${yy}" x2="${x + width * 0.92}" y2="${yy}"/>`;
        }).join('')}
        <path class="fp-stair-arrow" d="M ${x + width * 0.5} ${y + depth * 0.84} v -${depth * 0.68} l ${-width * 0.10} ${width * 0.10} m ${width * 0.10} ${-width * 0.10} l ${width * 0.10} ${width * 0.10}"/>
        <text x="${x + width * 0.5}" y="${y + depth * 0.94}" text-anchor="middle" class="fp-stair-label">NAIK</text>
      </g>`;
    }

    const step = width / count;
    return `<g class="fp-stairs" aria-label="Siluet tangga" pointer-events="none">
      <rect x="${x}" y="${y}" width="${width}" height="${depth}" rx="0.04"/>
      ${Array.from({ length: count }, (_, index) => {
        const xx = x + step * (index + 1);
        return `<line x1="${xx}" y1="${y + depth * 0.08}" x2="${xx}" y2="${y + depth * 0.92}"/>`;
      }).join('')}
      <path class="fp-stair-arrow" d="M ${x + width * 0.16} ${y + depth * 0.5} h ${width * 0.68} l ${-width * 0.10} ${-depth * 0.10} m ${width * 0.10} ${depth * 0.10} l ${-width * 0.10} ${depth * 0.10}"/>
      <text x="${x + width * 0.5}" y="${y + depth * 0.82}" text-anchor="middle" class="fp-stair-label">NAIK</text>
    </g>`;
  }

  /** Pangkas label agar kira-kira muat dalam lebar pita (perkiraan 0,16 m/char). */
  function fitLabel(label: string, roomWidth: number): string {
    const maxChars = Math.max(3, Math.floor((roomWidth - 0.3) / 0.11));
    return label.length > maxChars ? `${label.slice(0, maxChars - 1)}…` : label;
  }

  function dimensionMarkup(floor: FloorPlan, pad: number): string {
    return `
      <text x="${pad + floor.width_m / 2}" y="${pad - 0.35}" text-anchor="middle" class="fp-dim">${formatNumber(floor.width_m, 1)} m</text>
      <text x="${pad - 0.45}" y="${pad + floor.depth_m / 2}" text-anchor="middle" class="fp-dim" transform="rotate(-90 ${pad - 0.45} ${pad + floor.depth_m / 2})">${formatNumber(floor.depth_m, 1)} m</text>`;
  }

  /** Statistik + legenda; dipanggil ulang murah saat drag (tanpa editor). */
  function updateStats(): void {
    const floor = activeFloor();
    const stats = qs('#fp-stats', host);
    const legend = qs('#fp-legend', host);
    if (!stats || !legend || !floor) return;

    const totalRoomArea = floor.rooms.reduce((sum, room) => sum + (Number(room.area) || 0), 0);
    const footprint = floor.width_m * floor.depth_m;
    const over = totalRoomArea > footprint + 0.05;
    stats.innerHTML = `
      <dl class="fact-list">
        <div><dt>Lantai</dt><dd>${floor.floor_index} dari ${state.floors.length}</dd></div>
        <div><dt>Lebar × kedalaman</dt><dd>${formatNumber(floor.width_m, 1)} × ${formatNumber(floor.depth_m, 1)} m</dd></div>
        <div><dt>Luas tapak</dt><dd>${formatNumber(footprint, 1)} m²</dd></div>
        <div><dt>Tinggi plafon</dt><dd>${formatNumber(floor.ceiling_height_m || 3, 1)} m</dd></div>
        <div><dt>Jumlah ruang</dt><dd>${floor.rooms.length}</dd></div>
        <div><dt>Total luas ruang</dt><dd>${formatNumber(totalRoomArea, 1)} m²${over ? ` <span class="pill tone-warning">${formatNumber(totalRoomArea - footprint, 1)} m² melebihi tapak</span>` : ''}</dd></div>
        <div><dt>Status</dt><dd>${floor.is_custom ? '<span class="pill tone-success">Terkustomisasi</span>' : '<span class="pill tone-neutral">Hasil generate</span>'}</dd></div>
      </dl>
      <p class="muted small">Luas ruang dihitung dari kotak yang digambar. Tapak bangunan sudah memperhitungkan batas luas bangunan, jadi luas tapak ini yang dipakai sebagai acuan denah.</p>`;

    const used = new Set(floor.rooms.map((room) => room.category || 'other'));
    legend.innerHTML = `<strong>Legenda</strong><div class="fp-legend-grid">${CATEGORY_ORDER.filter((category) => used.has(category)).map((category) => {
      const meta = CATEGORY_META[category];
      return `<span class="fp-legend-item"><i style="background:${meta.fill};border-color:${meta.stroke}"></i>${meta.label}</span>`;
    }).join('')}</div>`;
  }

  function renderSide(): void {
    const floor = activeFloor();
    if (!floor) return;
    updateStats();

    const editor = qs('#fp-editor', host);
    const saveRow = qs('#fp-save-row', host);
    if (editor) editor.hidden = !state.editMode;
    if (saveRow) {
      saveRow.hidden = !state.editMode;
      // render() mengganti DOM, jadi listener disimpan/disambungkan ulang
      // di sini — sekali per elemen (ditandai data-bound).
      if (!saveRow.dataset.bound) {
        saveRow.dataset.bound = '1';
        saveRow.addEventListener('click', (event) => {
          const target = event.target as HTMLElement;
          if (target.closest('#fp-save')) void saveFloor();
          if (target.closest('#fp-discard')) {
            state.editMode = false;
            state.dirty = false;
            void load();
          }
        });
      }
    }
    if (state.editMode && editor) renderEditor();
  }

  /* ------------------------- Kustomisasi (edit) ------------------------- */

  function renderEditor(): void {
    const editor = qs('#fp-editor', host);
    const floor = activeFloor();
    if (!editor || !floor) return;
    editor.innerHTML = `
      <div class="field-row">
        <label class="field"><span>Lebar (m)</span><input type="number" id="fp-width" value="${floor.width_m}" min="2" max="200" step="0.5"></label>
        <label class="field"><span>Kedalaman (m)</span><input type="number" id="fp-depth" value="${floor.depth_m}" min="2" max="200" step="0.5"></label>
      </div>
      <div class="field-row">
        <label class="field"><span>Tinggi plafon (m)</span><input type="number" id="fp-ceiling" value="${floor.ceiling_height_m || 3}" min="2" max="10" step="0.1"></label>
        <label class="field"><span>Tambah ruang</span>
          <select id="fp-add-category">
            ${CATEGORY_ORDER.map((category) => `<option value="${category}">${CATEGORY_META[category].label}</option>`).join('')}
          </select>
        </label>
      </div>
      <button type="button" class="btn btn-secondary btn-block" id="fp-add-room">${icon('i-plus')} Tambah ruang</button>
      <div class="fp-room-list" id="fp-room-list"></div>`;

    // Ubah ukuran tapak: ruang yang kini keluar batas ikut dirapatkan agar
    // tidak tersimpan sebagai geometri mustahil (server akan menolaknya).
    const resizeFloor = (axis: 'width_m' | 'depth_m', value: number): void => {
      if (!(value > 0)) return;
      const floor = activeFloor();
      floor[axis] = value;
      fitRoomsIntoBounds(floor);
      markDirty();
      renderPlan();
      renderEditorList();
      updateStats();
    };
    qs('#fp-width', editor)?.addEventListener('change', (event) => {
      resizeFloor('width_m', Number((event.target as HTMLInputElement).value));
    });
    qs('#fp-depth', editor)?.addEventListener('change', (event) => {
      resizeFloor('depth_m', Number((event.target as HTMLInputElement).value));
    });
    qs('#fp-ceiling', editor)?.addEventListener('change', (event) => {
      const value = Number((event.target as HTMLInputElement).value);
      if (value > 0) { activeFloor().ceiling_height_m = value; markDirty(); }
    });
    qs('#fp-add-room', editor)?.addEventListener('click', () => {
      const select = qs<HTMLSelectElement>('#fp-add-category', editor);
      const category = (select?.value || 'other') as RoomCategory;
      const floorNow = activeFloor();
      const spot = findFreeSpot(floorNow.rooms, floorNow.width_m, floorNow.depth_m, 3, 3);
      floorNow.rooms.push({
        key: `ruang_baru_${Date.now().toString(36)}`,
        label: 'Ruang baru',
        category,
        area: 9,
        x: spot.x,
        y: spot.y,
        width: 3,
        depth: 3,
        area_source: 'derived',
      });
      markDirty();
      renderPlan();
      renderEditorList();
      renderSide();
      toast(spot.overlaps
        ? 'Denah sudah penuh — ruang baru ditaruh di pojok dan menumpuk. Geser / ubah ukuran agar tidak tumpang tindih.'
        : 'Ruang baru ditambahkan. Geser atau ubah ukurannya bila perlu.', spot.overlaps ? 'warning' : 'info');
    });

    renderEditorList();
  }

  function renderEditorList(): void {
    const list = qs('#fp-room-list', host);
    const floor = activeFloor();
    if (!list || !floor) return;
    list.innerHTML = floor.rooms.map((room, index) => `
      <div class="fp-room-row">
        <input type="text" value="${escapeHtml(room.label || room.key)}" data-rename="${index}" aria-label="Nama ruang">
        <select data-category="${index}" aria-label="Kategori ruang">
          ${CATEGORY_ORDER.map((category) => `<option value="${category}" ${(room.category || 'other') === category ? 'selected' : ''}>${CATEGORY_META[category].label}</option>`).join('')}
        </select>
        <span class="fp-room-size">
          <input type="number" value="${room.width}" min="0.5" max="${floor.width_m}" step="0.1" data-w="${index}" aria-label="Lebar ${escapeHtml(room.label || room.key)} (meter)" title="Lebar (m)">
          <span aria-hidden="true">×</span>
          <input type="number" value="${room.depth}" min="0.5" max="${floor.depth_m}" step="0.1" data-d="${index}" aria-label="Kedalaman ${escapeHtml(room.label || room.key)} (meter)" title="Kedalaman (m)">
        </span>
        <button type="button" class="icon-btn danger" data-remove="${index}" aria-label="Hapus ruang">${icon('i-x')}</button>
      </div>`).join('');

    qsa<HTMLInputElement>('[data-rename]', list).forEach((input) => {
      input.addEventListener('change', () => {
        activeFloor().rooms[Number(input.dataset.rename)].label = input.value.trim() || 'Ruang';
        markDirty();
        renderPlan();
      });
    });
    qsa<HTMLSelectElement>('[data-category]', list).forEach((select) => {
      select.addEventListener('change', () => {
        activeFloor().rooms[Number(select.dataset.category)].category = select.value as RoomCategory;
        markDirty();
        renderPlan();
      });
    });
    // Ubah ukuran ruang lewat form: dibatasi ukuran tapak lalu dirapatkan.
    const resizeRoom = (index: number, axis: 'width' | 'depth', value: number): void => {
      const floorNow = activeFloor();
      const room = floorNow.rooms[index];
      if (!room || !(value > 0)) return;
      const limit = axis === 'width' ? floorNow.width_m : floorNow.depth_m;
      room[axis] = clamp(round1(value), 0.5, limit);
      fitRoomsIntoBounds(floorNow);
      markDirty();
      renderPlan();
      renderEditorList();
      updateStats();
      if (value > limit) {
        toast(`Ukuran ruang disesuaikan ke batas tapak (${limit} m).`, 'info');
      }
    };
    qsa<HTMLInputElement>('[data-w]', list).forEach((input) => {
      input.addEventListener('change', () => {
        resizeRoom(Number(input.dataset.w), 'width', Number(input.value));
      });
    });
    qsa<HTMLInputElement>('[data-d]', list).forEach((input) => {
      input.addEventListener('change', () => {
        resizeRoom(Number(input.dataset.d), 'depth', Number(input.value));
      });
    });
    qsa<HTMLButtonElement>('[data-remove]', list).forEach((button) => {
      button.addEventListener('click', () => {
        activeFloor().rooms.splice(Number(button.dataset.remove), 1);
        markDirty();
        renderPlan();
        renderEditorList();
        renderSide();
      });
    });
  }

  /**
   * Geser/resize ruang pada SVG dengan Pointer Events (mouse + sentuh).
   *
   * - Transform pointer->meter memakai matriks SVG (`getScreenCTM().inverse()`),
   *   jadi tetap benar ketika SVG diskalakan/di-letterbox CSS.
   * - Saat menggeser, hanya atribut elemen yang diubah (bukan `innerHTML`):
   *   merender ulang seluruh SVG tiap `pointermove` melepas node yang sedang
   *   memegang pointer capture dan membuat pegangan "lepas" di tengah gestur.
   */
  function bindDrag(wrap: HTMLElement, floor: FloorPlan, pad: number): void {
    const svg = wrap.querySelector<SVGSVGElement>('svg');
    if (!svg) return;

    // Titik pointer dalam koordinat meter denah (0 = tepi tapak).
    const toMeter = (event: PointerEvent): { x: number; y: number } => {
      const matrix = svg.getScreenCTM();
      if (!matrix) return { x: 0, y: 0 };
      const point = svg.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      const local = point.matrixTransform(matrix.inverse());
      return { x: local.x - pad, y: local.y - pad };
    };

    const node = (room: FloorRoom): SVGGElement | null => wrap.querySelector<SVGGElement>(
      `[data-room="${cssEscape(room.key)}"]`,
    );

    // Perbarui posisi kotak, label, dan pegangan ruang aktif tanpa rebuild.
    const paintRoom = (room: FloorRoom): void => {
      const group = node(room);
      if (!group) return;
      const x = pad + room.x;
      const y = pad + room.y;
      const rect = group.querySelector('rect');
      if (rect) {
        rect.setAttribute('x', String(x));
        rect.setAttribute('y', String(y));
        rect.setAttribute('width', String(room.width));
        rect.setAttribute('height', String(room.depth));
      }
      const curl = group.querySelector('.fp-room-label');
      if (curl) {
        curl.setAttribute('x', String(x + room.width / 2));
        curl.setAttribute('y', String(y + room.depth / 2 - 0.15));
      }
      const cd = group.querySelector('.fp-room-dim');
      if (cd) {
        cd.setAttribute('x', String(x + room.width / 2));
        cd.setAttribute('y', String(y + room.depth / 2 + 0.82));
        cd.textContent = `${formatNumber(room.width, 1)} × ${formatNumber(room.depth, 1)} m`;
      }
      const grip = wrap.querySelector<SVGCircleElement>(`[data-grip="${cssEscape(room.key)}"]`);
      if (grip) {
        grip.setAttribute('cx', String(x + room.width));
        grip.setAttribute('cy', String(y + room.depth));
      }
      const title = group.querySelector('title');
      if (title) title.textContent = `${room.label || room.key} — ${formatNumber(room.width * room.depth, 1)} m²`;
    };

    let drag: DragState | null = null;

    svg.addEventListener('pointerdown', (event) => {
      const target = event.target as Element;
      const grip = target.closest<SVGCircleElement>('[data-grip]');
      const group = target.closest<SVGGElement>('[data-room]');
      const key = grip?.dataset.grip || group?.dataset.room;
      if (!key) return;
      const room = floor.rooms.find((item) => item.key === key);
      if (!room) return;
      event.preventDefault();
      const point = toMeter(event);
      drag = {
        roomKey: key,
        mode: grip ? 'resize' : 'move',
        startX: point.x,
        startY: point.y,
        origin: { x: room.x, y: room.y, width: room.width, depth: room.depth },
      };
      svg.setPointerCapture(event.pointerId);
      svg.style.cursor = grip ? 'nwse-resize' : 'grabbing';
    });

    svg.addEventListener('pointermove', (event) => {
      const active = drag;
      if (!active) return;
      const room = floor.rooms.find((item) => item.key === active.roomKey);
      if (!room) return;
      const point = toMeter(event);
      const dx = point.x - active.startX;
      const dy = point.y - active.startY;
      if (active.mode === 'move') {
        room.x = clamp(round1(active.origin.x + dx), 0, Math.max(0, floor.width_m - room.width));
        room.y = clamp(round1(active.origin.y + dy), 0, Math.max(0, floor.depth_m - room.depth));
      } else {
        const maxW = Math.max(0.5, floor.width_m - room.x);
        const maxD = Math.max(0.5, floor.depth_m - room.y);
        room.width = clamp(round1(active.origin.width + dx), 0.5, maxW);
        room.depth = clamp(round1(active.origin.depth + dy), 0.5, maxD);
      }
      room.area = round1(room.width * room.depth);
      paintRoom(room);
      markDirty();
      updateStats();
    });

    const end = (event: PointerEvent): void => {
      if (!drag) return;
      drag = null;
      svg.style.cursor = '';
      if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
  }

  /** Tanya sebelum membuang perubahan yang belum disimpan. */
  function confirmDiscardDirty(): boolean {
    if (!state.dirty) return true;
    return window.confirm('Ada perubahan denah yang belum disimpan. Buang perubahan ini?');
  }

  /** Rapatkan ruang yang keluar batas setelah ukuran tapak diperkecil. */
  function fitRoomsIntoBounds(floor: FloorPlan): void {
    for (const room of floor.rooms) {
      const maxW = Math.max(0.5, floor.width_m);
      const maxD = Math.max(0.5, floor.depth_m);
      room.width = clamp(round1(Math.min(room.width, maxW)), 0.5, maxW);
      room.depth = clamp(round1(Math.min(room.depth, maxD)), 0.5, maxD);
      room.x = clamp(round1(room.x), 0, Math.max(0, floor.width_m - room.width));
      room.y = clamp(round1(room.y), 0, Math.max(0, floor.depth_m - room.depth));
      room.area = round1(room.width * room.depth);
    }
  }

  /** Tutup dan lepas visual 3D (dipakai juga saat pindah lantai / simpan). */
  function closeViewer(): void {
    const viewerHost = qs('#fp-viewer', host);
    const button3d = qs<HTMLButtonElement>('#fp-3d', host);
    const showcaseButton = qs<HTMLButtonElement>('#fp-showcase-3d', host);
    if (viewer) {
      viewer.dispose();
      viewer = null;
    }
    if (showcase) {
      showcase.dispose();
      showcase = null;
    }
    if (viewerHost) { viewerHost.hidden = true; viewerHost.innerHTML = ''; }
    if (button3d) button3d.innerHTML = `${icon('i-cube')} Lihat 3D`;
    if (showcaseButton) showcaseButton.innerHTML = `${icon('i-cube')} 3D Pameran`;
    viewerOpen = false;
    showcaseOpen = false;
  }

  function markDirty(): void {
    state.dirty = true;
    const floor = activeFloor();
    const saveRow = qs('#fp-save-row', host);
    if (saveRow) saveRow.hidden = !state.editMode;
    // Perbarui label tombol simpan bila lantai berubah.
    const save = qs('#fp-save', host);
    if (save) save.innerHTML = `${icon('i-check')} Simpan denah lantai ${floor.floor_index}`;
  }

  async function saveFloor(): Promise<void> {
    const floor = activeFloor();
    const save = qs<HTMLButtonElement>('#fp-save', host);
    const invalid = floor.rooms.find((room) => !(room.width > 0) || !(room.depth > 0) || room.x < 0 || room.y < 0);
    if (invalid) { toast(`Ruang "${invalid.label || invalid.key}" punya ukuran/posisi tidak valid.`, 'error'); return; }
    if (!(floor.width_m > 0) || !(floor.depth_m > 0)) { toast('Ukuran denah tidak valid.', 'error'); return; }

    setBusy(save, true, 'Menyimpan…');
    try {
      const payload = {
        width_m: floor.width_m,
        depth_m: floor.depth_m,
        ceiling_height_m: floor.ceiling_height_m,
        rooms: floor.rooms.map((room) => ({
          key: room.key,
          label: room.label,
          category: room.category,
          area: room.area,
          x: room.x,
          y: room.y,
          width: room.width,
          depth: room.depth,
        })),
      };
      const saved = await api.saveFloor(project.id, floor.floor_index, payload);
      const index = state.floors.findIndex((item) => item.floor_index === floor.floor_index);
      if (index >= 0) state.floors[index] = saved;
      state.dirty = false;
      // Visual 3D lama memegang objek denah sebelum simpan; tutup agar tidak
      // menampilkan geometri basi, dan biarkan pengguna membukanya lagi.
      closeViewer();
      toast(`Denah lantai ${floor.floor_index} tersimpan.`, 'success');
      render();
    } catch (error) {
      toast(errorMessage(error), 'error');
      setBusy(save, false);
    }
  }

  async function regenerate(): Promise<void> {
    const button = qs<HTMLButtonElement>('#fp-regenerate', host);
    const hasCustom = state.floors.some((floor) => floor.is_custom);
    if (hasCustom) {
      const confirmed = window.confirm('Generate ulang menimpa semua kustomisasi denah dengan hasil dari data proyek. Lanjutkan?');
      if (!confirmed) return;
    }
    setBusy(button, true, 'Menyiapkan…');
    try {
      state.floors = await api.regenerateFloors(project.id, hasCustom);
      state.activeIndex = 0;
      state.editMode = false;
      state.dirty = false;
      toast('Denah digenerate ulang dari data proyek.', 'success');
      render();
    } catch (error) {
      toast(errorMessage(error), 'error');
      setBusy(button, false);
    }
  }

  /* ------------------------------- 3D -------------------------------- */

  function toggleViewer(): void {
    if (viewer) closeViewer();
    else void openViewer();
  }

  function toggleShowcase(): void {
    if (showcase) closeViewer();
    else void openShowcase();
  }

  async function openShowcase(): Promise<void> {
    const viewerHost = qs('#fp-viewer', host);
    const button = qs<HTMLButtonElement>('#fp-showcase-3d', host);
    if (!viewerHost || showcase) return;
    // Hanya satu tampilan 3D pada satu waktu (interior atau pameran).
    if (viewer) closeViewer();

    if (!supportsWebGL()) {
      viewerHost.hidden = false;
      viewerHost.innerHTML = emptyState(
        'Perangkat tidak mendukung visualisasi 3D',
        'WebGL tidak tersedia atau dinonaktifkan browser. Denah 2D tetap dapat digunakan sepenuhnya.',
      );
      if (button) setBusy(button, false);
      return;
    }

    viewerHost.hidden = false;
    viewerHost.innerHTML = `<div class="fp-viewer-status">${skeleton(2)} Menyiapkan pratinjau 3D…</div>`;
    if (button) setBusy(button, true, 'Memuat…');
    try {
      const module = await import('../components/building-showcase.js');
      if (disposed) return;
      const base = state.floors[0];
      const widest = state.floors.reduce((max, item) => Math.max(max, item.width_m), 0);
      const deepest = state.floors.reduce((max, item) => Math.max(max, item.depth_m), 0);
      if (viewerHost) viewerHost.innerHTML = '';
      showcase = new module.BuildingShowcase(viewerHost, {
        buildingType: state.buildingType,
        floors: state.floors.length || project.building_requirements?.floors || 1,
        width: base?.width_m || widest,
        depth: base?.depth_m || deepest,
        floorHeight: base?.ceiling_height_m,
        // Denah + bukaan fasad dari Building Model yang sama dengan gambar
        // kerja, sehingga posisi/jumlah/desain pintu & jendela identik.
        floorPlans: state.floors,
      });
      showcaseOpen = true;
      if (button) { button.innerHTML = `${icon('i-x')} Tutup 3D`; setBusy(button, false); }
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const assetFailure = /dynamically imported module|import\(|fetch|loading chunk/i.test(message);
      viewerHost.innerHTML = emptyState(
        assetFailure ? 'Pratinjau 3D belum dapat dimuat' : 'Pratinjau 3D gagal dimuat',
        assetFailure
          ? 'Versi tampilan di perangkat ini mungkin masih cache lama. Muat ulang halaman atau tutup lalu buka tab Denah kembali.'
          : errorMessage(error),
      );
      if (button) { button.innerHTML = `${icon('i-cube')} 3D Pameran`; setBusy(button, false); }
    }
  }

  async function openViewer(): Promise<void> {
    const viewerHost = qs('#fp-viewer', host);
    const button = qs<HTMLButtonElement>('#fp-3d', host);
    if (!viewerHost || viewer) return;
    if (showcase) closeViewer();

    if (!supportsWebGL()) {
      viewerHost.hidden = false;
      viewerHost.innerHTML = emptyState(
        'Perangkat tidak mendukung visualisasi 3D',
        'WebGL tidak tersedia atau dinonaktifkan browser. Denah 2D tetap dapat digunakan sepenuhnya.',
      );
      if (button) setBusy(button, false);
      return;
    }

    viewerHost.hidden = false;
    viewerHost.innerHTML = `<div class="fp-viewer-status">${skeleton(2)} Menyiapkan visualisasi 3D…</div>`;
    if (button) setBusy(button, true, 'Memuat…');
    try {
      const module = await import('../components/viewer3d.js');
      if (disposed) return;
      viewer = new module.ThreeViewer(viewerHost, state.floors, state.activeIndex);
      viewerOpen = true;
      if (button) { button.innerHTML = `${icon('i-x')} Tutup 3D`; setBusy(button, false); }
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const assetFailure = /dynamically imported module|import\(|fetch|loading chunk/i.test(message);
      viewerHost.innerHTML = emptyState(
        assetFailure ? 'Visualisasi 3D belum dapat dimuat' : 'Visualisasi 3D gagal dimuat',
        assetFailure
          ? 'Versi tampilan di perangkat ini mungkin masih cache lama. Muat ulang halaman atau tutup lalu buka tab Denah kembali.'
          : errorMessage(error),
      );
      if (button) { button.innerHTML = `${icon('i-cube')} Lihat 3D`; setBusy(button, false); }
    }
  }

  function supportsWebGL(): boolean {
    try {
      const canvas = document.createElement('canvas');
      return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'));
    } catch {
      return false;
    }
  }

  function errorMessage(error: unknown): string {
    if (error instanceof Error) return error.message;
    const code = (error as ApiError | null)?.code;
    return code ? `Gagal (${code}).` : 'Terjadi kesalahan.';
  }
}

/** Escape nilai atribut/selector; kunci ruang berasal dari data pengguna. */
function cssEscape(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value);
  return value.replace(/["\\\]]/g, '\\$&');
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Cari posisi kosong pertama (grid 0,5 m) untuk ruang baru berukuran w × d.
 * Bila tidak ada yang kosong, kembalikan pojok (0,0) dengan `overlaps: true`
 * agar UI memberi peringatan alih-alih diam-diam menumpuk ruang.
 */
function findFreeSpot(rooms: FloorRoom[], floorWidth: number, floorDepth: number, w: number, d: number): { x: number; y: number; overlaps: boolean } {
  const overlapsAt = (x: number, y: number): boolean => rooms.some((room) => (
    x < room.x + room.width && x + w > room.x && y < room.y + room.depth && y + d > room.y
  ));
  for (let y = 0; y + d <= floorDepth + 0.001; y += 0.5) {
    for (let x = 0; x + w <= floorWidth + 0.001; x += 0.5) {
      if (!overlapsAt(x, y)) return { x: round1(x), y: round1(y), overlaps: false };
    }
  }
  return { x: 0, y: 0, overlaps: true };
}