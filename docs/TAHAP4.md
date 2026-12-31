# Tahap 4 — UI/UX, Akun & Visualisasi Bangunan

Dokumen ini menjelaskan implementasi Tahap 4: redesign login, ganti kata
sandi, denah 2D yang dapat dikustomisasi, dan visualisasi 3D interaktif.

## 1. Redesign halaman login

`frontend/src/pages/login.ts` — halaman auth dua kolom:

- Panel kiri (`.auth-brand`) gelap dengan logo resmi varian `dark`, judul,
  tiga poin fitur, dan footer. Menyembunyikan teks pendukung di bawah 980 px
  agar tetap ringkas.
- Panel kanan (`.auth-card`) berisi tab Masuk/Daftar, field email, kata sandi
  dengan tombol tampil/sembunyi (`[data-toggle-password]`, ikon `i-eye` /
  `i-eye-off`), field tambahan saat mendaftar, error inline, dan tautan
  "Pelajari Rumah Tumbuh AI" ke landing.
- Animasi masuk (`animateAuth`) memakai satu `gsap.context` yang dibersihkan
  lewat `onRouteCleanup`. Tanpa GSAP atau saat `prefers-reduced-motion`,
  konten langsung tampil.

Fungsi `nextTarget()` tetap dipakai: pengguna yang sudah login dan membuka
`/login` diarahkan ke tujuan `?next=` atau `/dashboard`.

## 2. Ganti kata sandi

Backend: `POST /api/auth/password` (`backend/src/routes/auth.js`).

| Field | Aturan |
| --- | --- |
| `current_password` | wajib; diverifikasi dengan bcrypt |
| `new_password` | min. 8 karakter, maks. 128, mengandung huruf **dan** angka/karakter khusus |
| `confirm_password` | harus sama dengan `new_password` (refine Zod) |

Aturan tambahan: kata sandi baru tidak boleh sama dengan kata sandi lama
(`422 SAME_PASSWORD`).

**Status pembeda penting:**
- `422 INVALID_PASSWORD` — kata sandi saat ini salah. Sengaja **bukan 401**,
  karena klien frontend (`frontend/src/api.ts`) menghapus sesi pada setiap
  respons 401; memakai 401 akan mengusir pengguna hanya karena salah ketik.
- `401` — hanya untuk token tidak ada/tidak valid.

Frontend: bagian **Ganti kata sandi** di `frontend/src/pages/settings.ts`.
Validasi klien mencerminkan aturan server lewat indikator `#password-rules`
(8+ karakter, huruf + angka, konfirmasi sama) sebelum request dikirim.

## 3. Model data denah

Tabel `project_floors` (schema di `backend/src/db.js`):

| Kolom | Isi |
| --- | --- |
| `project_id` | FK ke `projects` (ON DELETE CASCADE) |
| `floor_index` | 1–8, unik per proyek |
| `width_m`, `depth_m` | dimensi denah (meter) |
| `ceiling_height_m` | tinggi plafon (default 3) |
| `rooms` | JSON array ruang: `key, label, category, area, x, y, width, depth, area_source` |
| `is_custom` | 1 bila pengguna pernah menyimpan kustomisasi |

Origin `(0,0)` adalah sudut barat laut denah; `x`/`y` meter, `width`/`depth`
meter.

### Generator (`backend/src/construction/floors.js`)

Modul murni (tanpa DB), dipakai route dan bisa diuji dengan angka sintetis.

1. `allocateRooms(rooms, targetArea)` — ruang dengan `count > 1` dipecah per
   instance dan diberi sufiks `_1..n`. Ruang dengan `area` eksplisit memakai
   nilai itu (`area_source: 'project_data'`); ruang tanpa luas membagi sisa
   target secara proporsional (`area_source: 'derived'`). Selisih pembulatan
   dikoreksi pada instance terbesar agar total tepat. Kunci instance dijamin
   **unik** (dua entri wizard dengan `key` sama tidak lagi bertabrakan) karena
   UI memakai `data-room` = kunci.
2. `layoutRooms(instances, width, depth)` — slice-and-dice dua arah: potongan
   dibelah pada sisi terpanjang secara bergantian dengan proporsi mengikuti
   luas alokasi, ditambah penanganan khusus 3 dan 4 ruang agar tidak berakhir
   sebagai strip tipis. Ruang selalu berada di dalam `width × depth` dan total
   luas tergambar sama dengan luas tapak.
3. `generateFloorPlan(project, floorIndex, floorCount)` — membaca
   `land_info` dan `building_requirements` (lantai, ruang, plafon). Dimensi
   denah = **tapak bangunan** (`lahan × KDB`, diskalakan √KDB agar proporsi
   lahan terbaca), bukan seluruh lahan; `land` ikut dikembalikan. Tanpa dimensi
   lahan memakai 10 × 8 m; tanpa daftar ruang memakai tata letak dasar tiga
   ruang. Keduanya menambahkan `notes[]` bahwa hasil **wajib dikustomisasi** —
   tidak ada angka yang diklaim standar.
4. `buildFloorPlans(project, floorCount)` — lantai 1 digenerate dari data;
   lantai di atasnya **deep copy** lantai 1 (`derived_from_floor: 1`) sehingga
   menggeser ruang di lantai 2 tidak menggeser lantai 1, dan tetap dapat
   dikustomisasi terpisah.

Catatan pembulatan: nama field lama tetap (`width_m`, `depth_m`) agar UI dan
data lama tidak rusak, tetapi artinya kini lebar/kedalaman **tapak**, dan
`land` menyimpan ukuran lahan + KDB yang dipakai.

Kategori ruang ditentukan `categoryForRoom()` dari `key`/`label`
(`living`, `bedroom`, `bathroom`, `kitchen`, `work`, `circulation`, `other`).
Kategori yang sama dipakai warna denah 2D dan material 3D agar konsisten.

## 4. API denah

| Endpoint | Fungsi |
| --- | --- |
| `GET /api/projects/:id/floors` | Denah semua lantai. Bila tabel kosong, digenerate deterministik dari data proyek lalu disimpan. Denah lama yang ruangnya keluar batas dirapatkan (`clampRoomsToBounds`) dan disimpan ulang saat dibaca. |
| `PUT /api/projects/:id/floors/:index` | Simpan kustomisasi satu lantai (validasi Zod ketat; `is_custom = 1`). Menolak `422 ROOM_OUT_OF_BOUNDS` bila ruang keluar tapak dan `422 DUPLICATE_ROOM_KEY` bila kunci ganda; `area` dihitung ulang dari `width × depth`, dan `area_source` diterima agar penanda luas turunan tidak hilang. |
| `POST /api/projects/:id/floors/regenerate` | Generate ulang semua lantai. `409 CUSTOM_FLOORS_EXIST` bila ada lantai kustom tanpa `force: true`. |

Semua endpoint memakai `authRequired` dan `getOwnedProject()`
(404 bila tidak ada, 403 bila bukan milik pengguna dan bukan admin).

### 4.1 Model bangunan & gambar kerja

`backend/src/construction/building-model.js` menjadi sumber geometri tunggal
untuk denah, tampak, potongan, rencana atap, lembar struktur skematik, dan
validasi (lihat `docs/DETERMINISTIC_TOOLS.md`). Generator `floors.js` kini
menambahkan koridor & tangga turunan (`area_source: 'derived'`) bila belum ada,
menempatkan tangga pada strip tepi yang sama di setiap lantai, dan
memprioritaskan ruang tamu/kerja di sisi depan (pintu masuk) sementara
dapur/kamar mandi di sisi belakang; denah kustom yang sudah tersimpan tidak
diubah. Gambar kerja PDF memakai model tersebut sehingga bukaan fasad, elevasi,
bentuk atap, grid struktur, dan lembar validasi konsisten; status dokumen
selalu skematik dan tidak mengklaim DED tervalidasi. Bentuk atap pada tampak,
potongan, rencana atap, dan rencana rangka atap mengikuti gaya 3D Pameran:
rumah → pelana (gable), gedung → cor datar + parapet (flat), bangunan lain →
lengkung (arch); klasifikasi deterministik ada di `building-type.js`.

## 5. Denah 2D interaktif

`frontend/src/components/floorplan.ts` — dipasang di tab **Denah**
(`frontend/src/pages/project-detail.ts`).

- **Render SVG** (`viewBox` dalam meter) dengan grid latar, label ruang,
  dimensi lebar/kedalaman, dan penanda "·" untuk ruang berluas turunan.
- **Mode kustomisasi**: drag untuk memindahkan ruang, seret grip sudut
  kanan-bawah untuk mengubah ukuran. Memakai Pointer Events sehingga bekerja
  untuk mouse maupun sentuh. Transform pointer→meter memakai
  `svg.getScreenCTM().inverse()`, jadi benar walau SVG diskalakan CSS
  (sebelumnya memakai asumsi skala yang membuat gerakan 2× terlalu jauh).
  Posisi di-clamp ke dalam batas denah, dan saat drag hanya atribut elemen yang
  diubah — bukan `innerHTML` — agar pointer capture tidak lepas di tengah
  gestur. Grip resize digambar di `<g class="fp-grips">` **setelah** semua
  ruang supaya tidak tertutup ruang tetangga.
- Mengubah lebar/kedalaman tapak di editor merapatkan ruang yang jadi keluar
  batas (`fitRoomsIntoBounds`), sehingga denah tidak pernah tersimpan mustahil.
  Perubahan yang belum disimpan dikonfirmasi sebelum pindah lantai/keluar mode.
- Editor samping: lebar/kedalaman/plafon, tambah ruang, ganti nama & kategori,
  hapus ruang, tombol simpan dan buang perubahan.
- Seluruh listener disambungkan ulang per render (ditandai `data-bound`) dan
  resource dilepas lewat `onRouteCleanup`.

## 6. Visualisasi 3D

`frontend/src/components/viewer3d.ts` — kelas `ThreeViewer`.

- Three.js r160 **di-vendor** di `frontend/vendor/three.module.min.js` dan
  dipetakan lewat alias esbuild `three`. `import('../components/viewer3d.js')`
  bersifat dinamis, sehingga `build.mjs` dengan `splitting: true` menghasilkan
  chunk terpisah: `app.js` ±269 KB, `chunks/viewer3d-*.js` ±10 KB, dan
  `chunks/three.module.min-*.js` ±837 KB. Three.js **tidak** masuk bundle
  utama, jadi alur RAB/AI tidak membayar biayanya.
- Menggambar **hanya lantai yang dipilih** di tab Denah (tidak menumpuk
  lantai lain). Ruang digambar sebagai pelat lantai berwarna kategori
  setinggi 4 cm plus **dinding partisi 3D** setinggi plafon lantai (dinding
  luar lebih tebal 17 cm, dinding antar-ruang 10 cm, tanpa plafon agar
  interior terlihat). Ruang yang keluar tapak dilewati.
- Bangunan dan pelat tapak dipusatkan di titik nol sehingga komposisi selalu
  berada di tengah kanvas. Tekstur prosedural (ubin lantai, plester/bata
  dinding, beton, tapak) dibuat dengan canvas tanpa aset eksternal.
- Pintu dan jendela 3D memakai `openings` (doors/windows) yang diturunkan
  backend dari geometri ruang lewat Building Model yang sama dengan gambar
  kerja. Jumlah, posisi, lebar, tinggi, ambang, jumlah kaca/mullion, bentuk
  pintu, kusen, gagang, dan relasi ke empat fasad dibawa lewat API dan dipakai
  sama oleh PDF serta 3D Pameran. Desain pintu ditetapkan deterministik per gaya:
  rumah memakai panel-kaca vertikal, gedung memakai kaca dua daun, dan hall
  memakai portal kaca; tampilan tetap skematik dan bukan detail kusen DED.
- Konstruktor menerima semua lantai + indeks aktif
  (`new ThreeViewer(host, floors, activeIndex)`), tetapi hanya lantai aktif
  yang dibangun.
- Orbit manual tanpa dependensi OrbitControls: drag kiri memutar, scroll/
  pinch zoom, drag kanan atau Shift+drag menggeser (pan) dengan konversi
  piksel ke satuan dunia sesuai jarak kamera. Tooltip ruang muncul saat hover
  dan menempel saat klik.
- **Render on-demand**: satu `requestAnimationFrame` per interaksi; berhenti
  saat idle sehingga hemat GPU dan baterai.
- `dispose()` melepas geometri, material, tekstur, renderer, `ResizeObserver`,
  dan frame yang tertunda; dipanggil saat panel ditutup atau rute berubah.
- Tanpa WebGL, halaman menampilkan pesan kegagalan (`emptyState`) alih-alih
  crash.

## 6b. 3D Pameran (eksperimen, luar bangunan)

Tombol **3D Pameran** (`#fp-showcase-3d`) di tab Denah membuka
`frontend/src/components/building-showcase.ts` — pratinjau luaran bangunan
seperti scene 3D landing page, **bukan** denah interior, hanya untuk pameran
dan tidak memengaruhi RAB maupun analisis. Bentuk atap dan tampak gambar kerja
PDF mengikuti tiga gaya yang sama (`building-type.js`) agar konsisten dengan
pratinjau 3D ini.

- **Jumlah lantai** mengikuti denah proyek (`floors.length`), lebar/kedalaman
  maksimum diambil dari denah, tinggi lantai dari `ceiling_height_m`.
- **Tiga gaya deterministik** dari teks `building_type` bebas (field tidak
  diubah menjadi enum):
  - `house` — rumah/tempat tinggal/hunian/kos/villa → atap miring (pelana)
    dengan genteng, balkon, dan halaman rumput.
  - `building` — gedung/hotel/sekolah/kampus/gudang/rumah sakit/klinik/ruko/
    kantor/mall/pabrik/dll. → fasad pita kaca bertingkat dengan atap cor datar,
    parapet, bulkhead, tandon, dan kanopi masuk.
  - `hall` — bangunan lain (masjid, kafe, gudang kreatif, dsb.) → satu hall
    dengan atap lengkung standing seam dan portal kaca tinggi sebagai pembeda.
  - Teks kosong/tidak dikenal jatuh ke `house`; pencocokan gedung dicek lebih
    dulu agar "rumah sakit" tidak terbaca sebagai rumah.
- Interaksi: seret untuk orbit, roda/pinch untuk zoom; putar otomatis pelan
  hanya saat idle dan dimatikan pada `prefers-reduced-motion`.
- Overlay selalu menyatakan **"Pratinjau eksterior eksperimental — ilustrasi,
  bukan gambar kerja"** beserta gaya dan jumlah lantai.
- Three.js tetap dimuat dinamis (chunk `building-showcase-*`), WebGL tanpa
  dukungan menampilkan pesan dan denah 2D tetap berjalan; `dispose()` melepas
  GPU, tekstur, observer, dan listener. Tombol 3D interior lama (`#fp-3d`,
  "Lihat 3D") tetap tersedia dan hanya satu viewer yang dapat terbuka.
- E2E: `frontend/e2e/showcase3d.e2e.mjs` memverifikasi ketiga gaya, jumlah
  lantai mengikuti proyek, orbit/zoom, mobile 390 px, tanpa error console.

## 7. Dukungan berbagai jenis bangunan

Denah mengikuti `building_requirements` proyek, bukan asumsi rumah tinggal.
Data ruang dari wizard bersifat bebas (jenis bangunan tidak dibatasi enum di
`prompt-to-form.js`: rumah, ruko, kos, kantor, sekolah, dsb.). Karena generator
hanya memakai `rooms[]`, `floors`, dan `land_info`, tipe bangunan apa pun
menghasilkan denah; 3D menggambar ruang apa pun yang ada di data.

## 8. Batasan

- Denah adalah **tata letak blok**, bukan gambar arsitek: tidak ada bentuk L,
  pintu, atau jendela.
- Lantai > 1 menyalin lantai 1 saat pertama dibuat.
- **Kustomisasi denah belum mengubah RAB.** Angka RAB tetap dari take-off
  deterministik; menyambungkan geometri ke volume pekerjaan butuh aturan baru
  yang belum ada.
- 3D adalah sketsa massa, partisi, pintu/jendela, dan tangga lantai terpilih,
  bukan render arsitektural (tanpa material PBR, bayangan real-time, atau detail
  kusen DED). Ruang yang berlabel tangga/stairs digambar sebagai anak tangga
  terbuka skematik tanpa bordes penutup.
- Alas 3D memakai bidang grid satu-meter dengan garis minor dan garis utama,
  bukan tekstur rumput/tanah. Grid membantu orientasi ukuran dan tetap berada
  di titik pusat yang sama dengan bangunan.
- Denah 2D menampilkan siluet tangga yang sama secara ringkas. Disclaimer
  permanen berbunyi **“Denah skematik — bukan gambar arsitektur atau DED.”**
- Browser tanpa dukungan WebGL mendapatkan pesan kompatibilitas dan tetap dapat
  memakai denah 2D. Kegagalan fetch chunk Three.js dibedakan dari perangkat yang
  tidak mendukung WebGL dan disertai petunjuk muat ulang cache/tampilan.
- Gesture pinch dua jari pada 3D memakai pembatasan rasio zoom dan smoothing;
  zoom tidak lagi menumpuk faktor terus-menerus saat jari bergerak.
