import type { Project } from '../types.js';

/**
 * Proyek aktif lintas halaman (Perencanaan, Budget & RAB, Timeline).
 *
 * Pilihan disimpan di localStorage agar berpindah menu lewat sidebar tidak
 * mengembalikan pengguna ke proyek pertama. Query `?project=` tetap menjadi
 * prioritas (tautan/refresh) dan selalu ditulis ulang ke penyimpanan.
 */
const STORAGE_KEY = 'rumah-tumbuh:active-project';

export function readActiveProjectId(): number | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value = Number(raw);
    return Number.isInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function rememberActiveProject(id: number): void {
  if (!Number.isInteger(id) || id <= 0) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, String(id));
  } catch {
    // Penyimpanan bisa diblokir (mode privat); pilihan tetap berlaku di URL.
  }
}

/** Pilih proyek dari query, lalu ingatan sesi, lalu proyek pertama. */
export function pickActiveProject(projects: Project[], requestedId?: number | null): Project | null {
  if (!projects.length) return null;
  const requested = requestedId && Number.isInteger(requestedId) && requestedId > 0
    ? projects.find((project) => project.id === requestedId)
    : undefined;
  if (requested) {
    rememberActiveProject(requested.id);
    return requested;
  }
  const rememberedId = readActiveProjectId();
  const remembered = rememberedId ? projects.find((project) => project.id === rememberedId) : undefined;
  const selected = remembered ?? projects[0] ?? null;
  if (selected) rememberActiveProject(selected.id);
  return selected;
}

/** Samakan query `?project=` dengan proyek terpilih tanpa menambah riwayat. */
export function syncProjectUrl(path: string, query: URLSearchParams, id: number): void {
  if (query.get('project') === String(id)) return;
  const params = new URLSearchParams(query);
  params.set('project', String(id));
  const search = params.toString();
  window.history.replaceState(window.history.state, '', `${path}${search ? `?${search}` : ''}`);
}
