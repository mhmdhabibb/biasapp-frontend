import biasLogoUrl from '@/assets/bias-logo.png'

let cachedBase64Logo = ''
let loadPromise: Promise<string> | null = null

export function getBiasLogoSync(): string {
  return cachedBase64Logo || biasLogoUrl
}

export function ensureBiasLogoLoaded(): Promise<string> {
  if (cachedBase64Logo) return Promise.resolve(cachedBase64Logo)
  if (!loadPromise) {
    loadPromise = import('@/utils/logoData')
      .then((mod) => {
        cachedBase64Logo = mod.BIAS_LOGO_DATA_URL || biasLogoUrl
        return cachedBase64Logo
      })
      .catch(() => biasLogoUrl)
  }
  return loadPromise
}

// Warm the base64 logo quietly during idle time after initial navigation settles
if (typeof window !== 'undefined') {
  const schedule = (cb: () => void) => {
    if ('requestIdleCallback' in window) {
      ;(window as any).requestIdleCallback(cb, { timeout: 5000 })
    } else {
      setTimeout(cb, 3500)
    }
  }
  setTimeout(() => schedule(() => void ensureBiasLogoLoaded()), 3000)
}
