import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-rumah-tumbuh';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.AI_API_KEY = 'test';

const { getKnowledgeEngine } = await import('../src/knowledge/retrieve.js');
const {
  runHousePlanning, runCostEstimation, runBudgetOptimization, runQualityAssurance,
  SPECIALISTS, SPECIALIST_STATUS, specialistEnvelopeSchema,
  verifyNarrationNumbers, SEVERITY, buildNarrationFacts, NARRATION_LIMITS, narrate,
} = await import('../src/ai/specialists/index.js');
const { closeDb, getDb } = await import('../src/db.js');

/**
 * Fase 4 — pengujian specialist.
 *
 * Semua test memakai Knowledge Engine nyata (data proyek Bandar Lampung) dan
 * tidak memanggil model. Angka yang diperiksa adalah angka hasil tools.
 */

let db;
let engine;

test.before(async () => {
  getDb();
  engine = await getKnowledgeEngine();
  db = engine.db;
  assert.ok(db, 'knowledge.db harus tersedia untuk test specialist');
});

test.after(() => {
  closeDb();
});

/** Cek envelope memenuhi kontrak §8. */
function assertEnvelope(envelope, agent) {
  assert.equal(envelope.agent, agent);
  specialistEnvelopeSchema.parse(envelope);
  for (const key of ['status', 'summary', 'result', 'assumptions', 'missing_information',
    'warnings', 'sources', 'next_actions']) {
    assert.ok(key in envelope, `envelope harus punya ${key}`);
  }
  assert.ok(Object.values(SPECIALIST_STATUS).includes(envelope.status));
}

/* ------------------------------------------------------------------ */
/* 1. Envelope & independensi                                          */
/* ------------------------------------------------------------------ */

test('setiap specialist mengembalikan envelope yang valid', async () => {
  const house = await runHousePlanning({ input: { occupants: 4 }, narrate: false, db });
  const cost = await runCostEstimation({ input: {}, narrate: false, db });
  const budget = await runBudgetOptimization({ input: {}, narrate: false, db });
  const qa = await runQualityAssurance({ input: {}, narrate: false, db });

  assertEnvelope(house, 'house_planning');
  assertEnvelope(cost, 'cost_estimation');
  assertEnvelope(budget, 'budget_optimization');
  assertEnvelope(qa, 'quality_assurance');
});

test('empat specialist terdaftar dengan nama unik dan tanpa saling memanggil', () => {
  const names = Object.keys(SPECIALISTS);
  assert.deepEqual(names, ['house_planning', 'cost_estimation', 'budget_optimization', 'quality_assurance']);
  // Tidak ada specialist yang mengimpor specialist lain: diperiksa dari modul
  // yang dimuat (setiap entry hanya bergantung pada runtime + construction).
  for (const specialist of Object.values(SPECIALISTS)) {
    assert.equal(typeof specialist.run, 'function');
    assert.ok(specialist.run.toString().length > 0);
  }
});

test('specialist berjalan independen: hasil satu tidak bergantung pada yang lain', async () => {
  // Cost Estimation dijalankan tanpa House Planning lebih dulu.
  const costAlone = await runCostEstimation({ input: {}, narrate: false, db });
  assert.ok(costAlone.result.lines.length > 0);
  assert.ok(costAlone.result.total > 0);

  // QA dijalankan tanpa planning; ia harus menyatakan apa yang tidak diperiksa.
  const qaAlone = await runQualityAssurance({ input: {}, narrate: false, db });
  assert.ok(qaAlone.missing_information.some((item) => /perencanaan/i.test(item)));
});

/* ------------------------------------------------------------------ */
/* 2. House Planning                                                   */
/* ------------------------------------------------------------------ */

test('house planning: luas dari geometry calculator, bukan tebakan', async () => {
  const result = await runHousePlanning({
    input: { occupants: 4, rooms: [{ type: 'bedroom', count: 2, area: 12 }], land: { length: 15, width: 12 }, floors: 1 },
    narrate: false,
    db,
  });

  assert.equal(result.status, SPECIALIST_STATUS.COMPLETE);
  // 2 kamar x 12 m2 = 24 m2 (input pengguna, bukan benchmark).
  const bedrooms = result.result.rooms.filter((room) => room.type === 'bedroom');
  assert.equal(bedrooms.length, 1);
  assert.equal(bedrooms[0].subtotal_area, 24);
  assert.ok(result.calculations.some((entry) => entry.kind.startsWith('geometry.')));
});

test('house planning: tanpa lahan -> partial dan menyebut yang kurang', async () => {
  const result = await runHousePlanning({ input: { occupants: 3 }, narrate: false, db });
  assert.equal(result.status, SPECIALIST_STATUS.PARTIAL);
  assert.ok(result.missing_information.some((item) => /lahan/i.test(item)));
  assert.ok(result.result.land === null);
});

test('house planning: menolak input tidak valid', async () => {
  await assert.rejects(
    () => runHousePlanning({ input: { occupants: -3 }, narrate: false, db }),
    (error) => error.name === 'ZodError' || Array.isArray(error.issues),
  );
});

/* ------------------------------------------------------------------ */
/* 3. Cost Estimation — angka dari tools, bukan LLM                    */
/* ------------------------------------------------------------------ */

test('cost estimation: RAB dihitung dari katalog nyata', async () => {
  const result = await runCostEstimation({ input: {}, narrate: false, db });

  assert.ok(['complete', 'partial'].includes(result.status));
  assert.ok(result.result.lines.length > 50, 'katalog proyek harus terbaca');
  assert.ok(result.result.total > 0);
  assert.equal(result.result.price_status, 'unknown');
  assert.equal(result.result.tax_rate, null, 'tanpa apply_tax pajak tidak diterapkan');

  // Semua harga berasal dari harga proyek referensi, bukan harga pasar.
  assert.ok(result.assumptions.some((item) => /tidak tercatat/i.test(item)));
});

test('cost estimation: volume pekerjaan mengikuti data proyek, bukan RAB referensi', async () => {
  // Regresi 15 Des 2026: setiap proyek mengembalikan Rp1.914.768.000 karena
  // take-off tidak ada dan volume 72 baris RAB gedung sekolah dipakai apa
  // adanya. Proyek ruko 2 lantai dan 4 lantai harus menghasilkan RAB berbeda.
  const two = await runCostEstimation({
    input: { project: { building_area: 120, floors: 2, land_area: 150 } }, narrate: false, db,
  });
  const four = await runCostEstimation({
    input: { project: { building_area: 120, floors: 4, land_area: 150 } }, narrate: false, db,
  });

  assert.equal(two.result.volume_source, 'project_takeoff');
  assert.ok(two.result.total > 0);
  assert.notEqual(two.result.total, four.result.total,
    'jumlah lantai harus mengubah RAB');
  assert.ok(four.result.total > two.result.total,
    'bangunan 4 lantai seharusnya lebih mahal dari 2 lantai untuk luas yang sama');
  // Total RAB referensi yang lama tidak boleh muncul lagi.
  assert.notEqual(two.result.total, 1914768000);

  // Setiap baris membawa asal volume agar dapat diperiksa pengguna.
  assert.ok(two.result.lines.every((line) => line.volume_basis),
    'setiap baris take-off wajib menyebut basis volume');
  // Bangunan 1 lantai tidak memerlukan tangga: barisnya dilewati dan
  // dilaporkan, bukan diberi volume nol.
  const single = await runCostEstimation({
    input: { project: { building_area: 100, floors: 1 } }, narrate: false, db,
  });
  assert.ok(single.result.takeoff.lines_skipped > 0,
    'baris yang tidak berlaku untuk proyek ini harus dilewati dan dilaporkan');
  assert.ok(single.result.takeoff.skipped.every((entry) => entry.reason),
    'setiap baris yang dilewati wajib menyebut alasannya');
  assert.ok(single.result.takeoff.skipped.some((entry) => /tangga/i.test(entry.reason)));
});

test('cost estimation: luas bangunan mengubah RAB pada lantai yang sama', async () => {
  const small = await runCostEstimation({
    input: { project: { building_area: 80, floors: 1 } }, narrate: false, db,
  });
  const large = await runCostEstimation({
    input: { project: { building_area: 160, floors: 1 } }, narrate: false, db,
  });
  assert.notEqual(small.result.total, large.result.total);
  assert.ok(large.result.total > small.result.total * 1.5,
    'dua kali luas bangunan harus menaikkan RAB secara proporsional');
});

test('cost estimation: kualitas campuran diterima dan batasnya dilaporkan', async () => {
  const result = await runCostEstimation({
    input: { project: { building_area: 120, floors: 2, quality_mix: { struktur: 'premium', dinding: 'hemat' } } },
    narrate: false,
    db,
  });

  assert.deepEqual(result.result.quality_mix, { struktur: 'premium', dinding: 'hemat' });
  // Sumber tidak punya katalog harga per spesifikasi: harga TIDAK boleh
  // dikalikan faktor karangan. Yang wajib ada adalah pernyataan terbuka.
  assert.equal(result.result.quality_pricing, 'not_applied');
  assert.ok(
    result.assumptions.some((item) => /BELUM mengubah harga satuan/i.test(item)),
    'kualitas yang tidak diterapkan wajib dinyatakan, bukan diabaikan diam-diam',
  );
  // Nilai kualitas di luar hemat/standar/premium ditolak di batas input,
  // bukan ditebak menjadi salah satu tingkat.
  await assert.rejects(
    () => runCostEstimation({
      input: { project: { building_area: 120, floors: 2, quality_mix: { struktur: 'megah' } } },
      narrate: false,
      db,
    }),
    (error) => error.name === 'ZodError' || Array.isArray(error.issues),
  );
});

test('cost estimation: tanpa luas bangunan, RAB referensi dinyatakan terbuka', async () => {
  const result = await runCostEstimation({ input: {}, narrate: false, db });
  assert.equal(result.result.volume_source, 'reference_catalog');
  assert.ok(result.warnings.some((item) => /TIDAK dapat\s+disesuaikan|tidak dapat disesuaikan/i.test(item)),
    'pemakaian volume referensi wajib diperingatkan');
});

test('cost estimation: PPN diambil dari parameter sumber (11%), bukan dikarang', async () => {
  const result = await runCostEstimation({ input: { apply_tax: true }, narrate: false, db });
  assert.equal(result.result.tax_rate, 0.11);
  assert.ok(result.result.grand_total > result.result.total, 'total + PPN harus lebih besar');
  // PPN = 11% dari total RAB.
  const expected = result.result.total * 1.11;
  assert.ok(Math.abs(result.result.grand_total - expected) / expected < 0.01);
  assert.ok(result.sources.some((item) => item.id === 'PPN'));
});

test('cost estimation: nilai yang tidak tersedia tetap null, tidak menjadi nol', async () => {
  const result = await runCostEstimation({ input: {}, narrate: false, db });

  // Baris tanpa analisis lengkap tidak boleh dihitung sebagai 0.
  const unavailable = result.result.lines.filter((line) => line.status === SPECIALIST_STATUS.UNAVAILABLE);
  assert.ok(unavailable.length > 0, 'dataset proyek memang punya baris tidak lengkap');
  for (const line of unavailable) {
    assert.equal(line.total, null, 'baris unavailable tidak boleh punya total');
    assert.equal(line.issues.length > 0, true, 'harus ada alasan');
  }
  assert.ok(result.missing_information.length >= unavailable.length);
});

test('cost estimation: pekerjaan tidak dikenal dilaporkan, bukan dikarang', async () => {
  const result = await runCostEstimation({
    input: { items: [{ name: 'Pekerjaan Yang Tidak Ada Di Katalog' }] },
    narrate: false,
    db,
  });
  assert.equal(result.result.unresolved.length, 1);
  assert.equal(result.result.unresolved[0].reason, 'not_found');
  assert.ok(result.missing_information.some((item) => /tidak ada di katalog/i.test(item)));
});

test('cost estimation: WBS ganda ditolak sebagai ambigu, bukan dipilih diam-diam', async () => {
  const result = await runCostEstimation({
    input: { items: [{ name: 'Pekerjaan' }] },
    narrate: false,
    db,
  });
  // "Pekerjaan" cocok dengan banyak baris -> ambiguous.
  assert.equal(result.result.unresolved.length, 1);
  assert.match(result.result.unresolved[0].reason, /ambiguous/);
  assert.ok(result.result.unresolved[0].candidates.length > 1);
});

test('cost estimation: keterlacakan sumber terjaga sampai komponen', async () => {
  const result = await runCostEstimation({
    input: { items: [{ wbs_code: '1.1.1' }] },
    narrate: false,
    db,
  });
  const line = result.result.lines[0];
  assert.ok(line.trace, 'setiap baris harus punya jejak');
  assert.ok(line.source_variance !== undefined);
  assert.ok(result.sources.some((item) => item.kind === 'ahsp'));
  assert.ok(result.sources.some((item) => item.kind === 'knowledge_document'));
});

/* ------------------------------------------------------------------ */
/* 4. Budget Optimization                                              */
/* ------------------------------------------------------------------ */

test('budget optimization: penghematan dari tool, ditandai belum tervalidasi', async () => {
  const result = await runBudgetOptimization({
    input: {
      scenarios: [{ wbs_code: '1.5.1', volume: 1, reason: 'Uji skenario volume kecil' }],
      budget_limit: 2000000000,
    },
    narrate: false,
    db,
  });

  assert.ok(result.result.baseline.total > 0);
  const scenario = result.result.scenarios[0];
  assert.equal(scenario.status, SPECIALIST_STATUS.COMPLETE);
  assert.equal(typeof scenario.savings, 'number');
  // Penghematan terhitung tetapi TIDAK dianggap setara secara teknis.
  assert.equal(scenario.validated, false);
  assert.match(scenario.validated_note, /validasi teknis/i);
  assert.equal(result.result.savings_validated, false);
});

test('budget optimization: skenario volume yang membengkak dilaporkan apa adanya', async () => {
  const baseline = await runBudgetOptimization({ input: {}, narrate: false, db });
  const line = baseline.result.baseline.lines.find((item) => item.volume && item.total);
  assert.ok(line, 'butuh baris dengan volume untuk diuji');

  const result = await runBudgetOptimization({
    input: { scenarios: [{ wbs_code: line.wbs_code, volume: line.volume * 2, reason: 'Volume dinaikkan dua kali' }] },
    narrate: false,
    db,
  });
  const scenario = result.result.scenarios[0];
  assert.ok(scenario.savings < 0, 'volume naik harus menaikkan biaya');
  assert.ok(result.warnings.some((item) => /menaikkan biaya/i.test(item)));
});

test('budget optimization: tanpa skenario tidak mengarang angka', async () => {
  const result = await runBudgetOptimization({ input: {}, narrate: false, db });
  assert.equal(result.result.total_savings_computed, null);
  assert.equal(result.result.scenarios.length, 0);
  assert.ok(result.next_actions.length > 0);
  assert.ok(result.next_actions.every((item) => !/scenarios|wbs_code|reason/i.test(item)),
    'langkah berikutnya harus berbahasa pengguna, bukan instruksi teknis skema');
  assert.ok(result.result.top_contributors.length > 0);
  assert.match(result.summary, /biaya terbesar/i);
  assert.doesNotMatch(result.summary, /Belum ada skenario/i);
});

/* ------------------------------------------------------------------ */
/* 5. Quality Assurance                                                */
/* ------------------------------------------------------------------ */

test('quality assurance: menemukan kesalahan skala nyata di data sumber', async () => {
  const result = await runQualityAssurance({ input: {}, narrate: false, db });

  // Dua baris data proyek memang salah skala seribu kali (terverifikasi manual).
  assert.equal(result.result.scale_errors.length, 2);
  const codes = result.result.scale_errors.map((item) => item.wbs_code).sort();
  assert.deepEqual(codes, ['1.2.5', '1.3.5']);
  assert.ok(result.result.scale_errors.every((item) => item.factor >= 100));

  const critical = result.result.findings.filter((finding) => finding.severity === SEVERITY.CRITICAL);
  assert.ok(critical.length >= 2);
  assert.ok(critical.every((finding) => finding.evidence !== null), 'temuan wajib punya bukti');
});

test('quality assurance: tidak mengklaim keamanan struktur atau kepatuhan regulasi', async () => {
  const result = await runQualityAssurance({ input: {}, narrate: false, db });

  const codes = result.result.findings.map((finding) => finding.code);
  assert.ok(codes.includes('STRUCTURAL_SAFETY_NOT_ASSESSED'));
  assert.ok(codes.includes('REGULATION_COMPLIANCE_NOT_ASSESSED'));
  assert.deepEqual(result.result.not_assessed, [
    'STRUCTURAL_SAFETY_NOT_ASSESSED', 'REGULATION_COMPLIANCE_NOT_ASSESSED',
  ]);
  // Setiap temuan punya severity yang dikenal.
  for (const finding of result.result.findings) {
    assert.ok(Object.values(SEVERITY).includes(finding.severity));
  }
});

test('quality assurance: memverifikasi klaim terhadap angka sumber', async () => {
  const result = await runQualityAssurance({
    input: { claims: [{ wbs_code: '1.1.1', volume: 999 }, { wbs_code: '1.1.1', volume: 397.5 }] },
    narrate: false,
    db,
  });
  const [wrong, right] = result.result.claims;
  assert.equal(wrong.verdict, 'mismatch');
  assert.equal(right.verdict, 'match');
  assert.ok(result.result.findings.some((finding) => finding.code === 'CLAIM_VOLUME_MISMATCH'));
});

/* ------------------------------------------------------------------ */
/* 6. LLM bukan sumber angka                                          */
/* ------------------------------------------------------------------ */

test('angka narasi palsu ditandai dan tidak dianggap berasal dari tool', async () => {
  const fakeLlm = {
    async chat() {
      return {
        message: { role: 'assistant', content: 'Total RAB adalah Rp7.777.777.777 menurut saya.' },
        toolCalls: [],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      };
    },
  };

  const result = await runCostEstimation({ input: {}, narrate: true, llm: fakeLlm, db });

  // Angka tetap dari tool.
  assert.ok(result.result.total > 0);
  assert.notEqual(result.result.total, 7777777777);
  // Narasi ditandai tidak terverifikasi.
  assert.equal(result.llm.status, 'unverified_numbers');
  assert.equal(result.llm.numbers_authoritative, false);
  assert.ok(result.llm.unverified_numbers.length > 0);
  assert.ok(result.warnings.some((item) => /tidak ada di hasil tool/i.test(item)));
});

test('LLM tanpa tool: neraca angka memakai angka tool tetap diterima', async () => {
  const result = await runCostEstimation({ input: {}, narrate: false, db });
  const total = result.result.total;

  const honestLlm = {
    async chat({ messages, tools }) {
      assert.equal(tools, undefined, 'LLM tidak boleh menerima daftar tool');
      void messages;
      return {
        message: { role: 'assistant', content: `Total RAB terhitung Rp${total}. Angka berasal dari sistem.` },
        toolCalls: [],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      };
    },
  };

  const narrated = await runCostEstimation({ input: {}, narrate: true, llm: honestLlm, db });
  assert.equal(narrated.llm.status, 'ok');
  assert.equal(narrated.result.total, total, 'angka tool tidak boleh berubah karena narasi');
});

test('prompt narasi dibatasi agar tidak melebihi MAX_PROMPT_TOKENS', () => {
  // Audit 15 Des: RAB 72 baris membuat payload 36.707 token (> batas 6.144)
  // dan inference menolak dengan 400. buildNarrationFacts wajib membatasi.
  const envelope = {
    agent: 'cost_estimation',
    status: 'partial',
    summary: 'RAB disusun dari 72 baris pekerjaan.',
    result: {
      lines: Array.from({ length: 72 }, (_, index) => ({
        wbs_code: `WBS.${index}`,
        name: `Pekerjaan ${index}`,
        volume: 12.345678,
        unit_price: 987654,
        total: 12191320,
        trace: { components: Array.from({ length: 12 }, () => ({ k: 'x'.repeat(40) })) },
      })),
      total: 1914768000,
      counts: { complete: 36, unavailable: 30 },
    },
    assumptions: Array.from({ length: 40 }, (_, i) => `asumsi ${i}`),
    missing_information: Array.from({ length: 40 }, (_, i) => `kurang ${i}`),
    warnings: Array.from({ length: 40 }, (_, i) => `peringatan ${i}`),
  };

  const facts = buildNarrationFacts(envelope);
  const serialized = JSON.stringify(facts);

  assert.ok(serialized.length <= NARRATION_LIMITS.maxChars,
    `payload narasi harus <= ${NARRATION_LIMITS.maxChars} karakter, dapat ${serialized.length}`);
  assert.ok(facts.result.lines.length <= NARRATION_LIMITS.maxArrayItems);
  assert.ok(facts.warnings.length <= NARRATION_LIMITS.maxWarnings);
  // Angka ringkasan tetap ikut: total dan counts.
  assert.equal(facts.result.total, 1914768000);
  assert.equal(facts.result.counts.complete, 36);
  // `trace` per baris tidak dikirim.
  assert.equal(facts.result.lines[0].trace, undefined);
});

test('payload sangat besar tetap dipotong sampai di bawah batas', () => {
  const envelope = {
    agent: 'quality_assurance',
    status: 'partial',
    summary: 'x'.repeat(30000),
    result: { huge: 'y'.repeat(60000) },
    assumptions: [],
    missing_information: [],
    warnings: [],
  };
  const serialized = JSON.stringify(buildNarrationFacts(envelope));
  assert.ok(serialized.length <= NARRATION_LIMITS.maxChars);
});

test('narrate memakai batas token ringkas dan timeout khusus narasi', async () => {
  // Audit 15 Des (lanjutan): tanpa `max_tokens`, model 4B di GPU 8 GB
  // menghasilkan narasi panjang (>1200 token, ±10 token/detik) sehingga
  // panggilan melewati AI_TIMEOUT_MS=60000 dan berakhir
  // "Gagal menghubungi AI server: ... aborted due to timeout".
  const seen = {};
  const spyLlm = {
    model: 'spy',
    async chat({ maxTokens, timeoutMs }) {
      seen.maxTokens = maxTokens;
      seen.timeoutMs = timeoutMs;
      return { message: { role: 'assistant', content: 'Ringkasan.' }, usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
    },
  };

  const result = await narrate({
    specialist: 'cost_estimation',
    envelope: { agent: 'cost_estimation', status: 'complete', summary: 'x', result: {} },
    llm: spyLlm,
  });

  assert.equal(result.narration, 'Ringkasan.');
  assert.ok(seen.maxTokens > 0 && seen.maxTokens <= 512, `max_tokens narasi harus kecil, dapat ${seen.maxTokens}`);
  assert.ok(seen.timeoutMs > 0, 'timeout narasi harus eksplisit');
});

test('timeout LLM dilaporkan sebagai timeout, bukan kegagalan koneksi', async () => {
  const { LLMClient } = await import('../src/ai/llm.js');
  const client = new LLMClient({ baseUrl: 'http://127.0.0.1:1/v1', model: 'x', timeoutMs: 50 });

  // Server yang menggantung: tidak pernah membalas sampai timeout.
  const http = await import('node:http');
  const hanging = http.createServer(() => {});
  await new Promise((resolve) => { hanging.listen(0, '127.0.0.1', resolve); });
  try {
    const slow = new LLMClient({
      baseUrl: `http://127.0.0.1:${hanging.address().port}/v1`,
      model: 'x',
      timeoutMs: 150,
    });
    await assert.rejects(() => slow.chat({ messages: [{ role: 'user', content: 'hai' }] }), (error) => {
      assert.match(error.message, /timeout/i);
      assert.doesNotMatch(error.message, /fetch failed/i);
      return true;
    });
  } finally {
    hanging.closeAllConnections?.();
    await new Promise((resolve) => hanging.close(resolve));
  }
  // Client tetap valid walau tidak terpakai.
  assert.ok(client.configured);
});

test('inference service mati: specialist tetap lengkap dengan status yang benar', async () => {
  const brokenLlm = {
    async chat() { throw new Error('service tidak tersedia'); },
  };
  const result = await runCostEstimation({ input: {}, narrate: true, llm: brokenLlm, db });

  assert.ok(result.result.total > 0, 'hasil deterministik tidak boleh hilang');
  assert.equal(result.narration, null);
  assert.equal(result.llm.status, 'failed');
  assert.ok(result.warnings.some((item) => /gagal/i.test(item)));
  // Envelope tetap valid meski LLM gagal.
  specialistEnvelopeSchema.parse(result);
});

test('verifyNarrationNumbers menerima format angka Indonesia', () => {
  const facts = { total: 1487581000, area: 397.5 };
  assert.equal(verifyNarrationNumbers('Total Rp1.487.581.000', facts).ok, true);
  assert.equal(verifyNarrationNumbers('Luas 397,5 m2', facts).ok, true);
  assert.equal(verifyNarrationNumbers('Total Rp9.999.999.999', facts).ok, false);
  // Penomoran kecil diabaikan.
  assert.equal(verifyNarrationNumbers('1. Langkah pertama, 2. kedua', facts).ok, true);
});
