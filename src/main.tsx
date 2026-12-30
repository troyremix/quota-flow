import {createRoot} from 'react-dom/client'
import App from './App'
import './style.css'
import './dashboard.css'
import './lists.css'
import './sheets.css'
import './live.css'
import './mobile.css'
import './github.css'
import './v2.css'
import './models.css'
import './scores.css'

createRoot(document.getElementById('root')!).render(<App/>)

if(import.meta.env.PROD && 'serviceWorker' in navigator){
  window.addEventListener('load',async()=>{
    try {
      const existing=!!navigator.serviceWorker.controller
      const reg=await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'})
      navigator.serviceWorker.addEventListener('controllerchange',()=>{
        if(existing) window.dispatchEvent(new Event('quota-update'))
      })
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)void reg.update().catch(()=>{})})
    }catch{ /* Offline support is optional where service workers are unavailable. */ }
  })
}
