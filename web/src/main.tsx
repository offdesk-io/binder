import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import './theme-1984.css'
import './theme-offdesk.tokens.css'
import './theme-offdesk.css'
import { App } from './app/App'
import { ThemeProvider } from './components/theme-provider'
import { BASE } from './lib/base'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <BrowserRouter basename={BASE || undefined} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <App />
      </BrowserRouter>
    </ThemeProvider>
  </React.StrictMode>,
)
