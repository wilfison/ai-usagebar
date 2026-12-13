import js from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import {defineConfig} from 'eslint/config';
import globals from 'globals';

const gjsGlobals = {
    ...globals.es2026,
    console: 'readonly',
    TextEncoder: 'readonly',
    TextDecoder: 'readonly',
    global: 'readonly',
    print: 'readonly',
    printerr: 'readonly',
    ARGV: 'readonly',
};

const rules = {
    // Correctness
    'no-unused-vars': ['error', {argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none'}],
    'no-var': 'error',
    'prefer-const': 'error',
    'eqeqeq': ['error', 'smart'],

    // Style: matches the existing tree (GNOME Shell GJS conventions)
    '@stylistic/indent': ['error', 4, {
        SwitchCase: 0,
        // GNOME wraps the panel widget in GObject.registerClass(class … {…});
        // the class body is NOT given an extra indent level.
        ignoredNodes: [
            'CallExpression[callee.object.name="GObject"][callee.property.name="registerClass"] > ClassExpression:first-child',
        ],
    }],
    '@stylistic/semi': ['error', 'always'],
    '@stylistic/quotes': ['error', 'single', {avoidEscape: true}],
    '@stylistic/comma-dangle': ['error', {
        arrays: 'always-multiline',
        objects: 'always-multiline',
        imports: 'always-multiline',
        exports: 'always-multiline',
        functions: 'never',
    }],
    // Allow intentional typographic spaces (narrow NBSP before units, etc.) in
    // string/template content; still flag stray irregular whitespace in code.
    'no-irregular-whitespace': ['error', {skipStrings: true, skipTemplates: true}],
    '@stylistic/comma-spacing': 'error',
    '@stylistic/key-spacing': 'error',
    '@stylistic/keyword-spacing': 'error',
    '@stylistic/space-before-blocks': 'error',
    '@stylistic/space-infix-ops': 'error',
    '@stylistic/arrow-spacing': 'error',
    '@stylistic/no-trailing-spaces': 'error',
    '@stylistic/eol-last': ['error', 'always'],
    '@stylistic/no-multiple-empty-lines': ['error', {max: 2, maxBOF: 0, maxEOF: 0}],
};

// lib/ is pure (no gi://, so it runs under plain gjs tests) except these,
// which own the Gio, Soup and GLib edges.
const GI_BOUND_LIB = [
    'lib/cache.js',
    'lib/context/activity-scan.js',
    'lib/context/scan.js',
    'lib/gio-file.js',
    'lib/http-redirect.js',
    'lib/http.js',
    'lib/oauth/anthropic.js',
    'lib/oauth/creds-file.js',
    'lib/oauth/dir-lock.js',
    'lib/oauth/kimi.js',
    'lib/oauth/openai.js',
    'lib/secret-store.js',
    'lib/update-store.js',
];

// Code lines only: comments and blank lines are free.
const codeLines = max => ['error', {max, skipBlankLines: true, skipComments: true}];
const MAX_FILE_LINES = 200;
const MAX_FUNCTION_LINES = 50;
const MAX_COMPLEXITY = 20;

export default defineConfig([
    {
        // tmp/ holds local scratch (the upstream Rust clone among it), never shipped.
        ignores: ['node_modules/**', 'tmp/**', '**/*.compiled', '**/*.shell-extension.zip'],
    },
    {
        files: ['**/*.js'],
        extends: [js.configs.recommended],
        plugins: {'@stylistic': stylistic},
        linterOptions: {reportUnusedDisableDirectives: 'error', reportUnusedInlineConfigs: 'error'},
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: gjsGlobals,
        },
        rules,
    },
    {
        files: ['**/*.js'],
        ignores: ['tests/**'],
        rules: {
            'max-lines': codeLines(MAX_FILE_LINES),
            'max-lines-per-function': codeLines(MAX_FUNCTION_LINES),
            'complexity': ['error', MAX_COMPLEXITY],
        },
    },
    {
        files: ['lib/**/*.js'],
        ignores: GI_BOUND_LIB,
        rules: {
            'no-restricted-imports': ['error', {patterns: [{
                group: ['gi://*', 'resource:///*'],
                message: 'lib/ modules stay pure: inject what needs gi (see CLAUDE.md), or list the file in GI_BOUND_LIB.',
            }]}],
        },
    },
    {
        // The prefs process has no Shell: no adapters (they reach Soup and the
        // shell's modules), no ui/.
        files: ['prefs.js', 'prefs/**/*.js'],
        rules: {
            'no-restricted-imports': ['error', {patterns: [{
                // Case matters: org/gnome/Shell/Extensions is the prefs side.
                caseSensitive: true,
                group: ['**/vendors/registry.js', '**/vendors/*/adapter.js', '**/ui/*', 'resource:///org/gnome/shell/*'],
                message: 'prefs runs in its own process: import only pure lib/ modules.',
            }]}],
        },
    },
]);
