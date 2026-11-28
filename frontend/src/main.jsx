// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Arup Biswas and AMPS contributors (binidev)
// AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import DemoBar from './demo-bar.jsx'
import './styles.css'

createRoot(document.getElementById('root')).render(<><DemoBar /><App /></>)
