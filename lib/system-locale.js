// The locale the user chose for dates or numbers (GNOME's "Formats"), which
// Intl does not read: its default follows the language alone. Pure.

const SCRIPTS = {latin: 'Latn', cyrillic: 'Cyrl'};

// The BCP 47 tag of an LC_* `category` ("LC_TIME"), by the precedence of
// locale(7), or undefined (Intl's default) for C, POSIX or anything that is
// not a tag.
export function systemLocale(category, getenv) {
    const name = getenv('LC_ALL') || getenv(category) || getenv('LANG') || '';
    const [language, region] = name.replace(/[.@].*$/u, '').split('_');
    if (language === '' || language === 'C' || language === 'POSIX')
        return undefined;
    try {
        // A modifier is the currency (@euro) or, in sr_RS@latin, the script.
        const script = SCRIPTS[name.split('@')[1]];
        return Intl.getCanonicalLocales([language, script, region].filter(Boolean).join('-'))[0];
    } catch {
        return undefined;
    }
}
