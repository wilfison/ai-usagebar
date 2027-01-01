// The locale the user chose for dates or numbers (GNOME's "Formats"), which
// Intl does not read: its default follows the language alone. Pure.

// The BCP 47 tag of an LC_* `category` ("LC_TIME"), by the precedence of
// locale(7), or undefined (Intl's default) for C, POSIX or anything that is
// not a tag.
export function systemLocale(category, getenv) {
    const name = getenv('LC_ALL') || getenv(category) || getenv('LANG') || '';
    const tag = name.replace(/[.@].*$/u, '').replaceAll('_', '-');
    if (tag === '' || tag === 'C' || tag === 'POSIX')
        return undefined;
    try {
        return Intl.getCanonicalLocales(tag)[0];
    } catch {
        return undefined;
    }
}
