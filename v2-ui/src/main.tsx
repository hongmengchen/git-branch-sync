import { createRoot } from 'react-dom/client'
import './brand/theme.css'

async function start() {
  const root = createRoot(document.getElementById('root')!)
  if (new URLSearchParams(location.search).get('pet') === '1') {
    document.documentElement.style.background = 'transparent'
    const { Pet } = await import('./Pet')
    root.render(<Pet/>)
  } else {
    const { App } = await import('./App')
    root.render(<App/>)
  }
}
void start()
