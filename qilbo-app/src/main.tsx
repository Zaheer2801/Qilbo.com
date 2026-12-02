import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import StoreApp from './store/StoreApp.tsx'

// /start/* is a new store's own account (signup, onboarding, their dashboard); everything else is Discount Liquor's dashboard.
const isStore = window.location.pathname === '/start' || window.location.pathname.startsWith('/start/')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isStore ? <StoreApp /> : <App />}
  </StrictMode>,
)
