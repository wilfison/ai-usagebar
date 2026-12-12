// Reading JSON of unknown shape. Pure.

export function isObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// The top-level object of a JSON text, or null for anything else.
export function parseJsonObject(text) {
    try {
        const v = JSON.parse(text);
        return isObject(v) ? v : null;
    } catch (_e) {
        return null;
    }
}
