// FNV-1a of an API key, for a cache target: identifies the account without
// ever storing the key.
export function keyFingerprint(key) {
    let h = 0x811c9dc5;
    for (const ch of String(key)) {
        h ^= ch.codePointAt(0);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
}
