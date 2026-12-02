// Copia o motor de OCR (tesseract.js) e o idioma português para public/ocr, servidos pelo próprio site.
// Usado só quando o PDF da fatura não tem texto (texto desenhado como imagem).
import fs from 'node:fs';
const destino = 'public/ocr';
fs.mkdirSync(destino, { recursive: true });
const arquivos = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
  ['node_modules/@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz', 'por.traineddata.gz'],
];
for (const [de, para] of arquivos) {
  const alvo = `${destino}/${para}`;
  if (!fs.existsSync(alvo) || fs.statSync(alvo).size !== fs.statSync(de).size) fs.copyFileSync(de, alvo);
}
console.log('OCR pronto em', destino);
