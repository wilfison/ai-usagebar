import Gio from 'gi://Gio';

// Opens a page in the browser. Every one is written in the code, and https.
export function openUrl(url) {
    if (!url?.startsWith('https://'))
        return;
    try {
        Gio.AppInfo.launch_default_for_uri(url, global.create_app_launch_context(0, -1));
    } catch (e) {
        console.warn(`ai-usagebar: could not open ${url}: ${e}`);
    }
}
