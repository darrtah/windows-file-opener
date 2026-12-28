const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join, relative } = require('node:path')

// Psychoscript .js files are CommonJS inside a package whose package.json says "type": "module",
// so files are evaluated with a small CommonJS loader instead of require().
function loadCjs(rel, mocks = {}) {
  const file = join(__dirname, rel)
  const source = readFileSync(file, 'utf8')
  const module = { exports: {} }
  const mockRequire = (name) => {
    if (name in mocks) return mocks[name]
    if (name.startsWith('./')) {
      const target = relative(__dirname, join(file, '..', name))
      return loadCjs(target, mocks)
    }
    throw new Error(`unexpected require: ${name}`)
  }
  new Function('require', 'module', 'exports', source)(mockRequire, module, module.exports)
  return module.exports
}

function setup(options = {}) {
  const handlers = []
  const dialogs = []
  const alerts = []
  const toasts = []
  const opened = []
  const spawned = []
  const revealed = []
  const copied = []
  let choices = [...(options.choices ?? [])]
  let existsResult = options.exists ?? { ok: true, code: 0, stdout: '', stderr: '' }
  const modalities = options.modalities ?? {}
  const ctx = {
    GetService: (name) =>
      ({
        Dialog: {
          SelectAsync: async (spec) => {
            dialogs.push(spec)
            return choices.length > 0 ? choices.shift() : null
          },
          AlertAsync: async (spec) => alerts.push(spec),
        },
        Toast: { Info: (title, description) => toasts.push([title, description]) },
        System: {
          OpenExternal: (url) => opened.push(['external', url]),
          Reveal: (path) => revealed.push(path),
          CopyText: (text) => copied.push(text),
        },
        Process: {
          RunAsync: async (spec) => {
            if (spec.program === 'powershell.exe') return existsResult
            if (spec.program === 'reg.exe') {
              const key = spec.args.join(' ')
              for (const [needle, value] of Object.entries(modalities)) {
                if (key === needle) return value
              }
              return { ok: false, code: 1, stdoutBytes: new Uint8Array(), stdout: '', stderr: '' }
            }
            throw new Error(`unexpected program: ${spec.program}`)
          },
          Spawn: (spec) => spawned.push(spec),
        },
        Sessions: {
          Get: (id) => (id === 's1' ? { directory: 'D:\\work' } : undefined),
          Routed: () => (options.routed === null ? undefined : options.routed ?? { directory: 'D:\\work' }),
        },
      })[name],
    AddLinkHandler: (spec) => handlers.push(spec),
  }
  const windowDef = loadCjs('gui\\init.js', { '@opencode/plugin': { defineWindow: (s) => s } })
  windowDef(ctx)
  return {
    handlers,
    dialogs,
    alerts,
    toasts,
    spawned,
    opened,
    revealed,
    copied,
    setExists: (value) => (existsResult = value),
    file: () => handlers.find((h) => h.id === 'files'),
    web: () => handlers.find((h) => h.id === 'web'),
  }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 20))
const bytes = (text) => new Uint8Array(Buffer.from(text, 'latin1'))

test('file handler matches supported files and resolves relative paths', () => {
  const t = setup()
  const file = t.file()
  assert.equal(file.match({ href: 'D:\\x\\plan.pdf' }), true)
  assert.equal(file.match({ href: 'https://example.org/plan.pdf' }), false)
  assert.equal(file.match({ href: 'D:\\x\\run.exe' }), false)
  assert.equal(file.match({ href: 'docs/plan.pdf', sessionId: 's1', base: 'sub' }), true)
  // Rune passes only `href` to LinkHandler callbacks, so a relative link resolves against the routed session.
  assert.equal(file.match({ href: 'docs/plan.pdf' }), true)
  assert.equal(setup({ routed: null }).file().match({ href: 'docs/plan.pdf' }), false)
  // A file URL decodes into a drive path.
  assert.equal(file.match({ href: 'file:///D:/x/a%20b.pdf' }), true)
})

test('a timeline click without sessionId resolves relative links against the routed session', async () => {
  const t = setup({ choices: ['open'] })
  t.file().open({ href: 'docs/plan.pdf' })
  await flush()
  assert.deepEqual(t.spawned[0], { program: 'explorer.exe', args: ['D:\\work\\docs\\plan.pdf'], detached: true })
})

test('a file URL link opens the decoded Windows path', async () => {
  const t = setup({ choices: ['reveal'] })
  t.file().open({ href: 'file:///D:/x/a%20b.pdf' })
  await flush()
  assert.deepEqual(t.revealed, ['D:\\x\\a b.pdf'])
})

test('a relative link with parent segments stays inside the session folder', async () => {
  const t = setup({ choices: ['reveal'] })
  t.file().open({ href: 'docs/../tables/report.csv' })
  await flush()
  assert.deepEqual(t.revealed, ['D:\\work\\tables\\report.csv'])
  assert.equal(t.file().match({ href: '../outside.pdf' }), false)
})

test('handler matching works without a browser URL global', async () => {
  const savedUrl = globalThis.URL
  globalThis.URL = undefined
  try {
    const t = setup({ choices: ['copy'] })
    assert.equal(t.file().match({ href: 'docs/plan.pdf' }), true)
    assert.equal(t.web().match({ href: 'https://example.org/a.pdf?q=1' }), true)
    t.web().open({ href: 'https://example.org/a.pdf?q=1' })
    await flush()
    assert.deepEqual(t.copied, ['https://example.org/a.pdf?q=1'])
  } finally {
    globalThis.URL = savedUrl
  }
})

test('file menu offers open, browser for HTML and reveal', async () => {
  const t = setup({ choices: ['reveal'] })
  const file = t.file()
  file.open({ href: 'D:\\x\\page.html' })
  await flush()
  assert.equal(t.dialogs.length, 1)
  assert.deepEqual(
    t.dialogs[0].options.map((option) => option.value),
    ['open', 'browser', 'reveal', 'cancel']
  )
  assert.deepEqual(t.dialogs[0].options.map((option) => option.label), [
    'Открыть в программе',
    'Открыть в браузере',
    'Показать в папке',
    'Отмена',
  ])
  assert.deepEqual(t.revealed, ['D:\\x\\page.html'])
})

test('opening a file starts explorer with it; a missing file gets an explanation', async () => {
  const t = setup({ choices: ['open'] })
  t.file().open({ href: 'D:\\x\\plan.pdf' })
  await flush()
  assert.deepEqual(t.spawned[0], { program: 'explorer.exe', args: ['D:\\x\\plan.pdf'], detached: true })
  assert.equal(t.dialogs[0].options.some((option) => option.value === 'browser'), false)

  const missing = setup({ exists: { ok: false, code: 1, timedOut: false, stdout: '', stderr: '' } })
  missing.file().open({ href: 'D:\\x\\gone.pdf' })
  await flush()
  assert.equal(missing.dialogs.length, 0)
  assert.equal(missing.alerts.length, 1)
  assert.ok(missing.alerts[0].body.includes('Файл не найден'))
})

test('website links open the browser menu and copy the address', async () => {
  const t = setup({ choices: ['copy'] })
  const web = t.web()
  assert.equal(web.match({ href: 'https://opencode.ai/docs?q=1' }), true)
  assert.equal(web.match({ href: 'file:///C:/x/a.png' }), false)
  web.open({ href: 'https://opencode.ai/docs?q=1' })
  await flush()
  assert.deepEqual(t.dialogs[0].options.map((option) => option.value), ['default', 'other', 'copy', 'cancel'])
  assert.deepEqual(t.copied, ['https://opencode.ai/docs?q=1'])
  assert.equal(t.toasts.length, 1)
})

test('another browser is picked from the registry and launched with the link', async () => {
  const root = 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet'
  const t = setup({
    choices: ['other', 'C:\\Program Files\\TestBrowser\\browser.exe'],
    modalities: {
      [`query ${root}`]: { ok: true, code: 0, stdoutBytes: bytes(`${root}\r\n${root}\\TestBrowser\r\n`) },
      [`query ${root}\\TestBrowser /ve`]: { ok: true, code: 0, stdoutBytes: bytes(`\r\n    (Default)    REG_SZ    Test Browser\r\n`) },
      [`query ${root}\\TestBrowser\\shell\\open\\command /ve`]: {
        ok: true,
        code: 0,
        stdoutBytes: bytes(`    (Default)    REG_SZ    "C:\\Program Files\\TestBrowser\\browser.exe" %1\r\n`),
      },
    },
  })
  t.web().open({ href: 'https://opencode.ai/' })
  await flush()
  assert.equal(t.dialogs.length, 2)
  assert.deepEqual(
    t.dialogs[1].options.map((option) => option.label),
    ['Test Browser', 'Отмена']
  )
  assert.deepEqual(t.spawned[0], {
    program: 'C:\\Program Files\\TestBrowser\\browser.exe',
    args: ['https://opencode.ai/'],
    detached: true,
  })
})
