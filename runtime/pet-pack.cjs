const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const names = 'idle running-right running-left waving jumping failed waiting running review'.split(' ')
function check(ok) {
  if (!ok) throw Error('角色包无效，请检查清单、图集尺寸和 SHA256')
}
function bytes(file, limit) {
  const s = fs.lstatSync(file)
  check(s.isFile() && s.size > 0 && s.size <= limit)
  return fs.readFileSync(file)
}
// Accept only data. Never load HTML, executable code or a URL from a pack.
function loadPack(file) {
  const m = JSON.parse(bytes(file, 65536).toString('utf8').replace(/^\uFEFF/,''))
  const codex = !!m.spritesheetPath
  const atlas = codex ? m.spritesheetPath : m.atlas
  check(typeof atlas === 'string' && /^[a-z0-9_-]{1,100}\.(png|webp)$/i.test(atlas))
  const image = bytes(path.join(path.dirname(file),atlas), 12*1024*1024)
  const hash = crypto.createHash('sha256').update(image).digest('hex')
  const v = codex ? (m.spriteVersionNumber ?? 1) : m.atlasVersion
  check(v===1 || v===2)
  let w,h
  if (image.subarray(0,8).toString('hex')==='89504e470d0a1a0a') {
    w=image.readUInt32BE(16); h=image.readUInt32BE(20)
  } else {
    check(image.toString('ascii',0,4)==='RIFF' && image.toString('ascii',8,12)==='WEBP')
    switch (image.toString('ascii',12,16)) {
      case 'VP8X':
        check(!(image[20]&2))
        w=1+image.readUIntLE(24,3); h=1+image.readUIntLE(27,3); break
      case 'VP8L':
        w=1+(image.readUInt32LE(21)&16383); h=1+((image.readUInt32LE(21)>>14)&16383); break
      case 'VP8 ':
        w=image.readUInt16LE(26)&16383; h=image.readUInt16LE(28)&16383; break
    }
  }
  check(w===1536 && h===(v===2?2288:1872))
  if (!codex) {
    check(m.sha256===hash && m.cell.width===192 && m.cell.height===208 && m.columns===8 && m.rows===h/208)
  }
  const standard=require('../assets/pet/manifest.json')
  const states=names.map((id,row)=>{
    const s=(codex?standard:m).states[row]
    check(s.id===id && s.row===row && Array.isArray(s.durationsMs) &&
      s.durationsMs.length>=1 && s.durationsMs.length<=8 &&
      s.durationsMs.every(x=>Number.isInteger(x)&&x>=40&&x<=3000))
    return {id,row,durationsMs:s.durationsMs,once:s.suggestedPlayback==='once'}
  })
  const name=codex?m.displayName:m.name
  check(typeof name==='string' && name.trim() && name.length<=40 && !/[\x00-\x1f]/.test(name))
  return {hash,name,states,v,image,format:image[0]===137?'png':'webp'}
}
module.exports={loadPack}
