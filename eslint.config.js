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
    'array-callback-return': 'error',
    'consistent-return': 'error',
    'default-param-last': 'error',
    'no-self-compare': 'error',
    'no-template-curly-in-string': 'error',
    'no-unreachable-loop': 'error',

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
    'lib/http-stream.js',
    'lib/http.js',
    'lib/oauth/anthropic.js',
    'lib/oauth/creds-file.js',
    'lib/oauth/dir-lock.js',
    'lib/oauth/kimi.js',
    'lib/oauth/openai.js',
    'lib/secret-store.js',
    'lib/update-installer.js',
    'lib/update-io.js',
    'lib/update-store.js',
];

const NO_SOUP = {group: ['gi://Soup*'], message: 'only lib/http.js uses Soup.'};
const NO_SECRET = {group: ['gi://Secret*'], message: 'only lib/secret-store.js uses Secret.'};

// no-restricted-imports does not see import(), so a dynamic one is refused.
const restrictImports = (...patterns) => ({
    'no-restricted-imports': ['error', {patterns}],
    'no-restricted-syntax': ['error', {
        selector: 'ImportExpression[source.value=/^(gi|resource):/]',
        message: 'import gi:// and resource:// statically, so the import limits see it.',
    }],
});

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
        // The last block that matches a file wins, its limits are not added up.
        files: ['lib/**/*.js'],
        rules: restrictImports(NO_SOUP, NO_SECRET),
    },
    {
        files: ['lib/http.js'],
        rules: restrictImports(NO_SECRET),
    },
    {
        // Loads Secret with import(), as libsecret may be missing.
        files: ['lib/secret-store.js'],
        rules: {...restrictImports(NO_SOUP), 'no-restricted-syntax': 'off'},
    },
    {
        files: ['lib/**/*.js'],
        ignores: GI_BOUND_LIB,
        rules: restrictImports({
            group: ['gi://*', 'resource:///*'],
            message: 'lib/ modules stay pure: inject what needs gi (see CLAUDE.md), or list the file in GI_BOUND_LIB.',
        }),
    },
    {
        files: ['extension.js', 'ui/**/*.js'],
        rules: restrictImports(NO_SOUP, NO_SECRET, {
            group: ['gi://Adw*', 'gi://Gdk*', 'gi://Gtk*'],
            message: 'the Shell process must not load GTK: that belongs in prefs/.',
        }),
    },
    {
        // The prefs process has no Shell: no adapters (they reach Soup and the
        // shell's modules), no ui/.
        files: ['prefs.js', 'prefs/**/*.js'],
        rules: restrictImports(NO_SOUP, NO_SECRET, {
            // Case matters: org/gnome/Shell/Extensions is the prefs side.
            caseSensitive: true,
            group: [
                '**/vendors/registry.js', '**/vendors/*/adapter.js', '**/lib/http.js', '**/ui/*',
                'resource:///org/gnome/shell/*', 'gi://Clutter*', 'gi://Meta*', 'gi://Shell*', 'gi://St*',
            ],
            message: 'prefs runs in its own process: no Shell, no HTTP, no adapters.',
        }),
    },
]);
