import { Schema } from 'effect'
import { Ipc, LinkHandler, Plugin } from '@opencode/plugin/gui'
import { clipboard, dialog, shell } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { commandExe, regDefault, regSubkeys, sortBrowsers } from './browsers.mjs'
import { candidate, webAddress } from './paths.mjs'

const run = promisify(execFile)
const BROWSER_ROOTS = [
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet',
  'HKEY_CURRENT_USER\\SOFTWARE\\Clients\\StartMenuInternet',
]

async function reg(args: string[]) {
  try {
    // `reg query` writes its output in the console code page, which is CP866 on Russian Windows.
    const { stdout } = (await run('reg', ['query', ...args], {
      windowsHide: true,
      timeout: 5000,
      encoding: 'buffer',
    })) as unknown as { stdout: Buffer }
    return new TextDecoder('ibm866').decode(stdout)
  } catch {
    return ''
  }
}

async function installedBrowsers() {
  const found: Array<{ label: string; exe: string }> = []
  for (const root of BROWSER_ROOTS) {
    const keys = regSubkeys(await reg([root]), root)
    const rows = await Promise.all(
      keys.map(async (key) => {
        const [labelOutput, commandOutput] = await Promise.all([
          reg([key, '/ve']),
          reg([`${key}\\shell\\open\\command`, '/ve']),
        ])
        const label = regDefault(labelOutput)
        const exe = commandExe(regDefault(commandOutput) ?? '')
        return label && exe && existsSync(exe) ? { label, exe } : undefined
      }),
    )
    for (const row of rows) if (row) found.push(row)
  }
  return sortBrowsers(found)
}

async function openInOtherBrowser(url: string) {
  const browsers = (await installedBrowsers()).slice(0, 8)
  if (!browsers.length) return 'Не найдены установленные браузеры.'
  const choice = await dialog.showMessageBox({
    type: 'question',
    title: 'Другой браузер',
    message: 'Выберите браузер',
    detail: url.length > 300 ? `${url.slice(0, 297)}…` : url,
    buttons: [...browsers.map((browser) => browser.label), 'Отмена'],
    defaultId: 0,
    cancelId: browsers.length,
    noLink: true,
  })
  const browser = browsers[choice.response]
  if (!browser) return ''
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(browser.exe, [url], { detached: true, stdio: 'ignore', windowsHide: true })
      child.once('error', reject)
      child.once('spawn', () => {
        child.unref()
        resolve()
      })
    })
    return ''
  } catch {
    return 'Не удалось запустить браузер.'
  }
}


const Files = Ipc.define({
  id: 'windows-file-opener.files',
  methods: {
    exists: { input: Schema.String, output: Schema.Boolean },
    open: { input: Schema.String, output: Schema.String },
    openWeb: { input: Schema.String, output: Schema.String },
  },
})

// Opened by the file menu: a local page gets a file URL so a website handler can still offer the browser.
function fileAddress(value: string) {
  const text = String(value ?? '').replace(/^file:\/\/\//i, '').replace(/^\/(?=[a-z]:)/i, '')
  if (!/^[a-z]:[\\/]/i.test(text)) return undefined
  try { return pathToFileURL(text).href } catch { return undefined }
}

function withAnchor(value) {
  const hash = value.startsWith('file:') ? '' : value.indexOf('#')
  return hash > 0 ? value.slice(0, hash) : value
}async function safeFile(input: string) {
  const initial = candidate(input)
  if (!initial || !path.win32.isAbsolute(initial) || !/^[a-z]:[\\/]/i.test(initial)) return undefined
  try {
    const actual = await realpath(withAnchor(initial))
    if (!candidate(actual) || !/^[a-z]:[\\/]/i.test(actual)) return undefined
    return (await stat(actual)).isFile() ? actual : undefined
  } catch { return undefined }
}

export default Plugin.define({
  os: ['windows'],
  setup(ctx) {
    const files = ctx.main(Files)
    const absolute = (link: any) => {
      const value = candidate(link.href)
      // Relative links require an explicit session directory. Never guess using the app's working directory.
      if (!value) return undefined
      if (/^[a-z]:[\\/]/i.test(value)) return value
      const root = link.session?.directory
      if (typeof root !== 'string' || !/^[a-z]:[\\/]/i.test(root)) return undefined
      return `${root.replace(/[\\/]+$/, '')}\\${link.base ? `${link.base}\\` : ''}${value}`
    }
    ctx.add(LinkHandler, {
      priority: 100,
      match: (link) => !!absolute(link),
      exists: (link) => { const value = absolute(link); return value ? files.exists(value) : false },
      open: (link) => {
        const value = absolute(link)
        if (value) void files.open(value).then((error) => { if (error) alert(`Windows could not open this file: ${error}`) }).catch(() => alert('Could not open the file in Windows.'))
      },
    })
    ctx.add(LinkHandler, {
      priority: 100,
      match: (link) => !!webAddress(link.href),
      exists: (link) => typeof link.href === 'string' && !!webAddress(link.href),
      open: (link) => {
        const url = webAddress(link.href)
        if (url) void files.openWeb(url).then((error) => { if (error) alert(`Could not open the link: ${error}`) }).catch(() => alert('Could not open the link in your browser.'))
      },
    })
  },
  main(ctx) {
    ctx.provide(Files, {
      exists: async (value) => !!(await safeFile(value)),
      openWeb: async (value) => {
        const url = webAddress(value) ?? fileAddress(value)
        if (!url) return 'Invalid website address.'
        const choice = await dialog.showMessageBox({
          type: 'question',
          title: 'Открыть ссылку',
          message: 'Как открыть ссылку?',
          detail: url.length > 300 ? `${url.slice(0, 297)}…` : url,
          buttons: ['Открыть в браузере по умолчанию', 'Открыть в другом браузере', 'Копировать ссылку', 'Отмена'],
          defaultId: 0,
          cancelId: 3,
          noLink: true,
        })
        if (choice.response === 1) return openInOtherBrowser(url)
        if (choice.response === 2) {
          clipboard.writeText(url)
          return ''
        }
        if (choice.response !== 0) return ''
        try {
          await shell.openExternal(url)
          return ''
        } catch {
          return 'Windows could not open the browser.'
        }
      },
      open: async (value) => {
        const file = await safeFile(value)
        if (!file) return 'File not found or file type is not supported.'
        const choice = await dialog.showMessageBox({
          type: 'question',
          title: 'Открыть файл',
          message: path.win32.basename(file),
          detail: 'Выберите, как открыть файл.',
          buttons: ['Открыть в программе', 'Открыть в браузере', 'Показать в папке', 'Отмена'],
          defaultId: 0,
          cancelId: 3,
          noLink: true,
        })
        if (choice.response === 0) return shell.openPath(file)
        if (choice.response === 1) {
          try {
            await shell.openExternal(pathToFileURL(file).href)
            return ''
          } catch {
            return 'Windows could not open the browser.'
          }
        }
        if (choice.response === 2) shell.showItemInFolder(file)
        return ''
      },
    })
  },
})
