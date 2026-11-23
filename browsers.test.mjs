import { test } from 'node:test'
import assert from 'node:assert/strict'
import { commandExe, regDefault, regSubkeys, sortBrowsers } from './browsers.mjs'

const listed = `
HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet
HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Brave
HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Chrome
HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Chrome\\Capabilities
`

test('registry parsing reads the default value and direct subkeys', () => {
  const localized = `
HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Chrome
    (по умолчанию)    REG_SZ    Google Chrome
`
  assert.equal(regDefault(localized), 'Google Chrome')
  assert.equal(regDefault('    (Default)    REG_SZ    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --single-argument %1'), '"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --single-argument %1')
  assert.equal(regDefault('HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Yandex'), undefined)
  assert.deepEqual(regSubkeys(listed, 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet'), [
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Brave',
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Chrome',
  ])
})

test('open command yields an absolute executable path only', () => {
  assert.equal(commandExe('"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --single-argument %1'), 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  assert.equal(commandExe('C:\\Program Files\\Internet Explorer\\iexplore.exe'), 'C:\\Program Files\\Internet Explorer\\iexplore.exe')
  for (const command of ['', 'chrome.exe', '"browser.exe" %1', '%ProgramFiles%\\x.exe', '\\\\server\\x.exe']) assert.equal(commandExe(command), undefined, command)
})

test('browser list is deduplicated and sorted by label', () => {
  assert.deepEqual(sortBrowsers([
    { label: 'Vivaldi', exe: 'D:\\Vivaldi\\vivaldi.exe' },
    { label: 'Google Chrome', exe: 'C:\\Chrome\\chrome.exe' },
    { label: 'Chrome', exe: 'c:\\chrome\\CHROME.exe' },
    { label: 'Broken' },
  ]), [
    { label: 'Google Chrome', exe: 'C:\\Chrome\\chrome.exe' },
    { label: 'Vivaldi', exe: 'D:\\Vivaldi\\vivaldi.exe' },
  ])
})
