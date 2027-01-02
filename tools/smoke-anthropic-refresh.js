import system from 'system';
import GLib from 'gi://GLib';

import {
    defaultCredsPath,
    readCreds,
    needsRefresh,
    refresh,
    applyRefresh,
    writeBack,
} from '../lib/oauth/anthropic.js';
import {NOT_LOGGED_IN} from '../lib/fetch-error.js';
import {request, disposeSession} from '../lib/http.js';
import {credsPlanLabel} from '../lib/vendors/anthropic/parser.js';

const EXIT = {
    ok: 0,
    generic: 1,
    enoent: 2,
    transport: 3,
    http: 4,
    schema: 5,
    io: 6,
};

function parseArgs(argv) {
    const out = {force: false, path: null};
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--force') {
            out.force = true;
        } else if (a === '--path') {
            out.path = argv[++i];
            if (out.path === undefined)
                throw new Error('--path requires a value');
        } else if (a === '--help' || a === '-h') {
            out.help = true;
        } else {
            throw new Error(`unknown argument: ${a}`);
        }
    }
    return out;
}

function printHelp() {
    print('Usage: gjs -m tools/smoke-anthropic-refresh.js [--force] [--path PATH]');
    print('  --force       skip needsRefresh and POST a refresh, then writeBack');
    print('  --path PATH   override default ~/.claude/.credentials.json');
}

async function topLevelKeys(path) {
    try {
        const {raw} = await readCreds(path);
        return Object.keys(raw).sort();
    } catch (_) {
        return [];
    }
}

function nowSecs() {
    return Math.trunc(GLib.get_real_time() / 1_000_000);
}

const FAILURE_TEXT = {
    transport: r => `TRANSPORT: ${r.message}`,
    http: r => `HTTP ${r.status}: ${r.body}`,
    schema: r => `SCHEMA: ${r.message}`,
};

function reportRefreshFailure(result) {
    const text = FAILURE_TEXT[result.kind];
    print(text ? text(result) : `UNKNOWN failure kind: ${JSON.stringify(result)}`);
    return text ? EXIT[result.kind] : EXIT.generic;
}

// Rotates the real token: the pair on disk is replaced.
async function forceRefresh(path, oauth) {
    const before = await topLevelKeys(path);
    print(`top-level keys before: ${JSON.stringify(before)}`);

    let result;
    try {
        result = await refresh(request, oauth.refreshToken);
    } catch (e) {
        print(`error: refresh threw: ${e?.message ?? e}`);
        return EXIT.generic;
    } finally {
        disposeSession();
    }

    if (!result.ok)
        return reportRefreshFailure(result);

    applyRefresh(oauth, result, Date.now());
    const writeResult = await writeBack(path, oauth);
    if (!writeResult.ok) {
        print(`IO: ${writeResult.message}`);
        return EXIT.io;
    }

    const after = await topLevelKeys(path);
    print(`top-level keys after:  ${JSON.stringify(after)}`);
    print('refresh + writeBack: OK');
    return EXIT.ok;
}

async function main() {
    let args;
    try {
        args = parseArgs(system.programArgs);
    } catch (e) {
        print(`error: ${e.message}`);
        printHelp();
        return EXIT.generic;
    }
    if (args.help) {
        printHelp();
        return EXIT.ok;
    }

    const path = args.path ?? defaultCredsPath();
    print(`creds path: ${path}`);

    let oauth;
    try {
        ({oauth} = await readCreds(path));
    } catch (e) {
        if (e?.code === NOT_LOGGED_IN) {
            print(`ENOENT: ${path} not found. Run \`claude\` to authenticate.`);
            return EXIT.enoent;
        }
        print(`error: ${e?.message ?? e}`);
        return EXIT.generic;
    }

    const label = credsPlanLabel(oauth);
    const expiresAtSecs = Math.trunc(oauth.expiresAtMs / 1000);
    const deltaSecs = expiresAtSecs - nowSecs();
    print(`plan: ${label}`);
    print(`expiresAtMs: ${oauth.expiresAtMs} (in ${deltaSecs}s)`);

    const need = needsRefresh(expiresAtSecs, nowSecs());
    print(`needsRefresh: ${need}`);

    return args.force ? forceRefresh(path, oauth) : EXIT.ok;
}

const loop = GLib.MainLoop.new(null, false);
let code = EXIT.generic;
main().then(c => { code = c; }, e => printerr(`error: ${e?.message ?? e}`)).finally(() => loop.quit());
loop.run();
system.exit(code);
