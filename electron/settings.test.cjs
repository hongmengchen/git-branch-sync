const { test } = require('node:test')
const assert = require('node:assert/strict')
const { migrateSettings } = require('./settings.cjs')

test('migrates the old single-repository settings without losing the interval', () => {
  const repo = { path: 'C:/work/project', branch: 'main', minutes: 30 }
  assert.deepEqual(migrateSettings(repo), { repos: [repo] })
})

test('preserves multiple repositories and handles empty settings', () => {
  const repos = [{ path: 'C:/a', branch: 'main', minutes: 15 }, { path: 'C:/b', branch: 'master', minutes: 5 }]
  assert.deepEqual(migrateSettings({ repos }), { repos })
  assert.deepEqual(migrateSettings({ path: '', branch: '', minutes: 15 }), { repos: [] })
})
