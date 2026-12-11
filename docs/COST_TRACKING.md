# Cost Tracking

Token dan biaya dicatat per agen dan per analisis. Untuk model lokal (LM Studio /
Ollama), biaya default `0`, tetapi jumlah token dan tool call tetap berguna untuk
mengukur efisiensi prompt.

## Lokasi data

- `agent_executions.tokens_input`, `tokens_output`, `cost`
- `analysis_results.cost_tracking` (JSON agregat)

Contoh:

```json
{
  "mode": "auto",
  "total_prompt_tokens": 960,
  "total_completion_tokens": 480,
  "total_cost": 0,
  "per_agent": {
    "house_planning": { "mode": "llm", "prompt_tokens": 240, "completion_tokens": 120, "tool_calls": 1 },
    "cost_estimation": { "mode": "llm", "prompt_tokens": 240, "completion_tokens": 120, "tool_calls": 1 }
  },
  "total_tool_calls": 4,
  "llm_disabled_after_error": false
}
```

## Rumus

```text
biaya = (prompt_tokens / 1.000.000 × AI_COST_INPUT_PER_1M)
      + (completion_tokens / 1.000.000 × AI_COST_OUTPUT_PER_1M)
```

Untuk API berbayar, isi misalnya:

```env
AI_COST_INPUT_PER_1M=0.15
AI_COST_OUTPUT_PER_1M=0.60
```

## Endpoint

```http
GET /api/analyses/:id/cost
```

## Optimasi biaya

- Gunakan `AGENT_MODE=deterministic` untuk demo tanpa memanggil model.
- Batasi `AI_MAX_TOKENS` dan `AI_MAX_STEPS`.
- Circuit breaker menghentikan pemanggilan LLM berikutnya setelah satu kegagalan.
- Data fakta proyek dikirim sebagai JSON ringkas, bukan percakapan panjang.
