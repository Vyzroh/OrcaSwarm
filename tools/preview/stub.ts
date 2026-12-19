// Fake Orca host for the preview harness: serves window.__SNAP and opens the tab named in ?tab=.
const snap = (window as any).__SNAP
;(globalThis as any).orca = {
  plugin: { request: async () => snap, on: () => {} },
  on: () => {}
}
const params = new URLSearchParams(location.search)
window.addEventListener('load', () => setTimeout(() => {
  const tab = params.get('tab')
  if (tab) (document.querySelector(`.tabs .tab[data-tab="${tab}"]`) as HTMLElement | null)?.click()
  setTimeout(() => {}, 0); for (const sel of (params.get("click") || '').split(',').filter(Boolean)) (document.querySelector(sel) as HTMLElement | null)?.click()
}, 300)); setTimeout(() => { for (const sel of (params.get("click2") || "").split(",").filter(Boolean)) (document.querySelector(sel) as HTMLElement | null)?.click() }, 700)
