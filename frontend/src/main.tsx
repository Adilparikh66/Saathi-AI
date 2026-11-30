import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './style.css'

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { message: string | null }
> {
  state: { message: string | null } = { message: null }

  static getDerivedStateFromError(error: Error) {
    return { message: error.message || 'Unexpected React error' }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Saathi AI interface error:', error, info)
  }

  render() {
    if (this.state.message) {
      return (
        <main style={{ padding: 32, maxWidth: 720, margin: '50px auto', fontFamily: 'system-ui', color: '#15332f' }}>
          <h1>Saathi AI could not load</h1>
          <p>The interface encountered an error. Press Ctrl+Shift+R to reload. If it continues, open DevTools (F12) and copy the red Console error.</p>
          <pre style={{ whiteSpace: 'pre-wrap', padding: 16, background: '#f3f6f5', borderRadius: 12 }}>{this.state.message}</pre>
        </main>
      )
    }
    return this.props.children
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary><App /></AppErrorBoundary>
  </React.StrictMode>
)
