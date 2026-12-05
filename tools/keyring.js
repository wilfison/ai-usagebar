// The keyring of the isolated headless session, from outside the shell (run
// by tools/headless.sh keyring, on that session's bus):
//   status | get KEY | set KEY VALUE | clear KEY | lock
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import system from 'system';

import {SecretStore} from '../lib/secret-store.js';

const [cmd, key, value] = ARGV;
const store = new SecretStore();
const loop = new GLib.MainLoop(null, false);
let code = 0;

async function main() {
    switch (cmd) {
    case 'status':
        return store.status();
    case 'get':
        return JSON.stringify(await store.lookup(key));
    case 'set':
        return String(await store.store(key, value));
    case 'clear':
        return String(await store.clear(key));
    case 'lock': {
        // Loads libsecret through the store, which promisifies what is used here.
        await store.status();
        const {default: Secret} = await import('gi://Secret');
        Gio._promisify(Secret.Service.prototype, 'lock', 'lock_finish');
        const service = await Secret.Service.get(Secret.ServiceFlags.LOAD_COLLECTIONS, null);
        const [n] = await service.lock(service.get_collections(), null);
        return `locked ${n}`;
    }
    default:
        throw new Error('usage: status | get KEY | set KEY VALUE | clear KEY | lock');
    }
}

main().then(out => print(out), e => {
    printerr(e.message);
    code = 1;
}).finally(() => loop.quit());
loop.run();
system.exit(code);
