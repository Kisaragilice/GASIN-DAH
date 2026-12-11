import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-rumah-tumbuh';
process.env.UPLOAD_DIR = './tmp-test-uploads';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.AI_API_KEY = 'test';

const { createApp } = await import('../src/server.js');
const { createAnalysis, runAnalysis } = await import('../src/ai/orchestrator.js');
const { closeDb, getDb } = await import('../src/db.js');

let server;
let base;

async function request(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json();
  return { status: response.status, body: json };
}

async function loginDemo() {
  const result = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'demo@rumahtumbuh.ai', password: 'demo123' },
  });
  assert.equal(result.status, 200);
  return result.body.data.token;
}

async function createProject(token, overrides = {}) {
  const result = await request('/api/projects', {
    method: 'POST',
    token,
    body: {
      name: `Proyek Test ${Date.now()}`,
      location: 'Bogor, Jawa Barat',
      budget_limit: 450000000,
      land_info: { length: 12, width: 10, area: 120, location: 'Bogor, Jawa Barat' },
      building_requirements: { floors: 2, bedrooms: 3, bathrooms: 2, style: 'Minimalis' },
      ...overrides,
    },
  });
  assert.equal(result.status, 201);
  return result.body.data;
}

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDb();
});

test('health check dan auth guard', async () => {
  const health = await request('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.data.database, 'ok');

  const unauthorized = await request('/api/projects');
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.body.error.code, 'UNAUTHORIZED');
});

test('alur lengkap: login, proyek, wizard, analisis deterministik, approval, budget, timeline', async () => {
  const token = await loginDemo();

  const project = await createProject(token, {
    budget_limit: 200000000,
    building_requirements: { floors: 2, bedrooms: 3, bathrooms: 1, ventilation_ratio: 0.08 },
  });

  const step = await request(`/api/projects/${project.id}/step1`, {
    method: 'POST',
    token,
    body: { length: 12, width: 10, location: 'Bogor, Jawa Barat', floors: 2 },
  });
  assert.equal(step.status, 200);

  const analysisResponse = await request(`/api/projects/${project.id}/analyze?wait=1`, {
    method: 'POST',
    token,
    body: { mode: 'deterministic', wait: true },
  });
  assert.equal(analysisResponse.status, 200);

  const analysis = analysisResponse.body.data;
  assert.equal(analysis.agents.length, 4);
  assert.ok(analysis.tool_calls.length >= 20, 'tool calls harus tercatat');
  assert.ok(analysis.rab_estimate.total_estimate > 0);
  assert.ok(analysis.timeline.phases.length >= 4);
  assert.equal(analysis.status, 'waiting_approval');
  assert.ok(analysis.approvals.length >= 1);

  const budget = await request(`/api/projects/${project.id}/budget`, { token });
  assert.equal(budget.status, 200);
  assert.equal(budget.body.data.over_budget, true);

  for (const approval of analysis.approvals) {
    const decision = await request(`/api/analyses/${analysis.id}/approvals/${approval.id}/decision`, {
      method: 'POST',
      token,
      body: { selected_option: 'approve' },
    });
    assert.equal(decision.status, 200);
  }

  const detail = await request(`/api/analyses/${analysis.id}`, { token });
  assert.equal(detail.body.data.status, 'approved');

  const timeline = await request(`/api/projects/${project.id}/timeline/update`, {
    method: 'POST',
    token,
    body: { progress: 70 },
  });
  assert.equal(timeline.status, 200);
  assert.equal(timeline.body.data.timeline.progress, 70);

  const notifications = await request('/api/notifications', { token });
  assert.ok(notifications.body.data.items.length >= 1);

  const dashboard = await request('/api/dashboard', { token });
  assert.equal(dashboard.status, 200);
  assert.ok(dashboard.body.data.projects >= 1);
  assert.ok(dashboard.body.data.analyses >= 1);
  assert.ok(dashboard.body.data.total_budget >= 200000000);
  assert.ok(dashboard.body.data.avg_progress >= 0);
  assert.ok(dashboard.body.data.latest_project_id);
  assert.equal(typeof dashboard.body.data.unread_notifications, 'number');
});

test('liveness check tersedia untuk Docker healthcheck', async () => {
  const live = await request('/api/live');
  assert.equal(live.status, 200);
  assert.equal(live.body.data.status, 'ok');
});

test('validasi input mengembalikan 422', async () => {
  const token = await loginDemo();
  const result = await request('/api/projects', {
    method: 'POST',
    token,
    body: { name: 'x' }, // terlalu pendek
  });
  assert.equal(result.status, 422);
  assert.equal(result.body.error.code, 'VALIDATION_ERROR');
  assert.ok(Array.isArray(result.body.error.details));
});

test('loop tool calling LLM teruji dengan mock client', async () => {
  const token = await loginDemo();
  const project = await createProject(token);
  const created = createAnalysis(project.id, 'auto');

  const finals = {
    'House Planning Agent': {
      zonations: [{ id: 'zone-1', name: 'Kompak Vertikal', area: '132 m2', suitability: 0.9 }],
      recommended_zone_id: 'zone-1', building_area: 132,
      feasibility: { status: 'FEASIBLE', kdb: 0.55 },
      recommendations: ['Zonasi memenuhi KDB'], phases: ['persiapan', 'struktur', 'fasing', 'finishing'], confidence: 0.9,
    },
    'Cost Estimation Agent': {
      total_estimate: 300000000,
      breakdown: { struktur: 100000000, finishing: 120000000, atap: 30000000, mep: 20000000, kontingensi: 30000000 },
      items: [], assumptions: ['mock'], confidence: 0.88, building_area: 132,
    },
    'Budget Optimization Agent': {
      potential_savings: 10000000, savings_pct: 3.3, suggestions: [],
      supplier_comparison: [], roi: { roi_percent: 100 }, confidence: 0.8,
    },
    'Quality Assurance Agent': {
      compliance_status: 'PASSED', quality_score: 0.9, issues: [], checks: [], risks: [],
      recommendations: ['QA lolos'], confidence: 0.9,
    },
  };
  const toolArgs = {
    calculateArea: { length: 12, width: 10 },
    calculateMaterialQuantity: { building_area: 100 },
    compareSupplierPrices: { material: 'Semen Portland 50 kg' },
    validateSpecifications: { building_area: 100 },
  };

  const fakeLlm = {
    calls: 0,
    async chat({ messages, tools }) {
      this.calls += 1;
      const system = messages[0]?.content || '';
      const agent = Object.keys(finals).find((name) => system.includes(name)) || 'House Planning Agent';
      const hasToolResult = messages.some((message) => message.role === 'tool');

      if (!hasToolResult && tools?.length) {
        const name = tools[0].function.name;
        return {
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [{
              id: `call_${this.calls}`,
              type: 'function',
              function: { name, arguments: JSON.stringify(toolArgs[name] || {}) },
            }],
          },
          toolCalls: [{
            id: `call_${this.calls}`,
            type: 'function',
            function: { name, arguments: JSON.stringify(toolArgs[name] || {}) },
          }],
          usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
        };
      }

      return {
        message: { role: 'assistant', content: JSON.stringify(finals[agent]) },
        toolCalls: [],
        usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
      };
    },
  };

  const detail = await runAnalysis({ analysisId: created.id, mode: 'auto', llm: fakeLlm });
  assert.equal(detail.status, 'completed');
  assert.equal(detail.agents.length, 4);
  assert.ok(detail.agents.every((agent) => agent.mode === 'llm'));
  assert.equal(detail.tool_calls.length, 4);
  assert.equal(detail.cost_tracking.total_prompt_tokens, 800);
  assert.equal(detail.cost_tracking.total_completion_tokens, 400);
  assert.equal(fakeLlm.calls, 8); // 4 agen x (tool call + jawaban final)
});

test('output LLM tidak valid jatuh ke fallback deterministik', async () => {
  const token = await loginDemo();
  const project = await createProject(token);
  const created = createAnalysis(project.id, 'auto');

  const brokenLlm = {
    calls: 0,
    async chat() {
      this.calls += 1;
      return {
        message: { role: 'assistant', content: '{"unexpected": true}' },
        toolCalls: [],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      };
    },
  };

  const detail = await runAnalysis({ analysisId: created.id, mode: 'auto', llm: brokenLlm });
  assert.equal(detail.status !== 'failed', true);
  assert.equal(detail.agents.length, 4);
  assert.ok(detail.agents.every((agent) => agent.mode === 'deterministic'));
  assert.ok(detail.agents[0].error.includes('skema minimum'));
  assert.equal(brokenLlm.calls, 1, 'circuit breaker menghentikan panggilan LLM berikutnya');
  assert.ok(detail.rab_estimate.total_estimate > 0);
});
