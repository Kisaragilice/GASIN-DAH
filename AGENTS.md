# AGENTS.md — Handoff untuk AI Agent

Dokumen ini untuk **AI coding agent berikutnya** (atau developer baru) yang
melanjutkan proyek ini di server. Baca file ini lebih dulu, lalu dokumen yang
disebut di bagian “Baca Dulu”.

## Status Proyek

- Nama: **Rumah Tumbuh AI** — asisten perencanaan rumah dengan 4 agen AI.
- Branch aktif: `main`.
- Tahap 1–4 selesai: frontend, backend, AI orchestration, integrasi, Docker.
- **Redesain besar 13 Des 2026** (belum di-commit saat handoff ini):
  frontend TypeScript + routing per halaman + design system CAT; hardening
  backend (helmet, index, transaksi, request ID/log JSON, paginasi).
- **Iterasi 13 Des 2026 (lanjutan)**: halaman publik `/` sebelum login,
  dashboard “control room” proyek, dan perbaikan stabilitas: registry cleanup
  per rute (`lifecycle.ts`), poll analisis yang bisa dibatalkan, guard shell
  agar tidak dirender ulang tiap navigasi, serta penghapusan `backdrop-filter`
  pada topbar. Profil browser 1440/768/390 px: tanpa error console, tanpa
  overflow horizontal, long task maksimum ~100 ms saat muat awal.
- **Iterasi 13 Des 2026 (final)**: landing publik diperluas menjadi cerita
  produk lengkap (masalah, alur, empat agen + 15 tool, zonasi, RAB/optimasi,
  QA, approval HITL, hasil, CTA), logo resmi dua varian dipakai di landing,
  login, sidebar, footer, favicon, dan boot screen, serta animasi GSAP landing
  (timeline hero, reveal ScrollTrigger, counter, parallax desktop) dengan
  cleanup penuh. Landing tetap dapat dibuka oleh pengguna login; sesi tidak
  pernah dihapus dan aksi header menyesuaikan status.
- Test backend kini **13/13** (6 test lama + 7 test knowledge engine). Frontend lulus `tsc --noEmit` dan build
  esbuild; diuji browser/CDP di 1440, 768, dan 390 px tanpa error console,
  tanpa overflow horizontal, dan tanpa long task tercatat. Rute privat,
  login, logo → landing, approval, dan pembatalan poll diverifikasi ulang.
- **Fase 1 Construction Knowledge Engine selesai (14 Des 2026)**: indeks
  SQLite FTS5 + vektor `multilingual-e5-small` (Transformers.js/ONNX CPU),
  pencarian hybrid + lookup kode AHSP, API `/api/knowledge`, CLI build/eval,
  dokumentasi `docs/KNOWLEDGE_ENGINE.md`, dan test otomatis. Snapshot dataset
  PUPR ada di `backend/knowledge/`; sumber asli `~/qwen-training` tidak diubah.
- **Iterasi 14 Des 2026 (data proyek)**: RAB gedung sekolah Bandar Lampung
  masuk indeks sebagai kategori `project_*` terpisah (1.262 dokumen) plus
  tabel `knowledge_items` berisi 1.231 butir terstruktur untuk tool
  deterministik. Ditambahkan sinyal `answerable` (termasuk penolakan saat data
  tidak ada), `data_currency`/`price_status` yang tidak menebak tahun harga,
  API `GET /api/knowledge/items`, dan `npm run knowledge:snapshot` /
  `knowledge:eval:project`. Indeks penuh kini 5.440 dokumen; test backend
  saat itu **23/23** (kini 26/26, lihat pembaruan audit di bawah). Tahun build
  tidak lagi dipakai sebagai tahun harga seed.
- **Audit & perbaikan Fase 1 (15 Des 2026)**: parser AHSP diperbaiki (judul blok
  tanpa kode tidak lagi `undefined`, komponen "Pekerja" pertama dan baris bahan
  tanpa kolom kode tidak lagi hilang; 812 → 1.096 komponen), `lookupWorkCode`
  memakai metadata komponen + melaporkan `matches`/`variant`, status publik tidak
  membocorkan path filesystem, dense search dimatikan bila dimensi vektor tidak
  cocok, dan pertanyaan harga "saat ini" ditolak bila tahun harga tidak
  dinyatakan. Harness evaluasi proyek diperbaiki (kriteria glossary, denominator
  `sheet_hit`, probe kebocoran tanpa filter). Hasil: test backend **26/26**;
  PUPR hit@1 0,9858 / hit@10 1,0000; data proyek pass@10 0,890, glossary 0,750,
  `cross_source_leak` 0 dengan filter tetapi **0,807 tanpa filter**. Detail dan
  batasan di `docs/KNOWLEDGE_ENGINE.md`.
- **Audit koneksi Qwen (15 Des 2026)**: `backend/.env` menunjuk LM Studio di
  host lain (`192.168.100.67:1234`) sehingga semua narasi gagal `fetch failed`;
  kini `AI_BASE_URL=http://inference:5000/v1` + model `qwen3.5-4b-pupr-lora`.
  Ditemukan juga prompt narasi 36.707 token (RAB 72 baris, `trace` ikut
  terkirim) ditolak batas 6.144; `buildNarrationFacts()`/`compactResult()` di
  `specialists/runtime.js` kini membatasi payload ke ~12 KB. Narasi
  dirender di UI dengan label "bukan sumber angka". Detail:
  `docs/INFERENCE_SERVICE.md` bagian "Audit koneksi Qwen dari website".
- Integrasi model AI lokal **ditunda** sesuai arahan; alur deterministik tetap
  berfungsi dan menjadi jalur uji utama.
- **Fase 2 selesai (15 Des 2026)**: inference service FastAPI/ROCm di
  `inference/` (Qwen3.5-4B Base 4-bit NF4 + adapter LoRA PUPR, RX 6600 XT
  gfx1032, `use_kernels=False` wajib), compose `inference/docker-compose.yml`
  port loopback 5000, network `gasin-inference`. Backend: `src/ai/rag.js` +
  `POST /api/knowledge/ask` (kategori `project_*` untuk pertanyaan proyek,
  `answerable`/`data_currency` deterministik, `LLM_UNAVAILABLE` 503 +
  retrieval saat service mati). Test 39/39; evaluasi `scripts/ai-eval.mjs`
  (number_overlap RAG 0,96 vs tanpa konteks 0,30; penolakan di luar domain
  3/3). Dokumentasi `docs/INFERENCE_SERVICE.md`. Direktori `~/qwen-training`
  hanya dibaca (mount read-only).
- **Fase 3 selesai (15 Des 2026)**: `backend/src/construction/` (result,
  units, geometry, ahsp-source, requirements, cost, rab, index) + route
  `/api/tools/calculations/:name`. LLM tidak pernah menghitung: semua angka
  dari fungsi deterministik yang membaca `knowledge_items`. Test backend
  **126/126** (72 test Fase 3). RAB dua baris nyata direkonstruksi persis
  (Rp10.419.184,83) dengan rekonsiliasi per `wbs_code`. Dokumentasi
  `docs/DETERMINISTIC_TOOLS.md`. Temuan data penting: 8,9% komponen AHSP
  punya `jumlah_harga` tidak konsisten → calculator selalu menghitung ulang;
  466 komponen tanpa `kode`; `work_unit` AHSP selalu null (satuan dibaca dari
  judul); tahun harga tidak tercatat; 31,8% baris AHSP sumber harga
  satuannya tidak konsisten dengan komponen (dilaporkan sebagai
  `SOURCE_PRICE_INCONSISTENT`, bukan diperbaiki).
- **Perbaikan RAB konstan (15 Des 2026)**: `cost_estimation` tanpa `items`
  memakai 72 baris RAB proyek referensi **beserta volumenya**, sehingga setiap
  proyek menghasilkan Rp1.914.768.000 (dilaporkan pemilik: ruko 4 lantai dan
  2 lantai sama). Modul baru `backend/src/construction/takeoff.js` menurunkan
  volume dari data proyek (luas bangunan, lantai, lahan, kamar mandi, ruang);
  `pipeline.js` meneruskan `project` ke tahap biaya dan `baseline_items`
  bervolume ke optimasi; `legacy.js` memakai take-off pada jalur analisis UI.
  Pekerjaan struktural memakai varian per lantai (`perFloor`,
  `perAboveGround`); tangga dilewati untuk 1 lantai. Tanpa luas bangunan,
  volume referensi tetap dipakai tetapi diberi peringatan dan
  `volume_source: reference_catalog`. Bukti: 120 m2 2 lantai Rp1.294.365.000
  vs 4 lantai Rp1.664.976.000. Test backend **184/184**. Detail di
  `docs/DETERMINISTIC_TOOLS.md` bagian "Take-off volume proyek".
- **Fase 5 selesai (15 Des 2026)**: `backend/src/ai/pipeline.js` +
  `routes/orchestrator.js` (`POST /api/orchestrator/:projectId`, riwayat
  percakapan di tabel `orchestrator_runs`). Orkestrasi deterministik: pilih
  tahap dari pesan, teruskan hasil antar specialist, isolasi kegagalan per
  tahap. Test backend **165/165**. Dokumentasi `docs/ORCHESTRATOR.md`.
- **Fase 6 selesai (15 Des 2026)**: tab **Orkestrasi** di detail proyek
  (`frontend/src/components/orchestrator.ts`), field "Jumlah penghuni" di
  wizard, tipe + klien API orchestrator. Menampilkan progres per specialist,
  sumber, asumsi, peringatan, informasi kurang, riwayat, dan kelanjutan
  percakapan. Uji browser E2E di `frontend/e2e/` (paket terpisah, 3/3 lulus di
  1440 dan 390 px, tanpa error console/overflow). Dokumentasi
  `docs/FRONTEND_INTEGRATION.md`.
- **Fase 4 selesai (15 Des 2026)**: `backend/src/ai/specialists/` (runtime
  bersama + empat specialist + `legacy.js`) dan route
  `POST /api/specialists/:name`. Alur **tools-first**: `construction/`
  menghitung lebih dulu, LLM hanya menarasikan tanpa menerima daftar tool;
  setiap angka di narasi yang tidak ada di hasil tool ditandai
  `unverified_numbers` dan tidak dipercaya. `agents.js` kini hanya re-export ke
  `specialists/legacy.js`; `runLlmAgent()`/`validateAgentOutput()` dihapus dan
  kalkulator seed (`lookupMaterialPrice`, `identifyCostSavings`) tidak lagi
  menjadi sumber angka. Test backend **148/148** (22 test Fase 4 di
  `tests/specialists.test.js`, memakai Knowledge Engine nyata). QA sempat
  melaporkan 2 baris (1.2.5, 1.3.5) salah skala seribu kali; **koreksi 1 Jan
  2027**: itu bug parser snapshot `parseNumber()` (nilai numerik Excel `2.468`
  dibaca 2468), bukan data sumber. Parser & snapshot sudah diperbaiki. Lihat
  iterasi 1 Jan 2027 di bawah. Dokumentasi `docs/SPECIALISTS.md`.
- **Tahap 1 selesai (15 Des 2026) — Core planning & UX**: prompt dashboard
  dipertahankan dan kini mengisi `/projects/new?prefill=…`; wizard mengganti
  form statis dengan form dinamis dari `POST /api/planning/form`
  (`backend/src/planning/prompt-to-form.js`, deterministik, tanpa LLM). Jenis
  bangunan bebas (tanpa enum), ruang dinamis mengikuti jenis bangunan (tambah/
  ubah/hapus), jumlah lantai bebas 1–8, `quality_mix` per kelompok
  struktur/dinding/atap/mep, gaya bebas, `priorities[]` kombinasi, dan
  `timeline_enabled`. Input anggaran dihapus dari pembuatan proyek (RAB
  dihitung sistem); `budget_limit` tetap ada di DB demi kompatibilitas dan
  hanya opsional saat edit. Bug sesi: `ensureUser()` kini memvalidasi token
  walau cache profil kosong, `visibilitychange` merender ulang rute (bukan
  mengusir ke `/login`), dan rute privat memakai `next=`. Hapus proyek
  (`DELETE /api/projects/:id`) membersihkan baris turunan dan berkas fisik,
  dengan dialog konfirmasi ketik-nama di UI. Test backend **179/179**;
  Playwright `frontend/e2e/planning.e2e.mjs` 4/4 + `orchestrator.e2e.mjs` 3/3
  lulus di 1440/768/390 px tanpa error console dan tanpa overflow.
- **Perbaikan narasi timeout (15 Des 2026, lanjutan)**: `narrate()` kini
  mengirim `maxTokens` (220) dan `timeoutMs` sendiri; sebelumnya
  `AI_MAX_TOKENS=1200` membuat model 4B menulis ±1.200 token (±120 s) dan
  diputus `AI_TIMEOUT_MS=60000` → "Gagal menghubungi AI server: ... aborted due
  to timeout". `LLMClient` kini membedakan timeout dari gagal jaringan,
  deadline analisis diperiksa sebelum memanggil model, default naik
  (`AI_TIMEOUT_MS` 180 s, `ANALYSIS_BUDGET_MS` 300 s), dan klien frontend
  memakai `ORCHESTRATOR_TIMEOUT_MS=420000` + poll analisis 6 menit. Terukur:
  throughput ±10 token/detik; narasi 127 token = 26,5 s. Orkestrasi nyata 3
  tahap dengan narasi selesai 100 s tanpa timeout. Test backend **181/181**.
- **Tahap 2 selesai (16 Des 2026) — Export RAB, dokumen sebagai konteks,
  validasi HITL**: export Excel `.xlsx` profesional dari data RAB aktual
  (`GET /api/projects/:id/rab/export`, `GET /api/analyses/:id/rab/export`,
  sheet Ringkasan/RAB/Rekap Bagian/Temuan/Validasi & Riwayat, tanpa dependensi
  baru karena ditulis dengan `backend/src/export/xlsx.js`); baris parsial
  dipisah dari `INCOMPLETE_ANALYSIS` dan membawa `missing_components`;
  unggahan dokumen diekstrak (TXT/MD/CSV, DOCX, XLSX, PDF best-effort;
  gambar/DWG/DXF `metadata_only`) dan menjadi konteks analisis
  (`documents_used`, `sources` kind `project_document`) tanpa mengubah angka
  RAB; temuan QA wajib `risk`/`recommendation`/`user_action`/`evidence`;
  approval `rab_validation` selalu dibuat dengan `impact`/`effect`, keputusan
  manusia memperbarui `rab_status`/status proyek tanpa mengubah angka dan
  tercatat abadi di tabel `approval_events` (`GET /api/analyses/:id/audit`).
  Kolom/tabel baru dimigrasikan otomatis untuk DB lama. Test backend
  **190/190**; frontend `npm run check` lulus; dokumentasi
  `docs/HUMAN_IN_THE_LOOP.md`, `docs/API_REFERENCE.md`,
  `docs/DETERMINISTIC_TOOLS.md`, dan OpenAPI diperbarui.
- **Tahap 3 selesai (16 Des 2026) — AI Infrastructure & Admin Monitoring**:
  antrean AI in-process (`backend/src/ai/queue.js`, konkurensi 1, prioritas
  admin>demo>user, batas antrean/timeout), kuota AI harian per pengguna
  (`ai_usage`), peran `user`/`demo`/`admin` + `ADMIN_EMAILS` bootstrap +
  `npm run admin:create`, privasi akun demo/admin (registrasi ditolak, kredensial
  demo dihapus dari halaman login, `/api/meta/llm` wajib login dan hanya admin
  melihat `base_url`), dashboard admin `/admin` + API `/api/admin/*` (server,
  model, antrean, penggunaan per pengguna, log `system_logs`), metrik GPU/VRAM/
  RAM hanya bila benar-benar dilaporkan inference `/health` (tidak pernah
  dikarang), klasifikasi error/timeout LLM, timeout nginx 480 s, panel tahap
  orchestrator + panggil specialist langsung di UI, dan Docker Compose root
  menyatukan web+backend+inference (satu perintah). Test backend **198/198**;
  rincian di `docs/TAHAP3.md`.
- **Tahap 4 selesai (16 Des 2026) — UI/UX, akun & visualisasi**: halaman
  login didesain ulang (brand panel + toggle kata sandi + animasi GSAP),
  `POST /api/auth/password` dengan validasi keamanan (kegagalan kata sandi
  lama sengaja **422**, bukan 401, agar klien tidak menghapus sesi), tabel
  `project_floors` + generator denah deterministik
  (`construction/floors.js`), API `GET/PUT /api/projects/:id/floors`,
  `POST .../floors/regenerate`, tab **Denah** (SVG interaktif, drag/resize,
  kustomisasi per lantai), dan visualisasi 3D Three.js r160 yang di-vendor
  dan dimuat lazy (`chunks/viewer3d-*`, `chunks/three.module.min-*`; app.js
  turun 1,1 MB → 269 KB). `frontend/Dockerfile` wajib `COPY vendor ./vendor`
  sebelum build. Test backend **202/202**; E2E `frontend/e2e/tahap4.e2e.mjs`
  5/5 lulus di 1440 dan 390 px plus regresi planning/orchestrator 7/7.
  Dokumentasi `docs/TAHAP4.md`.
- **Iterasi 16 Des 2026 — perbaikan yang dilaporkan pemilik**:
  1. *Denah keluar batas*: generator dulu menggambar ruang di seluruh lahan
     sehingga pita terakhir melimpah ke luar (ruang pada 12 × 10 m keluar area)
     dan lantai 2 berbagi objek ruang lantai 1. Kini denah = **tapak
     (lahan × KDB)**, tata letak slice-and-dice, kunci ruang dijamin unik, deep
     copy antar lantai, server menolak `ROOM_OUT_OF_BOUNDS` /
     `DUPLICATE_ROOM_KEY`, dan denah lama yang telanjur meluber dirapatkan saat
     dibaca.
  2. *Drag denah 2× terlalu jauh*: transform pointer memakai faktor skala yang
     salah; kini `getScreenCTM().inverse()`. Drag tidak lagi merender ulang
     seluruh SVG (pointer capture tidak lepas), grip resize dipindah ke lapisan
     teratas, dan `fitRoomsIntoBounds` menjaga tapak yang diperkecil.
  3. *3D hanya satu lantai datar*: `ThreeViewer` menerima semua lantai dan
     menggambar massa bertumpuk per lantai (potongan 45% plafon), lantai aktif
     ditekankan.
  4. *Tidak ada indikator progres analisis setelah pindah halaman*: bilah
     progres global di shell (`components/analysis-bar.ts`) memantau
     `?status=queued,running`, bertahan lintas rute/refresh, dan analisis yatim
     akibat restart ditandai `failed` oleh `recoverStaleAnalyses()`.
  5. *Ringkasan harga bahan/upah/alat belum ada*: `summarizeBasicPrices()` →
     `rab.extra.basic_prices`, panel "Rekap harga dasar" di tab RAB, dan sheet
     "Rekap Harga Dasar" di export Excel.
  6. *VRAM tetap terpakai saat idle*: inference melepas model setelah
     `IDLE_UNLOAD_SECONDS` (300 s) dan memuat ulang otomatis; status `/health`
     `idle` dianggap sehat oleh healthcheck compose dan backend.
  Test backend **202/202**; E2E 12/12 (3 berkas) di 1440/768/390 px.
- **Iterasi 19 Des 2026 — landing publik & mobile**:
  1. Bahasa awam di landing: "Dasar Perhitungan", label zonasi (batas luas
     bangunan, total luas lantai, area taman & resapan, jarak bebas), manfaat
     agen menggantikan nama tool, "Kendali di Tangan Anda", dan "Riwayat
     Persetujuan"; label KDB di halaman proyek/perencanaan/denah ikut
     diganti, teks teknis berulang di footer dihapus.
  2. Nav header landing kini memakai delegasi klik anchor yang aman terhadap
     section pin ScrollTrigger: `preventDefault`, hash via `history.pushState`,
     scroll ke section dengan offset header (langsung saat reduced motion).
  3. Mobile ≤1024 px: menu hamburger dengan panel kaca transparan, tautan
     "Masuk" tetap tampil di header, problem strip dibungkus agar teks tidak
     terpecah kolom, tombol hero/CTA full-width; diuji 390 px tanpa overflow.
  4. Animasi tambahan: progress bar scroll header, header berubah saat
     di-scroll, reveal berstagger, parallax, tilt kartu (desktop, pointer
     halus), counter, ambient glow; semua hanya transform/opacity dan
     menghormati `prefers-reduced-motion`.
  Frontend `npm run check` lulus; backend test 202/202; verifikasi browser
  Playwright 1440/768/390 px tanpa error console dan tanpa overflow horizontal.
- **Iterasi 19 Des 2026 (lanjutan) — 9 perbaikan pemilik + foto profil**:
  1. Tombol export Excel RAB di `.panel-head .row-actions` kini wrap dan
     full-width di layar sempit (tidak terpotong di mobile).
  2. Semua tombol/tautan aksi mendapat umpan balik tekan: CSS `:active` +
     `bindPressFeedback()` global (class `.is-pressed` pada pointerdown, hanya
     transform/filter) di `frontend/src/main.ts`.
  3. Scroll landing diringankan: ScrollTrigger reveal per grup diganti
     IntersectionObserver + satu tween GSAP; parallax scroll hanya panel
     blueprint; progress/header memakai satu listener rAF; `scroll-behavior:
     smooth` global dihapus; `backdrop-filter` di overlay scene 3D dihapus;
     will-change permanen pada kartu dihapus; pixel ratio scene 3D maks 1,35;
     scrub pin 0,25 dan jarak 180%.
  4. Istilah teknis publik dibersihkan (footer shell hanya GitHub, landing
     memakai bahasa awam; info teknis tetap di dashboard admin).
  5. Halaman login didesain ulang: brand panel gelap + kartu terang, toggle
     sandi, ringkasan manfaat; tidak lagi menampilkan URL API.
  6. Footer landing ringkas (brand + tautan + GitHub
     `https://github.com/Kisaragilice/GASIN-DAH`) dan footer shell hanya hak cipta + GitHub.
  7. GSAP dioptimalkan untuk masuk halaman, reveal, counter, dan scene 3D;
     konten tidak lagi kosong saat menunggu animasi.
  8. Salinan landing memakai bahasa natural/profesional (tanpa singkatan
     teknis dan nama agen Inggris).
  9. Workaround GPU RX 580: `inference/docker-compose.vulkan.yml` kini
     bergabung ke network `rumah-tumbuh-ai` dengan alias `inference` sehingga
     backend memakai llama.cpp Vulkan tanpa ubah env; PyTorch dihentikan dulu.
     Detail di `docs/INFERENCE_SERVICE.md`.
  - **Foto profil kustom**: kolom `users.avatar` (+ migrasi otomatis), unggah
    `POST /api/auth/avatar`, hapus `DELETE /api/auth/avatar`, sajian publik
    `GET /api/avatar/:file` (nama file acak, cache immutable). Validasi magic
    bytes JPG/PNG/WebP/GIF/BMP (SVG ditolak), batas 5 MB (`AVATAR_MAX_BYTES`),
    file di `UPLOAD_DIR/avatars`; profil mengembalikan `avatar`/`avatar_url`.
    UI di Pengaturan (pilih/pratinjau/hapus) dan avatar tampil di chip topbar,
    popover, serta shell (`components/avatar.ts`, `syncShellUser`).
  - `frontend/nginx.conf` memakai `location ^~ /api/` agar regex aset statis
    tidak menangkap URL API berakhiran `.png`/`.xlsx` (avatar dan export RAB).
    Avatar tidak lagi `loading="lazy"` (mencegah 404 saat gambar belum dimuat
    ketika dihapus) dan UI membersihkan `<img>` avatar sebelum server menghapus
    berkasnya.
  - Test backend **203/203** (termasuk validasi unggah/saji/hapus avatar);
    frontend `npm run check` lulus; dokumentasi OpenAPI/API_REFERENCE/
    INFERENCE_SERVICE diperbarui.

- **Iterasi 20 Des 2026 — 5 perbaikan + 2 fitur**:
  1. *RX 580 jatuh dari bus PCI*: `inference/recover-gpu.sh` (root) melepas
     GPU+audio dari bus, rescan, reload `amdgpu` bila perlu, lalu restart
     kontainer Vulkan; `--watch` memantau `/health` dan memulihkan otomatis;
     unit `inference/gpu-recover.service` disertakan (pasang manual dengan
     root). Tidak menyentuh kontainer proyek lain.
  2. *Idle VRAM Vulkan*: `inference/docker-compose.vulkan.yml` memakai
     `--sleep-idle-seconds ${LLAMA_SLEEP_IDLE_SECONDS:-300}`; terukur VRAM
     turun ±3,3 GB → ±17 MB setelah idle dan pulih saat chat berikutnya.
     `/health` tetap `ok` saat tidur; 503 "Loading model" juga dianggap
     sehat (`idle`) oleh healthcheck dan `LLMClient.inferenceHealth()`.
  3. *Kolom prompt*: textarea prompt proyek baru tidak bisa ditarik ke samping
     (`resize:none`), tinggi tumbuh otomatis maks 180 px/40vh dengan scroll
     internal, ikon di atas, dan form menumpuk penuh di mobile; prompt
     dashboard juga wrap penuh di mobile.
  4. *Tab detail proyek mobile (≤760 px)*: tab horizontal diganti tombol
     dropdown/hamburger (`#tabs-toggle`, `aria-expanded`) berisi semua tab;
     menutup saat klik luar/Escape/fokus pindah tab; desktop tak berubah.
  5. *Error log palsu di monitoring*: analisis yang proyek/analisisnya sudah
     dihapus saat antrean dibatalkan (`ANALYSIS_CANCELLED`, status
     `ai_usage=cancelled`, log `info`) tanpa menulis baris turunan yang
     memicu `FOREIGN KEY constraint failed`.
  6. *Antrean AI per pengguna*: `AiQueue.stats()` menyertakan
     `user_name`/`user_email`, posisi pending, `by_user`, dan `totals.cancelled`;
     `/api/ai/usage` menambah `queue.mine` (posisi pengguna sendiri, tanpa
     identitas lain); dashboard admin menampilkan tabel antrean menunggu,
     ringkasan per pengguna, kolom antrean/sisa kuota di tabel penggunaan &
     daftar pengguna. Sidebar menampilkan status antrean milik sendiri.
  7. *Admin hapus akun*: `DELETE /api/admin/users/:id` (adminOnly) menghapus
     akun + proyek/analisis/notifikasi (cascade), berkas proyek & avatar di
     disk, menolak hapus diri sendiri (`CANNOT_DELETE_SELF`) dan admin
     terakhir (`LAST_ADMIN`), mencatat log `info` kategori `admin`. UI daftar
     pengguna punya tombol Hapus + dialog konfirmasi ketik email.
  Test backend **208/208** (5 test baru `tests/iterasi20.test.js`); frontend
  `npm run check` lulus; diverifikasi browser Playwright 1440/768/390 px.
- **Iterasi 21 Des 2026 — inference CPU stabil setelah RX 580 jatuh lagi**:
  1. Ditemukan bukti di `journalctl -k -b -1`: root port `0000:00:03.0`
     melaporkan `AER: Uncorrectable (Fatal)`, `amdgpu 0000:03:00.0: device lost
     from bus`, `pci_channel_io_perm_failure`, lalu `AER: device recovery
     failed`. Fan RX 580 berputar maksimum, `vulkaninfo` dan `llama-server`
     tertahan di state `D`, dan btop tidak bisa dibuka. Link PCIe mati sehingga
     reset sysfs/`recover-gpu.sh` lama ikut menggantung; **hanya reboot** yang
     memulihkan.
  2. Jalur AI default dipindah ke **CPU-only**:
     `inference/docker-compose.cpu.yml` (image `llama.cpp:server`, tanpa
     `/dev/dri`/`/dev/kfd`), container `gasin-dah-inference-cpu`, alias network
     `inference:5000`, port health `127.0.0.1:5001`. Terukur Xeon E5-2680 v4:
     ±4,8 token/detik, RAG 91 token + 2.044 konteks ±46 s, VRAM 0 MB.
  3. `inference/recover-gpu.sh` dibuat aman: tidak lagi menulis ke sysfs PCI,
     mendeteksi `device lost`/AER fatal lalu langsung menyarankan
     `sudo reboot`, dan semua operasi Docker memakai `timeout`. Unit
     `inference/gpu-recover.service` kini hanya opsional untuk mode Vulkan.
  4. Compose Vulkan tetap ada sebagai eksperimental, tetapi bukan default dan
     tidak boleh berjalan bersamaan dengan CPU/PyTorch.
  `/api/health` backend tetap `ai.reachable: true` dengan CPU; `POST
  /api/knowledge/ask` diuji nyata dan menjawab AHSP dalam ±46 s tanpa menyentuh
  GPU. Dokumentasi diperbarui di `docs/INFERENCE_SERVICE.md`.
- **Iterasi 21 Des 2026 (lanjutan) — antrean admin/demo & bilah analisis**:
  1. Admin selalu langsung dijalankan tanpa menunggu antrean/slot dan tidak
     terkena batas antrean; demo didahulukan dari user biasa dan kuota demo
     selalu tanpa batas (`quotaLimitForRole('demo') = 0`).
  2. `GET /api/analyses` menyertakan posisi antrean nyata
     (`queue_position`/`queue_total`), waktu tunggu, dan durasi berjalan
     (`elapsed_ms`) dari antrean in-process.
  3. Bilah progres analisis menampilkan waktu nyata yang berjalan (bukan
     estimasi) serta nomor antrean "Antrean X dari Y".
  Test backend diperbarui; dokumentasi `docs/TAHAP3.md` dan
  `docs/DEPLOYMENT.md` ikut diperbarui.
- **Iterasi 21 Des 2026 (lanjutan 2) — compose GPU opt-in**: root
  `docker-compose.yml` tidak lagi ikut menyalakan service inference GPU secara
  default (profil `gpu-inference`, tanpa `depends_on` dari backend). Default
  server tetap web + backend; inference AI dijalankan terpisah lewat
  `inference/docker-compose.cpu.yml` dengan alias network `inference`.
  Ini mencegah `docker compose up -d --build` tanpa sengaja menyentuh RX 580.
- **Iterasi 21 Des 2026 (lanjutan 3) — pemilihan GPU Vulkan**: server
  terdeteksi memiliki RX 580 (`Vulkan0`, gfx803) dan RX 6600 XT (`Vulkan1`,
  gfx1032). Compose Vulkan memakai `--device` eksplisit. Multi-GPU secara
  teknis bisa lewat Vulkan, tetapi tidak disarankan (arsitektur berbeda,
  model 3 GB muat di satu GPU, RX 580 tidak stabil).
- **GPU Vulkan auto-detect (Pasca-reboot, RX 580 dicabut)**: setelah RX 580
  dilepas dari bus, RX 6600 XT menjadi `Vulkan0` sehingga `--device Vulkan1`
  hardcoded membuat kontainer Vulkan **exit(1) setiap reboot**.
  `inference/docker-compose.vulkan.yml` kini TIDAK mengirim `--device` secara
  default (llama.cpp memakai semua GPU Vulkan terdeteksi); override manual
  lewat `LLAMA_VULKAN_DEVICE` di `.env` bila perlu. Alur pengguna cukup
  `docker compose -f inference/docker-compose.vulkan.yml up -d` / `down`.
  Terverifikasi: kontainer start, `/health` ok, chat 30 token ±6 s, VRAM
  ±3,3 GB terpakai.
- Folder `prompts/` **sudah tidak dipakai** dan diabaikan Git. Jangan
  mengembalikannya ke repo.
- `graphify-out/` (hasil audit graph) **ter-track di Git**. Jalankan
  `graphify update .` setelah perubahan struktur; lihat bagian “Working Tree”.

## Arah Pengembangan Aktif (13 Des 2026)

1. **Fokus non-AI dulu.** Jangan mengerjakan integrasi AI lebih lanjut
   (orkestrator, prompt, tool, LLM) sampai ada instruksi lanjutan. Kode AI
   yang ada dipertahankan dan tidak boleh rusak.
2. **Redesain UI/UX bertema CAT** (Caterpillar): kuning = aksen utama, hitam =
   kontras/elemen visual, putih = dasar. Kesan: modern, profesional, kokoh,
   terpercaya. **Sudah diimplementasikan** di `frontend/src/styles/`.
3. **Navigasi per halaman** memakai History API. **Sudah diimplementasikan**;
   tidak boleh kembali ke navigasi anchor.
   - `/` = landing publik yang **selalu dapat diakses**, termasuk oleh pengguna
     login (aksi header berubah menjadi Workspace/Proyek baru; sesi tidak
     dihapus). Klik logo di mana pun menuju `/`; di landing, klik logo hanya
     menggulir ke atas tanpa render ulang.
   - Rute privat (`/dashboard`, `/projects`, `/agents`, `/planning`, `/budget`,
     `/timeline`, `/settings`) dijaga; tanpa token diarahkan ke
     `/login?next=…`. `/login` menangani masuk dan daftar (`?tab=register`).
4. **TypeScript = standar frontend.** **Sudah dimigrasikan** dengan `strict`;
   build esbuild menghasilkan `frontend/dist/`. File JS vanilla lama dihapus.
5. **GSAP** untuk animasi masuk halaman, counter, dan landing (hero timeline,
   reveal ScrollTrigger per kelompok, parallax ringan desktop), dengan
   `gsap.context` + cleanup saat pindah rute. Hanya `transform`/`opacity`;
   `prefers-reduced-motion` mematikan animasi dan langsung menampilkan konten.
   Timer/poll/loop async per halaman wajib didaftarkan lewat `onRouteCleanup` di
   `frontend/src/lifecycle.ts`.
6. **Dashboard = control room**, bukan template admin: status workspace,
   rail metrik ringkas, proyek aktif, “Butuh perhatian”, kendali anggaran,
   pipeline agen, dan aktivitas terbaru. Hindari kartu statistik berulang,
   hero promosi, atau data karangan.
6. **Audit & optimasi backend** sudah mencakup helmet, index, transaksi,
   request ID/log JSON, paginasi, dan validasi path upload.
7. Jangan mengambil keputusan besar / mengubah fitur utama tanpa arahan.
   Jangan menghapus kode, fitur, dokumen, atau info teknis yang masih relevan.
8. Instruksi pemilik yang terpotong pada handoff sebelumnya **sudah tidak
   relevan**; jika ada instruksi baru yang terpotong, minta kelengkapan.

## Audit Baseline (12 Des 2026)

Kondisi terukur sebelum perubahan apa pun:

- **Frontend**: vanilla JS tanpa build step. `index.html` (494 baris), `app.js`
  (1.160 baris), `styles.css` (752 baris), `api.js` (173), `utils.js` (146),
  `config.js` (30), `animations.js` (119). GSAP + ScrollTrigger di-vendor di
  `frontend/vendor/`. Tidak ada `package.json`, `tsconfig`, atau tipe.
- **Navigasi bermasalah**: tautan sidebar `#planning` dan `#settings` tidak
  memiliki elemen target; `#agents` dan `#timeline` adalah bagian dalam satu
  halaman, bukan halaman terpisah. Breadcrumb hanya diperbarui saat detail
  proyek dibuka; selain itu selalu “Dashboard”. Ini sumber kesan menu
  “berantakan”.
- **Halaman**: satu halaman panjang berisi hero (`#dashboard`), stats, split
  agen/timeline, split budget/aktivitas, proyek, wizard. Belum ada routing
  per-halaman.
- **Backend**: Express 4 + `node:sqlite` (`DatabaseSync`), JWT, Zod, multer,
  express-rate-limit, Swagger. Modul inti: `server.js`, `config.js`, `db.js`,
  `routes/*`, `ai/*`. `express.json` limit 1 MB.
- **Database**: SQLite, schema di `backend/src/db.js`, seed demo.
- **Test**: `backend/tests/api.test.js`, 6 test, semuanya lulus pada audit.
- **Risiko regresi utama**: `app.js` memegang seluruh integrasi UI–API dan
  selektor DOM langsung; migrasi TypeScript harus menjaga ID/struktur HTML
  atau memperbarui keduanya bersamaan.
- **Temuan graphify**: god node `getDb()`, `loadDashboard()`, `runAnalysis()`;
  `app.js` (Frontend App Logic) kohesi rendah (0.124) → kandidat dipecah saat
  migrasi TS. Banyak edge “GSAP internals” adalah artefak fungsi minified
  (`r()`, `s()`, `Bc()`), bukan arsitektur aplikasi. Graph dibangun dari commit
  `3f76d1b`; jalankan `graphify update .` setelah perubahan struktur.

### Status temuan audit (13 Des 2026)

Frontend (sudah diperbaiki pada redesain):

1. Polling analisis kini memakai timer yang dilacak dan dibatalkan saat pindah
   rute/logout lewat `frontend/src/lifecycle.ts` (`onRouteCleanup`).
2. Dialog punya *focus trap*, `Escape`, dan mengembalikan fokus ke pemicu.
3. Navigasi per halaman memakai History API; breadcrumb dan menu aktif akurat.
4. `animations.ts` menyimpan `gsap.context` dan membersihkannya saat rute
   berubah.

Backend (sudah diperbaiki):

1. Index tambahan untuk `notifications(user_id, is_read)`,
   `project_files(project_id)`, `projects(status)`, `approvals(status)`,
   `analysis_results(status)`.
2. `helmet`, transaksi untuk operasi multi-tulis, request ID + log JSON.
3. `JWT_SECRET` wajib ≥32 karakter saat `NODE_ENV=production`; CORS tidak
   terbuka `*` di produksi (butuh `APP_ORIGIN`).
4. Validasi path upload memakai `path.relative()` yang ketat.
5. Paginasi untuk `/api/analyses` dan `/api/notifications`.

Masih tersisa:

- **`node:sqlite` (`DatabaseSync`) sinkron** → memblokir event loop saat query
  berat. Cukup untuk demo satu server, bukan konkurensi tinggi.
- Pesan error internal dikirim ke klien saat `NODE_ENV !== 'production'`
  (disengaja untuk debugging; jangan aktif di produksi).

## Baca Dulu

| File | Isi |
| --- | --- |
| [`README.md`](README.md) | Gambaran produk, cara jalan, deployment, port |
| [`docs/AGENT_ARCHITECTURE.md`](docs/AGENT_ARCHITECTURE.md) | Alur 4 agen & orkestrator |
| [`docs/TAHAP4.md`](docs/TAHAP4.md) | Tahap 4: login, ganti kata sandi, denah 2D, 3D |
| [`docs/FRONTEND_INTEGRATION.md`](docs/FRONTEND_INTEGRATION.md) | Fase 6: integrasi frontend, kontrak, uji E2E |
| [`docs/ORCHESTRATOR.md`](docs/ORCHESTRATOR.md) | Fase 5: pipeline, penerusan konteks, batasan |
| [`docs/SPECIALISTS.md`](docs/SPECIALISTS.md) | Fase 4: runtime specialist, kontrak 4 agen, batasan |
| [`docs/DETERMINISTIC_TOOLS.md`](docs/DETERMINISTIC_TOOLS.md) | Calculator Fase 3: rumus, satuan, harga, status |
| [`docs/TOOL_SPECS.md`](docs/TOOL_SPECS.md) | 15 tool agen (Fase 0, belum terhubung ke calculator Fase 3) |
| [`docs/DETERMINISTIC_TOOLS.md`](docs/DETERMINISTIC_TOOLS.md) | Calculator konstruksi Fase 3: rumus, satuan, harga, status |
| [`docs/HUMAN_IN_THE_LOOP.md`](docs/HUMAN_IN_THE_LOOP.md) | Approval & keputusan manusia |
| [`docs/API_REFERENCE.md`](docs/API_REFERENCE.md) | Endpoint dan format respons |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Deployment, backup, HTTPS, troubleshooting |
| [`docs/COMPETITION.md`](docs/COMPETITION.md) | Checklist lomba & skrip demo |
| [`backend/README.md`](backend/README.md) | Detail backend dan env |
| [`frontend/README.md`](frontend/README.md) | Integrasi frontend dan file |

## Peta File Penting

```text
backend/src/server.js              bootstrap Express + route mounting
backend/src/config.js              semua env & default
backend/src/db.js                  schema SQLite + seed demo
backend/src/http.js                envelope sukses/error
backend/src/middleware/auth.js     verifikasi JWT
backend/src/routes/projects.js     proyek, wizard, analyze, budget, timeline
backend/src/routes/floors.js       Tahap 4: API denah per lantai
backend/src/construction/floors.js Tahap 4: generator denah deterministik
backend/src/construction/building-model.js Model bangunan tunggal: geometri,
                                   bukaan/akses, tangga, atap, grid struktur
                                   skematik, level, dan validasi gambar kerja
backend/src/routes/analyses.js     detail analisis, tool trace, approval
backend/src/routes/misc.js         health, live, dashboard, notifications, meta
backend/src/ai/orchestrator.js     lifecycle analisis + narasi LLM + fallback
backend/src/ai/agents.js           re-export kompatibilitas -> specialists/legacy.js
backend/src/ai/specialists/        Fase 4: runtime + 4 specialist + legacy adapter
backend/src/ai/documents.js        Tahap 2: konteks dokumen unggahan untuk analisis
backend/src/files/extract.js       Tahap 2: ekstraksi teks PDF/DOCX/XLSX/TXT/CSV
backend/src/export/                Tahap 2: penulis XLSX + export RAB aktual
backend/src/routes/specialists.js  API empat specialist
backend/src/ai/pipeline.js         Fase 5: pipeline + deteksi tahap + ringkasan
backend/src/routes/orchestrator.js API orchestrator + riwayat percakapan
backend/src/planning/            Tahap 1: prompt-to-form (skema form dinamis)
backend/src/routes/planning.js   API POST /api/planning/form
backend/src/engineering/          Engineering Engine tahap awal: building-model
                                   (satu sumber data), frame (rangka 2D dari
                                   Building Model), analysis (orkestrasi solver),
                                   solver-client, validation, design (fondasi)
backend/src/routes/engineering.js  API /api/engineering/*
backend/tests/engineering.test.js  test Building Model, analisis, API, desain
engineering/                       service solver OpenSeesPy (Python, CPU-only):
                                   frame_solver.py, server.py (antrean 1 worker),
                                   Dockerfile, tests/, examples/simple_frame.json
backend/src/ai/tools.js            registry 15 tool deterministik
backend/src/ai/llm.js              klien OpenAI-compatible + timeout
backend/src/knowledge/             Construction Knowledge Engine (embedder,
                                   dataset, project, xlsx, SQLite store,
                                   retrieval, build)
backend/src/routes/knowledge.js    API status/search/works/documents/ask
backend/src/routes/tools.js        API /api/tools/calculations (Fase 3)
backend/src/construction/          Deterministic Construction Tools (Fase 3):
                                   result (kontrak+status), units, geometry,
                                   ahsp-source (baca koefisien/harga),
                                   requirements, cost, rab, index (facade)
backend/scripts/knowledge-*.mjs    CLI model/snapshot/build/eval/eval-project
backend/scripts/ai-eval.mjs        evaluasi RAG vs no-RAG (Fase 2)
backend/knowledge/                 snapshot rag_knowledge + project_knowledge
                                   + eval + manifest
backend/src/docs/openapi.js        spesifikasi Swagger

frontend/index.html                shell SPA + sprite SVG + boot screen + favicon
frontend/assets/                   logo WebP teroptimasi (light/dark) + favicon
frontend/src/main.ts               bootstrap, guard sesi, dispatch rute, 404
frontend/src/router.ts             History API routing + intersepsi tautan
frontend/src/lifecycle.ts          registry cleanup per rute (timer/poll async)
frontend/src/layout.ts             sidebar/topbar, breadcrumb, notifikasi, badge
frontend/src/state/session.ts      satu-satunya modul penyimpan sesi (token/user)
frontend/src/api.ts                klien fetch bertipe + JWT + timeout
frontend/src/types.ts              tipe data API
frontend/src/utils.ts              escape, format, toast, dialog/focus trap, state
frontend/src/animations.ts         GSAP context, animasi halaman, landing, counter
frontend/src/components/brand.ts   logo resmi dua varian + tautan beranda
frontend/src/components/floorplan.ts Tahap 4: tab Denah (SVG 2D + kustomisasi)
frontend/src/components/viewer3d.ts Tahap 4: visualisasi 3D (Three.js, lazy chunk)
frontend/src/components/building-showcase.ts 3D Pameran eksterior eksperimental (3 gaya, lazy chunk)
frontend/src/three.d.ts            deklarasi minimal Three.js untuk tsc strict
frontend/src/components/orchestrator.ts panel AI Orchestrator (Fase 6)
frontend/e2e/                      uji browser Playwright (planning, orchestrator, tahap4)
frontend/src/components/ui.ts      UI bersama: header, kartu, switcher, approval
frontend/src/pages/*.ts            landing, login, dashboard, projects,
                                   project-new, project-detail, agents,
                                   planning, budget, timeline, settings
frontend/src/styles/*.css          design system CAT (base/shell/components/
                                   pages/landing/responsive)
frontend/scripts/build.mjs         konfigurasi esbuild (JS + CSS → dist/)
frontend/package.json              skrip build/dev/typecheck/check
frontend/tsconfig.json             TypeScript strict

docker-compose.yml                 web (nginx) + backend + volume
frontend/nginx.conf                serve statis + proxy /api → backend:4000
backend/Dockerfile                 image Node 24
frontend/Dockerfile                image nginx
inference/server.py                inference service FastAPI (Fase 2)
inference/Dockerfile               image ROCm + Qwen3.5-4B + LoRA
inference/docker-compose.yml       compose inference (port 127.0.0.1:5000)
```

## Menjalankan

### Development (laptop)

```bash
# backend
cd backend
cp .env.example .env        # sekali; isi AI_BASE_URL/AI_API_KEY/AI_MODEL
npm install
npm start                   # http://localhost:4000

# frontend (terminal lain)
cd frontend
npm install
npm run build               # hasil ke frontend/dist/
python3 -m http.server 5500 --bind 0.0.0.0
# http://localhost:5500
```

`npm run dev` menjalankan esbuild watch. `frontend/src/config.ts` otomatis
memakai `http://<host>:4000/api` pada port dev (5500, 3000, 5173, 5174, 4173).
Restart backend setelah mengubah `.env`. Server statis wajib punya fallback SPA
ke `index.html` agar deep link seperti `/projects/2` tidak 404.

### Docker (server / laptop ini)

```bash
cp backend/.env.example backend/.env   # isi secret + LLM
docker compose up -d --build            # port publik saat ini 8235
docker compose ps
```

Cek:

```bash
curl http://localhost:8235/api/live
curl http://localhost:8235/api/health
```

Jika root `.env` berisi catatan bebas (bukan `KEY=VALUE`), Compose gagal dengan
`key cannot contain a space`. Gunakan:

```bash
docker compose --env-file .env.docker.example up -d --build
```

Catatan: `docker-compose.yml` di HEAD memetakan `8235:80` secara hardcoded
(`WEB_PORT` tidak lagi dipakai Compose). Jika 8235 terpakai, ubah baris
`ports` di `docker-compose.yml` (dan dokumentasi terkait) sebelum build.

### Port

- Web publik: `8235` (lihat `ports` di `docker-compose.yml`) → ubah di sana
  bila perlu.

### Storage server

`docker image prune -f` dan container `Exited` yang tak terpakai aman dibersihkan.
`docker system prune -a` **jangan** dijalankan: image proyek lain di server yang
sama (pixora, waspadain, lrcmis, llama.cpp, image Playwright lama) akan terhapus
dan harus di-pull/di-build ulang. Volume Docker juga **tidak** boleh
di-prune — berisi SQLite dan upload proyek.
- Backend internal: `4000`, tidak di-expose. Jangan ubah kecuali juga mengubah
  `docker-compose.yml` dan `frontend/nginx.conf`.
- Dev: frontend `5500`, backend `4000`.

## Perintah Penting

```bash
# test backend (wajib sebelum commit)
cd backend && npm test

# frontend: typecheck + build
cd frontend
npm run typecheck           # tsc --noEmit
npm run build               # esbuild → frontend/dist/app.js + styles.css
npm run check               # typecheck + build

# knowledge engine (backend)
cd backend
npm run knowledge:model         # sekali: unduh model embedding ke backend/models
npm run knowledge:snapshot      # buat ulang snapshot data proyek dari RAB.xlsx
npm run knowledge:build         # bangun backend/data/knowledge.db (~17 menit CPU)
npm run knowledge:eval          # evaluasi PUPR -> knowledge/eval-report.json
npm run knowledge:eval:project  # evaluasi 145 QA data proyek

# log & status docker
docker compose --env-file .env.docker.example ps
docker compose --env-file .env.docker.example logs -f backend

# update di server
git pull
docker compose up -d --build
```

Test backend memakai `DATABASE_PATH=:memory:` dan `AGENT_MODE=deterministic`;
tidak memanggil LLM asli.

## Konvensi Kode

- Frontend memakai **TypeScript strict + esbuild** (tanpa framework UI).
  `frontend/src/` adalah sumber kebenaran; `frontend/dist/` dihasilkan dan
  di-`.gitignore`. Jangan menambah dependensi besar tanpa alasan kuat.
- Routing per halaman memakai History API (`src/router.ts`), bukan anchor.
  Setiap halaman adalah modul di `src/pages/` yang merender ke `#view`.
- GSAP hanya untuk animasi masuk halaman/counter; setiap rute membuat
  `gsap.context` dan memanggil cleanup. Konten dinamis memakai transisi CSS.
- Pertahankan `prefers-reduced-motion`, fallback tanpa GSAP, label ARIA, focus
  trap dialog, dan modal yang bisa ditutup.
- Semua respons API memakai envelope:
  `{ success, data, message, timestamp }`; error:
  `{ success: false, error: { code, message, details? } }`.
- Route backend memakai `wrap()`, validasi Zod, dan prepared statement SQLite.
- **Calculator baru (Fase 3)**: tambahkan fungsi murni di
  `backend/src/construction/`, daftarkan di `CALCULATIONS` (`index.js`),
  tambahkan schema Zod di `routes/tools.js`, tulis test rumus (angka sintetis)
  + test data nyata, dan dokumentasikan di `docs/DETERMINISTIC_TOOLS.md`.
  Jangan pernah mengarang koefisien/harga; `null` ≠ 0; parameter pengurang
  (bukaan, overhead, pajak, faktor) wajib eksplisit.
- Tool agen lama: daftarkan di `backend/src/ai/tools.js`, tambahkan ke agen di
  `agents.js`, dokumentasikan di `docs/TOOL_SPECS.md`, dan tambahkan test.
- Perubahan endpoint wajib memperbarui `backend/src/docs/openapi.js`.
- Bahasa UI dan dokumentasi: Indonesia. Kode/identifier: Inggris.

## Aturan Secret & Keamanan

- **Jangan pernah commit** `.env`, `backend/.env`, API key, token, atau data
  pengguna. `.gitignore` sudah menutup `.env`, database, dan upload.
- `JWT_SECRET` wajib diganti di produksi (`openssl rand -hex 32`).
- Jangan expose port LLM (`1234`) ke internet; cukup jaringan internal.
- Jangan jalankan `docker compose down -v` tanpa backup — volume berisi SQLite
  dan upload.
- Akun demo (`demo@rumahtumbuh.ai` / `demo123`) hanya untuk demo; nonaktifkan
  atau ganti password jika publik.
- Jangan force-push `main` dan jangan menulis ulang history tanpa instruksi.

## Working Tree (per 15 Des 2026)

- Redesain besar + iterasi landing/logo + Fase 1 Knowledge Engine belum
  di-commit; lihat `git status` sebelum bekerja.
- **Tiga berkas biner di root ter-track tetapi terhapus di working tree**
  (`RAB.xlsx`, `Detail-Engeering-Desain.pdf`, `Work-Breakdown-Structure.jpeg`).
  Salinannya hanya ada di `~/qwen-training/dataset/raw/`. Snapshot
  `backend/knowledge/project_knowledge.jsonl` sudah dibuat dari salinan itu, jadi
  build tidak membutuhkan file root tersebut. Jangan commit penghapusan tanpa
  keputusan pemilik; pulihkan dengan `git restore <file>` bila perlu.
- `frontend/node_modules/` dan `frontend/dist/` di-`.gitignore`; jangan commit.
- `backend/models/` (model embedding ±129 MB) dan `backend/data/knowledge.db`
  di-`.gitignore`; Docker mengunduh model dan membangun indeks saat build.
  `backend/knowledge/*.jsonl` (snapshot dataset) **harus ikut commit**, termasuk
  laporan eval terbaru bila ingin dijadikan bukti.
- Logo sumber di root (`logo.webp`, `logo-tranparan.webp`, `logo.jpeg`) belum
  ter-track; salinan teroptimasi ada di `frontend/assets/` dan **harus ikut
  commit** karena dipakai build/Docker. Jangan menggambar ulang logo atau
  mengganti dengan teks.
- `graphify-out/` ter-track di Git dan sudah diperbarui dengan `graphify update .`
  setelah penambahan `lifecycle.ts`, `pages/landing.ts`, `components/brand.ts`,
  `state/session.ts`, dan `styles/landing.css`. Artefak graph ikut berubah;
  sertakan bersama commit struktural atau putuskan lain bersama pemilik.
  Perubahan Knowledge Engine (15 Des) belum dijalankan ulang lewat graphify.
- `prompts/` ada di disk tetapi di-`.gitignore`; jangan dihapus tanpa konfirmasi.
- `.gitignore` juga mengabaikan `screenshot_1.png` dan `screenshot_2.png`.

## Batasan & Masalah yang Diketahui

1. **LLM bisa timeout** pada model 4B. Orkestrator memakai circuit breaker:
   jika satu agen gagal, agen berikutnya langsung deterministik
   (`llmDisabled = true`). Ini disengaja. Jika ingin setiap agen mencoba LLM,
   ubah `backend/src/ai/orchestrator.js` dan uji ulang.
2. **Validasi output LLM** hanya skema minimum. Output aneh tetap bisa lolos
   jika field wajib terisi; pertimbangkan validasi lebih ketat.
3. **Timeline** awalnya 0% sampai ada update progres lewat
   `POST /api/projects/:id/timeline/update`.
4. **Belum ada ekspor PDF** atau peta interaktif. Detail proyek sudah menjadi
   halaman terpisah `/projects/:id` dengan tab.
5. **Email akun read-only** di UI karena backend belum mendukung perubahan
   email.
6. **SQLite** cukup untuk satu server/demo; belum multi-tenant.
7. **Harga material** masih katalog seed, bukan API supplier real-time.
8. **Root `.env` di laptop dev** berisi catatan bebas dan membuat Compose biasa
   gagal. Jangan hapus tanpa konfirmasi; gunakan `--env-file`.
9. **Docker tidak hot reload**. Setelah mengubah kode, rebuild:
   `docker compose up -d --build`.
10. **Knowledge engine**: build indeks penuh di CPU membutuhkan ~12–17 menit
    untuk 5.440 dokumen; vektor dipindai in-memory (belum ANN); katalog harga
    masih seed/internal dan **tahun berlakunya tidak tercatat** (`price_status:
    unknown`, jangan dianggap harga terkini; pertanyaan harga "saat ini" ditolak).
    Model embedding diunduh saat build Docker sehingga build butuh internet
    sekali; runtime tetap offline. Pertanyaan data proyek **wajib** memakai
    filter `categories: project_*`; tanpa filter 80,7% pertanyaan proyek
    tercampur dokumen regulasi. Satu pertanyaan istilah (Stop Kontak) tetap gagal
    karena glossary sumber menempel di baris berikutnya; perbaiki di pipeline
    data, jangan mengarang teks. Bila model tidak tersedia saat runtime, provider
    hash 512 dim membuat dense search dimatikan (status melaporkan
    `vector_index.compatible: false`).
11. **Inference service (Fase 2)**: butuh GPU AMD + ROCm; di mesin ini hanya
    berguna dengan `inference/docker-compose.yml` (port 127.0.0.1:5000).
    Backend tanpa service tetap jalan (mode deterministik / 503 LLM_UNAVAILABLE
    pada /ask). `use_kernels=False` wajib untuk gfx1032. Generasi ±20–40 s
    per jawaban dan satu generasi serentak; jangan integrasikan ke UI polling
    tanpa timeout panjang (`AI_TIMEOUT_MS`). Direktori `~/qwen-training` hanya
    dibaca (mount read-only); jangan training ulang atau mengubah adapter.
    Workaround RX 580 memakai `inference/docker-compose.vulkan.yml` (lihat
    `docs/INFERENCE_SERVICE.md`); jangan berjalan bersamaan dengan PyTorch atau
    proses GPU lain. Jika GPU jatuh dari bus (`PCI error`/`device lost from
    bus`), `docker restart` tidak cukup — perlu reboot host.
12. **Deterministic tools (Fase 3)**: AHSP nasional (`ahsp_coefficient`) belum
    punya harga sehingga harga satuan nasional `unavailable` sampai ada harga
    input; satuan pekerjaan dibaca dari judul AHSP (judul tanpa pola `1 m3`
    hanya memberi peringatan); konversi satuan terbatas pada panjang
    (mm/cm/m) dan massa (kg/ton); `OH` dipasangkan dengan harga per Hari
    sebagai konvensi data proyek (`SATUAN_UPAH_SETARA`); rekonsiliasi RAB
    butuh `wbs_code` karena namespace kode WBS ≠ kode AHSP; modul ini belum
    terhubung ke 15 tool agen lama (`ai/tools.js`, pekerjaan Fase 4).
13. **Test browser ada di `frontend/e2e/`** (paket terpisah): `planning.e2e.mjs`
    (Tahap 1) dan `orchestrator.e2e.mjs` (Fase 6). Jalankan dengan server hidup
    (`BASE_URL=http://localhost:8235 npm test`). Di host tanpa `libasound2`
    Chromium gagal start — jalankan lewat image
    `mcr.microsoft.com/playwright:v1.66.0-jammy` (lihat `frontend/e2e/README.md`).
14. **Form dinamis deterministik, bukan LLM**: `prompt-to-form.js` memakai
    pencocokan kata kunci dan katalog template. Prompt dengan bahasa kiasan
    bisa tidak terdeteksi (field kosong + `detected: []`), jadi semua nilai
    tetap dapat diubah pengguna. Ruang tipe kustom memakai rentang generik
    9–16 m² bila luas tidak diberikan — dilaporkan sebagai asumsi, bukan
    standar.
15. **`timeline_enabled=false`** menyimpan fase tetap (untuk progres) tetapi
    UI menyembunyikan jadwal dan menampilkan state "opsional dimatikan";
    aktivasi ulang lewat tombol di tab Timeline atau Edit data, lalu analisis
    ulang.
16. **Narasi lambat, bukan rusak**: RX 6600 XT menghasilkan ±10 token/detik
    dan satu generasi serentak. Narasi 4 specialist butuh ±100 s. Jangan
    menurunkan `AI_NARRATION_TIMEOUT_MS` di bawah ±120000; bila perlu jawaban
    lebih cepat, matikan `narrate` dan pakai jalur deterministik.
17. **Take-off RAB memakai rasio untuk pekerjaan tanpa rumus geometri.**
    Galian, poer, sloof, kolom, dan balok diskalakan dari volume RAB referensi
    (184,5 m2) ke luas proyek; jenis pondasi mengikuti referensi karena data
    proyek tidak memuat desain pondasi. `quality_mix`
    (hemat/standar/premium per kelompok) **diterima dan dilaporkan tetapi belum
    mengubah harga** — tidak ada katalog harga per spesifikasi; hasil menandai
    `quality_pricing: "not_applied"` + asumsi, dan faktor 0,88/1,25 di
    `ai/tools.js` sengaja tidak dipakai.
18. **Denah adalah tata letak blok, bukan gambar arsitek.** Generator
    menempatkan ruang dengan slice-and-dice (bukan pita berjalan) di dalam
    **tapak bangunan** = lahan × KDB (skala linear √KDB, jadi proporsi lahan
    tetap terbaca), bukan di seluruh lahan; tidak ada bentuk L, pintu, jendela,
    atau pondasi. Validasi server menolak ruang yang keluar tapak
    (`ROOM_OUT_OF_BOUNDS`) dan kunci ruang duplikat (`DUPLICATE_ROOM_KEY`), serta
    merapatkan denah lama yang telanjur keluar batas saat dibaca. Lantai > 1
    menyalin lantai 1 secara **deep copy** saat pertama dibuat. Kustomisasi
    denah **tidak** mengubah angka RAB: RAB tetap dari take-off deterministik,
    dan menyambungkan geometri ke volume pekerjaan butuh aturan baru yang belum
    ada. Ruang tanpa luas di data proyek ditandai `area_source: 'derived'` dan
    penanda itu kini ikut tersimpan (schema PUT menerimanya).
19. **Visualisasi 3D butuh WebGL** dan sengaja dimuat lazy (chunk terpisah).
    Seluruh lantai digambar bertumpuk (massa plafon dipotong 45%) dengan lantai
    aktif ditekankan, sehingga jumlah lantai terbaca; lantai di luar
    `activeIndex` dibuat transparan.
    Jangan mengimpor `three` secara statis dari modul yang dimuat di bundle
    utama — itu mengembalikan ±837 KB ke `app.js`. `frontend/Dockerfile` wajib
    `COPY vendor ./vendor` sebelum `npm run build` karena alias esbuild
    mengarah ke `vendor/three.module.min.js`.
20. **Nginx CSP** mengizinkan `style-src 'unsafe-inline'` karena ada style
    lebar inline; jangan menambah inline script tanpa memperbarui CSP.
21. **Bilah progres analisis ada di shell, bukan di halaman.** `#analysis-bar`
    (`components/analysis-bar.ts`) melekat di bawah layar dan **tidak**
    memakai `onRouteCleanup` — registry itu dikosongkan setiap navigasi,
    sedangkan bilah ini harus bertahan lintas rute dan refresh. Polling memakai
    `GET /api/analyses?status=queued,running` (2,5 s), berhenti sendiri saat
    tidak ada analisis aktif (atau setelah 15 menit tanpa perubahan) dan saat
    logout. Analisis yatim (`queued`/`running` sisa restart) ditandai `failed`
    oleh `recoverStaleAnalyses()` di `db.js` saat start, jadi bilah tidak
    berputar selamanya.
22. **Idle unload VRAM (inference).** Model dilepas dari VRAM setelah
    `IDLE_UNLOAD_SECONDS` (default 300 s) tanpa permintaan; permintaan
    berikutnya memuat ulang otomatis (menunggu sampai `RELOAD_WAIT_SECONDS`).
    Status `/health` menjadi `idle` — healthcheck compose menganggap `ready`
    **dan** `idle` sehat, dan `LLMClient.inferenceHealth()` melaporkan `idle`
    sebagai `available: true` (bukan mati). Pelepasan manual:
    `POST /api/admin/inference/unload` (admin).
23. **Rekap harga dasar** (`rab.extra.basic_prices`) diagregasi dari komponen
    AHSP tiap baris RAB: kode, uraian, jenis (bahan/upah/alat), satuan, harga
    satuan, total kebutuhan, biaya. Komponen tanpa harga tetap didaftar dengan
    `price_available: false` dan biaya kosong (bukan 0). Dipakai panel tab RAB
    dan sheet "Rekap Harga Dasar" pada export Excel. Tahun harga tetap tidak
    tercatat (`price_status: unknown`).

- **Iterasi 22 Des 2026 — 9 perbaikan pemilik + one-command deploy**:
  1. *GPU auto-detect + satu perintah*: root `docker-compose.yml` kini punya
     service `inference-cpu` dan `inference-vulkan` (profil `cpu-inference` /
     `gpu-inference`, network alias `inference`, tanpa `--device` hardcoded)
     plus `model-init` yang mengunduh GGUF dari Hugging Face
     `kisaragilice/qwen35-4b-pupr` (~3,2 GB, idempoten, volume
     `rumah-tumbuh-models`). Skrip `up.sh` memilih profil dari deteksi GPU
     AMD (PCI vendor 0x1002 + render node readable; override `FORCE_CPU`/
     `FORCE_GPU`), membuat `backend/.env` dari example bila belum ada, dan
     menjalankan `model-init` sebelum `up -d`. Pemakaian sehari-hari:
     `./up.sh`, `./up.sh --build`, `./up.sh down`.
  2. *Denah per lantai*: baris ruang di wizard proyek baru punya pilihan
     lantai ("Lt. N", data `room.floor`, backend `roomSchema` menerima
     `floor` 1–8). `buildFloorPlans()` kini allocating ruang sesuai
     penugasan lantai (lantai berbeda, kunci unik lintas lantai); data lama
     tanpa penugasan tetap disalin dari lantai 1 (kompatibel + test).
  3. *Editor denah 2D*: setiap baris ruang punya input lebar × kedalaman
     (dibatasi ukuran tapak, `fitRoomsIntoBounds` dirapatkan ulang).
  4. *3D viewer*: wheel zoom memanggil `scheduleRender` (bug lama: zoom
     tidak pernah menggambar ulang), tooltip klik-ruang, orbit drag +
     inertia — diverifikasi E2E baru `frontend/e2e/iterasi21.e2e.mjs`
     (3/3 lulus: 2D klik tanpa symbol focus besar, panel Agents tanpa
     skeleton abadi, kartu specialist terlipat default).
  5. *Bahasa*: "deterministik"/"inference service" di pesan runtime ->
     "hasil perhitungan"/"layanan AI"; admin "Dilaporkan layanan AI".
  6. README: seksi "Menjalankan dengan Satu Perintah (Docker)" + link
     Hugging Face model.
  Test backend **210/210**; frontend `npm run check` lulus; E2E
  iterasi20/orchestrator/planning/tahap4 tetap lulus (12/12, 2 admin skip
  tanpa token); image web/backend di-rebuild dengan `./up.sh --build`.

- **Iterasi 22 lanjutan (22 Des 2026) — satu perintah `docker compose up -d`**:
  1. *Satu service `inference` auto GPU/CPU*: service `inference-cpu` dan
     `inference-vulkan` (profil) digantikan satu service `inference`
     (`ghcr.io/ggml-org/llama.cpp:server-vulkan`, image yang sama juga punya
     backend CPU) dengan entrypoint `inference/start-inference.sh`. Skrip
     memeriksa node `/dev/dri/renderD*` (readable+writable): ada → Vulkan
     `--n-gpu-layers 99`, tidak ada → CPU-only `--n-gpu-layers 0` (teruji dua
     kondisi). `/dev/dri` di-bind sebagai volume (bukan `devices:` yang gagal
     bila host tanpa `/dev/dri`; Docker membuat direktori kosong) dengan
     `device_cgroup_rules: c 226:* rwm` + `group_add` GID render/video.
     `depends_on: model-init` memastikan model terunduh. `docker compose up -d`
     kini cukup — GPU dicabut/dipasang otomatis terpilih ulang saat container
     dibuat ulang (tidak ada nomor Vulkan hardcoded).
  2. `up.sh` disederhanakan menjadi pembungkus opsional (`up -d --build`,
     `down`, progres unduhan model); `backend/.env` kini opsional di compose
     (`env_file.required: false`); `config.js` membuat `JWT_SECRET` acak sekali
     dan menyimpannya di volume data (`.jwt-secret`, mode 0600) bila produksi
     tanpa secret ≥32 karakter, sehingga clone → `docker compose up -d` jalan.
  3. *Frontend*: halaman Agen AI menampilkan penjelasan 4 agen di bagian atas
     (grid `agent-role-grid`), panel uji manual dilipat dan parameter JSON
     dipindah ke "Pengaturan teknis (opsional)" yang juga terlipat; label
     "AI Agents"→"Agen AI", "Orkestrasi"→"Asisten AI", "Approval"→
     "Persetujuan", "Orkestrator"→"agen AI"; dialog persetujuan diringkas
     (angka RAB tidak berubah; manusia menentukan boleh/tidak hasil dipakai)
     dan kode teknis temuan diganti label "Kritis/Perhatian"; pill status
     boleh turun baris di ≤520 px. `floors.js` merapatkan `room.floor` di luar
     jumlah lantai ke lantai terakhir.
  4. README/docs diperbarui (`docker compose up -d` sebagai perintah utama,
     tautan Hugging Face `kisaragilice/qwen35-4b-pupr`, variabel compose),
     test backend **210/210**, frontend `npm run check` lulus; image
     web/backend di-rebuild dan image lama proyek dibersihkan.

- **Iterasi 22 Des 2026 (lanjutan 2) — 8 poin pemilik**:
  1. *Excel Temuan*: sheet Temuan kini memuat kode, arti kode, penjelasan,
     risiko, rekomendasi, tindakan, solusi, dan bukti terbaca (`formatEvidence`,
     mis. `volume: 12; total: Rp1.000`), bukan JSON mentah; ada tabel arti kode
     & solusi di Ringkasan.
  2. *Gambar kerja*: modul deterministik `construction/drawings.js` (cover,
     denah SVG per lantai, tampak depan/samping, potongan, jadwal volume,
     catatan) diekspor sebagai HTML siap cetak lewat
     `GET /api/projects/:id/drawings` dan `/drawings/export`, terpisah dari
     export RAB; tombol "Gambar kerja" di tab RAB dan Denah. Bersifat skematik.
     (**Diperbarui 23 Des 2026:** export kini langsung PDF vektor profesional;
     lihat iterasi di bawah.)
  3. *Approval kontekstual*: judul/deskripsi/opsi per jenis menyebut kondisi
     aktual (selisih anggaran, temuan kritis, kelengkapan baris), temuan QA
     hanya di langkah kualitas, kolom catatan keputusan; approval pending
     analisis lama ditandai `superseded` saat analisis baru. Judul dialog
     memakai `DECISION_TYPE_LABEL` (termasuk Validasi RAB).
  4. *Luas lahan*: field `land_area` di form dinamis (`prompt-to-form.js`,
     pola "luas lahan X m2"/dimensi), input di wizard proyek baru (sinkron
     otomatis dari panjang × lebar, bisa diubah manual) dan dialog edit proyek;
     `land_info.area` diteruskan ke house planning & take-off.
  5. *`unavailable` di Rincian Item*: akar masalah kode AHSP numerik tidak
     diekstrak; `extractAhspCodes()` kini mengenali kode numerik & huruf dan
     `listWorkCatalog()` memilih kode yang ada di katalog AHSP. Ditambahkan
     `issue-guide.js` (label/penjelasan/solusi), `issue_details` per baris dan
     `issue_summary` RAB; UI menampilkan ringkasan solusi + arti tiap temuan.
     Satuan tidak cocok di jalur analisis dicatat `UNIT_MISMATCH`
     (`tolerateUnitMismatch`), API kalkulator tetap menolak. Uji data 120 m2
     2 lantai: unavailable 30 → 14 baris, lengkap 36 → 52.
  6. *PostgreSQL* (jawaban): **belum perlu** untuk kondisi sekarang
     (single-server, SQLite sinkron cukup untuk demo/skala kecil). Migrasi
     relevan bila multi-server/konkurensi tulis tinggi atau butuh fitur
     PostgreSQL; bottleneck saat ini `node:sqlite` sinkron, bukan SQLite itu
     sendiri.
  7. *Timeline & Denah di Excel*: workbook RAB kini 8 sheet termasuk
     **Timeline** (ringkasan + fase/tanggal/durasi/progres/tugas) dan
     **Denah** (ringkasan lantai, daftar ruang x/y/lebar/kedalaman/luas,
     sketsa grid). Route export meneruskan `project_floors` & timeline analisis.
  8. *Durasi analisis <10 dtk vs >20 dtk* (jawaban): mode `auto` memakai narasi
     LLM lokal (CPU ±4,8 tok/s atau GPU ±10 tok/s, satu generasi serentak)
     yang panjang tokennya bervariasi; ada antrean/kuota; timeout/circuit
     breaker membuat agen berikutnya deterministik (<10 dtk). Juga warm-up
     knowledge engine/startup. Mode `deterministic` selalu cepat.
  Test backend **214/214** (4 test baru `tests/iterasi22.test.js`); frontend
  `npm run check` lulus; dokumentasi README, API_REFERENCE, DETERMINISTIC_TOOLS,
  HUMAN_IN_THE_LOOP, openapi, dan AGENTS.md diperbarui.

- **Iterasi 26 Des 2026 — gambar kerja bersih, 3D per lantai, mode AI admin**:
  1. Gambar kerja tidak lagi memuat tabel volume/jadwal volume (pindah ke
     ranah RAB); PDF vektor dirapikan mengikuti gaya DED: penanda potongan &
     sumbu tidak tumpang tindih, kolom/pondasi dijarangkan, bukaan hanya pada
     bay lebar, skala tiap lembar tercantum di daftar gambar, arsiran tanah
     sebelum pondasi.
  2. Viewer 3D hanya menggambar **lantai terpilih** (tidak menumpuk), ruang
     berupa pelat lantai + **dinding partisi 3D** (dinding luar 17 cm, dalam
     10 cm, tinggi plafon, tanpa plafon), kontrol orbit/pan/zoom diperbaiki
     (pan mengikuti fov & ukuran canvas, tanpa inertia), overlay menjelaskan
     mode "hanya lantai ini".
  3. `inference/start-inference.sh` menulis `runtime.json` ke volume
     `rumah-tumbuh-inference-status`; backend `readInferenceRuntime()` dan
     `/api/admin/overview` mengembalikan `ai.runtime` (`gpu`/`cpu`/`unknown`);
     halaman admin menampilkan "Mode komputasi AI".
  Test backend **215/215**; frontend `npm run check` lulus.
- **Iterasi 23 Des 2026 — gambar kerja profesional langsung PDF**:
  `construction/drawings.js` didesain ulang mengikuti gaya gambar teknik
  referensi (`DED.pdf`, monokrom, A4 landscape) dan digambar langsung ke PDF
  vektor oleh penulis mandiri `backend/src/export/pdf.js` (tanpa dependensi
  baru: Helvetica standar, garis/arsiran/teks, kompresi zlib). Isi: cover &
  daftar gambar, denah tiap lantai (as denah, rantai dimensi, daftar ruang),
  tampak depan/belakang/samping kiri/kanan, potongan A-A/B-B, rencana atap
  skematik, jadwal volume RAB multi-halaman, dan catatan/asumsi; kop gambar di
  kanan dengan kode lembar, skala, halaman, catatan, tanda tangan, dan revisi.
  `GET /api/projects/:id/drawings/export` mengembalikan `application/pdf`
  (bukan HTML/SVG); `/drawings` tetap metadata JSON tanpa SVG. Tombol UI
  menjadi "Gambar kerja (PDF)" dan mengunduh `.pdf`. Tetap terpisah dari
  export Excel RAB, skematik, dan tidak mengubah angka RAB.
  **Lanjutan 23 Des 2026 — volume terhitung di gambar kerja**: lembar baru
  **Perhitungan Volume Pekerjaan** (multi-halaman) memuat setiap baris RAB
  dengan asal (`volume_basis`) dan rumus (`volume_formula`) take-off;
  volume terhitung juga dianotasi pada denah (luas lantai/dinding/keramik/
  plafon/cat), tampak (dinding/cat/kusen), potongan (galian, beton kolom/
  balok/plat, ring balok), dan rencana atap (penutup/rangka, nok). Cover
  menampilkan ringkasan volume take-off; metadata `/drawings` menambah
  `meta.volume_lines` dan `meta.volume_basis_count` serta sheet
  `perhitungan-volume`. Test backend **214/214** (assert volume baru);
  frontend `npm run check` lulus.

- **Iterasi 26 Des 2026 (lanjutan) — model bangunan tunggal & gambar kerja
  arsitektur/struktur skematik**:
  1. Modul baru `backend/src/construction/building-model.js` menjadi satu sumber
     geometri untuk denah, tampak, potongan, atap, struktur, dan validasi.
     Menormalkan `project_floors` tanpa menggeser ruang kustom, menurunkan
     dinding, pintu masuk (sisi depan), pintu internal, akses koridor/tangga,
     jendela fasad, bukaan per tampak, elevasi lantai, atap limas + ridge,
     grid struktur skematik, dan elemen struktur tanpa dimensi/tulangan
     (`validated:false`, ukuran `null`). Validasi mengeluarkan isu `error` /
     `warning` / `info` (ruang keluar tapak, tumpang tindih, bukaan
     bertabrakan, ruang tidak terjangkau, tangga hilang/tidak sejajar, jumlah
     lantai/luas RAB tidak cocok, struktur belum dihitung, dll.) dengan status
     `SKEMATIK — BUKAN DED TERVALIDASI` / `PERLU PERBAIKAN GEOMETRI — BUKAN
     DED`, tidak pernah mengklaim DED tervalidasi. RAB tidak diubah; selisih
     luas dilaporkan `RAB_AREA_MISMATCH`.
  2. `floors.js`: generator menambahkan koridor & tangga turunan (`area_source:
     derived`) bila belum ada, tangga ditempatkan di strip tepi yang sama tiap
     lantai (termasuk lantai tanpa koridor), preferensi ruang tamu/kerja di
     depan (pintu masuk) dan dapur/kamar mandi di belakang; data lama tanpa
     penugasan lantai tetap disalin dan denah kustom tersimpan dipakai apa adanya.
  3. `drawings.js`: seluruh lembar memakai model bangunan yang sama; bukaan
     tampak diambil dari pintu/jendela denah, tangga/rangka atap/pondasi
     digambar pada grid dan level yang sama. Lembar baru: **Rencana pondasi &
     sloof**, **Rencana struktur tiap lantai**, **Rencana rangka atap**, **Detail
     konstruksi skematik**, dan **Validasi model & konsistensi**; tabel
     volume/jadwal tetap tidak ada di gambar kerja (milik RAB). Metadata
     `/drawings` kini memuat `validation`, `meta.geometry_consistency`, dan
     `meta.architecture.structure_summary`; PDF menyatakan `BUKAN DED
     TERVALIDASI`.
  4. Test backend **222/222** (7 test baru `tests/building-model.test.js`,
     `tahap4.test.js` & `iterasi22.test.js` diperbarui); frontend `npm run
     check` lulus; Docker di-rebuild dan PDF nyata diperiksa; dokumentasi
     README, DETERMINISTIC_TOOLS, TAHAP4, API_REFERENCE, OpenAPI, dan AGENTS.md
     diperbarui.

- **Iterasi 27 Des 2026 — Engineering Engine tahap awal (branch `feature/engineering-engine`)**:
  1. Modul `backend/src/engineering/`: `building-model.js` (satu sumber data
     level/grid/ruang/material/penampang/node/kolom/balok/pelat/fondasi/
     tumpuan/beban, satuan SI eksplisit, nilai hilang di `required_data`),
     `frame.js` (pilih satu rangka bidang 2D dari Building Model), `analysis.js`,
     `solver-client.js`, `validation.js`, `design.js` (fondasi katalog, belum
     diimplementasikan), `index.js`. Geometri proyek memakai
     `construction/building-model.js` yang sama; Drawing/Cost tetap satu sumber.
  2. Service Docker Compose `engineering-solver` (`engineering/`): Python 3.12 +
     OpenSeesPy 3.8.0.0, CPU-only, satu worker + antrean (max pending 4, 429
     bila penuh), `mem_limit: 2g`, tanpa GPU. Backend memanggil
     `http://engineering-solver:7000`; bila mati endpoint mengembalikan 503
     `SOLVER_UNAVAILABLE` dan service lain tidak terganggu. `docker compose up -d`
     tetap menjalankan semuanya.
  3. Analisis prototipe: rangka bidang 2D elastis linier (`elasticBeamColumn`),
     beban nodal dan beban terbagi elemen, hasil reaksi/perpindahan/gaya ujung
     lokal elemen + keseimbangan global. Hasil selalu membawa `analysis_input`,
     status, validasi, `design.status: not_performed`, `safety_verified:false`,
     `standard_compliance:'not_evaluated'`. Solver sukses BUKAN pernyataan aman/SNI.
  4. API: `GET /api/engineering/status`, `GET /api/engineering/capabilities`,
     `GET /api/engineering/projects/:id/model`, `POST /api/engineering/projects/:id/analyze`,
     `POST /api/engineering/frame/analyze`. Contoh body: `engineering/examples/simple_frame.json`.
  5. Dokumentasi `docs/ENGINEERING_ENGINE.md`; test backend bertambah
     `tests/engineering.test.js` (stub solver HTTP), test Python solver
     `engineering/tests/test_frame_solver.py` (OpenSeesPy nyata di container).
  6. Batasan: hanya 2D linear elastis, belum 3D/pelat/gempa/kombinasi/P-delta,
     desain tulangan/profil/fondasi & validasi kapasitas/SNI belum ada,
     IfcOpenShell menyusul, FreeCAD bukan dependensi.

- **Iterasi 27 Des 2026 (lanjutan) — Full Engineering Engine di branch `feature/engineering-engine`** (belum di-commit saat laporan ini):
  1. **Desain deterministik 12 modul SNI**: `standards.js`, `concrete-design.js`
     (balok, kolom kurva P-M, pelat, tangga, fondasi dangkal/strip/pile cap),
     `steel-design.js` (balok dengan LTB, kolom H1, tarik, tekan, baut, las),
     `truss.js` (rangka batang 2D direct stiffness), `roof.js` (gording & kuda-kuda).
     Data kurang → `requires_data`; hasil selalu `safety_verified:false`,
     `standard_compliance:not_certified`. Perbaikan bug saat implementasi:
     satuan `E` truss, satuan panjang las (meter), `ie_mm4`, status lendutan
     balok/pelat/tangga, rasio tulangan kolom, validasi pile cap eksplisit.
  2. **Load case & kombinasi SNI**: `loads.js` + dukungan `load_cases` D/L/Lr/W/E
     pada Building Model/`frame.js`/`analysis.js`; solver per load case,
     superposisi linear, envelope, `combination_plan` (dipakai/dilewati).
     Desain `members` mengambil demand dari envelope gaya analisis.
  3. **Koordinasi arsitektur–struktur–MEP** (`coordination.js`): ruang/bukaan/
     kolom/tangga/shaft/titik listrik/fixture basah/kapasitas listrik; MEP tanpa
     data dicatat `required_data`. Generator bukaan fasad kini menghindari garis
     kolom grid skematik sehingga proyek hasil generator tidak memunculkan
     `COLUMN_OPENING_CONFLICT` palsu; konflik tetap terdeteksi untuk bukaan
     yang benar-benar menabrak kolom.
  4. **Pipeline & narasi**: `pipeline.js` menjalankan Building Model → koordinasi
     → analisis (opsional) → desain → sinkronisasi gambar kerja/RAB (opsional)
     dengan status per tahap dan tanpa LLM menghitung. `narration.js` memakai
     Qwen hanya untuk menjelaskan; angka diverifikasi terhadap fakta hasil
     (`source_of_truth:false`, `unverified_numbers`), kegagalan LLM tidak
     menggagalkan pipeline. API baru: `/api/engineering/design`,
     `/design/batch`, `/projects/:id/coordination`, `/projects/:id/pipeline`,
     `/full`, dan `/design` (mode desain).
  5. **Frontend**: tab **Rekayasa** di detail proyek
     (`components/engineering.ts`) menampilkan ringkasan Building Model, form
     JSON opsional untuk data teknis eksplisit, hasil per tahap, konflik,
     tabel desain, data kurang, narasi opsional, dan unduh gambar kerja PDF.
  6. Test backend **240/240** (termasuk `tests/engineering-design.test.js`),
     frontend `npm run check` lulus, E2E baru
     `frontend/e2e/engineering.e2e.mjs` (desktop/mobile). Dokumentasi
     `docs/ENGINEERING_ENGINE.md`, README, OpenAPI, dan AGENTS.md diperbarui.

- **Iterasi 29 Des 2026 — detailing & input engineering (branch `feature/professional-drawings`)**:
  1. Input engineering eksplisit pengguna dipersistensi di tabel
     `project_engineering_inputs` (API GET/PUT/DELETE
     `/api/engineering/projects/:id/engineering-input`) memakai geometri dari
     Building Model + checklist kebutuhan; material, beban, tanah, dan tulangan
     tidak pernah dikarang. Perubahan parameter terdeteksi `input_stale` lewat
     `input_signature` (FNV-1a 64-bit) di samping stale geometri.
  2. Modul deterministik `backend/src/engineering/detailing.js` menghitung
     panjang penyaluran tarik/tekan, lewatan, kait, dan panjang potong
     (pendekatan SNI 2847:2019) untuk balok, sloof, kolom, pelat, tangga, dan
     fondasi; field kosong tetap `null` + `required_data`.
  3. Drawing Bridge meneruskan detailing elemen `calculated` dan koleksi
     tangga eksplisit `rc_stair` ke jadwal + lembar `detail-tangga`. Lembar
     detail pembesian menampilkan ld, lewatan, kait, dan panjang potong lengkap
     (dibungkus multi-baris, tidak dipotong elipsis) atau `DATA BELUM TERSEDIA`.
  4. Uji nyata project 126 (input fixture sementara): 423/423 elemen calculated,
     stale parameter terdeteksi, PDF 23 halaman `BERBASIS DESAIN — PERLU
     TINJAUAN ENGINEER`; fixture input/record uji sudah dihapus sehingga project
     126 kembali ke record rev 1 `requires_data` (0 calculated). Test backend
     **249/249**, frontend `npm run check` lulus.

- **Iterasi 30 Des 2026 — pemulihan hasil Rekayasa, unduhan contoh, konsultasi anggaran**:
  1. Hasil pipeline Engineering disimpan sebagai snapshot metadata record
     (`result_snapshot`) setelah semua tahap selesai; `restorePipelineResult()`
     merekonstruksi `EngineeringPipelineResult` untuk `GET
     /api/engineering/projects/:id/engineering-record` (dan endpoint per
     revisi). Record lama tanpa snapshot memakai fallback ringkas
     (`restored_from_legacy_record: true`). Tab Rekayasa memanggil
     `renderResult(record.result)` saat refresh sehingga hasil terakhir tetap
     tampil tanpa hitung ulang.
  2. Unduhan blob memakai helper bersama `downloadBlob()` di
     `frontend/src/utils.ts` (anchor terpasang di DOM, `revokeObjectURL`
     ditunda) untuk gambar kerja, export RAB, dan dokumen; router
     (`frontend/src/router.ts`) mengabaikan anchor ber-`download` dan URL non
     http(s) agar unduhan blob tidak diintersep menjadi navigasi. (Fitur contoh
     uji terpisah sudah dihapus pada iterasi 30 Des 2026.)
  3. Konsultasi anggaran deterministik (`backend/src/ai/budget-consult.js`)
     dipicu nominal Rupiah di pesan orchestrator (mis. "100 juta",
     "Rp 150 jt", "1,2 miliar"): nominal menjadi `budget_limit` percakapan,
     `house_planning` + `cost_estimation` dijalankan, lalu
     `budget_consultation` menilai kecukupan terhadap RAB/lahan dan menghitung
     ulang skenario rumah tumbuh (lantai 1) serta penyesuaian luas lewat
     calculator RAB yang sama. Tidak mengarang KDB/KLB atau tahun harga; UI
     Asisten AI menampilkan panel konsultasi dan quick prompt "Cek anggaran
     100 juta". `buildContext()` kini dipakai route orchestrator sehingga
     konteks proyek tersedia di run pertama.
  Test backend **254/254** (termasuk `tests/iterasi30.test.js`);
  frontend `npm run check` lulus; `frontend/e2e/engineering.e2e.mjs` diperluas
  untuk refresh hasil dan unduhan PDF contoh. Dokumentasi
  `docs/ORCHESTRATOR.md`, `docs/ENGINEERING_ENGINE.md`, `docs/API_REFERENCE.md`,
  OpenAPI, dan `AGENTS.md` diperbarui.

- **Iterasi 31 Des 2026 — landing mobile stabil & proyek aktif lintas halaman**:
  1. Landing 3D mobile tidak lagi memakai pin `position: fixed` ScrollTrigger;
     section scene memakai **sticky native** (`is-sticky-scene`, tinggi
     `100svh + 180svh`) dengan progres dihitung di rAF dan render WebGL
     langsung pada frame yang sama. Desktop tetap memakai ScrollTrigger scrub.
     Kanvas memakai konteks opaque tanpa alpha, tanpa MSAA di perangkat
     sentuh, `preserveDrawingBuffer` mobile, DPR tetap dibatasi, header/nav dan
     kartu teks mobile dibuat solid (tanpa `backdrop-filter` di atas kanvas),
     `pointer-events: none` pada host, dan resize diabaikan bila ukuran sama.
     `setActive` hanya mengubah atribut DOM saat tahap berubah.
  2. Proyek aktif bersama di `frontend/src/state/active-project.ts`
     (`localStorage`, prioritas query `?project=`): memilih proyek di
     Perencanaan, Budget & RAB, atau Timeline kini terbawa saat berpindah menu;
     URL disinkronkan dengan `replaceState`. Mengganti proyek di halaman yang
     sama diperbarui **di tempat** (tanpa scroll ke atas, skeleton, atau
     animasi masuk ulang) lewat event `app:projectchange`.
  3. Halaman Perencanaan/Budget/Timeline tidak lagi membungkus pemilih proyek
     dan panel konten di dalam kartu luar (double card); di mobile pemilih
     proyek full-width dan tombol detail menjadi satu kolom.
  4. Test browser baru `frontend/e2e/iterasi31.e2e.mjs` (landing mobile tanpa
     pin fixed + tahap maju; proyek aktif terbawa lintas tiga halaman).
     Test backend **255/255**; frontend `npm run check` lulus.

- **Iterasi 31 Des 2026 (lanjutan) — 3D Pameran eksterior eksperimental**:
  `frontend/src/components/building-showcase.ts` (Three.js, lazy chunk
  `building-showcase-*`) ditambahkan ke tab Denah lewat tombol **3D Pameran**
  (`#fp-showcase-3d`), terpisah dari 3D interior lama (`#fp-3d`, tetap utuh).
  Hanya luaran bangunan tanpa denah interior, jumlah lantai mengikuti denah
  proyek, tiga gaya deterministik dari `building_type` bebas: `house` (atap
  pelana/genteng), `building` (gedung pita kaca atap cor datar dengan parapet
  dan rooftop), dan `hall` (atap lengkung + portal kaca tinggi untuk bangunan
  lain seperti masjid/kafe). Orbit/zoom, auto-putar hormat
  `prefers-reduced-motion`, overlay "eksperimental — ilustrasi, bukan gambar
  kerja", fallback tanpa WebGL, `dispose()` penuh. E2E baru
  `frontend/e2e/showcase3d.e2e.mjs` 3/3 lulus (3 gaya, 2/3/1 lantai, desktop
  dan 390 px); regresi `tahap4.e2e.mjs` + `iterasi21.e2e.mjs` 8/8 lulus;
  frontend `npm run check` lulus; backend test 255/255. Dokumentasi
  `docs/TAHAP4.md`, `frontend/README.md`, `frontend/e2e/README.md` diperbarui.

- **Iterasi 31 Des 2026 (lanjutan) — gambar kerja mengikuti 3D Pameran per tipe
  bangunan**: modul deterministik `backend/src/construction/building-type.js`
  memetakan `building_type` bebas ke tiga gaya yang sama dengan
  `classifyBuildingShowcase()` frontend: rumah (termasuk kosong/tak dikenal) →
  `gable` (atap miring pelana), gedung/hotel/sekolah/rumah sakit/ruko/kantor/
  dll. (dicek sebelum rumah) → `flat` (atap cor datar + parapet), bangunan
  lain (masjid/kafe/dsb.) → `arch` (atap lengkung hall). `architecture.roof`
  menyimpan `showcase`, `type`, `label`, `note`, `height_m`, `overhang_m`,
  `ridge`; `roofProfile()` mengembalikan `flat`/`arch`/`arch-parallel` selain
  `triangle`/`trapezoid`. `drawings.js` menggambar tampak depan/belakang/kiri/
  kanan, potongan A-A/B-B, rencana atap, dan rencana rangka atap sesuai gaya
  (pelana: bidang miring + ridge penuh + kuda-kuda; datar: pelat + parapet +
  balok & pelat; lengkung: vault setengah elips + rib & purlin), label lembar
  ikut gaya. Bukaan fasad diproduksi dari satu data `openings` Building Model:
  jumlah, posisi, lebar, tinggi, ambang, panes/mullion, dan desain pintu dipakai
  identik oleh gambar kerja dan 3D Pameran (`panel-slit` rumah, `glass-double`
  gedung, `glass-portal` hall). `building_type` tetap teks bebas; RAB tidak
  disentuh. Test backend **257/257** (test konsistensi bukaan ditambahkan);
  frontend `npm run check` lulus; PDF nyata ketiga gaya dihasilkan dan diperiksa
  teksnya. Dokumentasi `docs/DETERMINISTIC_TOOLS.md`, `docs/TAHAP4.md`,
  `docs/API_REFERENCE.md`, dan AGENTS.md diperbarui.

- **Iterasi 1 Jan 2027 — parser angka snapshot, glosarium, temuan ramah**:
  1. **Parser angka**: `parseNumber()` di `backend/src/knowledge/xlsx.js`
     membaca titik tunggal sebagai desimal (`2.468` → `2.468`), sedangkan
     format ribuan Indonesia multi-kelompok (`1.100.000`) dan koma desimal
     (`1.234,56`) tetap didukung. `toNumber()` di `knowledge/project.js` kini
     memakai parser yang sama. Snapshot `backend/knowledge/project_knowledge.jsonl`
     diregenerasi via `npm run knowledge:snapshot`; volume WBS 1.2.5 & 1.3.5
     menjadi `2,468 m³` dan beberapa koefisien desimal terkoreksi. Temuan QA
     palsu `VOLUME_PRICE_SCALE_MISMATCH` (2468 vs 2,468) hilang; test QA
     diperbarui. `npm run knowledge:build`/rebuild image diperlukan agar
     `knowledge.db` memuat snapshot baru.
  2. **Glosarium singkatan**: modul baru `backend/src/construction/glossary.js`
     (RAB, WBS, AHSP, MEP, KDB, KLB, PPN, QA, BOQ, DED, SNI) dan salinan
     frontend `frontend/src/glossary.ts`. Export RAB menandai singkatan (`*`)
     di Ringkasan/RAB, menambah bagian "Glosarium singkatan" di bawah
     Ringkasan, sheet **Glosarium**, dan catatan glosarium di PDF gambar kerja;
     tab RAB (`project-detail.ts`) dan halaman Budget menampilkan blok
     "Istilah & singkatan" di bawah konten dengan penanda `*` pada WBS/AHSP/MEP.
  3. **Kode temuan ramah**: `issue-guide.js` dilengkapi label/penjelasan/solusi
     untuk semua kode QA (`WBS_NOT_FOUND`, `ROW_INCOMPLETE`,
     `VOLUME_PRICE_SCALE_MISMATCH`, `TOTAL_CELL_MISMATCH`,
     `AHSP_REFERENCE_MISSING`, `PRICE_YEAR_UNKNOWN`, `OVERHEAD_PARAMETER_MISSING`,
     `TAX_PARAMETER_MISSING`, `RAB_TOTAL_DIFFERS_FROM_SOURCE`,
     `WORK_INCOMPLETE_ANALYSIS`, `PARTIAL_COST_ESTIMATE`,
     `BUILDING_EXCEEDS_LAND`, `CLAIM_*`, `PROJECT_DOCUMENTS_CONTEXT`, dll.).
     `quality-assurance.js` menambahkan `title`/`label` pada setiap finding;
     UI (`project-detail.ts`, `planning.ts`) dan Excel menampilkan label +
     penjelasan, bukan kode mesin mentah (`code` tetap ada di API untuk
     kompatibilitas). Excel sheet Temuan/RAB tidak lagi menampilkan kolom kode
     internal mentah.
  Test backend diperbarui (regresi `parseNumber`, snapshot 2,468, QA tanpa
  scale error, sheet Glosarium, label manusia); frontend `npm run check` lulus.
  `backend/Dockerfile`: tahap build pengetahuan kini ikut menyalin
  `src/knowledge/xlsx.js` karena `project.js` mengimpor `parseNumber` dari
  sana (sebelumnya `docker compose build` gagal `ERR_MODULE_NOT_FOUND`).
- **Iterasi 1 Jan 2027 — monitoring admin lanjutan (VRAM, resource, online)**:
  1. **Proxy inference** `inference/inference-proxy.py` (Python stdlib):
     service `inference` root compose kini listen port 5000 dan meneruskan ke
     llama-server internal `127.0.0.1:5001`. `/health` diperkaya status
     `ready`/`idle`/`loading` (tidur dibaca dari `/props.is_sleeping` karena
     `/health` llama.cpp selalu `ok`), metrik nyata GPU/VRAM/utilisasi/suhu/
     daya (sysfs amdgpu), CPU/RAM/swap/load host, serta RSS/CPU/thread/uptime
     proses llama-server (`/proc`). Metrik tak tersedia → `available:false`.
  2. **Tahan model di VRAM**: `GET/POST /admin/idle-policy` di proxy +
     `PUT /api/admin/inference/idle-policy` (admin). `keep_loaded:true`
     mengirim keep-alive `POST /completion` `n_predict:1` sebelum batas idle
     (teruji mock upstream); kebijakan disimpan di volume
     `gasin-dah-inference-status` (`/status/idle-policy.json`). Bila model
     sedang tidur saat sakelar dinyalakan, keep-alive tidak memaksa muat ulang.
     `POST /api/admin/inference/unload` kini dibalas proxy `409` dengan alasan
     (llama.cpp hanya melepas lewat timer idle). Compose me-mount
     `inference/inference-proxy.py`; `start-inference.sh` menjalankan proxy.
  3. **Pengguna online**: `backend/src/presence.js` in-memory (TTL 60 detik);
     `authRequired` memperbarui `last_seen`, login/register menandai online,
     `POST /api/auth/heartbeat` (frontend tiap 15 detik saat tab terlihat,
     `frontend/src/state/presence.ts`), `POST /api/auth/logout` menandai
     offline. `/api/admin/overview` membawa `presence` (`total_users`,
     `online_count`, `online_users`, `users`), `/api/admin/users` dan
     `usage_per_user` membawa `online`/`last_seen_at`.
  4. **Dashboard admin** `/admin`: refresh otomatis 5 detik + tombol "Muat
     ulang" manual, kartu pengguna online/total, panel pengguna online,
     status online/offline di samping nama pengguna, panel sumber daya ala
     btop (CPU, RAM, GPU/VRAM, proses inference), dan sakelar "Tahan model AI
     di VRAM" beserta penjelasan batas idle. Kegagalan toggle dikembalikan.
  5. **Fallback unload**: bila timer sleep llama.cpp tidak melepas VRAM meski
     countdown habis, `inference-proxy.py` menghentikan proses llama-server setelah
     batas idle dan slot kosong. `/health` tetap membalas idle, dan permintaan
     berikutnya memulai ulang proses secara lazy. Uji nyata: 15 detik idle → VRAM
     turun dari ±3,280 GB menjadi ±15 MB, lalu completion berikutnya memuat ulang.
  6. Test backend **262/262** (3 test baru `tests/iterasi23.test.js`); frontend
     `npm run check` lulus; proxy diuji terhadap container inference nyata
     (metrik terbaca, toggle policy tersimpan) dan stub upstream (keep-alive
     menahan model tetap aktif lalu tidur setelah dimatikan); dokumentasi
     `docs/TAHAP3.md`, `docs/INFERENCE_SERVICE.md`, `docs/API_REFERENCE.md`,
     dan OpenAPI diperbarui.

## Prioritas Pengembangan Berikutnya

Urutan yang disarankan:

1. **Fase 2 SELESAI (15 Des 2026)**: inference service ROCm (Qwen3.5-4B +
   LoRA, `inference/`, port loopback 5000) + route `POST /api/knowledge/ask`.
   Lanjutan berikutnya: pakai service ini di orkestrator/agen Fase 4 — wajib
   meneruskan `answerable` dan membaca angka dari `knowledge_items`.
2. **Stabilitas LLM**: timeout per agen, retry terkontrol, dan opsi streaming
   (SSE) agar UI tidak perlu polling. Inference service saat ini non-streaming
   dan satu generasi serentak (lihat docs/INFERENCE_SERVICE.md).
3. **Fase 4 — specialist agents**: hubungkan 4 agen ke `construction/index.js`
   (`runCalculation`) dan `RagChatService` Fase 2. WAJIB: agen tidak boleh
   menghitung sendiri, hanya memanggil tool dan menjelaskan hasil; angka untuk
   perhitungan dari `/api/tools/calculations`, bukan teks LLM.
4. **Ekspor PDF** RAB/laporan QA untuk kebutuhan demo dan pengguna (gambar
   kerja sudah langsung PDF sejak 23 Des 2026).
4. **Harga material nyata** per kota + riwayat harga; ganti katalog seed.
5. **Test end-to-end** (Playwright) di repo untuk login → wizard → analisis →
   approval → dokumen.
6. **PostgreSQL** dan migrasi bila akan dipakai lebih dari satu server.
7. **Metrik durasi agen** dan dashboard observability; request ID/log JSON
   sudah ada.
8. **Keamanan produksi**: nonaktifkan akun demo, HTTPS, rotasi secret,
   pembatasan rate per pengguna.

## Definition of Done

Sebelum commit:

- [ ] `cd backend && npm test` lulus.
- [ ] `cd frontend && npm run check` (typecheck + build) lulus.
- [ ] UI diuji di browser (login, semua rute, proyek, analisis/approval,
      dokumen bila relevan) di desktop dan mobile.
- [ ] `docker compose build` (atau `up -d --build`) berhasil jika menyentuh
      Docker/nginx/env.
- [ ] Dokumentasi terkait diperbarui (`README`, `docs/`, `AGENTS.md`).
- [ ] Tidak ada secret/data baru yang ikut ter-stage (`git status`, `git diff`).
- [ ] Commit kecil dan pesan jelas, mis. `fix(ui): ...`, `feat(api): ...`.

## Checklist Handoff di Server

1. `git status` bersih; `git log --oneline -5` sesuai harapan.
2. `cp backend/.env.example backend/.env` lalu isi secret & LLM.
3. Pastikan port publik di `docker-compose.yml` (saat ini `8235:80`) bebas;
   ubah bila perlu sebelum build.
4. `docker compose up -d --build`; tunggu status `healthy`.
5. `curl http://localhost:8235/api/live` → `status: ok`.
6. `curl http://localhost:8235/api/health` → database & LLM sesuai.
7. Login demo di browser; buat satu proyek dan jalankan analisis.
8. Catat port final dan IP server di laporan handoff.
9. Backup volume sebelum perubahan besar.

Jika ada konflik antara dokumen ini dan kode, **kode adalah sumber kebenaran**;
perbarui dokumen setelah memverifikasi.
