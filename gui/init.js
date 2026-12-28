// Windows File Opener for OpenCode Desktop (Psychoscript window half).
// Local file links open a menu (app / browser for HTML / show in folder); website links open a browser menu.

const plugin = require("@opencode/plugin");
const { candidate, webAddress, fileUrl } = require("./paths.js");
const { regDefault, regSubkeys, commandExe, sortBrowsers, decodeReg } = require("./browsers.js");

const BROWSER_ROOTS = [
    "HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet",
    "HKEY_CURRENT_USER\\SOFTWARE\\Clients\\StartMenuInternet",
];

module.exports = plugin.defineWindow((ctx) => {
    const Dialog = ctx.GetService("Dialog");
    const Toast = ctx.GetService("Toast");
    const System = ctx.GetService("System");
    const Process = ctx.GetService("Process");
    const Sessions = ctx.GetService("Sessions");

    function absolute(link) {
        if (!link || typeof link.href !== "string") return undefined;
        const value = candidate(link.href);
        if (!value) return undefined;
        // An anchor after an HTML page name is not part of the file path.
        const clean = /\.html?#/i.test(value) ? value.split("#")[0] : value;
        if (/^[a-z]:[\\/]/i.test(clean)) return clean.replace(/\//g, "\\");
        // Relative paths require the session's own folder; the app's working directory is never guessed.
        // LinkHandler callbacks receive only `href`, so resolve against the routed session.
        const session = link.sessionId ? Sessions.Get(link.sessionId) : Sessions.Routed();
        const root = session && typeof session.directory === "string" ? session.directory : "";
        if (!/^[a-z]:[\\/]/i.test(root)) return undefined;
        const parts = root.replace(/[\\/]+$/, "").split(/[\\/]/);
        const rootDepth = parts.length;
        const base = typeof link.base === "string" && link.base ? `${link.base.replace(/[\\/]+$/, "")}\\` : "";
        const relative = `${base}${clean.replace(/^[\\/]+/, "")}`;
        for (const piece of relative.replace(/\//g, "\\").split("\\")) {
            if (!piece || piece === ".") continue;
            if (piece === "..") {
                // A relative link may climb within the session folder, never out of it.
                if (parts.length <= rootDepth) return undefined;
                parts.pop();
                continue;
            }
            parts.push(piece);
        }
        return parts.join("\\");
    }

    async function exists(path) {
        try {
            const res = await Process.RunAsync({
                program: "powershell.exe",
                args: [
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    "if (Test-Path -LiteralPath $env:OC_OPEN_TARGET -PathType Leaf) { exit 0 } else { exit 1 }",
                ],
                env: { OC_OPEN_TARGET: path },
                timeout: 15,
            });
            // When the check itself could not run, let Windows try to open the file instead of refusing it.
            if (res.error || res.timedOut) return true;
            return res.ok;
        } catch {
            return true;
        }
    }

    async function openFileLink(link) {
        const path = absolute(link);
        if (!path) return;
        const name = path.split(/[\\/]/).pop() || path;
        if (!(await exists(path))) {
            await Dialog.AlertAsync({ title: "Открыть файл", body: `Файл не найден: ${name}` });
            return;
        }
        const options = [{ value: "open", label: "Открыть в программе" }];
        if (/\.html?$/i.test(path)) options.push({ value: "browser", label: "Открыть в браузере" });
        options.push({ value: "reveal", label: "Показать в папке" }, { value: "cancel", label: "Отмена" });
        const choice = await Dialog.SelectAsync({ title: "Открыть файл", body: name, options });
        if (choice === "open") {
            try {
                Process.Spawn({ program: "explorer.exe", args: [path], detached: true });
            } catch {
                await Dialog.AlertAsync({ title: "Открыть файл", body: "Windows не смог открыть файл." });
            }
        } else if (choice === "browser") {
            System.OpenExternal(fileUrl(path));
        } else if (choice === "reveal") {
            System.Reveal(path);
        }
    }

    async function queryReg(args) {
        try {
            const res = await Process.RunAsync({
                program: "reg.exe",
                args: ["query", ...args],
                encoding: "bytes",
                timeout: 10,
            });
            return decodeReg(res.stdoutBytes);
        } catch {
            return "";
        }
    }

    async function browserList() {
        const found = [];
        for (const root of BROWSER_ROOTS) {
            const keys = regSubkeys(await queryReg([root]), root);
            for (const key of keys) {
                const label = regDefault(await queryReg([key, "/ve"]));
                const exe = commandExe(regDefault(await queryReg([`${key}\\shell\\open\\command`, "/ve"])) ?? "");
                if (label && exe) found.push({ label, exe });
            }
        }
        return sortBrowsers(found).slice(0, 8);
    }

    async function openWebLink(link) {
        const url = webAddress(link.href);
        if (!url) return;
        const shown = url.length > 300 ? `${url.slice(0, 297)}…` : url;
        const choice = await Dialog.SelectAsync({
            title: "Открыть ссылку",
            body: shown,
            options: [
                { value: "default", label: "Открыть в браузере по умолчанию" },
                { value: "other", label: "Открыть в другом браузере" },
                { value: "copy", label: "Копировать ссылку" },
                { value: "cancel", label: "Отмена" },
            ],
        });
        if (choice === "default") {
            System.OpenExternal(url);
        } else if (choice === "copy") {
            System.CopyText(url);
            Toast.Info("Ссылка скопирована");
        } else if (choice === "other") {
            const browsers = await browserList();
            if (browsers.length === 0) {
                await Dialog.AlertAsync({ title: "Другой браузер", body: "Не найдены установленные браузеры." });
                return;
            }
            const picked = await Dialog.SelectAsync({
                title: "Другой браузер",
                body: shown,
                options: browsers
                    .map((browser) => ({ value: browser.exe, label: browser.label }))
                    .concat([{ value: "cancel", label: "Отмена" }]),
            });
            const target = browsers.find((browser) => browser.exe === picked);
            if (target) {
                try {
                    Process.Spawn({ program: target.exe, args: [url], detached: true });
                } catch {
                    await Dialog.AlertAsync({ title: "Другой браузер", body: "Не удалось запустить браузер." });
                }
            }
        }
    }

    function showError(where, error) {
        const text = error && error.message ? error.message : String(error);
        try {
            console.error("windows-file-opener " + where + ":", text);
        } catch {}
        void Promise.resolve(Dialog.AlertAsync({ title: "Windows File Opener", body: text })).catch(() => {});
    }

    function guard(where, link, run) {
        try {
            const result = run(link);
            if (result && typeof result.catch === "function") result.catch((error) => showError(where, error));
        } catch (error) {
            showError(where, error);
        }
    }

    ctx.AddLinkHandler({
        id: "files",
        priority: 100,
        match: (link) => {
            try {
                return !!absolute(link);
            } catch (error) {
                try {
                    console.error("windows-file-opener match:", error && error.message ? error.message : String(error));
                } catch {}
                return false;
            }
        },
        exists: (link) => {
            try {
                return !!absolute(link);
            } catch {
                return false;
            }
        },
        open: (link) => guard("open file", link, openFileLink),
    });

    ctx.AddLinkHandler({
        id: "web",
        priority: 100,
        match: (link) => {
            try {
                return !!webAddress(link && link.href);
            } catch {
                return false;
            }
        },
        exists: (link) => {
            try {
                return !!webAddress(link && link.href);
            } catch {
                return false;
            }
        },
        open: (link) => guard("open link", link, openWebLink),
    });
});
