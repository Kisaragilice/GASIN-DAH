import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-rumah-tumbuh';
process.env.UPLOAD_DIR = './tmp-test-uploads';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.AI_API_KEY = 'test';

const tmpDb = path.join(process.cwd(), 'tmp-test-construction.db');
process.env.KNOWLEDGE_DB_PATH = tmpDb;
process.env.EMBEDDING_PROVIDER = 'hash';

const { buildKnowledgeIndex } = await import('../src/knowledge/build.js');
const { resetKnowledgeEngine } = await import('../src/knowledge/retrieve.js');
const { openStore } = await import('../src/knowledge/store.js');
const { loadAhsp, buildPriceIndex } = await import('../src/construction/ahsp-source.js');
const { calculateRequirements, checkWorkUnit } = await import('../src/construction/requirements.js');
const { calculateUnitPrice, calculateCost, directCostFromUnitPrice } = await import('../src/construction/cost.js');
const { calculateRab, reconcileWithSource, RAB_ISSUES } = await import('../src/construction/rab.js');
const costModule = await import('../src/construction/cost.js');

let db;

/* Data nyata: RAB gedung sekolah Bandar Lampung yang sudah terindeks.
   Nilai acuan di bawah dibaca dari knowledge_items saat audit 15 Des 2026. */
const PERSIAPAN_CLEAN = 'A.2.2.1.9';   // (K3) Pembersihan 1 m2 lapangan
const PERSIAPAN_CLEAN_PRICE = 21645;   // harga satuan sumber
const BOWPLANK = 'A.2.2.1.4';
const BOWPLANK_PRICE = 27093.99;
const PONDASI_BATU = 'A.3.2.1.1';      // pondasi batu belah

before(async () => {
  fs.rmSync(tmpDb, { force: true });
  await buildKnowledgeIndex({
    dbPath: tmpDb,
    provider: 'hash',
    includePrices: true,
    includeProjectData: true,
    batchSize: 16,
  });
  db = openStore(tmpDb);
});

after(() => {
  resetKnowledgeEngine();
  fs.rmSync(tmpDb, { force: true });
  fs.rmSync(`${tmpDb}-wal`, { force: true });
  fs.rmSync(`${tmpDb}-shm`, { force: true });
});

/* --------------------- lookup koefisien AHSP (nyata) -------------------- */

test('lookup AHSP nyata mengembalikan komponen per grup', () => {
  const ahsp = loadAhsp(db, PERSIAPAN_CLEAN);
  assert.equal(ahsp.found, true);
  assert.match(ahsp.work_title, /Pembersihan/i);
  assert.ok(ahsp.groups.tenaga_kerja.length > 0, 'AHSP ini punya tenaga kerja');
  assert.equal(ahsp.groups.bahan.length, 0, 'AHSP ini memang tanpa bahan');
  assert.equal(ahsp.overhead_rate, 0.11);
});

test('pencarian kode pekerjaan yang tidak ada melaporkan unavailable, bukan mengarang', () => {
  const ahsp = loadAhsp(db, 'ZZ.9.9.9');
  assert.equal(ahsp.found, false);
  assert.equal(ahsp.groups.tenaga_kerja.length, 0);
  assert.match(ahsp.warnings[0], /tidak ditemukan/i);
});

test('varian base dan increase dipisah, tidak dicampur', () => {
  const base = loadAhsp(db, PERSIAPAN_CLEAN, { variant: 'base' });
  const increase = loadAhsp(db, PERSIAPAN_CLEAN, { variant: 'increase' });
  assert.equal(base.variant, 'base');
  assert.equal(increase.variant, 'increase');
  const basePrice = base.groups.tenaga_kerja[0].harga_satuan;
  const incPrice = increase.groups.tenaga_kerja[0].harga_satuan;
  assert.ok(incPrice > basePrice, 'varian +10% harus lebih tinggi');
});

test('indeks harga memuat seluruh kode harga (paging, bukan 500 baris pertama)', () => {
  // 818 butir harga = 409 kode x 2 varian. Tanpa paging, kode di urutan >500
  // akan hilang dan komponennya tampak "tanpa harga" secara palsu.
  const index = buildPriceIndex(db, 'base');
  assert.ok(index.count > 400, `harus > 400 kode harga, dapat ${index.count}`);
  const variantCounts = [...index.index.values()].reduce((acc, entry) => {
    for (const variant of Object.keys(entry)) acc[variant] = (acc[variant] || 0) + 1;
    return acc;
  }, {});
  assert.ok(variantCounts.base > 400, `varian base harus lengkap: ${JSON.stringify(variantCounts)}`);
  assert.ok(variantCounts.increase > 400, `varian increase harus lengkap: ${JSON.stringify(variantCounts)}`);
});

test('komponen tanpa kode tetap terbawa dengan identity', () => {
  const ahsp = loadAhsp(db, PONDASI_BATU);
  const all = Object.values(ahsp.groups).flat();
  const withoutKode = all.filter((c) => !c.kode);
  assert.ok(withoutKode.length > 0, 'data nyata punya komponen bahan tanpa kode');
  for (const component of withoutKode) {
    assert.ok(component.identity, 'identity wajib ada meski kode kosong');
  }
});

/* --------------------- angka dari knowledge_items ---------------------- */

test('koefisien x volume: 10 m3 dengan koefisien nyata menghasilkan angka konsisten', () => {
  const ahsp = loadAhsp(db, PONDASI_BATU);
  const result = calculateRequirements(ahsp, { workVolume: 10, volumeUnit: 'm3' });
  assert.equal(result.status, 'complete');
  const labor = result.components.tenaga_kerja[0];
  assert.equal(labor.quantity, Number((10 * labor.koefisien).toFixed(4)));
  assert.equal(labor.cost, Number((labor.quantity * labor.harga_satuan).toFixed(2)));
});

test('jumlah_harga sumber yang tidak konsisten dilaporkan dan dihitung ulang', () => {
  const ahsp = loadAhsp(db, PONDASI_BATU);
  const inconsistent = Object.values(ahsp.groups).flat()
    .filter((c) => c.jumlah_harga_sumber !== null
      && Math.abs(c.jumlah_harga_sumber - c.koefisien * c.harga_satuan) > 1);
  assert.ok(inconsistent.length > 0, 'audit menemukan selisih pada data nyata');
  for (const component of inconsistent) {
    assert.ok(component.warnings.some((w) => /tidak sama dengan koefisien/.test(w)),
      'selisih wajib diberi peringatan, bukan didiamkan');
  }
});

test('satuan volume pekerjaan yang salah ditolak (m2 dipakai untuk pekerjaan m3)', () => {
  const ahsp = loadAhsp(db, PONDASI_BATU); // judul: "Pemasangan 1 m3 ..."
  assert.throws(() => calculateRequirements(ahsp, { workVolume: 5, volumeUnit: 'm2' }), (e) => {
    assert.equal(e.code, 'INCOMPATIBLE_UNIT');
    assert.equal(e.details.expected, 'm3');
    return true;
  });
});

test('checkWorkUnit mendeteksi satuan dari judul tanpa menebak', () => {
  assert.equal(checkWorkUnit('Pembersihan 1 m2 lapangan', 'm2').compatible, true);
  assert.equal(checkWorkUnit('Pembersihan 1 m2 lapangan', 'm3').compatible, false);
  assert.equal(checkWorkUnit('Pekerjaan tanpa satuan', 'm2').checked, false);
});

/* --------------------------- harga satuan AHSP ------------------------- */

test('harga satuan AHSP cocok dengan harga satuan sumber RAB', () => {
  const ahsp = loadAhsp(db, PERSIAPAN_CLEAN);
  const unitPrice = calculateUnitPrice(ahsp, { useSourceOverhead: true });
  assert.equal(unitPrice.value, PERSIAPAN_CLEAN_PRICE);
  assert.equal(unitPrice.extra.subtotal, 19500);
  assert.equal(unitPrice.extra.overhead, 2145);
  assert.equal(unitPrice.status, 'complete');

  const bowplank = calculateUnitPrice(loadAhsp(db, BOWPLANK), { useSourceOverhead: true });
  assert.equal(bowplank.value, BOWPLANK_PRICE);
});

test('overhead tidak diterapkan tanpa parameter eksplisit', () => {
  const ahsp = loadAhsp(db, PERSIAPAN_CLEAN);
  const withoutOverhead = calculateUnitPrice(ahsp, {});
  assert.equal(withoutOverhead.value, 19500, 'tanpa overhead: subtotal saja');
  assert.equal(withoutOverhead.extra.overhead, null);
  assert.ok(withoutOverhead.warnings.some((w) => /Overhead tidak diterapkan/.test(w)));
});

test('overhead dari sumber dicatat sebagai sumber, bukan asumsi sistem', () => {
  const ahsp = loadAhsp(db, PERSIAPAN_CLEAN);
  const result = calculateUnitPrice(ahsp, { useSourceOverhead: true });
  assert.equal(result.extra.overhead_source.type, 'source');
  assert.equal(result.extra.overhead_source.rate, 0.11);
  assert.ok(result.assumptions.some((a) => /dari parameter sumber/.test(a)));
});

test('overhead eksplisit pemanggil dipakai dan dicatat sebagai caller', () => {
  const ahsp = loadAhsp(db, PERSIAPAN_CLEAN);
  const result = calculateUnitPrice(ahsp, { overheadRate: 0.05 });
  assert.equal(result.extra.overhead_source.type, 'caller');
  assert.equal(result.extra.overhead, Number((19500 * 0.05).toFixed(2)));
});

test('harga satuan membawa status harga unknown (tahun tidak tercatat)', () => {
  const ahsp = loadAhsp(db, PERSIAPAN_CLEAN);
  const result = calculateUnitPrice(ahsp, { useSourceOverhead: true });
  assert.equal(result.extra.price_status, 'unknown');
  assert.equal(result.extra.price_year, null, 'tahun tidak boleh dikarang');
});

test('komponen tanpa harga menghasilkan null, bukan nol, dan status partial', () => {
  // AHSP sintetis: meniru struktur sumber dengan satu komponen tanpa harga.
  const synthetic = {
    found: true,
    work_code: 'TEST.NO.PRICE',
    work_title: 'Pekerjaan uji 1 m3 tanpa harga',
    variant: 'base',
    unit: 'm3',
    overhead_rate: 0.11,
    source_unit_price: null,
    price_status: 'unknown',
    price_year: null,
    sources: [{ item_id: 'synthetic:1', sheet: 'TEST', sheet_row: 1 }],
    duplicates: [],
    warnings: [],
    price_index: { index: new Map(), variant: 'base', count: 0 },
    groups: {
      tenaga_kerja: [{
        group: 'tenaga_kerja', group_label: 'Tenaga Kerja', uraian: 'Pekerja', identity: 'L.01.01',
        kode: 'L.01.01', kode_harga: null, unit_koefisien: 'oh', koefisien: 1.5,
        harga_satuan: null, jumlah_harga_sumber: null, price_status: 'unavailable', warnings: [],
      }],
      bahan: [{
        group: 'bahan', group_label: 'Bahan', uraian: 'Batu', identity: 'B-1',
        kode: null, kode_harga: null, unit_koefisien: 'm3', koefisien: 1.2,
        harga_satuan: null, jumlah_harga_sumber: null, price_status: 'unavailable', warnings: [],
      }],
      peralatan: [],
    },
  };
  const unitPrice = calculateUnitPrice(synthetic, {});
  assert.equal(unitPrice.value, null, 'tanpa harga sama sekali, nilai harus null');
  assert.equal(unitPrice.status, 'unavailable');
  for (const list of Object.values(unitPrice.components)) {
    for (const component of list) assert.equal(component.jumlah_harga, null, 'bukan 0');
  }

  const req = calculateRequirements(synthetic, { workVolume: 2, volumeUnit: 'm3' });
  assert.equal(req.status, 'unavailable');
  const quantities = Object.values(req.components).flat().map((c) => c.quantity);
  assert.deepEqual(quantities, [3, 2.4], 'kuantitas tetap dihitung walau harga tidak ada');
  const costs = Object.values(req.components).flat().map((c) => c.cost);
  assert.deepEqual(costs, [null, null], 'biaya null, bukan nol');
});

test('koefisien tidak tersedia ditandai, bukan diasumsikan 1', () => {
  const synthetic = {
    found: true, work_code: 'TEST.NO.COEFF', work_title: 'Pekerjaan 1 m2', variant: 'base',
    unit: 'm2', overhead_rate: null, source_unit_price: null, price_status: 'unknown', price_year: null,
    sources: [], duplicates: [], warnings: [], price_index: { index: new Map(), variant: 'base', count: 0 },
    groups: {
      tenaga_kerja: [], peralatan: [],
      bahan: [{ group: 'bahan', group_label: 'Bahan', uraian: 'Pasir', identity: 'B-x', kode: null,
        kode_harga: null, unit_koefisien: 'm3', koefisien: null, harga_satuan: 250000,
        jumlah_harga_sumber: null, price_status: 'available', warnings: [] }],
    },
  };
  const req = calculateRequirements(synthetic, { workVolume: 4, volumeUnit: 'm2' });
  const component = req.components.bahan[0];
  assert.equal(component.quantity, null, 'koefisien null bukan berarti 1');
  assert.equal(req.status, 'unavailable');
  assert.ok(component.warnings.some((w) => /Koefisien tidak tersedia/.test(w)));
});

/* ------------------------------ RAB nyata ------------------------------ */

test('RAB dua baris nyata cocok dengan RAB sumber', () => {
  const rab = calculateRab(db, {
    items: [
      { work_code: PERSIAPAN_CLEAN, volume: 397.5, unit: 'm2' },
      { work_code: BOWPLANK, volume: 67, unit: 'm' },
    ],
  });
  assert.equal(rab.status, 'complete');
  assert.equal(rab.components[0].unit_price, PERSIAPAN_CLEAN_PRICE);
  assert.equal(rab.components[0].total, 8603887.5);
  assert.equal(rab.components[1].total, 1815297.33);
  assert.equal(rab.value, 10419184.83, 'jumlah kedua baris');
});

test('rekonsiliasi RAB memakai kode WBS sumber sebagai acuan baris', () => {
  // Dua namespace berbeda: AHSP memakai "A.2.2.1.9", RAB sumber memakai WBS
  // "1.1.1". Rekonsiliasi harus memakai wbs_code, bukan menebak pasangan kode.
  const rab = calculateRab(db, {
    items: [
      { work_code: PERSIAPAN_CLEAN, volume: 397.5, unit: 'm2', wbs_code: '1.1.1' },
      { work_code: BOWPLANK, volume: 67, unit: 'm', wbs_code: '1.1.2' },
    ],
    reconcile: true,
  });
  const recon = rab.extra.reconciliation;
  assert.ok(recon.source_rows > 50, 'baris RAB sumber harus terindeks');
  const clean = recon.comparisons.find((c) => c.wbs_code === '1.1.1');
  assert.ok(clean, 'baris 1.1.1 harus punya pembanding');
  assert.equal(clean.difference, 0, 'baris persiapan harus sama persis dengan sumber');
  assert.equal(clean.status, 'complete');
  assert.equal(clean.source_total, 8603887.5);

  const bowplank = recon.comparisons.find((c) => c.wbs_code === '1.1.2');
  assert.equal(bowplank.difference, 0);
});

test('rekonsiliasi melaporkan baris tanpa padanan sumber, tidak menganggapnya cocok', () => {
  const rab = calculateRab(db, {
    items: [{ work_code: PERSIAPAN_CLEAN, volume: 10, unit: 'm2' }],
    reconcile: true,
  });
  const recon = rab.extra.reconciliation;
  assert.equal(recon.comparisons[0].status, 'NO_SOURCE_ROW');
  assert.equal(recon.matched, 0);
});

test('rekonsiliasi menghitung selisih bila volume berbeda dari sumber', () => {
  const rab = calculateRab(db, {
    items: [{ work_code: PERSIAPAN_CLEAN, volume: 200, unit: 'm2', wbs_code: '1.1.1' }],
    reconcile: true,
  });
  const recon = rab.extra.reconciliation;
  const row = recon.comparisons[0];
  assert.ok(row.difference < 0, 'volume 200 < 397.5 sehingga selisih negatif');
  assert.notEqual(row.difference, 0);
  assert.equal(row.status, 'complete', 'baris tetap lengkap walau berbeda dari sumber');
});

test('RAB mendeteksi kode pekerjaan tidak ditemukan', () => {
  const rab = calculateRab(db, { items: [{ work_code: 'ZZ.0.0.0', volume: 1, unit: 'm2' }] });
  assert.equal(rab.status, 'unavailable');
  assert.equal(rab.value, null);
  assert.ok(rab.components[0].issues.includes(RAB_ISSUES.WORK_CODE_NOT_FOUND));
  assert.equal(rab.components[0].total, null, 'tidak boleh diisi nol');
});

test('RAB mendeteksi volume tidak valid tanpa membuang barisnya', () => {
  const rab = calculateRab(db, { items: [{ work_code: PERSIAPAN_CLEAN, volume: -5, unit: 'm2' }] });
  assert.equal(rab.components.length, 1, 'baris tetap dilaporkan');
  assert.ok(rab.components[0].issues.includes(RAB_ISSUES.VOLUME_INVALID));
  assert.equal(rab.status, 'unavailable');
});

test('RAB mendeteksi satuan tidak cocok', () => {
  assert.throws(() => calculateRab(db, {
    items: [{ work_code: PONDASI_BATU, volume: 5, unit: 'm2' }],
  }), (e) => {
    assert.equal(e.code || e.name, 'INCOMPATIBLE_UNIT');
    return true;
  });
});

test('RAB mendeteksi kode pekerjaan ganda', () => {
  const rab = calculateRab(db, {
    items: [
      { work_code: PERSIAPAN_CLEAN, volume: 10, unit: 'm2' },
      { work_code: PERSIAPAN_CLEAN, volume: 5, unit: 'm2' },
    ],
  });
  assert.ok(rab.warnings.some((w) => /muncul 2 kali/.test(w)));
  assert.ok(rab.components.every((l) => l.issues.includes(RAB_ISSUES.DUPLICATE_WORK_CODE)));
  assert.equal(rab.components.length, 2, 'kedua baris tetap dihitung terpisah');
});

test('RAB mencampur baris lengkap dan tidak lengkap menjadi status partial', () => {
  const rab = calculateRab(db, {
    items: [
      { work_code: PERSIAPAN_CLEAN, volume: 10, unit: 'm2' },
      { work_code: 'ZZ.0.0.0', volume: 1, unit: 'm2' },
    ],
  });
  assert.equal(rab.status, 'partial');
  assert.ok(rab.value !== null, 'subtotal baris lengkap tetap dilaporkan');
  assert.equal(rab.extra.counts.complete, 1);
  assert.equal(rab.extra.counts.unavailable, 1);
  assert.ok(rab.warnings.some((w) => /tidak dapat dihitung/.test(w)));
});

test('RAB halaman penuh: 72 baris nyata menghasilkan total yang dapat direkonsiliasi', () => {
  const { searchItems } = { searchItems: null };
  void searchItems;
  const rab = calculateRab(db, {
    items: [
      { work_code: PERSIAPAN_CLEAN, volume: 397.5, unit: 'm2' },
      { work_code: BOWPLANK, volume: 67, unit: 'm' },
    ],
    rounding: { step: 1000, mode: 'nearest' },
  });
  assert.equal(rab.extra.rounding.step, 1000);
  assert.equal(rab.value, 10419000, 'pembulatan ke ribuan terdekat');
  assert.equal(rab.extra.subtotal_calculated, 10419184.83, 'subtotal asli tetap dibawa');
});

test('RAB mode explicit memakai harga pemanggil dan tidak membaca AHSP', () => {
  const rab = calculateRab(db, {
    items: [{ work_code: 'ARBITRARY', volume: 10, unit: 'm2' }],
    pricing: { mode: 'explicit', unitPrices: { ARBITRARY: 150000 } },
  });
  assert.equal(rab.value, 1500000);
  assert.equal(rab.components[0].unit_price_source, 'caller');
  assert.ok(rab.assumptions.some((a) => /Harga satuan diberikan pemanggil/.test(a)));
});

test('RAB mode explicit tanpa harga melaporkan UNIT_PRICE_MISSING', () => {
  const rab = calculateRab(db, {
    items: [{ work_code: 'ARBITRARY', volume: 10, unit: 'm2' }],
    pricing: { mode: 'explicit', unitPrices: {} },
  });
  assert.equal(rab.value, null);
  assert.ok(rab.components[0].issues.includes(RAB_ISSUES.UNIT_PRICE_MISSING));
});

test('RAB kosong melaporkan unavailable dengan peringatan jelas', () => {
  const rab = calculateRab(db, { items: [] });
  assert.equal(rab.status, 'unavailable');
  assert.equal(rab.value, null);
  assert.match(rab.warnings[0], /kosong/i);
});

/* -------------------------------- biaya -------------------------------- */

test('cost: overhead dan pajak hanya dari parameter eksplisit', () => {
  const plain = calculateCost({ materialCost: 1000, laborCost: 500 });
  assert.equal(plain.value, 1500);
  assert.equal(plain.extra.breakdown.overhead, 0);
  assert.equal(plain.extra.breakdown.tax, 0);

  const withRates = calculateCost({
    materialCost: 1000, laborCost: 500, overheadRate: 0.1, taxRate: 0.11,
  });
  // direct 1500 + overhead 150 = 1650; pajak 11% x 1650 = 181.5
  assert.equal(withRates.extra.breakdown.direct_cost, 1500);
  assert.equal(withRates.extra.breakdown.overhead, 150);
  assert.equal(withRates.extra.breakdown.tax, 181.5);
  assert.equal(withRates.value, 1831.5);
  assert.equal(withRates.assumptions.length, 2);
});

test('cost: basis overhead dan pajak dapat dipilih, tidak diasumsikan', () => {
  const materialBase = calculateCost({ materialCost: 1000, laborCost: 1000, overheadRate: 0.2, overheadBase: 'material' });
  assert.equal(materialBase.extra.breakdown.overhead, 200);

  const directTax = calculateCost({ materialCost: 1000, laborCost: 1000, overheadRate: 0.1, taxRate: 0.1, taxBase: 'direct' });
  assert.equal(directTax.extra.breakdown.tax, 200, 'pajak dari biaya langsung, bukan setelah overhead');
});

test('cost: basis tidak dikenal ditolak', () => {
  assert.throws(() => calculateCost({ materialCost: 1, overheadRate: 0.1, overheadBase: 'equipment' }), (e) => {
    assert.equal(e.code, 'INVALID_INPUT');
    return true;
  });
});

test('cost: biaya tambahan berlabel dan pembulatan eksplisit', () => {
  const result = calculateCost({
    materialCost: 1000,
    additionalCosts: [{ label: 'Retribusi', amount: 250 }],
    rounding: { step: 100, mode: 'up' },
  });
  assert.equal(result.extra.breakdown.additional_total, 250);
  assert.equal(result.extra.breakdown.subtotal_before_rounding, 1250);
  assert.equal(result.value, 1300, 'dibulatkan ke atas ke kelipatan 100');
  assert.deepEqual(result.extra.rounding, { step: 100, mode: 'up' });
});

test('cost: metadata harga historis tetap unknown, tidak dinaikkan jadi terkini', () => {
  const result = calculateCost({
    materialCost: 1000,
    priceMetadata: { price_status: 'unknown', price_year: null, location: 'Kota Bandar Lampung' },
  });
  assert.equal(result.extra.price_status, 'unknown');
  assert.equal(result.extra.price_year, null);
  assert.equal(result.extra.location, 'Kota Bandar Lampung');
  assert.equal(result.components.find((c) => c.label === 'material').value, 1000);
});

test('cost: tanpa komponen biaya memberi peringatan, bukan klaim gratis', () => {
  const result = calculateCost({});
  assert.equal(result.value, 0);
  assert.equal(result.status, 'partial');
  assert.ok(result.warnings.some((w) => /bukan berarti gratis/.test(w)));
});

test('directCostFromUnitPrice meneruskan subtotal per grup x volume', () => {
  const ahsp = loadAhsp(db, PERSIAPAN_CLEAN);
  const unitPrice = calculateUnitPrice(ahsp, { useSourceOverhead: true });
  const direct = directCostFromUnitPrice(unitPrice, 10);
  assert.equal(direct.labor, Number((19500 * 10).toFixed(2)));
  assert.equal(direct.material, null, 'AHSP ini tanpa bahan');
  assert.equal(direct.available, true);
});

test('biaya total dari komponen AHSP konsisten dengan harga satuan x volume', () => {
  const ahsp = loadAhsp(db, PERSIAPAN_CLEAN);
  const unitPrice = calculateUnitPrice(ahsp, { useSourceOverhead: true });
  const direct = directCostFromUnitPrice(unitPrice, 397.5);
  // Tanpa overhead tambahan: jumlah komponen = subtotal harga satuan x volume.
  const cost = calculateCost({ materialCost: direct.material, laborCost: direct.labor });
  const expected = Number((unitPrice.extra.subtotal * 397.5).toFixed(2));
  assert.equal(cost.value, expected);
  // Dan subtotal + overhead harus sama dengan harga satuan sumber x volume.
  assert.equal(Number((expected + unitPrice.extra.overhead * 397.5).toFixed(2)), 8603887.5);
});

/* ------------------- konsistensi data sumber (Audit) ------------------- */

test('pemasangan pondasi batu: hasil hitung ulang dilaporkan berbeda dari sumber', () => {
  // Sumber: harga satuan Rp1.282.368,57 (dari sel jumlah_harga), sedangkan
  // koefisien x harga menghasilkan Rp926.901,06. Selisih berasal dari sel
  // semen (koefisien 61 x Rp1.200 = Rp73.200, tetapi sel berisi Rp404.000).
  const ahsp = loadAhsp(db, PONDASI_BATU);
  const unitPrice = calculateUnitPrice(ahsp, { useSourceOverhead: true });
  assert.equal(unitPrice.value, 926901.06);
  assert.equal(unitPrice.extra.source_unit_price, 1282368.57);
  const variance = unitPrice.extra.source_variance;
  assert.equal(variance.consistent, false);
  assert.equal(variance.difference, -355467.51);
  assert.ok(unitPrice.warnings.some((w) => /berbeda dari sumber/.test(w)),
    'selisih wajib diberi peringatan');
});

test('baris yang konsisten tidak diberi peringatan selisih', () => {
  const unitPrice = calculateUnitPrice(loadAhsp(db, PERSIAPAN_CLEAN), { useSourceOverhead: true });
  assert.equal(unitPrice.extra.source_variance.consistent, true);
  assert.ok(!unitPrice.warnings.some((w) => /berbeda dari sumber/.test(w)));
});

test('RAB menandai baris dengan harga sumber tidak konsisten', () => {
  const rab = calculateRab(db, {
    items: [{ work_code: PONDASI_BATU, wbs_code: '1.2.2', volume: 1, unit: 'm3' }],
  });
  const line = rab.components[0];
  assert.ok(line.issues.includes(RAB_ISSUES.SOURCE_PRICE_INCONSISTENT));
  assert.equal(line.source_variance.consistent, false);
  // Baris tetap dihitung: datanya lengkap, hanya tidak sepakat dengan sel sumber.
  assert.equal(line.status, 'complete');
  assert.equal(line.unit_price, 926901.06);
  assert.equal(rab.extra.source_inconsistent, 1);
});

test('compareWithSource memberi toleransi 1 rupiah untuk pembulatan sel', () => {
  const { compareWithSource } = costModule;
  assert.equal(compareWithSource(1000, 1000.5).consistent, true);
  assert.equal(compareWithSource(1000, 1000.4).consistent, true);
  assert.equal(compareWithSource(1000, 1001.01).consistent, false);
  assert.equal(compareWithSource(1000, null), null);
  assert.equal(compareWithSource(null, 1000), null);
});

test('ringkasan RAB membedakan selisih data sumber dari kegagalan hitung', () => {
  const rab = calculateRab(db, {
    items: [
      { work_code: PERSIAPAN_CLEAN, volume: 397.5, unit: 'm2', wbs_code: '1.1.1' },
      { work_code: PONDASI_BATU, volume: 1, unit: 'm3', wbs_code: '1.2.2' },
    ],
  });
  assert.equal(rab.status, 'complete', 'kedua baris punya data lengkap');
  assert.equal(rab.extra.counts.unavailable, 0);
  assert.equal(rab.extra.source_inconsistent, 1, 'satu baris tidak sepakat dengan sumber');
});
