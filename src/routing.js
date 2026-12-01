import { useSyncExternalStore } from 'react'

const subscribe = callback => {
  window.addEventListener('popstate', callback)
  return () => window.removeEventListener('popstate', callback)
}

const getSnapshot = () => window.location.pathname
const getServerSnapshot = () => '/'

export function useCurrentPath() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

export function navigateTo(path, state = {}, replace = false) {
  if (replace) window.history.replaceState(state, '', path)
  else window.history.pushState(state, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}
