// Apart from lib/mood.js, which the preferences process and the notifications
// import without the adapter registry.
import {resultMood, worstMood} from './mood.js';
import {getAdapter} from './vendors/registry.js';

// The mascot's mood for the vendors `ids` as a Controller shows them: the one
// nearest to its limit, or null while none has a reading.
export function shownMood(controller, ids) {
    return worstMood(ids.map(id => resultMood(controller.shownResult(id), getAdapter(id))));
}
