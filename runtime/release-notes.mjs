// Release notes are untrusted text from the catalog or GitHub. Keep the
// supported Markdown subset as text and let React escape it when rendering.
export function parseReleaseNotes(notes){
  const groups=[]
  let group,paragraph=[]
  const current=()=>{
    if(!group){group={title:'',blocks:[]};groups.push(group)}
    return group
  }
  const flush=()=>{
    if(paragraph.length)current().blocks.push({type:'paragraph',text:paragraph.join(' ')})
    paragraph=[]
  }
  for(const raw of String(notes||'').split(/\r?\n/)){
    const line=raw.trim()
    const heading=line.match(/^#{1,6}\s+(.+?)\s*#*$/)
    const item=line.match(/^(?:[-*+]\s+|\d+[.)]\s+)(.+)$/)
    if(heading){
      flush()
      group={title:heading[1],blocks:[]}
      groups.push(group)
    }else if(item){
      flush()
      const blocks=current().blocks
      let list=blocks.at(-1)
      if(list?.type!=='list')blocks.push(list={type:'list',items:[]})
      list.items.push(item[1])
    }else if(!line){
      flush()
    }else{
      paragraph.push(line)
    }
  }
  flush()
  return groups.filter(group=>group.title||group.blocks.length)
}
