// CommonJS copy of ../paths.mjs for the Psychoscript window half (Psychoscript .js files are CommonJS).
// Uses only ECMAScript built-ins: the plugin JavaScript VM has no browser URL class.
const allowed = /\.(?:png|jpe?g|gif|webp|bmp|tiff?|avif|mp4|mov|mkv|webm|avi|m4v|pdf|docx?|xlsx?|pptx?|odt|ods|odp|skp|skb|md|markdown|dxf|html?|csv|b3d|bprj|zbprj|fr3d|f3d|bln|blf|frw|ldw|shn|obl|oblx|fdb|fbk|fr3|bmz|bsl|sh)$/i;

// Only http(s) addresses without credentials, whitespace or control characters.
function webAddress(href) {
    if (typeof href !== "string" || !/^https?:\/\//i.test(href) || /[\x00-\x20\x7f]/.test(href)) return undefined;
    const afterScheme = href.slice(href.indexOf("://") + 3);
    const end = afterScheme.search(/[/?#]/);
    const authority = end === -1 ? afterScheme : afterScheme.slice(0, end);
    if (!authority || authority.includes("@")) return undefined;
    let host = authority;
    if (host.charAt(0) === "[") {
        const close = host.indexOf("]");
        if (close < 0) return undefined;
        const tail = host.slice(close + 1);
        if (tail && !/^:\d*$/.test(tail)) return undefined;
        host = host.slice(0, close + 1);
        if (host === "[]") return undefined;
    } else {
        const colon = host.lastIndexOf(":");
        if (colon >= 0) {
            const port = host.slice(colon + 1);
            if (!/^\d*$/.test(port)) return undefined;
            host = host.slice(0, colon);
        }
        if (!host || host.includes(":")) return undefined;
    }
    return href;
}

function localFileFromUrl(href) {
    // Accepts file:///D:/x, file://D:/x and file:/D:/x, optionally with localhost before the drive letter.
    let rest = href.slice(5);
    if (rest.slice(0, 2) === "//") {
        rest = rest.slice(2);
        if (/^localhost(?:\/|$)/i.test(rest)) rest = rest.slice("localhost".length);
        // An empty host (file:///D:/x) and a bare drive (file://D:/x) are local; any other host is remote.
        else if (rest.charAt(0) !== "/" && !/^[a-z]:[\\/]/i.test(rest)) return undefined;
    }
    if (rest.charAt(0) === "/") rest = rest.replace(/^\/+(?=[a-z]:)/i, "");
    if (!/^[a-z]:[\\/]/i.test(rest)) return undefined;
    let pathPart = rest;
    const hash = pathPart.indexOf("#");
    if (hash >= 0) {
        // A file URL may carry an anchor for an HTML page; a query is a web URL and never names a local file.
        if (!/\.html?$/i.test(pathPart.slice(0, hash))) return undefined;
        pathPart = pathPart.slice(0, hash);
    }
    if (pathPart.includes("?")) return undefined;
    let decoded;
    try {
        decoded = decodeURIComponent(pathPart);
    } catch {
        return undefined;
    }
    return /^[a-z]:[\\/]/i.test(decoded) ? decoded : undefined;
}

function candidate(href) {
    if (typeof href !== "string" || !href || /[\x00-\x1f]/.test(href)) return undefined;
    let value = href;
    if (/^file:/i.test(value)) {
        const local = localFileFromUrl(value);
        if (!local) return undefined;
        value = local;
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[a-z]:[\\/]/i.test(value)) return undefined;
    if (/^(?:\\\\|\/\/|\\\?|\\\.)/.test(value) || value.includes(":", 2)) return undefined;
    // Markdown links such as `page.html#section` carry an anchor after the file name; an executable extension still fails the match.
    const pathname = /\.html?#/i.test(value) ? value.split("#")[0] : value;
    if (!allowed.test(pathname)) return undefined;
    return value;
}

function fileUrl(path) {
    const normalized = String(path).replace(/\\/g, "/");
    const prefixed = normalized.charAt(0) === "/" ? normalized : "/" + normalized;
    return (
        "file://" +
        prefixed
            .split("/")
            .map((part) => encodeURIComponent(part))
            .join("/")
    );
}

module.exports = { candidate, webAddress, fileUrl };
