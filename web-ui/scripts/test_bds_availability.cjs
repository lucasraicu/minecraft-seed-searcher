const assert = require('node:assert/strict')
const { load, root } = require('../../tests/web_test_loader.cjs')
const { renderToStaticMarkup } = require('react-dom/server')
const { TelemetryBar } = load(root + '/web-ui/src/components/TelemetryBar.tsx')

for (const available of [true, false]) {
  const telemetry = {
    status: 'idle', totalScanned: 0, targetCount: 1, candidatesFound: 0, sweepProgress: 0,
    elapsedSeconds: 0, seedsPerSec: 0, history: [], memoryRssGib: null, activeThreads: null,
    bdsProvider: { available, version: available ? '1.26.52.3' : null },
  }
  const html = renderToStaticMarkup(TelemetryBar({ telemetry, dataMode: 'live',
    onBeginBDSParity() {}, onOpenFunnel() {}, onToggleSweep() {}, onExport() {} }))
  const button = html.match(/<button[^>]*title="(?:Sample surface with BDS|BDS verification unavailable)[^"]*"[^>]*>/)
  assert.ok(button)
  assert.equal(button[0].includes(' disabled='), !available)
  assert.equal(html.includes('1.26.52.3'), available)
  assert.equal(html.includes('BDS unavailable'), !available)
}
