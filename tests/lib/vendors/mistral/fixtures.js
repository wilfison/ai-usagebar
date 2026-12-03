// Payloads from upstream src/mistral/types.rs and fetch.rs.
export const BUDGET = {
    vibe_budget: {usage_percentage: 0.0, initial_budget: 150.0, currency: 'USD', reset_at: '2026-12-01T00:00:00Z', payg_enabled: false},
    api_budget: {usage_percentage: 15.6, initial_budget: 15.0, currency: 'USD', reset_at: '2026-12-01T00:00:00Z', payg_enabled: false},
    usage_percentage: 15.6,
    initial_budget: 15.0,
    currency: 'USD',
    reset_at: '2026-12-01T00:00:00Z',
};
export const OTHER_BUDGET = {
    vibe_budget: {usage_percentage: 40.0, initial_budget: 100.0, currency: 'EUR', reset_at: '2026-12-01T00:00:00Z', payg_enabled: false},
    api_budget: {usage_percentage: 42.0, initial_budget: 20.0, currency: 'EUR', reset_at: '2026-12-01T00:00:00Z', payg_enabled: false},
};
export const SUBSCRIPTION = '{"plan_name":"EDU","payg_enabled":false,"vibe_payg_enabled":false,"enterprise":false}';

// A deep copy of BUDGET with `edit` applied.
export function budget(edit = b => b) {
    const b = JSON.parse(JSON.stringify(BUDGET));
    return JSON.stringify(edit(b) ?? b);
}
