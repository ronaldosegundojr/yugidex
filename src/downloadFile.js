import { isNativeApp } from './platform'

const sanitizeFilename = (name, fallback) => {
  const cleaned = String(name || '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || fallback
}

const clickDownload = (href, filename, fallback) => {
  const a = document.createElement('a')
  a.href = href
  a.download = sanitizeFilename(filename, fallback)
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

const blobToBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

// No APK o WebView ignora <a download>, entao o arquivo e gravado no cache do
// app e aberto na folha de compartilhamento do Android (salvar em Arquivos,
// Drive, WhatsApp...).
async function saveNative(blob, filename) {
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ])
  const name = sanitizeFilename(filename, 'arquivo')
  const data = await blobToBase64(blob)
  const { uri } = await Filesystem.writeFile({
    path: `exports/${name}`,
    data,
    directory: Directory.Cache,
    recursive: true,
  })
  try {
    await Share.share({ title: name, files: [uri], dialogTitle: 'Salvar / compartilhar' })
  } catch (err) {
    // Fechar a folha de compartilhamento sem escolher nada nao e erro.
    if (!/cancel/i.test(String(err?.message || err))) throw err
  }
}

export async function downloadFile(content, type, filename) {
  const blob = content instanceof Blob ? content : new Blob([content], { type })
  if (isNativeApp) {
    try {
      await saveNative(blob, filename)
    } catch (err) {
      console.error('Falha ao salvar arquivo:', err)
      alert('Não foi possível salvar o arquivo neste aparelho.')
    }
    return
  }
  const url = URL.createObjectURL(blob)
  clickDownload(url, filename, 'download')
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export async function downloadUrl(url, filename) {
  if (isNativeApp) {
    const blob = await (await fetch(url)).blob()
    return downloadFile(blob, blob.type, filename)
  }
  clickDownload(url, filename, 'download')
}
