/**
 * Export RAB proyek ke workbook Excel (.xlsx) dari data analisis AKTUAL.
 *
 * Sumber satu-satunya: baris `analysis_results` (rab_estimate, qa_report,
 * timeline), `project_floors` (denah 2D), `approvals`, dan `approval_events`
 * milik proyek. Tidak ada contoh/placeholder. Angka RAB yang diekspor sama
 * persis dengan hasil deterministic tools; keputusan manusia hanya tampil
 * sebagai status validasi.
 */
import { buildXlsx } from './xlsx.js';
import { buildFloorPlans } from '../construction/floors.js';
import { describeIssue, explainIssues, formatEvidence, summarizeIssueCodes } from '../construction/issue-guide.js';
import { glossaryRows } from '../construction/glossary.js';

const STYLE = { DEFAULT: 0, HEADER: 1, CURRENCY: 2, TITLE: 3, SECTION: 4, BOLD_CURRENCY: 5 };
const header = (text) => ({ value: text, style: STYLE.HEADER });
const currency = (value) => ({ value: value ?? null, style: STYLE.CURRENCY });
const boldCurrency = (value) => ({ value: value ?? null, style: STYLE.BOLD_CURRENCY });
const section = (text) => ({ value: text, style: STYLE.SECTION });
const title = (text) => ({ value: text, style: STYLE.TITLE });
const idr = (value) => (value === null || value === undefined ? '—' : `Rp${Number(value).toLocaleString('id-ID')}`);
const fmt = (value) => (value === null || value === undefined ? '—' : String(value));

function lineRows(rab) {
  if (Array.isArray(rab?.lines) && rab.lines.length > 0) return rab.lines;
  return (Array.isArray(rab?.items) ? rab.items : []).map((item) => ({
    wbs_code: null,
    work_code: null,
    name: item.item,
    volume: item.quantity,
    unit: item.unit,
    unit_price: item.unit_price,
    total: item.total,
    status: 'complete',
    issues: [],
    price_status: rab.price_status || 'unknown',
    price_year: rab.price_year ?? null,
    missing_components: [],
  }));
}

/** Baca denah: pakai baris tersimpan bila ada, atau generate deterministik. */
function resolveFloors(project, floors) {
  if (Array.isArray(floors) && floors.length > 0) return floors;
  try {
    return buildFloorPlans(project, project?.building_requirements?.floors);
  } catch {
    return [];
  }
}

export function buildRabWorkbook({
  project,
  analysis,
  auditTrail = [],
  generatedAt = new Date(),
  floors = null,
  timeline = null,
}) {
  const rab = analysis.rab_estimate || {};
  const qa = analysis.qa_report || {};
  const lines = lineRows(rab);
  const validation = rab.validation || null;
  const rabStatus = analysis.rab_status || validation?.status || 'unvalidated';
  const total = rab.total_estimate ?? rab.grand_total ?? null;
  const resolvedFloors = resolveFloors(project, floors);
  const timelineData = timeline || analysis.timeline || null;
  const landArea = Number(project?.land_info?.area)
    || (Number(project?.land_info?.length) * Number(project?.land_info?.width)) || null;

  /* ------------------------------ Ringkasan ------------------------------ */
  const summaryRows = [
    [title(`RAB PROYEK — ${project.name}`)],
    [
      { value: `Diekspor: ${generatedAt.toISOString()}`, style: STYLE.DEFAULT },
    ],
    [],
    [section('Identitas proyek')],
    ['Nama proyek', project.name || '—'],
    ['Lokasi', project.location || project.land_info?.location || '—'],
    ['ID proyek', project.id],
    ['Status proyek', project.status || '—'],
    ['Batas anggaran', currency(project.budget_limit ?? null)],
    ['Luas lahan (m2)', landArea ?? '—'],
    [],
    [section('Analisis & validasi')],
    ['ID analisis', analysis.id],
    ['Status analisis', analysis.status || '—'],
    ['Status validasi RAB', rabStatus],
    ['Diterima untuk pelaksanaan', validation ? (validation.accepted ? 'Ya' : 'Tidak') : (rabStatus === 'approved' ? 'Ya' : 'Belum/tidak')],
    ['Catatan validasi', validation?.note || '—'],
    ['Divalidasi pada', validation?.decided_at || analysis.rab_validated_at || '—'],
    ['Mode analisis', analysis.mode || '—'],
    [],
    [section('Ringkasan biaya')],
    ['Total RAB* (sebelum PPN*)', currency(rab.total_estimate ?? null)],
    ['Subtotal terhitung', currency(rab.subtotal_calculated ?? null)],
    ['PPN*', rab.tax_rate !== null && rab.tax_rate !== undefined ? `${Number(rab.tax_rate) * 100}%` : 'Tidak diterapkan'],
    ['Grand total', currency(rab.grand_total ?? null)],
    ['Sumber volume', rab.volume_source || '—'],
    ['Luas bangunan (m2)', rab.building_area ?? '—'],
    ['Jumlah lantai', rab.takeoff?.floors ?? '—'],
    ['Status harga', rab.price_status || 'unknown'],
    ['Tahun harga', rab.price_year ?? 'Tidak tercatat'],
    ['Kualitas material', rab.quality_mix ? JSON.stringify(rab.quality_mix) : '—'],
    ['Harga kualitas diterapkan', rab.quality_pricing || '—'],
    [],
    [section('Kelengkapan baris')],
    ['Baris lengkap (complete)', rab.counts?.complete ?? '—'],
    ['Baris parsial (partial)', rab.counts?.partial ?? '—'],
    ['Baris belum dapat dihitung (unavailable)', rab.counts?.unavailable ?? '—'],
    ['Total baris', lines.length],
    [],
    [section('Temuan RAB & solusi')],
    [header('Temuan'), header('Jumlah Baris'), header('Penjelasan'), header('Solusi')],
    ...summarizeIssueCodes(lines).map((item) => [
      item.label, item.count, item.description, item.solution,
    ]),
    [],
    [section('Sumber & asumsi')],
    ...(Array.isArray(rab.sources) && rab.sources.length
      ? rab.sources.map((source) => ['Sumber', `${source.kind || 'sumber'}: ${source.label || source.id || '—'}`])
      : [['Sumber', '—']]),
    ...(Array.isArray(rab.assumptions) ? rab.assumptions.map((item) => ['Asumsi', item]) : []),
    ...(Array.isArray(rab.warnings) ? rab.warnings.map((item) => ['Peringatan', item]) : []),
    [],
    [section('Glosarium singkatan')],
    [header('Singkatan'), header('Arti')],
    ...glossaryRows(),
    [],
    ['* Singkatan yang diberi tanda bintang dijelaskan pada daftar Glosarium di atas dan sheet "Glosarium".'],
  ];

  /* --------------------------------- RAB --------------------------------- */
  const rabRows = [[
    header('Kode WBS*'), header('Kode AHSP*'), header('Uraian Pekerjaan'), header('Volume'),
    header('Satuan'), header('Harga Satuan'), header('Jumlah'), header('Status'),
    header('Status Harga'), header('Tahun Harga'), header('Temuan'), header('Penjelasan & Solusi'),
    header('Komponen Belum Berharga'),
  ]];
  for (const line of lines) {
    rabRows.push([
      line.wbs_code || line.category || '—',
      line.work_code || '—',
      line.name || line.item || '—',
      typeof line.volume === 'number' ? line.volume : (typeof line.quantity === 'number' ? line.quantity : '—'),
      line.unit || '—',
      currency(line.unit_price ?? null),
      currency(line.total ?? null),
      line.status || '—',
      line.price_status || '—',
      line.price_year ?? '—',
      Array.isArray(line.issues) && line.issues.length
        ? line.issues.map((code) => describeIssue(code).label).join('; ')
        : '—',
      Array.isArray(line.issues) && line.issues.length
        ? line.issues.map((code) => {
          const guide = describeIssue(code);
          return `${guide.description} Solusi: ${guide.solution}`;
        }).join(' | ')
        : '—',
      Array.isArray(line.missing_components) && line.missing_components.length
        ? line.missing_components.map((c) => c.uraian || c.identity || 'komponen').join('; ')
        : '—',
    ]);
  }
  rabRows.push([
    { value: 'TOTAL RAB', style: STYLE.SECTION }, '', '', '', '', '',
    boldCurrency(rab.total_estimate ?? null), '', '', '', '', '', '',
  ]);

  /* ----------------------------- Rekap bagian ---------------------------- */
  const sectionRows = [[
    header('Bagian Pekerjaan'), header('Jumlah Baris'), header('Subtotal'), header('Belum Dapat Dihitung'),
  ]];
  const sections = Array.isArray(rab.by_section) && rab.by_section.length > 0
    ? rab.by_section
    : (Array.isArray(rab.breakdown_by_source_section)
      ? Object.entries(rab.breakdown_by_source_section).map(([name, subtotal]) => ({ section: name, subtotal, count: null, unavailable: null }))
      : Object.entries(rab.breakdown || {}).filter(([, v]) => typeof v === 'number')
        .map(([name, subtotal]) => ({ section: name, subtotal, count: null, unavailable: null })));
  for (const entry of sections) {
    const sectionName = typeof entry.section === 'string'
      ? entry.section
      : (entry.section?.name || entry.section?.code || 'Tanpa bagian');
    sectionRows.push([sectionName, entry.count ?? '—', currency(entry.subtotal ?? null), entry.unavailable ?? '—']);
  }

  /* --------------------------- Rekap harga dasar ------------------------- */
  // Sumber: komponen AHSP yang benar-benar dipakai baris RAB
  // (`rab.basic_prices`, dihitung ulang dari trace komponen), bukan katalog
  // harga umum. Baris tanpa harga tetap muncul dengan biaya kosong agar lubang
  // data terlihat, bukan disembunyikan sebagai nol.
  const basicPrices = rab.basic_prices || null;
  const basicRows = [[
    header('Kode'), header('Uraian'), header('Jenis'), header('Satuan'),
    header('Harga Satuan'), header('Total Koefisien'), header('Total Kebutuhan'),
    header('Biaya'), header('Harga Lain'), header('Dipakai di Baris'),
  ]];
  for (const item of Array.isArray(basicPrices?.items) ? basicPrices.items : []) {
    basicRows.push([
      item.price_code || item.identity || '—',
      item.uraian || '—',
      item.kind || '—',
      item.unit || '—',
      item.harga_satuan === null || item.harga_satuan === undefined ? 'HARGA BELUM TERSEDIA' : currency(item.harga_satuan),
      item.total_koefisien ?? '—',
      item.total_quantity ?? '—',
      item.price_available ? currency(item.biaya) : '—',
      Array.isArray(item.harga_satuan_alternatif) && item.harga_satuan_alternatif.length
        ? item.harga_satuan_alternatif.map((price) => idr(price)).join(' / ')
        : '—',
      item.used_in_lines ?? '—',
    ]);
  }
  if (basicPrices) {
    basicRows.push([]);
    basicRows.push([section('Ringkasan harga dasar')]);
    basicRows.push([header('Jenis'), header('Jumlah Komponen'), header('Total Biaya'), header('Tanpa Harga')]);
    for (const [kind, bucket] of Object.entries(basicPrices.by_kind || {})) {
      basicRows.push([
        kind,
        bucket.count ?? '—',
        currency(bucket.biaya ?? null),
        bucket.tanpa_harga ?? '—',
      ]);
    }
    basicRows.push([section('TOTAL KOMPONEN'), basicPrices.unique_components ?? '—', boldCurrency(basicPrices.total_biaya_komponen ?? null), basicPrices.missing_price_count ?? '—']);
    basicRows.push([]);
    basicRows.push([basicPrices.note || '—']);
  }

  /* --------------------------- Temuan & peringatan ----------------------- */
  // Kolom "Temuan", "Penjelasan", dan "Solusi" menjawab pertanyaan "temuan ini
  // artinya apa dan harus bagaimana"; kode mesin tidak ditampilkan mentah.
  // Kolom "Bukti" berupa teks terbaca, bukan JSON mentah.
  const findingRows = [[
    header('Sumber'), header('Temuan'), header('Tingkat'), header('Penjelasan'),
    header('Risiko'), header('Rekomendasi'), header('Tindakan Pengguna'), header('Solusi'), header('Bukti'),
  ]];
  for (const issue of Array.isArray(qa.issues) ? qa.issues : []) {
    let guide = null;
    try { guide = describeIssue(issue.code); } catch { guide = null; }
    findingRows.push([
      'Quality Assurance',
      issue.title || issue.label || guide?.label || 'Temuan',
      issue.severity || '—',
      issue.message || guide?.description || '—',
      issue.risk || guide?.description || '—',
      issue.recommendation || guide?.solution || '—',
      issue.user_action || '—',
      guide?.solution || '—',
      formatEvidence(issue.evidence),
    ]);
  }
  for (const line of lines) {
    if (!Array.isArray(line.issues) || line.issues.length === 0) continue;
    const lineLabel = `${line.wbs_code || line.work_code || '—'} ${line.name || ''}`.trim();
    const hitung = line.status === 'unavailable'
      ? 'Baris tidak masuk total RAB.'
      : (line.status === 'partial' ? 'Total baris hanya mencakup komponen yang berharga.' : 'Perlu verifikasi data sumber.');
    const evidenceParts = [
      lineLabel,
      `volume ${fmt(line.volume)} ${line.unit || ''}`.trim(),
      `harga satuan ${idr(line.unit_price)}`,
      `total ${idr(line.total)}`,
      line.partial_reason ? `alasan parsial: ${line.partial_reason}` : null,
      Array.isArray(line.missing_components) && line.missing_components.length
        ? `komponen belum berharga: ${line.missing_components.map((c) => c.uraian || c.identity || 'komponen').join(', ')}`
        : null,
    ].filter(Boolean);
    // Satu baris per kode temuan agar arti & solusi tiap kode terbaca jelas.
    for (const code of line.issues) {
      const guide = describeIssue(code);
      findingRows.push([
        'RAB baris',
        guide.label,
        guide.severity || line.status || '—',
        `${lineLabel}: ${guide.description}`,
        hitung,
        line.missing_components?.length
          ? `Lengkapi harga komponen: ${line.missing_components.map((c) => c.uraian || c.identity).join(', ')}`
          : guide.solution,
        'Tinjau baris pada sheet RAB.',
        guide.solution,
        evidenceParts.join('; '),
      ]);
    }
  }
  for (const warning of Array.isArray(rab.warnings) ? rab.warnings : []) {
    findingRows.push(['Peringatan RAB', describeIssue('RAB_WARNING').label, 'info', warning, '—', '—', 'Tinjau ringkasan RAB.', describeIssue('RAB_WARNING').solution, '—']);
  }

  /* -------------------------- Validasi & riwayat ------------------------- */
  const auditRows = [[
    header('Waktu'), header('Aktor'), header('Aksi'), header('Jenis Keputusan'),
    header('Status Awal'), header('Status Akhir'), header('Opsi'), header('Alasan'), header('Dampak'),
  ]];
  for (const event of auditTrail) {
    const payload = typeof event.payload === 'string' ? safeParse(event.payload) : (event.payload || {});
    auditRows.push([
      event.created_at || '—',
      event.actor_type === 'human' ? (event.user_name || `user#${event.user_id}`) : 'sistem',
      event.action || '—',
      event.decision_type || '—',
      event.from_status || '—',
      event.to_status || '—',
      event.selected_option || '—',
      event.reason || '—',
      payload.option_impact || payload.impact || JSON.stringify({
        rab_status: payload.rab_status, analysis_status: payload.analysis_status,
        project_status: payload.project_status, pending_approvals: payload.pending_approvals,
      }),
    ]);
  }
  auditRows.push([]);
  auditRows.push([section('Status approval saat ini')]);
  auditRows.push([header('Jenis'), header('Judul'), header('Status'), header('Opsi Dipilih'), header('Alasan'), header('Waktu')]);
  for (const approval of Array.isArray(analysis.approvals) ? analysis.approvals : []) {
    auditRows.push([
      approval.decision_type || '—',
      approval.title || '—',
      approval.status || '—',
      approval.selected_option || '—',
      approval.rejection_reason || '—',
      approval.approved_at || approval.created_at || '—',
    ]);
  }

  /* ------------------------------- Timeline ------------------------------ */
  const timelineRows = [
    [title(`TIMELINE KONSTRUKSI — ${project.name}`)],
    [],
    [section('Ringkasan jadwal')],
    ['Status timeline', timelineData ? (timelineData.enabled === false ? 'Opsional dimatikan' : 'Aktif') : 'Belum ada timeline'],
    ['Tanggal mulai', timelineData?.start_date || '—'],
    ['Tanggal selesai', timelineData?.end_date || '—'],
    ['Total minggu', timelineData?.total_weeks ?? '—'],
    ['Progres proyek', timelineData?.progress !== undefined ? `${timelineData.progress}%` : '—'],
    ['Fase aktif', timelineData?.current_phase || '—'],
    [],
  ];
  if (timelineData && Array.isArray(timelineData.phases) && timelineData.phases.length) {
    timelineRows.push([header('Urutan'), header('Fase'), header('Mulai'), header('Selesai'), header('Durasi (minggu)'), header('Progres'), header('Status'), header('Tugas')]);
    for (const phase of timelineData.phases) {
      timelineRows.push([
        phase.order ?? '—',
        phase.name || '—',
        phase.start_date || '—',
        phase.end_date || '—',
        phase.duration_weeks ?? '—',
        phase.progress !== undefined ? `${phase.progress}%` : '—',
        phase.status || '—',
        Array.isArray(phase.tasks)
          ? phase.tasks.map((task) => `${task.done ? '[selesai]' : '[ ]'} ${task.name}`).join('; ')
          : '—',
      ]);
    }
  } else {
    timelineRows.push(['Belum ada data timeline. Aktifkan timeline pada proyek lalu jalankan analisis untuk mengisi jadwal.']);
  }

  /* -------------------------------- Denah -------------------------------- */
  const planRows = [[title(`DENAH 2D — ${project.name}`)], []];
  if (resolvedFloors.length) {
    planRows.push([section('Ringkasan lantai')]);
    planRows.push([header('Lantai'), header('Lebar tapak (m)'), header('Kedalaman tapak (m)'), header('Tinggi plafon (m)'), header('Luas tapak (m2)'), header('Jumlah ruang'), header('Catatan')]);
    for (const floor of resolvedFloors) {
      const width = Number(floor.width_m) || 0;
      const depth = Number(floor.depth_m) || 0;
      planRows.push([
        floor.floor_index,
        width || '—',
        depth || '—',
        floor.ceiling_height_m ?? '—',
        Number((width * depth).toFixed(2)) || '—',
        Array.isArray(floor.rooms) ? floor.rooms.length : 0,
        Array.isArray(floor.notes) ? floor.notes.join(' ') : '—',
      ]);
    }
    planRows.push([]);
    planRows.push([section('Daftar ruang per lantai')]);
    planRows.push([header('Lantai'), header('Ruang'), header('Kategori'), header('Luas (m2)'), header('X (m)'), header('Y (m)'), header('Lebar (m)'), header('Kedalaman (m)')]);
    for (const floor of resolvedFloors) {
      for (const room of Array.isArray(floor.rooms) ? floor.rooms : []) {
        planRows.push([
          floor.floor_index,
          room.label || room.key || 'Ruang',
          room.category || '—',
          room.area ?? (Number((Number(room.width) * Number(room.depth)).toFixed(2)) || '—'),
          room.x ?? '—',
          room.y ?? '—',
          room.width ?? '—',
          room.depth ?? '—',
        ]);
      }
    }
    planRows.push([]);
    planRows.push([section('Sketsa tata letak (tiap sel mewakili satu bagian denah)')]);
    const mapCols = 24;
    for (const floor of resolvedFloors) {
      const width = Number(floor.width_m) || 0;
      const depth = Number(floor.depth_m) || 0;
      const rooms = Array.isArray(floor.rooms) ? floor.rooms : [];
      planRows.push([`Lantai ${floor.floor_index} — ${width} × ${depth} m`]);
      if (!width || !depth || !rooms.length) {
        planRows.push(['(denah belum memiliki ruang)']);
        planRows.push([]);
        continue;
      }
      const mapRows = Math.max(4, Math.min(20, Math.round(mapCols * (depth / width))));
      const legend = [];
      const grid = Array.from({ length: mapRows }, () => Array(mapCols).fill('·'));
      rooms.forEach((room, index) => {
        const num = String(index + 1);
        legend.push(`${num}. ${room.label || room.key || 'Ruang'}`);
        const rx = Number(room.x) || 0;
        const ry = Number(room.y) || 0;
        const rw = Number(room.width) || 0;
        const rd = Number(room.depth) || 0;
        const colStart = Math.max(0, Math.min(mapCols - 1, Math.floor((rx / width) * mapCols)));
        const colEnd = Math.max(colStart, Math.min(mapCols - 1, Math.ceil(((rx + rw) / width) * mapCols) - 1));
        const rowStart = Math.max(0, Math.min(mapRows - 1, Math.floor((ry / depth) * mapRows)));
        const rowEnd = Math.max(rowStart, Math.min(mapRows - 1, Math.ceil(((ry + rd) / depth) * mapRows) - 1));
        for (let r = rowStart; r <= rowEnd; r += 1) {
          for (let c = colStart; c <= colEnd; c += 1) {
            grid[r][c] = num.length > 1 ? num.slice(-1) : num;
          }
        }
      });
      for (const row of grid) planRows.push([row.join(' ')]);
      planRows.push([legend.join(' | ')]);
      planRows.push([]);
    }
  } else {
    planRows.push(['Belum ada denah. Buka tab Denah pada proyek untuk membuat denah otomatis dari data proyek.']);
  }

  const sheets = [
    { name: 'Ringkasan', columns: [34, 90], rows: summaryRows },
    {
      name: 'RAB',
      columns: [12, 14, 44, 12, 8, 18, 18, 13, 12, 12, 28, 46, 36],
      rows: rabRows,
      freezeHeader: true,
    },
    { name: 'Rekap Bagian', columns: [44, 14, 20, 24], rows: sectionRows, freezeHeader: true },
    {
      name: 'Rekap Harga Dasar',
      columns: [16, 46, 12, 10, 20, 16, 18, 20, 26, 18],
      rows: basicRows,
      freezeHeader: true,
    },
    {
      name: 'Temuan',
      columns: [18, 28, 32, 10, 70, 45, 50, 38, 60, 70],
      rows: findingRows,
      freezeHeader: true,
    },
    {
      name: 'Validasi & Riwayat',
      columns: [20, 22, 14, 20, 14, 20, 18, 36, 60],
      rows: auditRows,
    },
    { name: 'Timeline', columns: [10, 26, 14, 14, 16, 12, 14, 60], rows: timelineRows },
    { name: 'Denah', columns: [10, 30, 14, 14, 12, 12, 14, 16], rows: planRows },
    {
      name: 'Glosarium',
      columns: [18, 110],
      rows: [
        [title('GLOSARIUM SINGKATAN RAB')],
        [],
        [header('Singkatan'), header('Arti')],
        ...glossaryRows(),
        [],
        ['* Singkatan bertanda bintang pada dokumen RAB merujuk ke daftar ini.'],
      ],
    },
  ];

  return buildXlsx(sheets);
}

function safeParse(text) {
  try { return JSON.parse(text); } catch { return {}; }
}

export function rabExportFilename({ project, analysis }) {
  const slug = String(project?.name || 'proyek')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'proyek';
  return `RAB-${project.id}-${slug}-analisis-${analysis.id}.xlsx`;
}

/** Ekspor daftar temuan (kode + arti + solusi) untuk dipakai UI/klien. */
export function issueGuideFor(issues) {
  return (Array.isArray(issues) ? issues : []).map((code) => describeIssue(code));
}

export { explainIssues, formatEvidence };
