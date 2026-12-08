// Copia os arquivos do OCR (Tesseract) de node_modules para public/tesseract,
// para o "Escanear Carta" funcionar sem internet (no APK e no site).
// Sem isso o tesseract.js baixa worker, core WASM e idiomas de um CDN.
import fs from 'fs'
import path from 'path'

const OUT = './public/tesseract'
const files = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  // Variantes "lstm" do core (o worker escolhe conforme o suporte a SIMD).
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'core/tesseract-core-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'core/tesseract-core-simd-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'core/tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['node_modules/@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz', 'lang/por.traineddata.gz'],
  ['node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'lang/eng.traineddata.gz'],
]

let copied = 0
for (const [src, rel] of files) {
  const dest = path.join(OUT, rel)
  if (!fs.existsSync(src)) {
    console.warn(`[ocr] nao encontrado: ${src} (rode npm install)`)
    continue
  }
  if (fs.existsSync(dest) && fs.statSync(dest).size === fs.statSync(src).size) continue
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.copyFileSync(src, dest)
  copied++
}
console.log(`[ocr] arquivos do OCR em ${OUT} (${copied} copiado(s)).`)
