/**
 * Narasi opsional hasil Engineering Engine dengan model bahasa (Qwen).
 *
 * LLM hanya MENJELASKAN ringkasan yang sudah dihitung modul deterministik.
 * Tidak ada tools/angka yang dikarang; setiap angka dalam narasi diverifikasi
 * terhadap fakta yang dikirim. Kegagalan LLM tidak pernah menggagalkan hasil
 * engineering. Modul ini tidak dipanggil kecuali `narrate: true`.
 */
import { config } from '../config.js';
import { LLMClient } from '../ai/llm.js';
import { NARRATION_SYSTEM_PROMPT, verifyNarrationNumbers } from '../ai/specialists/runtime.js';

function compactMember(member) {
  const outputs = member.outputs || {};
  return {
    element: member.element,
    kind: member.design_kind || null,
    source_element_id: member.source_element_id || null,
    status: member.status,
    standard_reference: member.standard_reference || null,
    required_data: member.required_data || [],
    issues: (member.issues || []).slice(0, 4).map((issue) => ({ code: issue.code, severity: issue.severity, message: issue.message })),
    key_results: {
      flexure_utilization: outputs.flexure?.utilization ?? null,
      shear_utilization: outputs.shear?.utilization ?? null,
      axial_flexure_utilization: outputs.axial_flexure?.utilization ?? null,
      compression_utilization: outputs.compression?.utilization ?? null,
      combined_interaction: outputs.combined?.interaction ?? null,
      deflection_ok: outputs.deflection?.ok ?? outputs.serviceability?.ok ?? null,
      soil_ok: outputs.soil?.ok ?? null,
      ok: outputs.ok ?? null,
    },
  };
}

export function buildEngineeringNarrationFacts(result) {
  return {
    engine: 'engineering-pipeline',
    status: result.status,
    safety_note: 'Hasil bukan pernyataan aman atau memenuhi SNI; wajib ditinjau engineer.',
    stage_status: result.stage_status,
    building_model: {
      status: result.building_model?.status,
      summary: result.building_model?.summary,
      required_data: (result.building_model?.required_data || []).slice(0, 8),
    },
    coordination: {
      status: result.coordination?.status,
      counts: result.coordination?.counts,
      conflicts: (result.coordination?.conflicts || []).slice(0, 10).map((item) => ({ severity: item.severity, code: item.code, message: item.message })),
      required_data: (result.coordination?.required_data || []).slice(0, 8),
    },
    analysis: result.analysis ? {
      status: result.analysis.status,
      load_cases: result.analysis.analysis_input?.combination_plan?.load_cases || [],
      combinations_used: result.analysis.analysis_input?.combination_plan?.combinations_used || [],
      validation_status: result.analysis.validation?.status || null,
      solver_error: result.analysis.solver_error?.message || null,
    } : null,
    design: {
      status: result.design?.status || null,
      summary: result.design?.summary || null,
      members: (result.design?.members || []).slice(0, 8).map(compactMember),
    },
    drawings: result.drawings || null,
    cost: result.cost ? { status: result.cost.status, total: result.cost.total ?? null } : null,
    required_data: (result.required_data || []).slice(0, 10),
    failures: (result.failures || []).slice(0, 8),
    synchronization: result.synchronization,
  };
}

export async function explainEngineeringPipeline(result, { llm, timeoutMs } = {}) {
  const facts = buildEngineeringNarrationFacts(result);
  const client = llm || new LLMClient({ timeoutMs: timeoutMs ?? config.ai.narrationTimeoutMs });
  if (!llm && !client.configured) {
    return {
      status: 'skipped',
      narration: null,
      source_of_truth: false,
      error: 'LLM belum dikonfigurasi',
      note: 'Narasi AI opsional; seluruh angka hasil tetap berasal dari perhitungan deterministik.',
    };
  }
  try {
    const completion = await client.chat({
      messages: [
        { role: 'system', content: NARRATION_SYSTEM_PROMPT },
        { role: 'user', content: `Fakta hasil Engineering Engine (JSON):\n${JSON.stringify(facts)}\n\nJelaskan singkat untuk pengguna: status tahap, temuan penting, data yang kurang, dan batasan. Jangan menghitung ulang.` },
      ],
      temperature: config.ai.temperature,
      maxTokens: config.ai.narrationMaxTokens,
      timeoutMs: timeoutMs ?? config.ai.narrationTimeoutMs,
    });
    const narration = String(completion.message?.content || '').trim() || null;
    const verdict = verifyNarrationNumbers(narration, facts);
    return {
      status: narration ? 'ok' : 'empty',
      narration,
      source_of_truth: false,
      verified_numbers: verdict.ok,
      unverified_numbers: verdict.unverified,
      usage: completion.usage,
      model: client.model,
      note: 'Narasi AI hanya penjelasan; angka yang tidak ada di hasil perhitungan ditandai unverified dan tidak dipercaya.',
    };
  } catch (error) {
    return {
      status: 'failed',
      narration: null,
      source_of_truth: false,
      error: error?.message || 'LLM gagal',
      note: 'Kegagalan narasi AI tidak mengubah hasil perhitungan deterministik.',
    };
  }
}
