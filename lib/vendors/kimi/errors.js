// Kimi takes a key or the Kimi Code login, so a missing credential names both. Pure.
import {NO_API_KEY} from '../../fetch-error.js';
import {vformat} from '../../format.js';

// The adapter's `errorTexts`, for both the error and the stale row.
export const ERROR_TEXTS = Object.freeze({
    // Translators: "Kimi Code" is a command line tool; %s is a command to run in a terminal.
    [NO_API_KEY]: (e, _) => vformat(_('No API key and no Kimi Code login: paste a key in the preferences or run %s to log in.'), `\`${e.loginCommand}\``),
});
