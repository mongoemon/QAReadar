import { defineConfig } from 'vite'
import pkg from './package.json'

// Relative base so the build can be hosted from any sub-path
// (GitHub Pages, Cloudflare Pages, a plain static folder).
export default defineConfig({
  base: './',
  // Single source of truth for the version shown in the header.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: { target: 'es2022' },
  // Own ports, away from Vite's 5173/4173 that other projects use: the browser keeps
  // localStorage and IndexedDB per origin, so a shared port would mix their data with ours.
  // strictPort fails loudly instead of silently moving to a neighbour's port.
  server: { port: 5190, strictPort: true },
  preview: { port: 4190, strictPort: true },
})
