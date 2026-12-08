import { Capacitor } from '@capacitor/core'

// true quando roda dentro do APK (Capacitor), false no navegador.
export const isNativeApp = Capacitor.isNativePlatform()

// Endereco publico do site, usado em links compartilhaveis. No APK a origem e
// "https://localhost", que nao abre no celular de outra pessoa.
export const PUBLIC_SITE_URL = (
  import.meta.env.VITE_PUBLIC_URL ||
  (isNativeApp ? 'https://yugidex.vercel.app' : window.location.origin)
).replace(/\/$/, '')
