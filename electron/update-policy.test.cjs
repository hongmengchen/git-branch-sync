const { test } = require('node:test')
const assert = require('node:assert/strict')
const { canAutoInstall } = require('./update-policy.cjs')
test('installs only with an enabled update, idle system, hidden window and no ongoing operations', () => {
  const ready = { platform: 'win32', packaged: true, downloaded: true, enabled: true, windowVisible: false, idleSeconds: 300, jobs: [], settingsWriting: 0, quitting: false }
  assert.equal(canAutoInstall(ready), true)
  for (const change of [{platform:'darwin'}, {packaged:false}, {downloaded:false}, {enabled:false}, {windowVisible:true}, {idleSeconds:299}, {jobs:[{busy:true}]}, {jobs:[{pending:true}]}, {settingsWriting:1}, {quitting:true}]) assert.equal(canAutoInstall({...ready, ...change}), false, JSON.stringify(change))
})
