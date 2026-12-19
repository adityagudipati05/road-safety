/** Plain-JS API client with lightweight runtime shape validation (no TypeScript). */

const BASE = '/api';

function assertObject(data, context) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(`Invalid API object payload for ${context}`);
  }
  return data;
}

function assertKeys(obj, keys, context) {
  assertObject(obj, context);
  for (const k of keys) {
    if (!(k in obj)) {
      throw new Error(`Missing key "${k}" in ${context} response`);
    }
  }
  return obj;
}

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    const msg = await res.text();
    const err = new Error(`API ${res.status} (${path}): ${msg}`);
    err.status = res.status;
    err.body = msg;
    throw err;
  }
  return res.json();
}

export const api = {
  async getHealth() {
    return assertKeys(await request('/health'), ['status', 'data_provenance'], 'health');
  },
  async getDataProvenance() {
    return assertObject(await request('/data_provenance'), 'data_provenance');
  },
  async getRegistry(section = null) {
    const q = section ? `?section=${encodeURIComponent(section)}` : '';
    return assertKeys(await request(`/registry${q}`), ['sections', 'fields'], 'registry');
  },

  // ── Chatbot & Active Case Lifecycle ──
  async sendChat({ sessionId = null, message, language = null, useLlm = true }) {
    return assertKeys(
      await request('/chat', {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionId, message, language, use_llm: useLlm }),
      }),
      ['session_id', 'active_case_id', 'intent', 'case', 'assistant_text', 'next_questions'],
      'chat'
    );
  },
  async getSession(sessionId) {
    return assertKeys(await request(`/session/${encodeURIComponent(sessionId)}`), ['session_id', 'cases'], 'session');
  },
  async deleteSession(sessionId) {
    return assertObject(await request(`/session/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }), 'delete_session');
  },
  async getSessionCases(sessionId) {
    return assertKeys(await request(`/session/${encodeURIComponent(sessionId)}/cases`), ['cases'], 'session_cases');
  },
  async createCase({ sessionId = null, label = null, fields = {}, conditionsForSeverity = {}, segments = [], language = 'en' }) {
    return assertKeys(
      await request('/case', {
        method: 'POST',
        body: JSON.stringify({
          session_id: sessionId,
          label,
          fields,
          conditions_for_severity: conditionsForSeverity,
          segments,
          language,
        }),
      }),
      ['session_id', 'case_id', 'case'],
      'create_case'
    );
  },
  async patchCase(caseId, { fields = {}, conditionsForSeverity = {}, acceptAllConditionsMarginal = null, label = null }) {
    const body = { fields, conditions_for_severity: conditionsForSeverity, label };
    if (acceptAllConditionsMarginal !== null) body.accept_all_conditions_marginal = acceptAllConditionsMarginal;
    return assertKeys(
      await request(`/case/${encodeURIComponent(caseId)}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
      ['case_id', 'case'],
      'patch_case'
    );
  },
  async scoreCase(caseId) {
    return assertKeys(await request(`/case/${encodeURIComponent(caseId)}/score`, { method: 'POST' }), ['scored', 'readiness'], 'score_case');
  },
  async getCaseReadiness(caseId) {
    return assertKeys(await request(`/case/${encodeURIComponent(caseId)}/readiness`), ['tabs', 'intake'], 'case_readiness');
  },
  async getCaseIntake(caseId) {
    return assertKeys(await request(`/case/${encodeURIComponent(caseId)}/intake`), ['sections', 'overall_pct'], 'case_intake');
  },
  async getCaseTwin(caseId) {
    return assertKeys(await request(`/case/${encodeURIComponent(caseId)}/twin`), ['status', 'twin'], 'case_twin');
  },
  async getCaseShap(caseId) {
    return assertKeys(await request(`/case/${encodeURIComponent(caseId)}/shap`), ['status', 'top_features'], 'case_shap');
  },
  async getCaseComparables(caseId) {
    return assertKeys(await request(`/case/${encodeURIComponent(caseId)}/comparables`), ['status', 'n'], 'case_comparables');
  },
  async getCaseStudPlan(caseId, { mode = 'dry', vehicle = 'car' } = {}) {
    const q = new URLSearchParams({ mode, vehicle });
    return assertObject(await request(`/case/${encodeURIComponent(caseId)}/stud_plan?${q}`), 'case_stud_plan');
  },
  async getCaseDecelLadder(caseId, { approach, vehicle = 'car', mode = 'dry', night = false } = {}) {
    const q = new URLSearchParams({ vehicle, mode, night: String(night) });
    if (approach != null) q.set('approach', String(approach));
    return assertObject(await request(`/case/${encodeURIComponent(caseId)}/decel_ladder?${q}`), 'case_decel_ladder');
  },
  async getCaseSurface(caseId, budgetTier = 'moderate', useLlm = false) {
    return assertObject(
      await request(`/case/${encodeURIComponent(caseId)}/surface?budget_tier=${budgetTier}&use_llm=${String(useLlm)}`),
      'case_surface'
    );
  },
  async getCaseDefects(caseId) {
    return assertObject(await request(`/case/${encodeURIComponent(caseId)}/defects`), 'case_defects');
  },
  async getCaseWorkOrder(caseId) {
    return assertKeys(await request(`/case/${encodeURIComponent(caseId)}/work_order`), ['line_items', 'total_cost_inr'], 'case_work_order');
  },
  async getCaseSeverity(caseId, params = {}) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v != null && v !== '') q.set(k, String(v));
    }
    return assertObject(await request(`/case/${encodeURIComponent(caseId)}/severity?${q}`), 'case_severity');
  },
  async runCaseWhatIf(caseId, edits) {
    return assertKeys(
      await request(`/case/${encodeURIComponent(caseId)}/whatif`, { method: 'POST', body: JSON.stringify(edits) }),
      ['before', 'after_config_authoritative', 'after_model_rescore'],
      'case_whatif'
    );
  },
  async runSessionBudget(sessionId, payload) {
    return assertObject(
      await request(`/session/${encodeURIComponent(sessionId)}/budget`, { method: 'POST', body: JSON.stringify(payload) }),
      'session_budget'
    );
  },
  async replaceCaseSegments(caseId, segments) {
    return assertObject(
      await request(`/case/${encodeURIComponent(caseId)}/segments`, { method: 'POST', body: JSON.stringify(segments) }),
      'case_segments'
    );
  },
  async getCaseSimulation(caseId, params = {}) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
    }
    const qs = q.toString();
    return assertKeys(
      await request(`/case/${encodeURIComponent(caseId)}/simulation${qs ? `?${qs}` : ''}`),
      ['status', 'world', 'sections', 'scenario', 'reference_run'],
      'case_simulation'
    );
  },
  async runCaseSimulation(caseId, payload = {}) {
    return assertKeys(
      await request(`/case/${encodeURIComponent(caseId)}/simulation/run`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
      ['summary', 'events'],
      'run_case_simulation'
    );
  },

  // ── Shared Model Lab / Config Endpoints ──
  async predictSeverity(payload) {
    return assertKeys(await request('/severity', { method: 'POST', body: JSON.stringify(payload) }), ['prob_fatal_or_serious'], 'severity');
  },
  async getModelComparison() {
    return assertKeys(await request('/models/comparison'), ['table', 'caption'], 'model_comparison');
  },
  async getTrainingCurve() {
    return assertKeys(await request('/models/training_curve'), ['epochs', 'early_stopping_epoch'], 'training_curve');
  },
  async getShapGlobal() {
    return assertKeys(await request('/models/shap_global'), ['top_features', 'by_group'], 'shap_global');
  },
  async retrainModel() {
    return assertKeys(await request('/retrain', { method: 'POST' }), ['version', 'promoted'], 'retrain');
  },
  async getLocalOverrides() {
    return assertKeys(await request('/local_overrides'), ['village_peak_windows'], 'local_overrides');
  },
  async saveLocalOverrides(payload) {
    return assertKeys(
      await request('/local_overrides', { method: 'PUT', body: JSON.stringify(payload) }),
      ['village_peak_windows'],
      'save_local_overrides'
    );
  },
  async getAssumptions() {
    return assertKeys(await request('/assumptions'), ['fixes', 'safespeed', 'surfaces'], 'assumptions');
  },

  // ── Training Data Explorer (only in Model Lab -> Explorer) ──
  async getExplorerSummary({ state = 'ALL', roadClass = 'ALL', mode = 'dry' } = {}) {
    const q = new URLSearchParams({ state, road_class: roadClass, mode });
    return assertKeys(
      await request(`/explorer/summary?${q}`),
      ['stretches_scanned', 'high_risk_count', 'est_cost_to_treat_inr', 'risk_strip'],
      'explorer_summary'
    );
  },
  async getExplorerStretches({
    state = 'ALL',
    roadClass = 'ALL',
    mode = 'dry',
    sort = 'risk',
    search = '',
    vruOnly = false,
    fogOnly = false,
    monsoonTrapsOnly = false,
    limit = 100,
    offset = 0,
  } = {}) {
    const q = new URLSearchParams({
      state,
      road_class: roadClass,
      mode,
      sort,
      search,
      vru_only: String(vruOnly),
      fog_only: String(fogOnly),
      monsoon_traps_only: String(monsoonTrapsOnly),
      limit: String(limit),
      offset: String(offset),
    });
    return assertKeys(await request(`/explorer/stretches?${q}`), ['items', 'total'], 'explorer_stretches');
  },
  async getExplorerStretch(id) {
    return assertKeys(await request(`/explorer/stretch/${encodeURIComponent(id)}`), ['stretch_id', 'road', 'risk'], 'explorer_stretch');
  },
  async getExplorerChart(name, { state = 'ALL', roadClass = 'ALL', mode = 'dry' } = {}) {
    const q = new URLSearchParams({ state, road_class: roadClass, mode });
    return assertKeys(await request(`/explorer/charts/${name}?${q}`), ['items', 'caption'], `explorer_chart:${name}`);
  },
  async getExplorerFollowup(id) {
    return assertObject(await request(`/explorer/followup/${encodeURIComponent(id)}`), 'explorer_followup');
  },
};
