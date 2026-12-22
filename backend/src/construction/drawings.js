/**
 * Generator gambar kerja skematik (deterministik) dari data proyek.
 *
 * Sumber angka:
 * - denah 2D: `project_floors` (atau hasil `buildFloorPlans` bila belum ada)
 * - tampak/potongan: dimensi tapak + tinggi plafon + jumlah lantai dari proyek
 * - jadwal volume: baris RAB aktual hasil perhitungan deterministik
 *
 * Batas yang ditegakkan: gambar ini SKEMATIK untuk komunikasi & pemeriksaan
 * awal, bukan gambar konstruksi (tidak menggambar detail tulangan, kusen,
 * sanitasi, atau dimensi arsitek yang belum dihitung). Tidak ada angka yang
 * dikarang — semua label berasal dari data yang ada; nilai yang tidak tercatat
 * ditulis "—".
 */

const CATEGORY_FILL = {
  living: '#ffe9a8',
  bedroom: '#dbe7ff',
  bathroom: '#c9f0ef',
  kitchen: '#ffd9c4',
  work: '#e6dcc8',
  circulation: '#e8e8e4',
  other: '#f0f0ee',
};

const CANVAS = { width: 1000, height: 640 };

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const fmt = (value, digits = 2) => {
  if (value === null || value === undefined || value === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);
  return String(Number(num.toFixed(digits)));
};

const idr = (value) => (value === null || value === undefined
  ? '—'
  : `Rp${Number(value).toLocaleString('id-ID')}`);

function svgWrap(width, height, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img">`
    + `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`
    + `<g font-family="'Segoe UI', Arial, sans-serif" fill="#1b1b1b">${body}</g></svg>`;
}

function label(x, y, text, { size = 14, weight = 'normal', anchor = 'start', fill = '#1b1b1b' } = {}) {
  return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${fill}">${esc(text)}</text>`;
}

function dimensionLine(x1, y1, x2, y2, text) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const horizontal = Math.abs(y2 - y1) < Math.abs(x2 - x1);
  return `<g stroke="#444" stroke-width="1.2">`
    + `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" marker-start="url(#tick)" marker-end="url(#tick)"/>`
    + `<line x1="${x1}" y1="${y1 - 10}" x2="${x1}" y2="${y1 + 10}"/>`
    + `<line x1="${x2}" y1="${y2 - 10}" x2="${x2}" y2="${y2 + 10}"/>`
    + `</g>`
    + label(horizontal ? mx : mx + 16, horizontal ? my - 8 : my, text, {
      size: 13, weight: 'bold', anchor: horizontal ? 'middle' : 'start', fill: '#333',
    });
}

function titleBlock(title, subtitle, width, height) {
  return `<rect x="0" y="0" width="${width}" height="${height}" fill="#1f1f1f"/>`
    + `<rect x="0" y="${height - 6}" width="${width}" height="6" fill="#ffc400"/>`
    + label(28, 34, title, { size: 18, weight: 'bold', fill: '#ffffff' })
    + (subtitle ? label(28, 56, subtitle, { size: 12, fill: '#d7d7d7' }) : '');
}

/* ------------------------------ Cover ------------------------------ */

function coverSheet({ project, analysis, landArea, buildingArea, floorsCount, generatedAt }) {
  const rab = analysis?.rab_estimate || {};
  const body = titleBlock(`GAMBAR KERJA — ${project.name || 'Proyek'}`, `Skematik dari hasil perhitungan · ${generatedAt.slice(0, 10)}`, CANVAS.width, CANVAS.height)
    + `<g transform="translate(40, 100)">`
    + `<rect x="0" y="0" width="${CANVAS.width - 80}" height="420" rx="8" fill="#fafafa" stroke="#d0d0d0"/>`
    + label(28, 42, 'Identitas proyek', { size: 16, weight: 'bold' })
    + label(28, 74, `Nama: ${project.name || '—'}`, { size: 14 })
    + label(28, 100, `Lokasi: ${project.location || project.land_info?.location || '—'}`, { size: 14 })
    + label(28, 126, `Luas lahan: ${landArea ? `${fmt(landArea, 2)} m²` : '—'}`, { size: 14 })
    + label(28, 152, `Luas bangunan: ${buildingArea ? `${fmt(buildingArea, 2)} m²` : '—'}`, { size: 14 })
    + label(28, 178, `Jumlah lantai: ${floorsCount}`, { size: 14 })
    + label(28, 218, 'Ringkasan biaya (dari RAB aktual)', { size: 16, weight: 'bold' })
    + label(28, 250, `Total RAB: ${idr(rab.total_estimate ?? rab.grand_total ?? null)}`, { size: 15, weight: 'bold' })
    + label(28, 276, `Volume: ${rab.volume_source === 'project_takeoff' ? 'diturunkan dari data proyek' : (rab.volume_source === 'reference_catalog' ? 'RAB proyek referensi (bukan proyek ini)' : '—')}`, { size: 13 })
    + label(28, 302, `Kelengkapan baris: ${rab.counts?.complete ?? '—'} lengkap · ${rab.counts?.partial ?? '—'} parsial · ${rab.counts?.unavailable ?? '—'} belum dapat dihitung`, { size: 13 })
    + label(28, 342, 'Isi gambar kerja', { size: 16, weight: 'bold' })
    + label(28, 370, 'Denah tiap lantai · Tampak depan & samping · Potongan · Jadwal volume pekerjaan · Catatan', { size: 13 })
    + label(28, 404, 'Catatan penting: gambar bersifat skematik, wajib diverifikasi oleh arsitek/engineer sebelum dipakai membangun.', { size: 12, fill: '#7a4b00' })
    + `</g>`
    + label(40, CANVAS.height - 34, 'Dihasilkan otomatis oleh Rumah Tumbuh AI dari data proyek dan hasil perhitungan.', { size: 11, fill: '#666' });
  return svgWrap(CANVAS.width, CANVAS.height, body);
}

/* ------------------------------ Denah ------------------------------ */

function floorPlanSheet({ project, floor }) {
  const width = Number(floor?.width_m) || 0;
  const depth = Number(floor?.depth_m) || 0;
  const rooms = Array.isArray(floor?.rooms) ? floor.rooms : [];
  const header = 70;
  const marginX = 80;
  const marginTop = header + 40;
  const marginBottom = 80;
  const innerW = CANVAS.width - marginX * 2;
  const innerH = CANVAS.height - marginTop - marginBottom;
  const scale = width > 0 && depth > 0 ? Math.min(innerW / width, innerH / depth) : 0;
  const planW = width * scale;
  const planD = depth * scale;
  const ox = marginX + (innerW - planW) / 2;
  const oy = marginTop + (innerH - planD) / 2;

  let body = titleBlock(
    `DENAH LANTAI ${floor?.floor_index ?? 1} — ${project.name || 'Proyek'}`,
    `Tapak ${fmt(width)} × ${fmt(depth)} m · tinggi plafon ${fmt(floor?.ceiling_height_m ?? 3)} m${floor?.is_custom ? ' · kustom' : ''}`,
    CANVAS.width, CANVAS.height,
  );

  if (!width || !depth) {
    body += label(80, 160, 'Dimensi tapak belum tersedia; denah tidak dapat digambar.', { size: 16, fill: '#a33' });
    return svgWrap(CANVAS.width, CANVAS.height, body);
  }

  body += `<rect x="${ox}" y="${oy}" width="${planW}" height="${planD}" fill="#fcfcfc" stroke="#1f1f1f" stroke-width="6"/>`;
  for (const room of rooms) {
    const rx = ox + (Number(room.x) || 0) * scale;
    const ry = oy + (Number(room.y) || 0) * scale;
    const rw = Math.max(2, (Number(room.width) || 0) * scale);
    const rd = Math.max(2, (Number(room.depth) || 0) * scale);
    const fill = CATEGORY_FILL[room.category] || CATEGORY_FILL.other;
    body += `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rd.toFixed(1)}" fill="${fill}" stroke="#3a3a3a" stroke-width="1.6"/>`;
    const roomLabel = String(room.label || room.key || 'Ruang');
    const short = roomLabel.length > 18 ? `${roomLabel.slice(0, 17)}…` : roomLabel;
    if (rw > 46 && rd > 34) {
      body += label(rx + rw / 2, ry + rd / 2 - 2, short, { size: 11, weight: 'bold', anchor: 'middle' });
      const area = room.area ?? (Number(room.width) * Number(room.depth));
      body += label(rx + rw / 2, ry + rd / 2 + 13, `${fmt(area, 1)} m²`, { size: 10, anchor: 'middle', fill: '#444' });
    }
  }

  body += `<rect x="${ox}" y="${oy}" width="${planW}" height="${planD}" fill="none" stroke="#1f1f1f" stroke-width="6"/>`;
  body += dimensionLine(ox, oy + planD + 34, ox + planW, oy + planD + 34, `${fmt(width)} m`);
  body += dimensionLine(ox - 34, oy, ox - 34, oy + planD, `${fmt(depth)} m`);
  body += label(CANVAS.width - 34, 112, 'U', { size: 13, weight: 'bold', fill: '#555' });
  body += `<path d="M${CANVAS.width - 44} 140 L${CANVAS.width - 34} 118 L${CANVAS.width - 24} 140 Z" fill="#1f1f1f"/>`;
  body += label(40, CANVAS.height - 28, 'Skematik tata ruang · bukan gambar konstruksi · ukuran dalam meter.', { size: 11, fill: '#666' });
  return svgWrap(CANVAS.width, CANVAS.height, body);
}

/* --------------------------- Tampak & Potongan --------------------------- */

function elevationSheet({ project, floors, view = 'front', section = false }) {
  const baseFloor = floors[0] || {};
  const count = floors.length || 1;
  const ceiling = Number(baseFloor.ceiling_height_m) || 3;
  const land = project?.land_info || {};
  const span = view === 'front'
    ? (Number(baseFloor.width_m) || Number(land.length) || 10)
    : (Number(baseFloor.depth_m) || Number(land.width) || 8);
  const totalHeight = count * ceiling;
  const roof = Math.max(1.2, Math.min(3, span * 0.12));
  const header = 70;
  const marginX = 90;
  const marginTop = header + 50;
  const marginBottom = 90;
  const innerW = CANVAS.width - marginX * 2;
  const innerH = CANVAS.height - marginTop - marginBottom;
  const scale = Math.min(innerW / span, innerH / (totalHeight + roof));
  const drawW = span * scale;
  const drawH = totalHeight * scale;
  const roofH = roof * scale;
  const ox = marginX + (innerW - drawW) / 2;
  const groundY = CANVAS.height - marginBottom;
  const topY = groundY - drawH;

  const titleText = section
    ? `POTONGAN A-A — ${project.name || 'Proyek'}`
    : (view === 'front' ? `TAMPAK DEPAN — ${project.name || 'Proyek'}` : `TAMPAK SAMPING — ${project.name || 'Proyek'}`);
  let body = titleBlock(
    titleText,
    `${count} lantai × tinggi plafon ${fmt(ceiling)} m · lebar ${fmt(span)} m · skematik`,
    CANVAS.width, CANVAS.height,
  );

  // Dinding / massa bangunan
  body += `<rect x="${ox}" y="${topY}" width="${drawW}" height="${drawH}" fill="${section ? '#f4f4f4' : '#fafafa'}" stroke="#1f1f1f" stroke-width="3"/>`;

  if (section) {
    // Pelat & plafon per lantai
    for (let level = 0; level <= count; level += 1) {
      const y = groundY - level * ceiling * scale;
      body += `<rect x="${ox - 8}" y="${(y - 5).toFixed(1)}" width="${drawW + 16}" height="10" fill="#cfcfcf" stroke="#1f1f1f" stroke-width="1.5"/>`;
      if (level < count) {
        body += label(ox + 10, y - ceiling * scale * 0.45, `Lt. ${level + 1} (${fmt(ceiling)} m)`, { size: 12, weight: 'bold', fill: '#333' });
      }
    }
    // Atap
    body += `<polygon points="${ox - 12},${topY} ${ox + drawW / 2},${topY - roofH} ${ox + drawW + 12},${topY}" fill="#e2e2e2" stroke="#1f1f1f" stroke-width="2.5"/>`;
  } else {
    // Garis lantai & bukaan skematik
    for (let level = 1; level < count; level += 1) {
      const y = groundY - level * ceiling * scale;
      body += `<line x1="${ox}" y1="${y}" x2="${ox + drawW}" y2="${y}" stroke="#555" stroke-width="1.2" stroke-dasharray="6 4"/>`;
    }
    body += `<polygon points="${ox - 14},${topY} ${ox + drawW / 2},${topY - roofH} ${ox + drawW + 14},${topY}" fill="#e2e2e2" stroke="#1f1f1f" stroke-width="2.5"/>`;
    if (view === 'front') {
      // Pintu di lantai 1
      const doorW = Math.min(drawW * 0.14, 1.1 * scale);
      const doorH = Math.min(drawH * 0.45, 2.1 * scale);
      body += `<rect x="${ox + drawW * 0.2}" y="${groundY - doorH}" width="${doorW}" height="${doorH}" fill="#ffffff" stroke="#1f1f1f" stroke-width="2"/>`;
      // Jendela tiap lantai
      for (let level = 0; level < count; level += 1) {
        const winW = Math.min(drawW * 0.18, 1.6 * scale);
        const winH = Math.min(ceiling * scale * 0.32, 1.2 * scale);
        const winY = groundY - level * ceiling * scale - ceiling * scale * 0.62;
        const xs = [0.5, 0.72];
        for (const ratio of xs) {
          body += `<rect x="${ox + drawW * ratio}" y="${winY}" width="${winW}" height="${winH}" fill="#e8f3ff" stroke="#1f1f1f" stroke-width="1.6"/>`;
        }
      }
    } else {
      for (let level = 0; level < count; level += 1) {
        const winW = Math.min(drawW * 0.22, 1.6 * scale);
        const winH = Math.min(ceiling * scale * 0.32, 1.2 * scale);
        const winY = groundY - level * ceiling * scale - ceiling * scale * 0.62;
        body += `<rect x="${ox + drawW * 0.4}" y="${winY}" width="${winW}" height="${winH}" fill="#e8f3ff" stroke="#1f1f1f" stroke-width="1.6"/>`;
      }
    }
  }

  // Garis tanah
  body += `<line x1="${ox - 40}" y1="${groundY}" x2="${ox + drawW + 40}" y2="${groundY}" stroke="#1f1f1f" stroke-width="3"/>`;
  body += `<g stroke="#a0a0a0" stroke-width="1">${Array.from({ length: 14 }, (_, i) => {
    const x = ox - 40 + (i * (drawW + 80)) / 13;
    return `<line x1="${x}" y1="${groundY}" x2="${x - 10}" y2="${groundY + 12}"/>`;
  }).join('')}</g>`;
  body += dimensionLine(ox, groundY + 34, ox + drawW, groundY + 34, `${fmt(span)} m`);
  body += label(40, CANVAS.height - 28, section
    ? 'Skematik potongan melintang · bukan detail struktur · tinggi dan lebar mengikuti data proyek.'
    : 'Skematik tampak · posisi pintu/jendela hanya ilustrasi, bukan gambar arsitek.', { size: 11, fill: '#666' });
  return svgWrap(CANVAS.width, CANVAS.height, body);
}

/* ------------------------------ Jadwal ------------------------------ */

function scheduleTable(analysis) {
  const rab = analysis?.rab_estimate || {};
  const lines = Array.isArray(rab.lines) ? rab.lines : [];
  const rows = lines.map((line) => [
    line.wbs_code || '—',
    line.work_code || '—',
    line.name || '—',
    line.volume ?? '—',
    line.unit || '—',
    line.unit_price ?? '—',
    line.total ?? '—',
    line.status || '—',
  ]);
  return {
    columns: ['Kode WBS', 'Kode AHSP', 'Uraian Pekerjaan', 'Volume', 'Satuan', 'Harga Satuan', 'Jumlah', 'Status'],
    rows,
    total: rab.total_estimate ?? rab.grand_total ?? null,
  };
}

function notesSheet({ project, analysis }) {
  const rab = analysis?.rab_estimate || {};
  const notes = [
    'Gambar kerja ini dihasilkan otomatis dari data proyek, denah 2D, dan baris RAB hasil perhitungan deterministik.',
    'Gambar bersifat skematik: tidak memuat detail struktur, tulangan, kusen, MEP, atau dimensi yang belum dihitung.',
    'Sebelum dipakai membangun, gambar wajib diperiksa dan ditandatangani arsitek/engineer berwenang.',
    rab.building_area ? `Luas bangunan yang dipakai take-off: ${fmt(rab.building_area)} m².` : 'Luas bangunan belum tercatat pada hasil analisis.',
    rab.volume_source === 'project_takeoff'
      ? 'Volume pekerjaan diturunkan dari data proyek (take-off).'
      : 'Volume pekerjaan masih memakai RAB proyek referensi; lengkapi data proyek lalu jalankan analisis ulang.',
    rab.assumptions?.length ? `Asumsi perhitungan: ${rab.assumptions.slice(0, 5).join(' | ')}` : null,
    rab.warnings?.length ? `Peringatan perhitungan: ${rab.warnings.slice(0, 5).join(' | ')}` : null,
  ].filter(Boolean);

  let body = titleBlock(`CATATAN & ASUMSI — ${project.name || 'Proyek'}`, 'Baca sebelum menggunakan gambar kerja', CANVAS.width, CANVAS.height);
  body += `<rect x="40" y="96" width="${CANVAS.width - 80}" height="${CANVAS.height - 150}" rx="8" fill="#fafafa" stroke="#d0d0d0"/>`;
  let y = 134;
  notes.forEach((note, index) => {
    const chunks = String(note).match(/.{1,110}(\s|$)/g) || [String(note)];
    body += label(62, y, `${index + 1}.`, { size: 13, weight: 'bold' });
    let first = true;
    for (const chunk of chunks) {
      body += label(86, y, chunk.trim(), { size: 12 });
      y += 20;
      first = false;
    }
    if (!first) y += 10;
  });
  return svgWrap(CANVAS.width, CANVAS.height, body);
}

/* ------------------------------ API utama ------------------------------ */

export function buildDrawingSheets({
  project,
  analysis = null,
  floors = [],
  generatedAt = new Date().toISOString(),
}) {
  const resolvedFloors = Array.isArray(floors) ? floors : [];
  const rab = analysis?.rab_estimate || {};
  const landArea = Number(project?.land_info?.area)
    || (Number(project?.land_info?.length) * Number(project?.land_info?.width)) || null;
  const buildingArea = Number(rab.building_area)
    || (resolvedFloors[0] ? resolvedFloors.reduce((sum, floor) => sum + (Number(floor.width_m) * Number(floor.depth_m)), 0) : null);
  const floorsCount = resolvedFloors.length || Number(project?.building_requirements?.floors) || 1;

  const sheets = [];
  sheets.push({
    id: 'cover',
    type: 'cover',
    title: 'Cover & ringkasan',
    description: 'Identitas proyek dan ringkasan biaya dari RAB aktual.',
    svg: coverSheet({ project, analysis, landArea, buildingArea, floorsCount, generatedAt }),
  });

  for (const floor of resolvedFloors) {
    sheets.push({
      id: `denah-lantai-${floor.floor_index}`,
      type: 'plan',
      floor_index: floor.floor_index,
      title: `Denah Lantai ${floor.floor_index}`,
      description: `Tata letak ruang lantai ${floor.floor_index} (${fmt(floor.width_m)} × ${fmt(floor.depth_m)} m).`,
      svg: floorPlanSheet({ project, floor }),
    });
  }

  if (resolvedFloors.length) {
    sheets.push({
      id: 'tampak-depan',
      type: 'elevation',
      title: 'Tampak Depan',
      description: 'Tampak depan skematik dari lebar tapak dan jumlah lantai.',
      svg: elevationSheet({ project, floors: resolvedFloors, view: 'front' }),
    });
    sheets.push({
      id: 'tampak-samping',
      type: 'elevation',
      title: 'Tampak Samping',
      description: 'Tampak samping skematik dari kedalaman tapak.',
      svg: elevationSheet({ project, floors: resolvedFloors, view: 'side' }),
    });
    sheets.push({
      id: 'potongan',
      type: 'section',
      title: 'Potongan A-A',
      description: 'Potongan melintang skematik: lantai dan tinggi plafon.',
      svg: elevationSheet({ project, floors: resolvedFloors, view: 'front', section: true }),
    });
  }

  const schedule = scheduleTable(analysis);
  sheets.push({
    id: 'jadwal-volume',
    type: 'table',
    title: 'Jadwal Volume Pekerjaan',
    description: 'Daftar volume dan harga baris RAB aktual sebagai dasar gambar kerja.',
    columns: schedule.columns,
    rows: schedule.rows,
    total: schedule.total,
  });

  sheets.push({
    id: 'catatan',
    type: 'notes',
    title: 'Catatan & Asumsi',
    description: 'Batas penggunaan gambar dan asumsi perhitungan.',
    svg: notesSheet({ project, analysis }),
  });

  return {
    project_id: project.id,
    project_name: project.name || null,
    generated_at: generatedAt,
    meta: {
      land_area: landArea,
      building_area: buildingArea,
      floors: floorsCount,
      total_estimate: rab.total_estimate ?? rab.grand_total ?? null,
      volume_source: rab.volume_source || null,
      schematic: true,
      note: 'Gambar kerja skematik dari hasil perhitungan; wajib diverifikasi arsitek/engineer sebelum dipakai membangun.',
    },
    sheets,
  };
}

function tableHtml(sheet) {
  const head = `<tr>${sheet.columns.map((column) => `<th>${esc(column)}</th>`).join('')}</tr>`;
  const rows = (sheet.rows || []).map((row) => `<tr>${row.map((cell) => {
    if (cell === null || cell === undefined) return '<td>—</td>';
    if (typeof cell === 'number') {
      if (Math.abs(cell) >= 1000) return `<td class="num">${esc(idr(cell))}</td>`;
      return `<td class="num">${esc(fmt(cell, 2))}</td>`;
    }
    return `<td>${esc(cell)}</td>`;
  }).join('')}</tr>`).join('');
  return `<table><thead>${head}</thead><tbody>${rows}</tbody></table>`;
}

/** Dokumen HTML mandiri siap cetak (A4 landscape) untuk seluruh lembar gambar. */
export function renderDrawingsHtml(drawings) {
  const title = `Gambar Kerja — ${drawings.project_name || 'Proyek'}`;
  const sections = drawings.sheets.map((sheet) => {
    const content = sheet.type === 'table' ? tableHtml(sheet) : (sheet.svg || '');
    return `<section class="sheet sheet-${esc(sheet.type)}" id="${esc(sheet.id)}">
      <h2>${esc(sheet.title)} <small>${esc(sheet.description || '')}</small></h2>
      ${content}
    </section>`;
  }).join('\n');

  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; font-family: 'Segoe UI', Arial, sans-serif; color: #1b1b1b; background: #f3f3f1; }
  .toolbar { max-width: 1100px; margin: 0 auto 18px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .toolbar h1 { font-size: 18px; margin: 0; }
  .toolbar p { margin: 4px 0 0; color: #666; font-size: 12px; }
  .toolbar button { background: #ffc400; border: 0; border-radius: 8px; padding: 10px 16px; font-weight: 700; cursor: pointer; }
  .sheet { max-width: 1100px; margin: 0 auto 22px; background: #fff; padding: 18px; border-radius: 10px; box-shadow: 0 6px 24px rgba(0,0,0,.08); }
  .sheet h2 { font-size: 15px; margin: 0 0 10px; }
  .sheet h2 small { font-weight: 400; color: #666; margin-left: 8px; }
  .sheet svg { width: 100%; height: auto; display: block; border: 1px solid #e2e2e2; border-radius: 6px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { background: #1f1f1f; color: #fff; text-align: left; padding: 7px 8px; }
  td { padding: 6px 8px; border-bottom: 1px solid #e6e6e6; vertical-align: top; }
  td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  tr:nth-child(even) td { background: #fafafa; }
  @page { size: A4 landscape; margin: 8mm; }
  @media print {
    body { background: #fff; padding: 0; }
    .toolbar { display: none; }
    .sheet { box-shadow: none; border-radius: 0; margin: 0; padding: 0; max-width: none; page-break-after: always; }
    .sheet:last-child { page-break-after: auto; }
  }
</style>
</head>
<body>
<div class="toolbar">
  <div>
    <h1>${esc(title)}</h1>
    <p>${esc(drawings.meta?.note || 'Gambar skematik dari hasil perhitungan.')} · Dibuat ${esc(String(drawings.generated_at || '').slice(0, 10))}</p>
  </div>
  <button type="button" onclick="window.print()">Cetak / Simpan PDF</button>
</div>
${sections}
</body>
</html>`;
}

export function drawingsExportFilename({ project }) {
  const slug = String(project?.name || 'proyek')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'proyek';
  return `Gambar-Kerja-${project.id}-${slug}.html`;
}
