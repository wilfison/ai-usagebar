import {Severity, severityFor} from './severity.js';

// The moods of the mascot: each names icons/mascot-<mood>.svg, the colour one,
// and icons/mascot-<mood>-symbolic.svg.
export const Mood = Object.freeze({
    HAPPY: 'happy',
    SUSPICIOUS: 'suspicious',
    ANGRY: 'angry',
    SPARKING: 'sparking',
    BROKEN: 'broken',
});

const BY_SEVERITY = {
    [Severity.LOW]: Mood.HAPPY,
    [Severity.MID]: Mood.SUSPICIOUS,
    [Severity.HIGH]: Mood.ANGRY,
    [Severity.CRITICAL]: Mood.SPARKING,
};

// The severity bands, except that only a used up quota breaks the mascot.
export function moodFor(pct) {
    return pct >= 100 ? Mood.BROKEN : BY_SEVERITY[severityFor(pct)];
}

export function mascotIconName(mood, {symbolic = false} = {}) {
    return `mascot-${mood}${symbolic ? '-symbolic' : ''}`;
}

// The mood of one vendor's FetchResult: the band its panel label is coloured
// by, or broken with a window used up. Null without a reading, so a failure
// is never drawn as a used up quota.
export function resultMood(res, adapter) {
    if (!res?.ok)
        return null;
    if ((adapter.peakUsage(res.snapshot).percent ?? 0) >= 100)
        return Mood.BROKEN;
    return BY_SEVERITY[adapter.severity(res.snapshot)];
}

const WORST_FIRST = Object.values(Mood).reverse();

// The mood nearest to the limit among `moods`, leaving out the null ones;
// null when none is left.
export function worstMood(moods) {
    return WORST_FIRST.find(mood => moods.includes(mood)) ?? null;
}
