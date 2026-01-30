import React from 'react'
import ReactDOM from 'react-dom/client'
import TabApp from './TabApp'
import '../sidepanel/index.css'
import './tab.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <TabApp />
    </React.StrictMode>,
)
