// Node doesn't strip TypeScript under node_modules. Ship plain ESM only.
import { stripTypeScriptTypes } from 'node:module'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = import.meta.dirname
const out = join(root, 'dist')
const read = file => readFileSync(join(root, file), 'utf8')
const { private: local, scripts, ...metadata } = JSON.parse(read('package.json'))
const modules = ['hd', 'store', 'launch']
mkdirSync(join(out, 'bin'), { recursive: true })
for (const name of modules) {
  const code = stripTypeScriptTypes(read('src/' + name + '.ts'))
    .replace(/from '(\.\/\w+)\.ts'/g, "from '$1.mjs'")
  writeFileSync(join(out, 'bin', name + '.mjs'), code, { mode: 0o755 })
}
const pkg = {
  ...metadata, bin: { hd: './bin/hd.mjs' },
  files: modules.map(name => 'bin/' + name + '.mjs')
}
writeFileSync(join(out, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
copyFileSync(join(root, 'README.md'), join(out, 'README.md'))
copyFileSync(join(root, '../../LICENSE'), join(out, 'LICENSE'))
