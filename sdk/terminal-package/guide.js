const el = id => document.getElementById(id)
async function verify() {
  el('verify').disabled = true
  try {
    const {name,version,guide} = await window.desk.invoke('verify')
    el('name').textContent = name
    el('version').textContent = 'v' + version + '   ·   Windows x64'
    el('title').textContent = guide.title
    el('hint').textContent = '点击右上角的「在终端打开」。' + guide.hint
    el('config').textContent = guide.config
    el('shortcuts').replaceChildren()
    for (const [key,text] of guide.keys) {
      const dt = document.createElement('dt'), dd = document.createElement('dd')
      dt.textContent = text
      const kbd = document.createElement('kbd')
      kbd.textContent = key
      dd.append(kbd)
      el('shortcuts').append(dt, dd)
    }
    el('status').textContent = '✓  程序校验通过  ·  ' + new Date().toLocaleTimeString()
  } catch {
    el('status').textContent = '无法验证本地程序，请重新安装插件。'
  } finally {
    el('verify').disabled = false
  }
}
el('verify').onclick = verify
verify()
