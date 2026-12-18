import { test } from 'node:test'
import assert from 'node:assert/strict'
import { candidate, webAddress } from './paths.mjs'

test('accepts local media and documents', () => {
  for (const p of ['D:/x/test.MP4', 'folder/image.png', 'file:///D:/x/a%20b.pdf', 'C:\\x\\file.docx', 'D:/models/plan.skp', 'D:/models/plan.skb', 'D:/cad/plan.dxf', 'D:/tables/report.csv', 'D:/PlanKv/kitchen/model.b3d', 'D:/work/project.bprj', 'D:/work/order.zbprj', 'D:/work/cabinet.frw', 'D:/work/lib.bln', 'D:/work/furniture.f3d', 'D:/work/cab.sh', 'C:\\x\\data.CSV', 'notes.md', 'C:\\x\\README.markdown']) assert.ok(candidate(p), p)
})

test('accepts local HTML pages including anchors', () => {
  for (const p of ['D:/site/index.html', 'D:/site/page.htm', 'file:///D:/site/index.html', 'docs/page.html#section', 'file:///D:/site/page.html#part', 'D:/site/CAPS.HTML']) assert.ok(candidate(p), p)
})

test('rejects URLs, network paths, executable and ambiguous paths', () => {
  for (const p of ['https://example.org/a.png', 'file://server/share/a.pdf', '\\\\server\\a.png', 'x.exe', 'x.png.exe', 'C:/a.png:run', 'x.png\0.exe', 'page.html.exe', 'C:/x.html:run', 'file:///C:/page.html?q=1']) assert.equal(candidate(p), undefined, p)
  // A trailing anchor is only a fragment of a page whose name ends with the page extension.
  assert.equal(candidate('C:/x.exe.html#a'), 'C:/x.exe.html#a')
})

test('website handler accepts only valid HTTP(S) links without credentials', () => {
  assert.equal(webAddress('https://example.org/a?q=1#part'), 'https://example.org/a?q=1#part')
  assert.equal(webAddress('http://example.org/'), 'http://example.org/')
  for (const p of ['file:///C:/a.png', 'javascript:alert(1)', 'mailto:a@example.org', 'https://user:pass@example.org/', 'https://', 'https://example.org/\n']) assert.equal(webAddress(p), undefined, p)
})
