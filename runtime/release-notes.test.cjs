const {test}=require('node:test')
const assert=require('node:assert/strict')

test('release notes keep headings, paragraphs and list items distinct',async()=>{
  const {parseReleaseNotes}=await import('./release-notes.mjs')
  assert.deepEqual(parseReleaseNotes('## 新增\n\n支持预览。\n\n- 第一项\n- 第二项\n\n## 修复\n修复换行。'),[
    {title:'新增',blocks:[{type:'paragraph',text:'支持预览。'},{type:'list',items:['第一项','第二项']}]},
    {title:'修复',blocks:[{type:'paragraph',text:'修复换行。'}]}
  ])
  assert.deepEqual(parseReleaseNotes(''),[])
  assert.deepEqual(parseReleaseNotes('<script>ignored</script>')[0].blocks,[{type:'paragraph',text:'<script>ignored</script>'}])
})
