/**
 * Registry cleanup per rute.
 *
 * Setiap modul halaman dapat mendaftarkan fungsi pembersih (timer, poll,
 * animasi, atau loop async) melalui `onRouteCleanup`. Saat pengguna berpindah
 * rute, semua pembersih dijalankan sekali agar tidak ada polling yang terus
 * berjalan di latar belakang atau mengarahkan ulang pengguna secara tak
 * terduga. Ini mencegah penumpukan request dan timer yang membuat tab berat.
 */

type Cleanup = () => void;

let cleanups: Cleanup[] = [];

/** Daftarkan pembersih. Mengembalikan fungsi untuk melepas pendaftaran. */
export function onRouteCleanup(fn: Cleanup): () => void {
  cleanups.push(fn);
  return () => {
    const index = cleanups.indexOf(fn);
    if (index >= 0) cleanups.splice(index, 1);
  };
}

/** Jalankan dan kosongkan seluruh pembersih rute aktif. */
export function runRouteCleanups(): void {
  const pending = cleanups;
  cleanups = [];
  for (const fn of pending) {
    try {
      fn();
    } catch {
      // Pembersih tidak boleh menghentikan navigasi.
    }
  }
}
