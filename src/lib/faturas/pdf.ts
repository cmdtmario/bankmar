// Extrai os textos posicionados do PDF no próprio navegador: o arquivo não sai do aparelho.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { TextItem } from './tipos';
import { LeitorError } from './tipos';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/**
 * Caso 2 (revisto em 27/11/2026): PDF protegido — tenta primeiro as senhas guardadas neste aparelho;
 * se nenhuma servir, pede ao usuário. `pedirSenha` devolve null se ele desistir.
 * `senhaDigitada` recebe a senha que o usuário digitou e abriu o arquivo (para oferecer guardar).
 */
export async function extrairItens(arquivo: File, pedirSenha: (tentativaErrada: boolean) => Promise<string | null>, senhasSalvas: string[] = [], senhaDigitada?: (s: string) => void, progresso?: (msg: string) => void): Promise<TextItem[]> {
  const dados = new Uint8Array(await arquivo.arrayBuffer());
  const tarefa = pdfjs.getDocument({ data: dados });
  const fila = [...senhasSalvas];
  let ultimaDigitada: string | null = null;
  let errouDigitada = false;
  tarefa.onPassword = async (responder: (s: string) => void, motivo: number) => {
    if (fila.length) { responder(fila.shift()!); return; }
    errouDigitada = ultimaDigitada != null && motivo === pdfjs.PasswordResponses.INCORRECT_PASSWORD;
    const senha = await pedirSenha(errouDigitada);
    if (senha == null) tarefa.destroy();
    else { ultimaDigitada = senha; responder(senha); }
  };
  let doc;
  try {
    doc = await tarefa.promise;
  } catch (e) {
    throw new LeitorError(`Não foi possível abrir o PDF${e instanceof Error && /password/i.test(e.message) ? ' (senha não informada)' : ''}. Use "Colar texto".`);
  }
  if (ultimaDigitada) senhaDigitada?.(ultimaDigitada);
  const itens: TextItem[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    for (const it of tc.items) {
      if (!('str' in it) || !it.str.trim()) continue;
      itens.push({ p, x: Math.round(it.transform[4]), y: Math.round(vp.height - it.transform[5]), s: it.str });
    }
  }
  // Sem texto: o banco desenhou as letras como imagem (Inter, Santander...). Lê com OCR, no próprio aparelho.
  if (!itens.length) {
    try { itens.push(...await ocr(doc, progresso)); }
    catch (e) { await tarefa.destroy(); throw new LeitorError(`O PDF não tem texto e a leitura por imagem falhou (${e instanceof Error ? e.message : e}). Use "Colar texto" ou "Lançar à mão".`); }
  }
  await tarefa.destroy();
  if (!itens.length) throw new LeitorError('Não consegui ler o texto deste PDF. Use "Colar texto" ou "Lançar à mão".');
  return itens;
}

/** OCR das páginas (tesseract.js, servido pelo próprio site em /ocr). Coordenadas convertidas para pontos do PDF. */
async function ocr(doc: pdfjs.PDFDocumentProxy, progresso?: (msg: string) => void): Promise<TextItem[]> {
  const { createWorker } = await import('tesseract.js');
  progresso?.('Este PDF não tem texto: lendo a imagem da fatura (pode levar alguns segundos por página)…');
  const worker = await createWorker('por', 1, { workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr', gzip: true });
  const escala = 300 / 72;
  const out: TextItem[] = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      progresso?.(`Lendo a imagem da fatura: página ${p} de ${doc.numPages}…`);
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: escala });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
      const { data } = await worker.recognize(canvas, {}, { blocks: true });
      for (const b of data.blocks ?? []) for (const par of b.paragraphs) for (const l of par.lines) for (const w of l.words) {
        if (!w.text.trim()) continue;
        out.push({ p, x: Math.round(w.bbox.x0 / escala), y: Math.round(w.bbox.y1 / escala), s: w.text });
      }
      canvas.width = 0; canvas.height = 0;
    }
  } finally { await worker.terminate(); }
  progresso?.('');
  return out;
}
