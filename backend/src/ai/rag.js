import { config } from '../config.js';
import { getKnowledgeEngine, formatContext, detectIntent } from '../knowledge/retrieve.js';
import { LLMClient } from './llm.js';

/**
 * Fase 2 — jalur RAG: pertanyaan -> retrieval -> prompt -> inference service.
 *
 * Aturan yang dijaga di sini (lihat docs/LOCAL_LLM.md):
 * - Retrieval dari Knowledge Engine yang sudah ada; tidak ada RAG kedua.
 * - Pertanyaan proyek difilter ke kategori project_* supaya tidak bercampur
 *   dengan AHSP/regulasi nasional.
 * - `answerable: false` = model disuruh menyatakan data tidak tersedia, dan
 *   backend menandai jawaban `answerable: false` apa pun kata-kata model.
 * - Harga tanpa tahun berlaku tidak boleh disebut "harga terkini".
 * - Angka untuk perhitungan harus lewat knowledge_items, bukan parse teks.
 */

/** Kategori yang dipakai per intent, dipetakan ke kategori indeks Fase 1. */
const INTENT_CATEGORIES = {
  ahsp: ['ahsp_coefficient', 'project_ahsp'],
  cost: ['price', 'project_price', 'ahsp_coefficient', 'project_rab'],
  planning: ['regulation', 'project'],
  technical: ['regulation', 'reference_table', 'ocr_reference'],
  project: [
    'project_volume', 'project_price', 'project_ahsp',
    'project_rab', 'project_parameter', 'project_document',
  ],
};

const PROJECT_QUERY_RE = /\b(proyek|rb\.?|wbs|school|RAB)\b/i;

export function buildSystemPrompt({ answerable, sources = [], priceCurrency = null }) {
  const lines = [
    'Kamu adalah asisten AI perencanaan dan konstruksi rumah tinggal untuk Rumah Tumbuh AI (GASIN-DAH).',
    'Jawab dalam bahasa Indonesia yang teknis tetapi mudah dipahami, tidak bertele-tele, dan konsisten dalam satuan.',
    '',
    'Aturan jawaban:',
    '1. Jawab HANYA dari konteks yang diberikan. Jangan mengarang koefisien AHSP, harga, volume, spesifikasi, atau regulasi.',
    '2. Setiap angka/ketentuan yang kamu pakai wajib disertai sitasi nomor sumber, mis. [1] atau [2, 3].',
    '3. Pisahkan dengan tegas antara: FAKTA DARI SUMBER, ASUMSI kamu (tandai "(asumsi)"), dan INFO YANG BELUM TERSEDIA.',
    '4. Jika tidak ada konteks, atau konteks tidak menjawab pertanyaan, katakan data tidak tersedia dan sebutkan informasi yang perlu dilengkapi. JANGAN menebak.',
  ];
  if (answerable === false) {
    lines.push(
      '5. PENTING: sistem indeks menandai pertanyaan ini TIDAK DAPAT DIJAWAB dari data yang ada.',
      '   Jawabanmu harus menyatakan data belum tersedia dan meminta informasi tambahan;',
      '   dilarang menyusun angka atau spesifikasi meskipun kamu yakin akan angkanya.',
    );
  }
  if (priceCurrency && priceCurrency.price_status === 'unknown') {
    lines.push(
      `5. Harga yang diberikan adalah ${priceCurrency.kind === 'project_price_reference' ? 'harga proyek referensi' : 'harga katalog internal'}`
      + ` tanpa tahun berlaku yang tercatat${priceCurrency.location ? ` (${priceCurrency.location})` : ''}.`
      + ' Sebut angka dengan penanda "tahun berlaku tidak tercatat"; dilarang menyebutnya harga saat ini/terkini.',
    );
  }
  if (sources.length > 0) {
    lines.push('Format: jawaban singkat, lalu daftar "Sumber:" berisi nomor + kutipan sumber yang dipakai.');
  }
  return lines.join('\n');
}

/**
 * Tentukan kategori retrieval dari intent + teks. Pertanyaan yang menyebut
 * proyek/RAB/wbs dipaksa ke kategori proyek regardless of intent default.
 */
export function resolveCategories(query, intent) {
  if (PROJECT_QUERY_RE.test(String(query || ''))) return INTENT_CATEGORIES.project;
  return INTENT_CATEGORIES[intent] || [];
}

async function retrieveContext(query, { intent, limit } = {}) {
  const resolvedIntent = detectIntent(query, intent);
  const categories = resolveCategories(query, resolvedIntent);
  const engine = await getKnowledgeEngine();
  const result = await engine.search(query, {
    intent: resolvedIntent,
    categories: categories.length > 0 ? categories : undefined,
    limit: limit || config.knowledge.defaultTopK,
  });
  return { ...result, resolvedIntent, categories };
}
function priceCurrencyFor(results) {
  for (const hit of results || []) {
    if (hit.data_currency && hit.data_currency.kind) return hit.data_currency;
  }
  return null;
}

export class RagChatService {
  constructor({ llm, topK } = {}) {
    this.llm = llm || new LLMClient({ timeoutMs: config.ai.timeoutMs });
    this.topK = topK || config.knowledge.defaultTopK;
  }

  /**
   * Satu pertanyaan RAG.
   * Mengembalikan { answer, answerable, confidence, sources, retrieval, model }.
   * answerable mengikuti sinyal knowledge engine; mulut model tidak bisa
   * mengubahnya.
   */
  async ask({ query, intent, limit, maxTokens, history = [] }) {
    const retrieval = await retrieveContext(query, { intent, limit: limit || this.topK });
    const { results, answerable } = retrieval;
    const context = formatContext(results, { maxChars: 6000 });
    const priceCurrency = priceCurrencyFor(results);

    const messages = [
      { role: 'system', content: buildSystemPrompt({ answerable: answerable?.answerable, sources: results, priceCurrency }) },
      ...history.map((m) => ({ role: m.role, content: String(m.content).slice(0, 4000) })),
      {
        role: 'user',
        content: context
          ? `Konteks sumber:\n\n${context}\n\nPertanyaan: ${query}`
          : `Pertanyaan: ${query}\n(Catatan: retrieval tidak menemukan konteks yang relevan.)`,
      },
    ];

    const completion = await this.llm.chat({ messages, maxTokens, temperature: config.ai.temperature });

    // Referensi sumber terbawa sampai hasil akhir, tidak hilang di prompt.
    const sources = results.map((hit) => ({
      id: hit.id,
      citation: hit.citation,
      category: hit.category,
      work_code: hit.work_code || null,
      score: hit.score,
      data_currency: hit.data_currency || null,
    }));

    return {
      answer: completion.message.content ?? '',
      answerable: Boolean(answerable?.answerable),
      confidence: answerable?.confidence || 'none',
      answerable_reason: answerable?.reason || null,
      usage: completion.usage,
      retrieval: {
        intent: retrieval.resolvedIntent,
        categories: retrieval.categories,
        answerable: answerable?.signals || null,
        hits: sources.length,
      },
      sources,
      model: this.llm.model,
    };
  }
}

export function buildRagService(options = {}) {
  return new RagChatService(options);
}

export { detectIntent };
