import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { apply } from '../studios/live/lib/index.js'

async function moduleFrom(path) {
  const result = await build({ entryPoints: [new URL(path, import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, '')], write: false, bundle: true, platform: 'node', format: 'esm' })
  return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'))
}

test('清晰度：档位尺寸、叠加层按浏览器源尺寸缩放、预览渲染倍率', async () => {
  const quality = await moduleFrom('../studios/live/src/quality.ts')
  assert.deepEqual(Object.keys(quality.QUALITIES), ['standard', 'hd', 'uhd'])
  assert.deepEqual([quality.QUALITIES.hd.width, quality.QUALITIES.hd.height], [1920, 1080])
  assert.equal(quality.parseQuality('uhd'), 'uhd')
  assert.equal(quality.parseQuality('8k'), 'standard')
  assert.equal(quality.overlayScale(960, 540), 1)
  assert.equal(quality.overlayScale(1920, 1080), 2)
  assert.equal(quality.overlayScale(2560, 1440), 2.67)
  assert.equal(quality.overlayScale(1920, 540), 1, '按较小的一边取，不裁切')
  assert.equal(quality.overlayScale(640, 360), 1, '比设计尺寸小时不缩小')
  assert.equal(quality.previewResolution('standard', 2), 1.25, '标准档保持原来的省电设置')
  assert.equal(quality.previewResolution('hd', 2), 2)
  assert.equal(quality.previewResolution('hd', 1), 1, '普通屏幕不白白多渲染')
  assert.equal(quality.previewResolution('uhd', 3), 3)
})

test('添加 OBS 形象源时校验清晰度参数', async () => {
  const effects = []
  let page
  await apply({ effect(callback) { effects.push(callback()) }, on() {}, studioProjects: { register(value) { page = value; return () => { page = undefined } } } })
  const server = createServer((req, res) => { void page.handle(req, res, 'api') })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'obs-overlay', port: 4455, password: '', scene: '场景', quality: '8k' }) })
    assert.equal(response.status, 400)
    assert.equal((await response.json()).error, '清晰度无效')
  } finally {
    await new Promise(done => server.close(done))
    for (const dispose of effects) await dispose?.()
  }
})

test('渲染器按清晰度设置渲染倍率；叠加层随浏览器源尺寸重建画布', () => {
  const source = name => readFileSync(new URL('../studios/live/src/' + name, import.meta.url), 'utf8')
  assert.match(source('stage.ts'), /setPixelRatio\(resolution\)/)
  assert.match(source('live2d-runtime.ts'), /resolution, autoDensity: true/)
  assert.match(source('overlay.ts'), /addEventListener\('resize', applyScale\)/)
  assert.match(source('overlay.ts'), /controller\.signal, report, scale\)/)
  assert.match(source('main.tsx'), /api\('obs-overlay', \{ port: obsPort, password, scene, quality \}\)/)
})
