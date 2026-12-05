import system from 'system';

import {
    parseRemains, consumedPct, remainsUrl, isAuthFailure, envelopeStatus,
    codec, placeholders, notifyRows, peakUsage,
    INTERVAL_FALLBACK_MS, WEEKLY_FALLBACK_MS, PLAN_LABEL,
} from '../../../../lib/vendors/minimax/parser.js';
import {keyTarget} from '../../../../lib/vendors/parse-common.js';
import {describe, it, assertEqual, assertThrows, summary} from '../../../_assert.js';
import {LIVE_BODY, GENERAL_ONLY} from './fixtures.js';
import {renderCtx} from '../../../../lib/vendors/section-common.js';

const H = 3600 * 1000;

describe('parseRemains', () => {
    it('inverts the remaining percent into consumed', () => {
        const s = parseRemains(LIVE_BODY);
        assertEqual(s.session.utilizationPct, 1);
        assertEqual(s.weekly.utilizationPct, 20);
        assertEqual(s.videoSession.utilizationPct, 0);
        assertEqual(s.plan, PLAN_LABEL);
    });
    it('takes the window length from the row, not a constant', () => {
        const s = parseRemains(LIVE_BODY);
        assertEqual(s.session.windowMs, 5 * H);
        assertEqual(s.weekly.windowMs, 7 * 24 * H);
        assertEqual(s.videoSession.windowMs, 24 * H);
    });
    it('the reset is end_time in milliseconds', () => {
        assertEqual(parseRemains(LIVE_BODY).session.resetsAt.getTime(), 1785182400000);
    });
    it('the video bucket is optional', () => {
        const s = parseRemains(GENERAL_ONLY);
        assertEqual(s.session.utilizationPct, 60);
        assertEqual(s.weekly.utilizationPct, 45);
        assertEqual(s.videoSession, null);
        assertEqual(s.videoWeekly, null);
    });
    it('without general, the first non-video row is used', () => {
        assertEqual(parseRemains(GENERAL_ONLY.replace('"general"', '"text"')).session.utilizationPct, 60);
    });
    it('a video-only answer is an error, never 0%', () => {
        assertThrows(() => parseRemains(`{"model_remains":[{"start_time":1,"end_time":2,"model_name":"video",
            "current_interval_remaining_percent":100,"weekly_start_time":1,"weekly_end_time":2,
            "current_weekly_remaining_percent":100}],"base_resp":{"status_code":0}}`));
    });
    it('degenerate bounds fall back to a positive window and no reset', () => {
        const s = parseRemains(`{"model_remains":[{"start_time":0,"end_time":0,"model_name":"general",
            "current_interval_remaining_percent":100,"weekly_start_time":0,"weekly_end_time":0,
            "current_weekly_remaining_percent":100}],"base_resp":{"status_code":0}}`);
        assertEqual(s.session.windowMs, INTERVAL_FALLBACK_MS);
        assertEqual(s.weekly.windowMs, WEEKLY_FALLBACK_MS);
        assertEqual(s.session.resetsAt, null);
    });
    it('an in-band failure is rejected without its message', () => {
        let msg = '';
        try {
            parseRemains('{"base_resp":{"status_code":9001,"status_msg":"secret request detail"}}');
        } catch (e) {
            msg = e.message;
        }
        assertEqual(msg.includes('9001'), true);
        assertEqual(msg.includes('secret'), false);
    });
    it('1004 and 2049 are auth failures', () => {
        assertEqual(isAuthFailure(envelopeStatus('{"base_resp":{"status_code":1004,"status_msg":"login fail"}}')), true);
        assertEqual(isAuthFailure(envelopeStatus('{"base_resp":{"status_code":2049,"status_msg":"invalid api key"}}')), true);
        assertEqual(isAuthFailure(envelopeStatus(LIVE_BODY)), false);
        assertEqual(envelopeStatus('not json'), null);
    });
    it('clamps out-of-range percentages', () => {
        assertEqual(consumedPct(150), 0);
        assertEqual(consumedPct(-5), 100);
    });
});

describe('regions', () => {
    it('global is api.minimax.io, cn api.minimaxi.com', () => {
        assertEqual(remainsUrl('global'), 'https://api.minimax.io/v1/token_plan/remains');
        assertEqual(remainsUrl('cn'), 'https://api.minimaxi.com/v1/token_plan/remains');
        assertEqual(remainsUrl(''), 'https://api.minimax.io/v1/token_plan/remains');
    });
});

describe('cache', () => {
    const T = keyTarget(remainsUrl('global'), 'key-a');
    it('round-trips windows with reset and duration', () => {
        const s = parseRemains(LIVE_BODY);
        const back = codec.decode(codec.encode(s, T), T);
        assertEqual(back.session.resetsAt.getTime(), s.session.resetsAt.getTime());
        assertEqual(back.videoSession.windowMs, 24 * H);
    });
    it('never stores the key', () => {
        assertEqual(codec.encode(parseRemains(LIVE_BODY), T).includes('key-a'), false);
    });
    it('rejects another instance or another key', () => {
        const text = codec.encode(parseRemains(LIVE_BODY), T);
        assertThrows(() => codec.decode(text, keyTarget(remainsUrl('cn'), 'key-a')));
        assertThrows(() => codec.decode(text, keyTarget(remainsUrl('global'), 'key-b')));
    });
    it('rejects a non-positive window duration', () => {
        const s = parseRemains(LIVE_BODY);
        assertThrows(() => codec.decode(codec.encode({...s, session: {...s.session, windowMs: 0}}, T), T));
    });
});

describe('placeholders', () => {
    const now = new Date(1785182400000 - 2.5 * H);
    it('fills the shared and own window tokens', () => {
        const m = placeholders(parseRemains(LIVE_BODY), renderCtx({now}));
        assertEqual(m.get('session_pct'), '1');
        assertEqual(m.get('session_elapsed'), '50');
        assertEqual(m.get('weekly_pct'), '20');
        assertEqual(m.get('mnx_session_pct'), '1');
        assertEqual(m.get('mnx_weekly_pct'), '20');
        assertEqual(m.get('mnx_video_pct'), '0');
        assertEqual(m.get('mnx_video_weekly_pct'), '0');
        assertEqual(m.get('plan'), 'MiniMax Token Plan');
        assertEqual(typeof m.get('mnx_session_pace_indicator'), 'string');
    });
    it('a missing video bucket leaves its tokens empty', () => {
        const m = placeholders(parseRemains(GENERAL_ONLY), renderCtx({now}));
        assertEqual(m.get('mnx_video_pct'), '');
        assertEqual(m.get('mnx_video_weekly_reset'), '');
    });
});

describe('notifyRows / peak', () => {
    it('every window with a reset', () => {
        assertEqual(notifyRows(parseRemains(LIVE_BODY), renderCtx()).map(r => r.key).join(','), 'session,weekly,videoSession,videoWeekly');
        assertEqual(notifyRows(parseRemains(GENERAL_ONLY), renderCtx()).map(r => r.percent).join(','), '60,45');
    });
    it('the peak is the busier general window', () => {
        assertEqual(peakUsage(parseRemains(GENERAL_ONLY)).percent, 60);
    });
});

system.exit(summary());
