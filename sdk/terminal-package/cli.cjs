#!/usr/bin/env node
const {spawnSync} = require('node:child_process')
const {homedir} = require('node:os')
const {verify} = require('./backend.cjs')
const {id, name, version} = require('./plugin.json')
const [mode, ...args] = process.argv.slice(2)
// HD appends its project folder. These tools intentionally use the user's own configuration.
if (args.at(-2) === '--project') args.splice(-2)
const json = args.includes('--json')
const flags = args.filter(s => s !== '--json')
const usage = 'hd run ' + id + ' --tui   |   hd run ' + id + ' --json -- --version'
function run() {
  const file = verify()
  if (mode === 'cli' && flags.length === 1 && ['version','--version','help','--help'].includes(flags[0])) {
    const showVersion = flags[0].endsWith('version')
    console.log(json ? JSON.stringify(showVersion ? {id,version} : {id,name,usage}) : showVersion ? id + ' ' + version : usage)
    return 0
  }
  // No credential-bearing arguments, non-interactive mutations, or shell commands.
  if (!['cli','tui'].includes(mode) || args.length || !process.stdin.isTTY || !process.stdout.isTTY) {
    console.error(json ? JSON.stringify({error:usage,code:2}) : usage)
    return 2
  }
  const env = {...process.env, HARNESS_DESK_PLUGIN:id}
  const child = spawnSync(file, [], {cwd:homedir(), env, stdio:'inherit', shell:false, windowsHide:true})
  if (child.error) throw Error('无法启动 ' + name)
  return child.status ?? 130
}
try { process.exitCode = run() }
catch (err) {
  console.error(json ? JSON.stringify({error:err.message,code:1}) : err.message)
  process.exitCode = 1
}
