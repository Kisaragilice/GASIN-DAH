# Engineering Engine — Tahap Awal

Engineering Engine adalah fondasi sistem rekayasa konstruksi internal GASIN-DAH.
Tahap ini berfokus pada satu sumber data bangunan (Building Model), solver
struktur rangka 2D berbasis **OpenSeesPy** yang terisolasi di Docker Compose,
serta fondasi modul desain dan validasi yang **belum** mengklaim desain SNI.

## Arsitektur

```text
AI/Qwen (rencana)  ──►  Engineering Building Model (satu sumber geometri)
                              │
        ┌─────────────────────┼───────────────────────┐
        ▼                     ▼                       ▼
  Structural Engine     Design Engine (fondasi)   Validation Engine
  (solver OpenSeesPy)   (belum diimplementasikan) (pemeriksaan dasar)
        │
        ├──► Drawing Engine (generator gambar kerja yang ada)
        └──► Cost Engine    (generator RAB yang ada)
```

- **Building Model** (`backend/src/engineering/building-model.js`): level,
  grid, ruang, material, penampang, node, kolom, balok, pelat, fondasi,
  tumpuan, dan beban. Untuk proyek, geometri diambil dari
  `backend/src/construction/building-model.js` (denah tersimpan) sehingga
  Drawing Engine dan Cost Engine tetap memakai sumber geometri yang sama.
- **Structural Engine** (`backend/src/engineering/frame.js`,
  `analysis.js`): memilih satu rangka bidang 2D dari Building Model lalu
  mengirim input eksplisit ke service solver.
- **Solver service** (`engineering/`): Python + OpenSeesPy, satu worker,
  antrean kecil, CPU-only (tidak memakai GPU AMD), tanpa FreeCAD.
- **Design Engine** (`backend/src/engineering/design.js`): katalog modul
  beton bertulang, baja, dan fondasi berstatus `not_implemented`. Hasil
  solver **tidak** otomatis menjadi desain tulangan/profil.
- **Validation Engine** (`backend/src/engineering/validation.js`):
  kelengkapan input, jumlah keluaran, bilangan berhingga, dan keseimbangan
  gaya global sederhana. Tidak memeriksa kapasitas, stabilitas, drift, atau
  kepatuhan SNI.

## Satuan (SI eksplisit)

| Besaran | Satuan |
| --- | --- |
| panjang, elevasi, koordinat | `m` |
| gaya | `kN` |
| momen | `kN*m` |
| modulus / tegangan | `kPa` (`1 MPa = 1000 kPa`) |
| luas penampang | `m2` |
| inersia | `m4` |
| beban terbagi | `kN/m` |
| perpindahan / rotasi | `m` / `rad` |

Nilai yang tidak diberikan **tidak dikarang**: `required_data` mencatat
material (`E_kPa`), penampang (`A_m2`/`I_m4` atau dimensi eksplisit), tumpuan,
dan beban yang masih diperlukan. Penampang berpenampang persegi boleh
diturunkan dari `width_m` dan `depth_m` eksplisit (dicatat di `derived`).

## Menjalankan

Docker Compose root sudah menyertakan service `engineering-solver`:

```bash
docker compose up -d --build
curl http://localhost:8235/api/engineering/status
```

Solver juga dapat diuji langsung dari host di `127.0.0.1:7000`:

```bash
curl http://127.0.0.1:7000/health
```

Variabel opsional: `ENGINEERING_SOLVER_WORKERS=1`,
`ENGINEERING_SOLVER_MAX_PENDING=4` (antrean; lebih dari itu ditolak 429),
`ENGINEERING_SOLVER_HOST_PORT=7000`, `ENGINEERING_SOLVER_TIMEOUT_MS=180000`.
Service dibatasi `mem_limit: 2g` dan berjalan pada satu worker agar RAM
16 GB tidak berebut dengan inference AI.

## API

Base: `/api/engineering` (detail OpenAPI di `/api/docs`).

| Method | Path | Auth | Keterangan |
| --- | --- | --- | --- |
| GET | `/status` | – | status modul + solver |
| GET | `/capabilities` | – | modul, satuan, katalog desain/validasi |
| GET | `/projects/:id/model` | JWT | Building Model proyek |
| POST | `/projects/:id/analyze` | JWT | analisis rangka proyek |
| POST | `/frame/analyze` | JWT | analisis rangka dari Building Model eksplisit |

### Prototipe rangka sederhana

Contoh siap pakai: `engineering/examples/simple_frame.json` (portal 2 tingkat,
1 bentang, material & penampang eksplisit untuk contoh).

```bash
TOKEN=$(curl -s -X POST http://localhost:8235/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo@rumahtumbuh.ai","password":"demo123"}' \
  | python3 -c 'import sys,json; print(json.load(sys.stdin)["data"]["token"])')

curl -s -X POST http://localhost:8235/api/engineering/frame/analyze \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d @engineering/examples/simple_frame.json
```

Body analisis eksplisit berisi `levels`, `grid` (x/y), `frame` (`axis: x|y`,
`line`, opsional `levels`), `materials` (`E_kPa`), `sections`
(`A_m2`/`I_m4` atau `width_m`/`depth_m` + `material_id`), `assignments`
(`columns`/`beams`), `supports` (`level_id`, `ux`/`uy`/`rz` boolean), dan
`loads.nodes`/`loads.elements`.

Respons memuat:

- `status`: `completed` atau `failed`;
- `building_model`: ringkasan model dan `required_data`;
- `analysis_input`: node, elemen, material, penampang, tumpuan, dan beban
  yang benar-benar dipakai solver;
- `solver`: nama/versi OpenSeesPy, tipe analisis;
- `results`: `reactions`, `displacements`, `element_forces` (gaya ujung lokal
  `[N_i, V_i, M_i, N_j, V_j, M_j]`), dan `equilibrium`;
- `validation`: daftar pemeriksaan (status numerik, bukan pernyataan aman);
- `design`: `status: not_performed`, `separate_from_analysis: true`;
- `safety_verified: false`, `standard_compliance: "not_evaluated"`.

### Proyek

`POST /api/engineering/projects/:id/analyze` memakai geometri denah proyek
(levels, grid, kolom, balok, pelat, fondasi) lalu menerima `frame`,
`materials`, `sections`, `assignments`, `supports`, `loads` eksplisit.

## Pengujian

```bash
# Backend (termasuk test engineering dengan stub solver)
cd backend && npm test

# Unit test solver Python (butuh image solver)
docker run --rm --entrypoint python \
  -v "$PWD/engineering:/app:ro" -w /app \
  rumah-tumbuh-ai/engineering-solver:latest -m unittest discover -s tests -v
```

## Batasan saat ini

1. Analisis hanya **rangka bidang 2D elastis linier** (bidang vertikal X atau
   Y denah, 3 DOF per node). Belum 3D, pelat/shell, beban gempa, kombinasi
   beban, atau P-delta.
2. Material linear elastis (`E_kPa`); belum ada model inelastis/beton retak.
3. Desain penampang/tulangan/profil/fondasi belum diimplementasikan; modul
   desain hanya katalog data wajib.
4. Validasi belum memeriksa kapasitas, stabilitas, drift, detailing, atau SNI.
5. Gambar kerja dan RAB yang ada belum otomatis memakai elemen hasil
   analisis; keduanya tetap memakai geometri denah/Building Model yang sama.
6. IfcOpenShell direncanakan sebagai integrasi interoperabilitas berikutnya;
   FreeCAD bukan dependensi aplikasi.
7. Bila service solver mati, endpoint analisis mengembalikan 503
   `SOLVER_UNAVAILABLE`; service lain (Qwen, RAG, web) tidak terganggu.
