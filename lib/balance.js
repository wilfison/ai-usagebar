// Prepaid-balance tanks: a vendor that reports only money left has no
// denominator, so the user may state one (`<vendor>-display-limit`). A port
// of the upstream src/balance.rs, without its `headline` choice.

const positive = x => typeof x === 'number' && Number.isFinite(x) && x > 0;

// The API's own limit wins; the user's tank is only a fallback.
export function denominator(apiLimit, displayLimit) {
    if (positive(apiLimit))
        return apiLimit;
    if (positive(displayLimit))
        return displayLimit;
    return null;
}

export function consumedPct(balance, limit) {
    if (!positive(limit) || typeof balance !== 'number' || Number.isNaN(balance))
        return null;
    const pct = Math.round((limit - balance) / limit * 100);
    return Math.max(0, Math.min(100, pct));
}

// The snapshot with `tank: {limit, pct}` when a tank applies, else without
// one. Applied at display time, never cached, so a changed tank needs no fetch.
export function withTank(snapshot, displayLimit, apiLimit = null) {
    const {tank: _old, ...rest} = snapshot;
    const limit = denominator(apiLimit, displayLimit);
    const pct = limit === null ? null : consumedPct(snapshot.balance, limit);
    return pct === null ? rest : {...rest, tank: {limit, pct}};
}
