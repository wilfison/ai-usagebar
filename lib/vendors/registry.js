import {anthropicAdapter} from './anthropic/adapter.js';
import {openaiAdapter} from './openai/adapter.js';
import {zaiAdapter} from './zai/adapter.js';
import {openrouterAdapter} from './openrouter/adapter.js';
import {deepseekAdapter} from './deepseek/adapter.js';
import {kimiAdapter} from './kimi/adapter.js';
import {ollamaAdapter} from './ollama/adapter.js';
import {customAdapter} from './custom/adapter.js';
import {moonshotAdapter} from './moonshot/adapter.js';
import {minimaxAdapter} from './minimax/adapter.js';
import {mistralAdapter} from './mistral/adapter.js';
import {grokAdapter} from './grok/adapter.js';

export const ADAPTERS = Object.freeze({
    anthropic: anthropicAdapter,
    openai: openaiAdapter,
    zai: zaiAdapter,
    openrouter: openrouterAdapter,
    deepseek: deepseekAdapter,
    kimi: kimiAdapter,
    ollama: ollamaAdapter,
    custom: customAdapter,
    moonshot: moonshotAdapter,
    minimax: minimaxAdapter,
    mistral: mistralAdapter,
    grok: grokAdapter,
});

export function getAdapter(id) {
    const adapter = ADAPTERS[id];
    if (adapter)
        return adapter;
    console.warn(`ai-usagebar: no adapter registered for '${id}', falling back to anthropic`);
    return ADAPTERS.anthropic;
}
