const fs=require('node:fs')
const path=require('node:path')
function file(version,root='.'){
  if(!/^\d+\.\d+\.\d+(?:-beta\.\d+)?$/.test(version))throw Error('Invalid version')
  const name=path.join(root,'releases','v'+version+'.md')
  const body=fs.readFileSync(name,'utf8').trim()
  if(body.length>6000||!/^## (新增|改进|修复)\s+[\u4e00-\u9fff\w]/m.test(body)||
    !/^## 兼容性\s+\S/m.test(body)||!/[一-龥]/.test(body.replace(/^## .*$/gm,'')))
    throw Error('Provide Chinese changes and compatibility notes in '+name)
  return name
}
if(require.main===module)file(process.argv[2])
module.exports={file}
