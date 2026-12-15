const fs=require('node:fs')
const path=require('node:path')
const {validate,unpack,download}=require('./catalog.cjs')

async function build(){
  const items=validate(require('../plugins/index.json'))
  fs.rmSync('bundled',{force:true,recursive:true})
  for(const item of items.filter(x=>x.builtin)){
    const bytes=process.env.PLUGIN_DIR
      ?fs.readFileSync(path.join(process.env.PLUGIN_DIR,item.id+'-plugin.zip'))
      :await download(item)
    unpack(bytes,item,path.join('bundled',item.id))
  }
}
build().catch(e=>{console.error(e); process.exitCode=1})
