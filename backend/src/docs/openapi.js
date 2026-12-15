export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'Rumah Tumbuh AI — Backend API',
    version: '1.0.0',
    description: 'API proyek, wizard, analisis 4 agen AI, budget/RAB, timeline, approval Human-in-the-Loop, file, dan notifikasi.',
  },
  servers: [{ url: 'http://localhost:4000', description: 'Lokal' }],
  tags: [
    { name: 'Auth' }, { name: 'Projects' }, { name: 'Analysis' }, { name: 'Approvals' }, { name: 'Files' }, { name: 'Knowledge' }, { name: 'Meta' },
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
    '/api/auth/verify-status': { post: { tags: ['Auth'], summary: 'Verifikasi status pelajar/mahasiswa', responses: { 200: { description: 'OK' } } } },
    '/api/auth/logout': { post: { tags: ['Auth'], summary: 'Logout (stateless)', responses: { 200: { description: 'OK' } } } },

    '/api/projects': {
      get: { tags: ['Projects'], summary: 'Daftar proyek', parameters: [{ name: 'status', in: 'query', schema: { type: 'string' } }, { name: 'q', in: 'query', schema: { type: 'string' } }, { name: 'limit', in: 'query', schema: { type: 'integer' } }, { name: 'offset', in: 'query', schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } },
      post: { tags: ['Projects'], summary: 'Buat proyek', requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ProjectInput' } } } }, responses: { 201: { description: 'Dibuat' } } },
    },
    '/api/projects/{id}': {
      get: { tags: ['Projects'], summary: 'Detail proyek', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } },
      put: { tags: ['Projects'], summary: 'Update proyek', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } },
      delete: { tags: ['Projects'], summary: 'Hapus proyek', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } },
    },
    '/api/projects/{id}/status': {
      patch: { tags: ['Projects'], summary: 'Update status/progres', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } },
    },
    '/api/projects/{id}/steps/{step}': {
      post: { tags: ['Projects'], summary: 'Simpan langkah wizard 1-4', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'step', in: 'path', required: true, schema: { type: 'integer', minimum: 1, maximum: 4 } }], responses: { 200: { description: 'OK' } } },
    },
    '/api/projects/{id}/steps': { get: { tags: ['Projects'], summary: 'Ambil semua langkah', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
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
    '/api/projects/{id}/timeline': { get: { tags: ['Analysis'], summary: 'Timeline konstruksi', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/projects/{id}/timeline/update': { post: { tags: ['Analysis'], summary: 'Update progres timeline', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/projects/{id}/phases': { get: { tags: ['Analysis'], summary: 'Fase konstruksi', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/projects/{id}/files': {
      get: { tags: ['Files'], summary: 'Daftar file', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } },
      post: { tags: ['Files'], summary: 'Unggah file (multipart field: file)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } } } }, responses: { 201: { description: 'Dibuat' } } },
    },
    '/api/projects/{id}/files/{fileId}': { delete: { tags: ['Files'], summary: 'Hapus file', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'fileId', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/projects/{id}/files/{fileId}/download': { get: { tags: ['Files'], summary: 'Unduh file', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'fileId', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'File' } } } },

    '/api/analyses': { get: { tags: ['Analysis'], summary: 'Daftar analisis pengguna (paginasi)', parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer' } }, { name: 'offset', in: 'query', schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/analyses/{id}': { get: { tags: ['Analysis'], summary: 'Detail analisis + agen + tool calls + approval', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/analyses/{id}/tools': { get: { tags: ['Analysis'], summary: 'Jejak tool calling', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/analyses/{id}/cost': { get: { tags: ['Analysis'], summary: 'Cost tracking token & biaya', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/analyses/{id}/approvals': { get: { tags: ['Approvals'], summary: 'Daftar approval', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } } },
    '/api/analyses/{id}/approvals/{approvalId}/decision': {
      post: {
        tags: ['Approvals'], summary: 'Kirim keputusan human-in-the-loop',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'approvalId', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['selected_option'], properties: { selected_option: { type: 'string', example: 'approve' }, rejection_reason: { type: 'string' } } } } } },
        responses: { 200: { description: 'OK' } },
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

    '/api/meta/agents': { get: { tags: ['Meta'], summary: 'Daftar agen & tools', security: [], responses: { 200: { description: 'OK' } } } },
    '/api/meta/tools': { get: { tags: ['Meta'], summary: 'Daftar tool', security: [], responses: { 200: { description: 'OK' } } } },
    '/api/meta/materials': { get: { tags: ['Meta'], summary: 'Katalog material', security: [], responses: { 200: { description: 'OK' } } } },
    '/api/meta/llm': { get: { tags: ['Meta'], summary: 'Status konfigurasi LLM lokal', security: [], responses: { 200: { description: 'OK' } } } },
  },
};
