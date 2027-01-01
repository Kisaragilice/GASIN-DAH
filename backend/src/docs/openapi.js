export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'Rumah Tumbuh AI — Backend API',
    version: '1.0.0',
    description: 'API proyek, wizard, analisis 4 agen AI, budget/RAB, timeline, approval Human-in-the-Loop, file, dan notifikasi.',
  },
  servers: [{ url: 'http://localhost:4000', description: 'Lokal' }],
  tags: [
    { name: 'Auth' }, { name: 'Projects' }, { name: 'Analysis' }, { name: 'Approvals' }, { name: 'Files' }, { name: 'Floors' }, { name: 'Knowledge' }, { name: 'Engineering' }, { name: 'Meta' }, { name: 'AI' }, { name: 'Admin' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      Success: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          data: {},
          message: { type: 'string' },
          timestamp: { type: 'string', format: 'date-time' },
        },
      },
      Error: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: {
            type: 'object',
            properties: { code: { type: 'string' }, message: { type: 'string' }, details: {} },
          },
          timestamp: { type: 'string', format: 'date-time' },
        },
      },
      ProjectInput: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string', example: 'Rumah Minimalis 2 Lantai' },
          location: { type: 'string', example: 'Bogor, Jawa Barat' },
          budget_limit: { type: 'integer', example: 450000000 },
          land_info: { type: 'object', example: { length: 12, width: 10, area: 120 } },
          building_requirements: { type: 'object', example: { floors: 2, bedrooms: 3, bathrooms: 2 } },
        },
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/api/live': {
      get: { tags: ['Meta'], summary: 'Liveness check ringan (tanpa LLM)', security: [], responses: { 200: { description: 'OK' } } },
    },
    '/api/health': {
      get: { tags: ['Meta'], summary: 'Health check database & LLM', security: [], responses: { 200: { description: 'OK' } } },
    },
    '/api/dashboard': {
      get: { tags: ['Meta'], summary: 'Ringkasan dashboard pengguna', responses: { 200: { description: 'OK' } } },
    },
    '/api/auth/register': {
      post: {
        tags: ['Auth'], summary: 'Registrasi pengguna', security: [],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name', 'email', 'password'], properties: { name: { type: 'string' }, email: { type: 'string' }, password: { type: 'string' }, institution: { type: 'string' }, level: { type: 'string' } } } } } },
        responses: { 201: { description: 'Dibuat' }, 409: { description: 'Email sudah ada' } },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Auth'], summary: 'Login dan dapatkan JWT', security: [],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string', example: 'demo@rumahtumbuh.ai' }, password: { type: 'string', example: 'demo123' } } } } } },
        responses: { 200: { description: 'Token' }, 401: { description: 'Kredensial salah' } },
      },
    },
    '/api/auth/me': { get: { tags: ['Auth'], summary: 'Profil saat ini', responses: { 200: { description: 'OK' } } } },
    '/api/auth/profile': { put: { tags: ['Auth'], summary: 'Perbarui profil', responses: { 200: { description: 'OK' } } } },
    '/api/auth/avatar': {
      post: {
        tags: ['Auth'],
        summary: 'Unggah foto profil kustom (multipart field `avatar`, maks 5 MB; JPG/PNG/WebP/GIF/BMP)',
        requestBody: {
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                properties: { avatar: { type: 'string', format: 'binary' } },
                required: ['avatar'],
              },
            },
          },
        },
        responses: { 200: { description: 'Foto profil diperbarui' }, 413: { description: 'Ukuran lebih dari 5 MB' } },
      },
      delete: { tags: ['Auth'], summary: 'Hapus foto profil kustom', responses: { 200: { description: 'OK' } } },
    },
    '/api/avatar/{file}': {
      get: {
        tags: ['Auth'],
        security: [],
        summary: 'Sajikan foto profil berdasarkan nama file acak (publik, cache immutable)',
        parameters: [{ name: 'file', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Gambar' }, 404: { description: 'Tidak ditemukan' } },
      },
    },
    '/api/auth/password': {
      post: {
        tags: ['Auth'], summary: 'Ganti kata sandi',
        description: 'Memverifikasi kata sandi saat ini; kata sandi baru minimal 8 karakter '
          + 'dengan huruf + angka/karakter khusus, tidak boleh sama dengan yang lama.',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['current_password', 'new_password', 'confirm_password'], properties: { current_password: { type: 'string' }, new_password: { type: 'string', minLength: 8 }, confirm_password: { type: 'string' } } } } } },
        responses: { 200: { description: 'Kata sandi diperbarui' }, 422: { description: 'Kata sandi saat ini salah / validasi gagal' } },
      },
    },
    '/api/auth/verify-status': { post: { tags: ['Auth'], summary: 'Verifikasi status pelajar/mahasiswa', responses: { 200: { description: 'OK' } } } },
    '/api/auth/logout': { post: { tags: ['Auth'], summary: 'Logout (JWT stateless; menandai pengguna offline di presence)', responses: { 200: { description: 'OK' } } } },
    '/api/auth/heartbeat': {
      post: {
        tags: ['Auth'],
        summary: 'Heartbeat presence pengguna yang sedang login',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: '{ online, last_seen_at, online_since, server_time }' }, 401: { description: 'Perlu login' } },
      },
    },

    '/api/projects': {
      get: { tags: ['Projects'], summary: 'Daftar proyek', parameters: [{ name: 'status', in: 'query', schema: { type: 'string' } }, { name: 'q', in: 'query', schema: { type: 'string' } }, { name: 'limit', in: 'query', schema: { type: 'integer' } }, { name: 'offset', in: 'query', schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } },
      post: { tags: ['Projects'], summary: 'Buat proyek', requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ProjectInput' } } } }, responses: { 201: { description: 'Dibuat' } } },
    },
    '/api/projects/{id}': {
      get: { tags: ['Projects'], summary: 'Detail proyek', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } },
      put: { tags: ['Projects'], summary: 'Update proyek', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } },
      delete: {
        tags: ['Projects'],
        summary: 'Hapus proyek beserta turunannya',
        description: 'Menghapus proyek, analisis, approval, langkah wizard, dan berkas terunggah '
          + '(baris lewat ON DELETE CASCADE, berkas fisik dihapus dari folder upload).',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          200: { description: '{ id, deleted_files }' },
          401: { description: 'Perlu login' },
          404: { description: 'Proyek tidak ditemukan' },
        },
      },
    },
    '/api/projects/{id}/status': {
      patch: { tags: ['Projects'], summary: 'Update status/progres', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } },
    },
    '/api/projects/{id}/steps/{step}': {
      post: { tags: ['Projects'], summary: 'Simpan langkah wizard 1-4', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'step', in: 'path', required: true, schema: { type: 'integer', minimum: 1, maximum: 4 } }], responses: { 200: { description: 'OK' } } },
    },
    '/api/projects/{id}/steps': { get: { tags: ['Projects'], summary: 'Ambil semua langkah', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/projects/{id}/floors': {
      get: {
        tags: ['Floors'], summary: 'Denah semua lantai',
        description: 'Mengembalikan denah per lantai. Bila belum ada, denah awal digenerate '
          + 'deterministik dari data proyek (land_info + building_requirements.rooms). '
          + 'Tiap lantai menyertakan openings (doors/windows) hasil Building Model yang sama '
          + 'dengan gambar kerja untuk dipakai visualisasi 3D.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: '{ project_id, building_type, land, floors[] }' }, 404: { description: 'Proyek tidak ditemukan' } },
      },
    },
    '/api/projects/{id}/floors/{index}': {
      put: {
        tags: ['Floors'], summary: 'Simpan kustomisasi denah satu lantai',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'index', in: 'path', required: true, schema: { type: 'integer', minimum: 1, maximum: 8 } }],
        description: 'Geometri adalah sumber kebenaran: `area` dihitung ulang server dari '
          + '`width × depth`. Ruang yang keluar tapak ditolak (ROOM_OUT_OF_BOUNDS) dan '
          + 'kunci ruang ganda ditolak (DUPLICATE_ROOM_KEY), karena UI memakai key sebagai '
          + 'identitas DOM. `area_source` diterima agar penanda luas turunan tetap tersimpan.',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['width_m', 'depth_m', 'rooms'], properties: { width_m: { type: 'number' }, depth_m: { type: 'number' }, ceiling_height_m: { type: 'number' }, rooms: { type: 'array', items: { type: 'object', required: ['key', 'area', 'x', 'y', 'width', 'depth'], properties: { key: { type: 'string' }, label: { type: 'string' }, category: { type: 'string' }, area: { type: 'number' }, area_source: { type: 'string', enum: ['project_data', 'derived'] }, x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, depth: { type: 'number' } } } } } } } } },
        responses: { 200: { description: 'Denah lantai disimpan' }, 404: { description: 'Lantai belum ada' }, 422: { description: 'Validasi gagal, ROOM_OUT_OF_BOUNDS, atau DUPLICATE_ROOM_KEY' } },
      },
    },
    '/api/projects/{id}/floors/regenerate': {
      post: {
        tags: ['Floors'], summary: 'Generate ulang denah dari data proyek',
        description: 'Menimpa denah (termasuk kustomisasi) dengan hasil generate dari data proyek terbaru. '
          + 'Bila ada lantai kustom, wajib force=true.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { force: { type: 'boolean' } } } } } },
        responses: { 200: { description: 'Denah lantai baru' }, 409: { description: 'Ada lantai kustom tanpa force=true' } },
      },
    },
    '/api/projects/{id}/analyze': {
      post: {
        tags: ['Analysis'], summary: 'Mulai analisis 4 agen',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { mode: { type: 'string', enum: ['auto', 'deterministic'] }, wait: { type: 'boolean' } } } } } },
        responses: { 200: { description: 'Selesai (wait=true)' }, 202: { description: 'Dijadwalkan' } },
      },
    },
    '/api/projects/{id}/analysis': { get: { tags: ['Analysis'], summary: 'Hasil analisis terbaru', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/projects/{id}/analysis/re-run': { post: { tags: ['Analysis'], summary: 'Jalankan ulang analisis', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 202: { description: 'Dijadwalkan' } } } },
    '/api/projects/{id}/agents': { get: { tags: ['Analysis'], summary: 'Status 4 agen', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/projects/{id}/budget': { get: { tags: ['Analysis'], summary: 'Ringkasan RAB', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/projects/{id}/budget/estimate': { post: { tags: ['Analysis'], summary: 'Estimasi RAB langsung', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/projects/{id}/budget/optimization': { post: { tags: ['Analysis'], summary: 'Optimasi anggaran', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/projects/{id}/rab/export': {
      get: {
        tags: ['Analysis'],
        summary: 'Export RAB aktual ke Excel (.xlsx)',
        description: 'Workbook berisi sheet Ringkasan, RAB, Rekap Bagian, Rekap Harga Dasar, Temuan (kode + arti + solusi + bukti terbaca), Validasi & Riwayat, Timeline, dan Denah. Sumber data adalah analysis_results terakhir (atau ?analysis_id= milik proyek) tanpa mengubah angka RAB.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'analysis_id', in: 'query', schema: { type: 'integer' } }],
        responses: { 200: { description: 'File .xlsx' }, 404: { description: 'Belum ada RAB/analisis' } },
      },
    },
    '/api/projects/{id}/drawings': {
      get: {
        tags: ['Floors'],
        summary: 'Metadata gambar kerja skematik proyek (JSON)',
        description: 'Daftar lembar dari model bangunan deterministik (cover, denah tiap lantai, tampak depan/belakang/samping, potongan A-A/B-B, rencana atap, rencana pondasi & sloof, rencana struktur tiap lantai, rencana rangka atap, detail konstruksi, validasi, catatan) tanpa SVG/HTML. Menyertakan meta.validation (isu error/peringatan/info, counts, document_status, engineering_validated:false), meta.geometry_consistency, dan sheets[]. PDF diunduh lewat /drawings/export. Bila proyek punya Engineering Record terbaru yang tidak stale dan berisi elemen calculated, menyertakan engineering_record, drawing_basis, dan lembar jadwal elemen struktur + detail pembesian dari hasil desain. Record stale tidak diterapkan (status PERLU PERBAIKAN — BUKAN DED). Tanpa record tetap skematik. Tidak mengklaim DED tervalidasi dan tidak mengubah angka RAB.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: '{ project_id, project_name, generated_at, meta, validation, sheets[] }' }, 404: { description: 'Proyek tidak ditemukan' } },
      },
    },
    '/api/projects/{id}/drawings/export': {
      get: {
        tags: ['Floors'],
        summary: 'Export gambar kerja langsung sebagai PDF vektor',
        description: 'PDF A4 landscape bergaya gambar teknik (monokrom, kop gambar): cover & daftar gambar, denah tiap lantai dengan dinding terarsir/as/dimensi/bukaan & tangga, tampak depan/belakang/samping dengan bukaan dari denah yang sama, potongan A-A/B-B, rencana atap, rencana pondasi & sloof, rencana struktur tiap lantai, rencana rangka atap, detail konstruksi skematik, lembar validasi model, dan catatan/asumsi. Membaca Engineering Record terbaru proyek (bila ada dan tidak stale) untuk jadwal elemen struktur, detail pembesian dari elemen calculated, serta status BERBASIS DESAIN — PERLU TINJAUAN ENGINEER / PERLU PERBAIKAN / SKEMATIK — BUKAN DED. Tanpa record tetap skematik. Terpisah dari export Excel RAB; tidak mengubah angka RAB.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'File .pdf (application/pdf)' }, 404: { description: 'Proyek tidak ditemukan' } },
      },
    },
    '/api/projects/{id}/timeline': { get: { tags: ['Analysis'], summary: 'Timeline konstruksi', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/projects/{id}/timeline/update': { post: { tags: ['Analysis'], summary: 'Update progres timeline', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/projects/{id}/phases': { get: { tags: ['Analysis'], summary: 'Fase konstruksi', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/projects/{id}/files': {
      get: { tags: ['Files'], summary: 'Daftar file', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } },
      post: { tags: ['Files'], summary: 'Unggah file (multipart field: file)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } } } }, responses: { 201: { description: 'Dibuat' } } },
    },
    '/api/projects/{id}/files/{fileId}': { delete: { tags: ['Files'], summary: 'Hapus file', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'fileId', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/projects/{id}/files/{fileId}/download': { get: { tags: ['Files'], summary: 'Unduh file', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'fileId', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'File' } } } },
    '/api/projects/{id}/files/{fileId}/reprocess': { post: { tags: ['Files'], summary: 'Ekstrak ulang teks dokumen', description: 'Mengisi extraction_status, extracted_text, extracted_chars, dan extraction_excerpt. Format didukung: PDF (best-effort), DOCX, XLSX, TXT/MD/CSV; gambar/DWG/DXF hanya metadata.', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'fileId', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'Metadata file + extraction_excerpt' } } } },

    '/api/analyses': { get: { tags: ['Analysis'], summary: 'Daftar analisis pengguna (paginasi)', description: 'Query `status` opsional, dipisah koma (mis. `queued,running`), dipakai bilah progres analisis di shell. Setiap item menyertakan posisi antrean nyata (`queue_position`, `queue_total`, `queue_waiting_ms`) serta durasi berjalan (`started_at`, `elapsed_ms`) dari antrean in-process. Status tak dikenal → 422 INVALID_STATUS.', parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer' } }, { name: 'offset', in: 'query', schema: { type: 'integer' } }, { name: 'status', in: 'query', schema: { type: 'string' }, example: 'queued,running' }], responses: { 200: { description: 'OK' }, 422: { description: 'INVALID_STATUS' } } } },
    '/api/analyses/{id}': { get: { tags: ['Analysis'], summary: 'Detail analisis + agen + tool calls + approval + audit trail', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK (termasuk rab_status, documents_used, audit_trail)' } } } },
    '/api/analyses/{id}/tools': { get: { tags: ['Analysis'], summary: 'Jejak tool calling', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/analyses/{id}/rab/export': { get: { tags: ['Analysis'], summary: 'Export RAB analisis tertentu ke Excel (.xlsx)', description: 'Workbook berisi Ringkasan, RAB, Rekap Bagian, Rekap Harga Dasar, Temuan, Validasi & Riwayat, Timeline, dan Denah.', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'File .xlsx' }, 404: { description: 'RAB belum tersedia' } } } },
    '/api/analyses/{id}/audit': { get: { tags: ['Approvals'], summary: 'Jejak audit keputusan manusia', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'approval_events[] (created, decided) beserta payload dampak' } } } },
    '/api/analyses/{id}/cost': { get: { tags: ['Analysis'], summary: 'Cost tracking token & biaya', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/analyses/{id}/approvals': { get: { tags: ['Approvals'], summary: 'Daftar approval', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/analyses/{id}/approvals/{approvalId}/decision': {
      post: {
        tags: ['Approvals'], summary: 'Kirim keputusan human-in-the-loop',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'approvalId', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['selected_option'], properties: { selected_option: { type: 'string', example: 'approve' }, rejection_reason: { type: 'string' } } } } } },
        responses: { 200: { description: 'approval, pending_approvals, analysis_status, rab_status, rab_validation, project_status, audit_event' } },
      },
    },

    '/api/notifications': { get: { tags: ['Meta'], summary: 'Daftar notifikasi (paginasi)', parameters: [{ name: 'unread', in: 'query', schema: { type: 'string' } }, { name: 'limit', in: 'query', schema: { type: 'integer' } }, { name: 'offset', in: 'query', schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/notifications/{id}/read': { patch: { tags: ['Meta'], summary: 'Tandai dibaca', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/notifications/read-all': { post: { tags: ['Meta'], summary: 'Tandai semua dibaca', responses: { 200: { description: 'OK' } } } },
    '/api/knowledge/status': {
      get: { tags: ['Knowledge'], summary: 'Status indeks Construction Knowledge Engine', security: [], responses: { 200: { description: 'OK' } } },
    },
    '/api/knowledge/search': {
      get: {
        tags: ['Knowledge'], summary: 'Pencarian hybrid pengetahuan konstruksi',
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string' } },
          { name: 'intent', in: 'query', schema: { type: 'string', enum: ['general', 'planning', 'ahsp', 'cost', 'technical', 'project'] } },
          { name: 'category', in: 'query', schema: { type: 'string' } },
          { name: 'categories', in: 'query', schema: { type: 'array', items: { type: 'string' } } },
          { name: 'doc_id', in: 'query', schema: { type: 'string' } },
          { name: 'work_code', in: 'query', schema: { type: 'string' } },
          { name: 'year', in: 'query', schema: { type: 'integer' } },
          { name: 'location', in: 'query', schema: { type: 'string' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50 } },
        ],
        responses: { 200: { description: 'Hasil berperingkat + metadata sumber' }, 401: { description: 'Perlu login' }, 503: { description: 'Indeks belum dibangun' } },
      },
    },
    '/api/knowledge/works/{code}': {
      get: {
        tags: ['Knowledge'], summary: 'Detail koefisien AHSP berdasarkan kode pekerjaan',
        parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string', example: '1.1.1.1' } }],
        responses: { 200: { description: 'Komponen tenaga kerja/bahan/peralatan' }, 404: { description: 'Kode tidak ditemukan' } },
      },
    },
    '/api/knowledge/documents/{id}': {
      get: {
        tags: ['Knowledge'], summary: 'Dokumen pengetahuan lengkap + metadata sumber',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'OK' }, 404: { description: 'Tidak ditemukan' } },
      },
    },
    '/api/knowledge/items': {
      get: {
        tags: ['Knowledge'], summary: 'Butir terstruktur (volume, harga, RAB, koefisien, parameter) untuk tool deterministik',
        parameters: [
          { name: 'category', in: 'query', schema: { type: 'string', enum: ['volume', 'price', 'ahsp', 'rab', 'rab_total', 'schedule', 'parameter'] } },
          { name: 'sheet', in: 'query', schema: { type: 'string' } },
          { name: 'work_code', in: 'query', schema: { type: 'string' } },
          { name: 'price_code', in: 'query', schema: { type: 'string' } },
          { name: 'name', in: 'query', schema: { type: 'string' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } },
        ],
        responses: { 200: { description: 'Daftar butir + atribut sumber' }, 401: { description: 'Perlu login' }, 422: { description: 'Filter wajib' } },
      },
    },
    '/api/knowledge/categories': { get: { tags: ['Knowledge'], summary: 'Jumlah dokumen per kategori', responses: { 200: { description: 'OK' } } } },
    '/api/knowledge/reload': { post: { tags: ['Knowledge'], summary: 'Muat ulang indeks (admin)', responses: { 200: { description: 'OK' }, 403: { description: 'Bukan admin' } } } },
    '/api/knowledge/ask': {
      post: {
        tags: ['Knowledge'], summary: 'RAG: pertanyaan + retrieval + inference service',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['query'],
                properties: {
                  query: { type: 'string', maxLength: 500 },
                  intent: { type: 'string', enum: ['general', 'planning', 'ahsp', 'cost', 'technical', 'project'] },
                  limit: { type: 'integer', minimum: 1, maximum: 20 },
                  max_tokens: { type: 'integer', minimum: 1, maximum: 2048 },
                  history: { type: 'array', maxItems: 6, items: { type: 'object', properties: { role: { type: 'string', enum: ['user', 'assistant'] }, content: { type: 'string', maxLength: 4000 } } } },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Jawaban model + sources + answerable (dari engine, bukan model)' },
          401: { description: 'Perlu login' },
          422: { description: 'Input tidak valid' },
          503: { description: 'Indeks belum siap atau inference service mati (LLM_UNAVAILABLE; retrieval tetap dikembalikan)' },
        },
      },
    },

    '/api/meta/agents': { get: { tags: ['Meta'], summary: 'Daftar agen & tools', security: [], responses: { 200: { description: 'OK' } } } },
    '/api/orchestrator': {
      get: {
        tags: ['Orchestrator'],
        summary: 'Info pipeline orchestrator Fase 5',
        security: [],
        responses: { 200: { description: 'pipeline[] dan dependensi tahap' } },
      },
    },
    '/api/orchestrator/{projectId}': {
      post: {
        tags: ['Orchestrator'],
        summary: 'Jalankan orchestrator untuk satu proyek',
        description: 'Memilih specialist dari pesan/perintah, meneruskan hasil antar tahap, menyimpan konteks percakapan. Angka tetap dari construction tools. Bila pesan menyebut nominal Rupiah (mis. "100 juta"), nominal dipakai sebagai budget_limit percakapan, tahap house_planning + cost_estimation dijalankan, dan respons menyertakan budget_consultation deterministik (penilaian kecukupan terhadap RAB/lahan, saran ruang/rumah tumbuh, skenario luas dihitung ulang lewat calculator RAB yang sama; tanpa mengarang KDB/KLB atau tahun harga).',
        parameters: [{ name: 'projectId', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          200: { description: 'conversation_id, status, summary, stages_run, timeline, results per specialist, budget_consultation (atau null)' },
          401: { description: 'Perlu login' },
          404: { description: 'Proyek atau percakapan tidak ditemukan' },
          422: { description: 'Input tidak valid / tidak ada tahap' },
          503: { description: 'Indeks pengetahuan belum dibangun' },
        },
      },
    },
    '/api/orchestrator/{projectId}/history': {
      get: {
        tags: ['Orchestrator'],
        summary: 'Riwayat percakapan orchestrator',
        parameters: [{ name: 'projectId', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'Daftar run beserta status dan specialist' }, 401: { description: 'Perlu login' } },
      },
    },
    '/api/planning/form': {
      post: {
        tags: ['Planning'],
        summary: 'Ubah prompt bebas menjadi skema form proyek dinamis',
        description: 'Deterministik (tanpa LLM). Jenis bangunan tidak dibatasi kategori tetap; '
          + 'katalog template ruang hanya memberi nilai awal yang dapat diubah pengguna. '
          + 'Tidak menulis ke database.',
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  prompt: { type: 'string', maxLength: 4000 },
                  building_type: { type: 'string', maxLength: 120 },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'fields[], values, detected[], dan notes[] untuk dirender UI' },
          401: { description: 'Perlu login' },
        },
      },
    },
    '/api/specialists': {
      get: {
        tags: ['Specialists'],
        summary: 'Daftar empat specialist Fase 4',
        security: [],
        responses: { 200: { description: 'specialists[] beserta status yang mungkin' } },
      },
    },
    '/api/specialists/{name}': {
      post: {
        tags: ['Specialists'],
        summary: 'Jalankan satu specialist (tools-first)',
        description: 'Angka selalu dihitung construction tools; LLM hanya menarasikan hasil dan tidak menerima daftar tool. Body: { input: {...}, narrate?: boolean }. Status: complete|partial|unavailable.',
        parameters: [{
          name: 'name',
          in: 'path',
          required: true,
          schema: {
            type: 'string',
            enum: ['house_planning', 'cost_estimation', 'budget_optimization', 'quality_assurance'],
          },
        }],
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  input: { type: 'object', description: 'Input sesuai schema specialist' },
                  narrate: { type: 'boolean', description: 'false = lewati LLM, hanya hasil deterministik' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Envelope specialist: agent, status, summary, result, assumptions, missing_information, warnings, sources, next_actions, calculations, narration, llm' },
          401: { description: 'Perlu login' },
          404: { description: 'Specialist tidak dikenal' },
          422: { description: 'Input tidak valid' },
          503: { description: 'Indeks pengetahuan belum dibangun' },
        },
      },
    },

    '/api/engineering/status': {
      get: {
        tags: ['Engineering'],
        summary: 'Status Engineering Engine dan ketersediaan solver OpenSeesPy terisolasi',
        security: [],
        responses: { 200: { description: '{ service, schema, modules, solver }' } },
      },
    },
    '/api/engineering/capabilities': {
      get: {
        tags: ['Engineering'],
        summary: 'Kemampuan modul Engineering Engine, satuan eksplisit, katalog desain SNI & validasi',
        security: [],
        responses: { 200: { description: '{ modules, units, design (12 modul SNI deterministik), validation, limitations, safety_note }' } },
      },
    },
    '/api/engineering/frame/analyze': {
      post: {
        tags: ['Engineering'],
        summary: 'Analisis rangka bidang 2D dari Building Model eksplisit (OpenSeesPy)',
        description: 'Satuan SI eksplisit (m, kN, kN*m, kPa, m2, m4). Material/penampang/tumpuan/beban wajib diberikan; tidak ada nilai yang dikarang. Hasil solver terpisah dari desain elemen dan tidak menyatakan struktur aman/memenuhi SNI. Contoh body: engineering/examples/simple_frame.json.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['levels', 'grid', 'frame'],
                properties: {
                  name: { type: 'string' },
                  levels: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, elevation_m: { type: 'number' } } } },
                  grid: { type: 'object', properties: { x: { type: 'array' }, y: { type: 'array' } } },
                  frame: { type: 'object', properties: { axis: { type: 'string', enum: ['x', 'y'] }, line: { type: 'string' }, levels: { type: 'array', items: { type: 'string' } } } },
                  materials: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, E_kPa: { type: 'number' } } } },
                  sections: { type: 'array', items: { type: 'object' } },
                  assignments: { type: 'object' },
                  supports: { type: 'array', items: { type: 'object' } },
                  loads: { type: 'object' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Hasil terstruktur: status, building_model, analysis_input, solver, results (reactions, displacements, element_forces), validation, design (not_performed), safety_verified=false' },
          401: { description: 'Perlu login' },
          422: { description: 'Input tidak lengkap/validasi gagal (MISSING_SUPPORTS, INCOMPLETE_FRAME_DATA, …)' },
          503: { description: 'Solver OpenSeesPy tidak dapat dihubungi' },
          504: { description: 'Analisis melebihi batas waktu' },
        },
      },
    },
    '/api/engineering/projects/{id}/model': {
      get: {
        tags: ['Engineering'],
        summary: 'Engineering Building Model proyek (satu sumber geometri dari denah)',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          200: { description: 'Building Model: levels, grid, rooms, materials, sections, elements (columns/beams/slabs/foundations), required_data' },
          401: { description: 'Perlu login' },
          403: { description: 'Bukan pemilik proyek' },
          404: { description: 'Proyek tidak ditemukan' },
        },
      },
    },
    '/api/engineering/projects/{id}/analyze': {
      post: {
        tags: ['Engineering'],
        summary: 'Analisis rangka 2D dari Building Model proyek + data engineering eksplisit',
        description: 'Mendukung loads tunggal atau load_cases eksplisit (D/L/Lr/W/E) dengan kombinasi SNI 1720 (linear superposition + envelope), serta members untuk desain deterministik dari gaya hasil analisis. Hasil tetap safety_verified=false dan bukan sertifikasi SNI.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['frame'], properties: { frame: { type: 'object' }, materials: { type: 'array' }, sections: { type: 'array' }, assignments: { type: 'object' }, supports: { type: 'array' }, loads: { type: 'object' }, load_cases: { type: 'object' }, members: { type: 'array' } } } } } },
        responses: {
          200: { description: 'Sama dengan /api/engineering/frame/analyze plus analysis_input.combination_plan, results.combinations, dan design.members (bila members diberikan)' },
          401: { description: 'Perlu login' },
          403: { description: 'Bukan pemilik proyek' },
          404: { description: 'Proyek tidak ditemukan' },
          422: { description: 'Data engineering belum lengkap / input tidak valid' },
          503: { description: 'Solver tidak dapat dihubungi' },
        },
      },
    },
    '/api/engineering/design': {
      post: {
        tags: ['Engineering'],
        summary: 'Desain elemen beton/baja/atap/fondasi deterministik memakai rumus SNI eksplisit',
        description: 'Modul: rc_beam, rc_column, rc_slab, rc_stair, rc_foundation, steel_beam, steel_column, steel_tension_member, steel_compression_member, steel_connection, roof_purlin, roof_truss (alias seperti rc.beam.flexure juga diterima). Data kurang dilaporkan sebagai required_data tanpa mengarang nilai. Hasil selalu safety_verified=false, standard_compliance=not_certified, requires_engineer_review=true.',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['kind'], properties: { kind: { type: 'string' }, input: { type: 'object' } } } } } },
        responses: {
          200: { description: 'Hasil deterministik: status (calculated|requires_data|design_check_failed|section_insufficient|requires_engineer_check), outputs, formulas, assumptions, warnings, issues, required_data, trace, standard_reference' },
          401: { description: 'Perlu login' },
          404: { description: 'Kode desain tidak dikenal (UNKNOWN_DESIGN_MODULE)' },
          422: { description: 'Body tidak valid' },
        },
      },
    },
    '/api/engineering/design/batch': {
      post: {
        tags: ['Engineering'],
        summary: 'Desain banyak elemen sekaligus (opsional memakai hasil analisis)',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['elements'], properties: { elements: { type: 'array', items: { type: 'object', properties: { element_id: { type: 'string' }, kind: { type: 'string' }, inputs: { type: 'object' } } } }, analysis_result: { type: 'object' }, members: { type: 'array' } } } } } },
        responses: {
          200: { description: '{ engine, members[], count, safety_verified:false, standard_compliance }' },
          401: { description: 'Perlu login' },
          404: { description: 'Kode desain tidak dikenal' },
          422: { description: 'Body tidak valid' },
        },
      },
    },
    '/api/engineering/projects/{id}/coordination': {
      post: {
        tags: ['Engineering'],
        summary: 'Koordinasi arsitektur–struktur–MEP dari Building Model proyek',
        description: 'Memeriksa ruang keluar tapak/tumpang tindih, bukaan keluar batas, kolom vs bukaan, konflik shaft vs kolom/ruang, titik listrik vs ketinggian plafon, fixture sanitasi pada ruang basah, dan kapasitas listrik. Data MEP yang tidak diberikan dicatat di required_data tanpa dikarang.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: { required: false, content: { 'application/json': { schema: { type: 'object', properties: { engineering: { type: 'object' }, mep: { type: 'object' }, specifications: { type: 'array' } } } } } },
        responses: {
          200: { description: '{ engine, status, counts, conflicts[], mep, specifications[], required_data[], safety_verified:false }' },
          401: { description: 'Perlu login' },
          403: { description: 'Bukan pemilik proyek' },
          404: { description: 'Proyek tidak ditemukan' },
          422: { description: 'Body tidak valid' },
        },
      },
    },
    '/api/engineering/projects/{id}/pipeline': {
      post: {
        tags: ['Engineering'],
        summary: 'Pipeline otomatis: Building Model → koordinasi → solver → desain → sinkronisasi gambar/RAB',
        description: 'Menjalankan seluruh alur secara deterministik tanpa LLM menghitung. Body dapat berisi engineering (materials/sections/assignments/supports/loads/load_cases/design_parameters), design_parameters, frame, members, design_elements, mep, specifications, include_drawings, include_cost, narrate. Bila input tersimpan proyek ada dan body tidak memberi override, pipeline memakai input tersimpan (input_source: saved). Status requires_data bila belum ada elemen calculated. Tahap yang datanya belum lengkap melaporkan requires_data/not_run. narrate:true memanggil LLM hanya untuk menjelaskan hasil; angka narasi diverifikasi terhadap hasil perhitungan dan tidak pernah menjadi sumber angka.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: { required: false, content: { 'application/json': { schema: { type: 'object', properties: { engineering: { type: 'object' }, design_parameters: { type: 'object' }, frame: { type: 'object' }, members: { type: 'array' }, design_elements: { type: 'array' }, mep: { type: 'object' }, specifications: { type: 'array' }, include_drawings: { type: 'boolean' }, include_cost: { type: 'boolean' }, narrate: { type: 'boolean' } } } } } },
        responses: {
          200: { description: '{ engine, status, stage_status, building_model, coordination, analysis, design, drawings, cost, synchronization, failures[], required_data[], narration, safety_verified:false, standard_compliance }' },
          401: { description: 'Perlu login' },
          403: { description: 'Bukan pemilik proyek' },
          404: { description: 'Proyek tidak ditemukan' },
          422: { description: 'Body tidak valid' },
        },
      },
    },
    '/api/engineering/projects/{id}/full': {
      post: {
        tags: ['Engineering'],
        summary: 'Alias /api/engineering/projects/{id}/pipeline',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'Sama dengan pipeline' }, 401: { description: 'Perlu login' } },
      },
    },
    '/api/engineering/projects/{id}/design': {
      post: {
        tags: ['Engineering'],
        summary: 'Tahap desain pipeline tanpa gambar kerja/RAB (design-only)',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'Sama dengan pipeline dengan stage drawings/cost = not_run' }, 401: { description: 'Perlu login' } },
      },
    },
    '/api/engineering/projects/{id}/engineering-input': {
      get: {
        tags: ['Engineering'],
        summary: 'Draft input engineering proyek + daftar kekurangan data',
        security: [{ bearerAuth: [] }],
        description: 'Draft hanya memuat geometri proyek (level, grid, ID elemen, bentang, opsi rangka). Nilai material, penampang, tumpuan, beban, daya dukung tanah, dan parameter desain wajib diisi eksplisit; tidak ada nilai yang dikarang. Menyertakan input tersimpan (bila ada), checklist kebutuhan per kelompok, required_data, dan input_signature.',
        responses: {
          200: { description: 'Draft input engineering' },
          404: { description: 'Proyek tidak ditemukan' },
        },
      },
      put: {
        tags: ['Engineering'],
        summary: 'Simpan input engineering eksplisit proyek',
        security: [{ bearerAuth: [] }],
        description: 'Menyimpan input eksplisit (frame, engineering/materials/sections/assignments/supports/loads/load_cases/design_parameters, members, design_elements, mep, specifications) untuk dipakai pipeline. Input tervalidasi struktur terhadap Building Model proyek; perubahan input membuat Engineering Record lama stale.',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { frame: { type: 'object' }, engineering: { type: 'object' }, design_parameters: { type: 'object' }, members: { type: 'array' }, design_elements: { type: 'array' }, mep: { type: 'object' }, specifications: { type: 'array' } } } } } },
        responses: {
          200: { description: 'Input tersimpan + draft terbaru + input_signature' },
          422: { description: 'Input tidak valid' },
        },
      },
      delete: {
        tags: ['Engineering'],
        summary: 'Hapus input engineering tersimpan proyek',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Input dihapus atau tidak ada' } },
      },
    },
    '/api/engineering/projects/{id}/engineering-record': {
      get: {
        tags: ['Engineering'],
        summary: 'Engineering Record terbaru proyek + riwayat revisi',
        description: 'Mengembalikan record engineering terbaru (input lengkap, model, analysis, design, bridge, metadata, revision, generated_at, geometry_signature, input_signature) beserta status stale terhadap perubahan geometri denah dan perubahan parameter input (stale_reasons), ringkasan input, riwayat revisi, dan result: EngineeringPipelineResult yang dipulihkan dari snapshot metadata hasil pipeline (sehingga UI menampilkan hasil setelah refresh tanpa hitung ulang). Record lama tanpa snapshot dikembalikan dengan rekonstruksi ringkas (restored_from_legacy_record: true). Record stale tidak dihapus dan tidak diterapkan ke gambar sampai pipeline dijalankan ulang.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: '{ present, revision, status, stale, drawing_basis, counts, record, result, history[] }' }, 401: { description: 'Perlu login' }, 403: { description: 'Bukan pemilik proyek' }, 404: { description: 'Proyek tidak ditemukan' } },
      },
      put: {
        tags: ['Engineering'],
        summary: 'Simpan revision Engineering Record manual',
        description: 'Menyimpan record baru (revision bertambah). Bila bridge/design tidak dikirim, bridge dibangun murni dari data desain. Status gambar tetap dihitung dari data aktual; tidak pernah mengklaim DED tervalidasi. Record tanpa snapshot hasil pipeline tetap dapat dipulihkan dengan rekonstruksi ringkas.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: { required: false, content: { 'application/json': { schema: { type: 'object', properties: { status: { type: 'string' }, source: { type: 'string' }, input: { type: 'object' }, specifications: { type: 'array' }, model: { type: 'object' }, analysis: { type: 'object', nullable: true }, design: { type: 'object' }, bridge: { type: 'object' }, metadata: { type: 'object' } } } } } },
        responses: { 200: { description: 'Record tersimpan beserta revision baru' }, 401: { description: 'Perlu login' }, 403: { description: 'Bukan pemilik proyek' }, 422: { description: 'Body tidak valid' } },
      },
      delete: {
        tags: ['Engineering'],
        summary: 'Hapus Engineering Record proyek (atau ?revision=N)',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'revision', in: 'query', schema: { type: 'integer' } }],
        responses: { 200: { description: '{ deleted, revision }' }, 401: { description: 'Perlu login' }, 403: { description: 'Bukan pemilik proyek' } },
      },
    },
    '/api/engineering/projects/{id}/engineering-record/{revision}': {
      get: {
        tags: ['Engineering'],
        summary: 'Engineering Record berdasarkan revision',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'revision', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: '{ present, revision, status, stale, record, result }' }, 401: { description: 'Perlu login' }, 404: { description: 'Record tidak ditemukan' } },
      },
    },
    '/api/tools': {
      get: {
        tags: ['Tools'],
        summary: 'Daftar kalkulasi deterministik Fase 3',
        security: [],
        responses: { 200: { description: 'calculations[] dan requires_knowledge[]' } },
      },
    },
    '/api/tools/calculations/{name}': {
      post: {
        tags: ['Tools'],
        summary: 'Jalankan kalkulasi konstruksi deterministik',
        description: 'Tidak pernah memanggil LLM. Hasil membawa value, unit, komponen, sumber, status (complete|partial|unavailable), warnings, assumptions, dan extra.',
        parameters: [{
          name: 'name',
          in: 'path',
          required: true,
          schema: {
            type: 'string',
            enum: [
              'geometry.area.rectangle', 'geometry.area.square', 'geometry.area.triangle',
              'geometry.area.wall', 'geometry.area.floor', 'geometry.area.ceiling',
              'geometry.length.work', 'geometry.perimeter.rectangle',
              'geometry.volume.block', 'geometry.volume.concrete', 'geometry.volume.excavation',
              'geometry.volume.fill', 'geometry.volume.backfill',
              'ahsp.lookup', 'ahsp.unit_price',
              'requirements.work', 'requirements.material', 'requirements.labor',
              'cost.total', 'rab.total',
            ],
          },
        }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                description: 'Bergantung pada nama kalkulasi. Validasi .strict(): field tak dikenal ditolak.',
                properties: {
                  length: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' },
                  depth: { type: 'number' }, side: { type: 'number' }, base: { type: 'number' },
                  unit: { type: 'string', enum: ['m', 'cm', 'mm'] },
                  openings: { type: 'array', items: { type: 'number' } },
                  floors: { type: 'integer', minimum: 1 }, rooms: { type: 'integer', minimum: 1 },
                  sides: { type: 'integer', minimum: 1 }, count: { type: 'integer', minimum: 1 },
                  wasteFactor: { type: 'number', minimum: 1 }, compactionFactor: { type: 'number' },
                  slopeFactor: { type: 'number', minimum: 1 },
                  excavation: { type: 'number' }, occupied: { type: 'number' },
                  work_code: { type: 'string', example: 'A.2.2.1.9' },
                  variant: { type: 'string', enum: ['base', 'increase'] },
                  volume: { type: 'number' },
                  overhead_rate: { type: 'number' },
                  use_source_overhead: { type: 'boolean' },
                  materialCost: { type: 'number', nullable: true },
                  laborCost: { type: 'number', nullable: true },
                  equipmentCost: { type: 'number', nullable: true },
                  otherCost: { type: 'number', nullable: true },
                  overheadRate: { type: 'number', nullable: true },
                  overheadBase: { type: 'string', enum: ['direct', 'material', 'labor'] },
                  taxRate: { type: 'number', nullable: true },
                  taxBase: { type: 'string', enum: ['direct', 'after_overhead', 'before_overhead'] },
                  additionalCosts: { type: 'array', items: { type: 'object' } },
                  priceMetadata: { type: 'object', nullable: true },
                  items: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        work_code: { type: 'string', example: 'A.2.2.1.9' },
                        wbs_code: { type: 'string', example: '1.1.1' },
                        name: { type: 'string' }, volume: { type: 'number' },
                        unit: { type: 'string', example: 'm2' }, note: { type: 'string' },
                      },
                    },
                  },
                  pricing: { type: 'object' },
                  rounding: { type: 'object', nullable: true },
                  reconcile: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Hasil kalkulasi deterministik + sumber + status' },
          401: { description: 'Perlu login' },
          404: { description: 'Nama kalkulasi tidak dikenal' },
          422: { description: 'Input tidak valid / satuan tidak kompatibel (INCOMPATIBLE_UNIT, NEGATIVE_INPUT, …)' },
          503: { description: 'Indeks pengetahuan belum dibangun' },
        },
      },
    },
    '/api/tools/calculations/{name}/summary': {
      post: {
        tags: ['Tools'],
        summary: 'Hasil kalkulasi + ringkasan teks untuk LLM',
        description: 'LLM hanya menjelaskan ringkasan ini; angka asli tetap dari calculator.',
        parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } },
        responses: {
          200: { description: '{ result, summary }' },
          401: { description: 'Perlu login' },
          404: { description: 'Nama kalkulasi tidak dikenal' },
        },
      },
    },
    '/api/meta/tools': { get: { tags: ['Meta'], summary: 'Daftar tool', security: [], responses: { 200: { description: 'OK' } } } },
    '/api/meta/materials': { get: { tags: ['Meta'], summary: 'Katalog material', security: [], responses: { 200: { description: 'OK' } } } },
    '/api/meta/llm': { get: { tags: ['Meta'], summary: 'Status konfigurasi LLM (base_url/models hanya untuk admin)', security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' }, 401: { description: 'Perlu login' } } } },
    '/api/ai/usage': {
      get: {
        tags: ['AI'],
        summary: 'Kuota AI harian milik pengguna, status antrean agregat, dan riwayat permintaan sendiri',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: '{ quota, queue, recent }' }, 401: { description: 'Perlu login' } },
      },
    },
    '/api/admin/overview': {
      get: {
        tags: ['Admin'],
        summary: 'Monitoring server, model AI, mode komputasi AI (CPU/GPU), metrik GPU/VRAM/CPU/RAM/proses inference, kebijakan tahan-VRAM, pengguna online, antrean, penggunaan per pengguna, log',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Ringkasan monitoring' }, 401: { description: 'Perlu login' }, 403: { description: 'Hanya admin' } },
      },
    },
    '/api/admin/users': {
      get: {
        tags: ['Admin'],
        summary: 'Daftar pengguna + pemakaian AI + status online/offline (khusus admin)',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Daftar pengguna' }, 403: { description: 'Hanya admin' } },
      },
    },
    '/api/admin/users/{id}': {
      delete: {
        tags: ['Admin'],
        summary: 'Hapus akun pengguna beserta proyek, analisis, dan berkasnya (khusus admin)',
        description: 'Admin tidak dapat menghapus akun sendiri; administrator terakhir dilindungi. '
          + 'Avatar dan berkas unggahan dihapus dari disk. Permintaan AI yang masih antre untuk '
          + 'pengguna tersebut dibatalkan dan dicatat sebagai info.',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          200: { description: '{ id, email, deleted_projects, deleted_files }' },
          403: { description: 'Hanya admin' },
          404: { description: 'USER_NOT_FOUND' },
          422: { description: 'CANNOT_DELETE_SELF / LAST_ADMIN / id tidak valid' },
        },
      },
    },
    '/api/admin/logs': {
      get: {
        tags: ['Admin'],
        summary: 'Log sistem/aktivitas/error (filter level, category, limit, offset)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'level', in: 'query', schema: { type: 'string', enum: ['info', 'warn', 'error'] } },
          { name: 'category', in: 'query', schema: { type: 'string' } },
          { name: 'limit', in: 'query', schema: { type: 'integer' } },
          { name: 'offset', in: 'query', schema: { type: 'integer' } },
        ],
        responses: { 200: { description: '{ items, total, limit, offset }' }, 403: { description: 'Hanya admin' }, 422: { description: 'Level tidak valid' } },
      },
    },
    '/api/admin/inference/idle-policy': {
      put: {
        tags: ['Admin'],
        summary: 'Atur model AI ditahan di VRAM (keep_loaded) atau dilepas otomatis saat idle',
        description: 'Meneruskan ke `POST /admin/idle-policy` layanan inference. Saat `keep_loaded: true`, '
          + 'proxy inference mengirim keep-alive ringan sebelum batas idle sehingga model tidak dilepas; '
          + '`false` mengembalikan pelepasan otomatis setelah `idle_unload_seconds`. Kebijakan disimpan '
          + 'di volume status sehingga bertahan setelah restart container.',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['keep_loaded'],
                properties: { keep_loaded: { type: 'boolean' } },
              },
            },
          },
        },
        responses: {
          200: { description: '{ available, keep_loaded, auto_unload, idle_unload_seconds, updated_at, source }' },
          403: { description: 'Hanya admin' },
          409: { description: 'AI_NOT_CONFIGURED' },
          422: { description: 'VALIDATION_ERROR' },
          502: { description: 'Inference tidak menjawab/menolak' },
        },
      },
    },
    '/api/admin/inference/unload': {
      post: {
        tags: ['Admin'],
        summary: 'Lepas model AI dari VRAM sekarang (khusus admin; bergantung dukungan layanan inference)',
        description: 'Proxy llama.cpp (`inference/inference-proxy.py`) tidak dapat melepas model seketika '
          + '(llama.cpp hanya melepas lewat timer idle); endpoint membalas 409 dengan alasan. '
          + 'Gunakan `PUT /api/admin/inference/idle-policy { keep_loaded: false }` lalu tunggu batas idle. '
          + 'Kegagalan tidak pernah dilaporkan sebagai sukses.',
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: '{ released, status, idle_unload_seconds }' },
          403: { description: 'Hanya admin' },
          409: { description: 'INFERENCE_BUSY atau alasan pelepasan manual tidak didukung' },
          502: { description: 'Inference tidak menjawab/tidak mendukung' },
        },
      },
    },
  },
};
