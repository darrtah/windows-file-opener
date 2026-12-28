// CommonJS copy of ../browsers.mjs for the Psychoscript window half.
// `reg query` prints the default value name in the Windows display language, so read the first value regardless of its name.
function regDefault(output) {
    if (typeof output !== "string") return undefined;
    for (const line of output.split(/\r?\n/)) {
        const match = line.match(/^\s+(.+?)\s{2,}(REG_[A-Z_]+)\s{2,}(.*)$/);
        if (match) return match[3];
    }
    return undefined;
}

function regSubkeys(output, root) {
    if (typeof output !== "string" || typeof root !== "string" || !root) return [];
    const prefix = `${root}\\`.toLowerCase();
    const seen = new Set();
    const keys = [];
    for (const line of output.split(/\r?\n/)) {
        const value = line.trim();
        if (!value.toLowerCase().startsWith(prefix)) continue;
        const name = value.slice(root.length + 1);
        if (!name || name.includes("\\") || seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        keys.push(value);
    }
    return keys;
}

function commandExe(command) {
    if (typeof command !== "string") return undefined;
    const text = command.trim();
    if (!text) return undefined;
    const quoted = text.match(/^"([^"]+?\.exe)"/i);
    const plain = quoted ? undefined : text.match(/^(.+?\.exe)(?=\s|$)/i);
    const exe = quoted ? quoted[1] : plain?.[1];
    if (!exe || !/^[a-z]:[\\/]/i.test(exe)) return undefined;
    return exe;
}

function sortBrowsers(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    return list
        .filter((item) => typeof item?.exe === "string" && typeof item?.label === "string" && item.label.trim())
        .filter((item) => {
            const key = item.exe.toLowerCase();
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        })
        .map((item) => ({ label: item.label.trim(), exe: item.exe }))
        .sort((a, b) => {
            const left = a.label.toLowerCase();
            const right = b.label.toLowerCase();
            return left < right ? -1 : left > right ? 1 : 0;
        });
}

function decodeReg(bytes) {
    if (!bytes) return "";
    try {
        return new TextDecoder("ibm866").decode(bytes);
    } catch {
        let out = "";
        for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
        return out;
    }
}

module.exports = { regDefault, regSubkeys, commandExe, sortBrowsers, decodeReg };
