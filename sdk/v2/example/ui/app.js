'use strict'

// Browser-only UI. Never interpolate pasted text into markup.
const app = document.querySelector('#app')
app.innerHTML = [
  '<h1>行去重</h1>',
  '<p>按原顺序保留第一次出现的行。内容只保留在当前页面。</p>',
  '<label for="source">原文</label>',
  '<textarea id="source" spellcheck="false" placeholder="每行一项"></textarea>',
  '<div><label><input type="checkbox" id="trim"> 忽略首尾空格</label>',
  '<button type="button" id="clear">清空</button></div>',
  '<label for="result">结果</label>',
  '<textarea id="result" readonly spellcheck="false"></textarea>',
  '<div><output aria-live="polite"></output><button type="button" id="select">全选结果</button></div>'
].join('')
const source = app.querySelector('#source')
const result = app.querySelector('#result')
const trim = app.querySelector('#trim')
function update() {
  const rows = source.value === '' ? [] : source.value.split(/\r\n?|\n/)
  const unique = new Set(trim.checked ? rows.map(row => row.trim()) : rows)
  result.value = [...unique].join('\n')
  app.querySelector('output').textContent = '保留 ' + unique.size + ' 行，移除 ' + (rows.length - unique.size) + ' 行'
}
source.addEventListener('input', update)
trim.addEventListener('change', update)
app.querySelector('#select').addEventListener('click', () => result.select())
app.querySelector('#clear').addEventListener('click', () => {
  source.value = ''
  update()
  source.focus()
})
update()
