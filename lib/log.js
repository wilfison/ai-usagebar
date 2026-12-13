// A rejected promise must never escape into a timeout callback or the event loop.
export function warnOnFailure(what) {
    return e => console.warn(`ai-usagebar: ${what} failed: ${e}`);
}
