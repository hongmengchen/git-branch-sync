const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const manifest = require('./plugin.json')

function verify() {
  const {id, native} = manifest
  if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('需要 Windows x64')
  if (!/^[a-z][a-z0-9-]+$/.test(id) || native.file !== id + '.exe') throw Error('原生入口无效')
  const file = path.join(__dirname, native.file)
  if (!fs.lstatSync(file).isFile() || createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== native.sha256) {
    throw Error('程序文件校验失败，请卸载后重新安装插件')
  }
  return file
}

exports.verify = verify
exports.start = async ({handle, emit}) => {
  verify()
  handle('verify', () => {
    verify()
    return {name:manifest.name, version:manifest.version, guide:require('./guide.json')}
  })
  const alerts = require('./guide.json').credentialAlerts
  if (alerts) require('./alerts.cjs').start(verify, emit, alerts)
}
