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
    throw new Error(`API ${res.status} (${path}): ${msg}`);
  }
  return res.json();
}

export const api = {
  async getHealth() {
    return assertKeys(await request('/health'), ['status', 'stretches_count'], 'health');
  },
  async getSummary({ state = 'ALL', roadClass = 'ALL', mode = 'dry' } = {}) {
    const q = new URLSearchParams({ state, road_class: roadClass, mode });
    return assertKeys(
      await request(`/summary?${q}`),
      ['stretches_scanned', 'high_risk_count', 'est_cost_to_treat_inr', 'risk_strip'],
      'summary'
    );
  },
  async getStretches({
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
    return assertKeys(await request(`/stretches?${q}`), ['items', 'total'], 'stretches');
  },
  async getStretch(id) {
    return assertKeys(
      await request(`/stretch/${encodeURIComponent(id)}`),
      ['stretch_id', 'road', 'risk', 'fixes', 'safe_speed', 'stud_plan', 'decel_ladder'],
      'stretch'
    );
  },
  async getStretchShap(id) {
    return assertKeys(await request(`/stretch/${encodeURIComponent(id)}/shap`), ['top_features'], 'shap');
  },
  async runWhatIf(id, edits) {
    return assertKeys(
      await request(`/stretch/${encodeURIComponent(id)}/whatif`, {
        method: 'POST',
        body: JSON.stringify(edits),
      }),
      ['before', 'after_config_authoritative', 'after_model_rescore'],
      'whatif'
    );
  },
  async getChart(name, { state = 'ALL', roadClass = 'ALL', mode = 'dry' } = {}) {
    const q = new URLSearchParams({ state, road_class: roadClass, mode });
    return assertKeys(await request(`/charts/${name}?${q}`), ['items', 'caption'], `chart:${name}`);
  },
  async runBudget(payload) {
    return assertKeys(
      await request('/budget', { method: 'POST', body: JSON.stringify(payload) }),
      ['selected_stretches', 'budget_split', 'scatter', 'caption'],
      'budget'
    );
  },
  async getWorkOrder(id) {
    return assertKeys(await request(`/stretch/${encodeURIComponent(id)}/work_order`), ['line_items', 'total_cost_inr'], 'work_order');
  },
  async getDecelLadder(id, { approach, vehicle = 'car', mode = 'dry', night = false } = {}) {
    const q = new URLSearchParams({ vehicle, mode, night: String(night) });
    if (approach != null) q.set('approach', String(approach));
    return assertKeys(await request(`/stretch/${encodeURIComponent(id)}/decel_ladder?${q}`), ['ladder', 'safe_speed'], 'decel_ladder');
  },
  async getStudPlan(id, { mode = 'dry', vehicle = 'car' } = {}) {
    const q = new URLSearchParams({ mode, vehicle });
    return assertKeys(await request(`/stretch/${encodeURIComponent(id)}/stud_plan?${q}`), ['stud_count', 'stopping_by_vehicle'], 'stud_plan');
  },
  async getSurface(id, budgetTier = 'moderate', useLlm = false) {
    return assertKeys(
      await request(`/surface/${encodeURIComponent(id)}?budget_tier=${budgetTier}&use_llm=${String(useLlm)}`),
      ['shortlist', 'rules_fired', 'explanation'],
      'surface'
    );
  },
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
  async getFollowup(id) {
    return assertObject(await request(`/followup/${encodeURIComponent(id)}`), 'followup');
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
};
