// CommonJS copy of ../paths.mjs for the Psychoscript window half (Psychoscript .js files are CommonJS).
const allowed = /\.(?:png|jpe?g|gif|webp|bmp|tiff?|avif|mp4|mov|mkv|webm|avi|m4v|pdf|docx?|xlsx?|pptx?|odt|ods|odp|skp|skb|md|markdown|dxf|html?|csv|b3d|bprj|zbprj|fr3d|f3d|bln|blf|frw|ldw|shn|obl|oblx|fdb|fbk|fr3|bmz|bsl|sh)$/i;

function webAddress(href) {
    if (typeof href !== "string" || !/^https?:\/\//i.test(href) || /[\x00-\x20\x7f]/.test(href)) return undefined;
    try {
        const url = new URL(href);
        return (url.protocol === "http:" || url.protocol === "https:") && url.hostname && !url.username && !url.password
            ? url.href
            : undefined;
    } catch {
        return undefined;
    }
}

function candidate(href) {
    if (typeof href !== "string" || !href || /[\x00-\x1f]/.test(href)) return undefined;
    let value = href;
    if (/^file:/i.test(value)) {
        try {
            const url = new URL(value);
            // A file URL may carry a fragment for an HTML page; a query is a web URL and never names a local file.
            if (url.hostname || url.search || (url.hash && !/\.html?$/i.test(url.pathname))) return undefined;
            value = decodeURIComponent(url.pathname).replace(/^\/(?=[a-z]:)/i, "");
        } catch {
            return undefined;
        }
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[a-z]:[\\/]/i.test(value)) return undefined;
    if (/^(?:\\\\|\/\/|\\\?|\\\.)/.test(value) || value.includes(":", 2)) return undefined;
    // Markdown links such as `page.html#section` carry an anchor after the file name; an executable extension still fails the match.
    const pathname = /\.html?#/i.test(value) ? value.split("#")[0] : value;
    if (!allowed.test(pathname)) return undefined;
    return value;
}

function fileUrl(path) {
    const normalized = String(path).replace(/\\/g, "/");
    const prefixed = normalized.startsWith("/") ? normalized : "/" + normalized;
    return (
        "file://" +
        prefixed
            .split("/")
            .map((part) => encodeURIComponent(part))
            .join("/")
    );
}

module.exports = { candidate, webAddress, fileUrl };
