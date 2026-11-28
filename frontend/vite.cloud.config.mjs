import base from './vite.config.js'
export default { ...base, css: { ...(base.css || {}), postcss: {} } }
