// Leitor genérico de fatura em PDF (cartões sem leitor próprio: Nubank, Inter, C6, Santander, BB, XP, BTG, PicPay, Porto...).
// Lê qualquer linha no formato "data · descrição · valor". Não é perfeito para todo layout: a conferência do total (RF-26)
// e a tela de revisão continuam valendo, e cada banco pode ganhar um leitor próprio quando houver uma fatura de amostra.
import { parseValorBR, isoDeBR } from '../formato';
import { inferirData, separarParcela, RE_FINAL_CARTAO } from './comum';
import { LeitorError, type FaturaLida, type LinhaFatura, type TextItem } from './tipos';

const MESES: Record<string, string> = { JAN: '01', FEV: '02', FEB: '02', MAR: '03', ABR: '04', APR: '04', MAI: '05', MAY: '05', JUN: '06', JUL: '07', AGO: '08', AUG: '08', SET: '09', SEP: '09', OUT: '10', OCT: '10', NOV: '11', DEZ: '12', DEC: '12' };
const RE_INICIO = /^(\d{2}\/\d{2})(?:\/(\d{1,4}))?\s+|^(\d{1,2})\s+(JAN|FEV|FEB|MAR|ABR|APR|MAI|MAY|JUN|JUL|AGO|AUG|SET|SEP|OUT|OCT|NOV|DEZ|DEC)\.?\s+/i;
const RE_VALOR_FIM = /(-|−)?\s*(?:R\$\s*)?(-|−)?\s*(\d{1,3}(?:\.\d{3})*,\d{2})\s*(C|CR|D|-)?\s*$/i;
/** Linhas que não são compras: pagamentos, saldos e totais do resumo. */
const IGNORAR = /^(pagamento|pgto|pagto|obrigado pelo pagamento|saldo anterior|total|subtotal|limite|valor total|fatura anterior|pagamento m[ií]nimo|encargos do pr[óo]ximo|cr[ée]dito rotativo dispon)/i;
const RE_DATA_LONGA = /(\d{2}\/\d{2}\/\d{4})/;

interface Linha { p: number; y: number; texto: string }

/** Junta os pedaços do PDF em linhas de texto (mesma página e altura). */
export function linhasDoPdf(itens: TextItem[], tol = 3): Linha[] {
  const ordenados = [...itens].sort((a, b) => a.p - b.p || a.y - b.y || a.x - b.x);
  const out: { p: number; y: number; partes: TextItem[] }[] = [];
  for (const it of ordenados) {
    const l = out.find((o) => o.p === it.p && Math.abs(o.y - it.y) <= tol);
    if (l) l.partes.push(it); else out.push({ p: it.p, y: it.y, partes: [it] });
  }
  return out.map((l) => ({ p: l.p, y: l.y, texto: l.partes.sort((a, b) => a.x - b.x).map((x) => x.s.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ') }));
}

function acharVencimento(linhas: Linha[]): string | null {
  for (let i = 0; i < linhas.length; i++) {
    if (!/vencimento|vence em|data de vencimento/i.test(linhas[i].texto)) continue;
    for (const l of [linhas[i], linhas[i + 1], linhas[i + 2]].filter(Boolean)) {
      const m = l.texto.match(RE_DATA_LONGA);
      if (m) return isoDeBR(m[1]);
      const n = l.texto.match(/(\d{1,2})\s+(?:de\s+)?(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)[A-Z]*\.?\s+(?:de\s+)?(\d{4})/i);
      if (n) return `${n[3]}-${MESES[n[2].toUpperCase()]}-${n[1].padStart(2, '0')}`;
    }
  }
  return null;
}

/** Valores ao lado dos rótulos de total, na ordem de preferência. */
function totaisCandidatos(linhas: Linha[]): number[] {
  const rotulos = [/total (desta|da|da sua) fatura/i, /valor total (desta |da )?fatura/i, /saldo desta fatura/i, /total a pagar/i, /valor da fatura/i, /pagamento total/i, /despesas do m[eê]s/i, /valor total/i];
  const out: number[] = [];
  for (const re of rotulos) {
    for (let i = 0; i < linhas.length; i++) {
      if (!re.test(linhas[i].texto)) continue;
      for (const l of [linhas[i], linhas[i + 1]].filter(Boolean)) {
        const depois = l === linhas[i] ? l.texto.split(re).pop() ?? '' : l.texto;
        const m = depois.match(/(\d{1,3}(?:\.\d{3})*,\d{2})/);
        if (m) { out.push(parseValorBR(m[1])!); break; }
      }
    }
  }
  return out;
}
/** Total da fatura: se algum rótulo de total bate com a soma dos lançamentos, é ele; senão, o primeiro encontrado. */
function acharTotal(linhas: Linha[], soma?: number): number | null {
  const c = totaisCandidatos(linhas);
  if (soma != null) { const igual = c.find((v) => Math.abs(v - soma) < 0.011); if (igual != null) return igual; }
  return c[0] ?? null;
}

const RE_DATA_ITEM = /^(\d{2}\/\d{2}(\/\d{1,4})?|\d{1,2}\s+(JAN|FEV|FEB|MAR|ABR|APR|MAI|MAY|JUN|JUL|AGO|AUG|SET|SEP|OUT|OCT|NOV|DEZ|DEC)\.?)(\s|$)/i;
const RE_VALOR_ITEM = /^(-|−)?\s*(R\$\s*)?(-|−)?\s*\d{1,3}(\.\d{3})*,\d{2}\s*(C|CR|D|-)?$/i;

/**
 * Lançamentos em pedaços: cada pedaço começa num item com data e termina no primeiro valor depois da descrição.
 * Assim faturas com duas colunas na mesma altura (ou com textos à esquerda da data) não se misturam.
 */
export function segmentos(itens: TextItem[]): { p: number; x: number; y: number; texto: string }[] {
  const out: { p: number; x: number; y: number; texto: string }[] = [];
  for (const l of linhasDoPdfItens(itens)) {
    let atual: string[] | null = null;
    let x0 = 0;
    for (let k = 0; k < l.partes.length; k++) {
      const t = l.partes[k].s.trim();
      // "12/12" depois da descrição é parcela, não data de outro lançamento
      if (RE_DATA_ITEM.test(t) && !(atual && atual.length >= 2 && /^\d{2}\/\d{2}$/.test(t))) {
        if (atual) out.push({ p: l.p, x: x0, y: l.y, texto: atual.join(' ') });
        atual = [t]; x0 = l.partes[k].x;
        if (RE_VALOR_FIM.test(t) && t.split(' ').length > 2) { out.push({ p: l.p, x: x0, y: l.y, texto: t }); atual = null; }
        continue;
      }
      if (!atual) continue;
      if (/^R\$$/.test(t)) continue;
      // "-" sozinho numa coluna vazia (ex.: Beneficiário) não é sinal de crédito: só vale colado no valor
      if (/^[-−—]$/.test(t) && (l.partes[k + 1]?.x ?? Infinity) - l.partes[k].x > 25) continue;
      atual.push(t);
      if (RE_VALOR_ITEM.test(t) && atual.length > 2) {
        // valor em dólar seguido do valor em reais: fica com o último valor encostado
        const prox = l.partes[k + 1]?.s.trim();
        if (prox && RE_VALOR_ITEM.test(prox)) { atual.pop(); continue; }
        out.push({ p: l.p, x: x0, y: l.y, texto: atual.join(' ') });
        atual = null;
      }
    }
    if (atual) out.push({ p: l.p, x: x0, y: l.y, texto: atual.join(' ') });
  }
  return out;
}

function linhasDoPdfItens(itens: TextItem[], tol = 3) {
  const ordenados = [...itens].sort((a, b) => a.p - b.p || a.y - b.y || a.x - b.x);
  const out: { p: number; y: number; partes: TextItem[] }[] = [];
  for (const it of ordenados) {
    const l = out.find((o) => o.p === it.p && Math.abs(o.y - it.y) <= tol);
    if (l) l.partes.push(it); else out.push({ p: it.p, y: it.y, partes: [it] });
  }
  for (const l of out) { l.partes.sort((a, b) => a.x - b.x); l.partes = juntarDatasPorExtenso(l.partes); }
  return out;
}

const RE_MES = /^(jan|fev|feb|mar|abr|apr|mai|may|jun|jul|ago|aug|set|sep|out|oct|nov|dez|dec)[a-zç]*\.?$/i;
/**
 * "28 de nov. 2026" (em um item ou em palavras separadas, como sai do OCR) vira "28/11/2026",
 * para a data do lançamento ser reconhecida como as outras.
 */
export function juntarDatasPorExtenso(partes: TextItem[]): TextItem[] {
  const out: TextItem[] = [];
  for (let k = 0; k < partes.length; k++) {
    const t = partes[k].s.trim();
    const inteiro = t.match(/^(\d{1,2})\s+(?:de\s+)?([a-zç]{3,9})\.?(?:\s+(?:de\s+)?(\d{4}))?(\s.*)?$/i);
    if (inteiro && RE_MES.test(inteiro[2]) && MESES[inteiro[2].slice(0, 3).toUpperCase()] && (inteiro[3] || /\s+de\s+/i.test(t))) {
      out.push({ ...partes[k], s: `${inteiro[1].padStart(2, '0')}/${MESES[inteiro[2].slice(0, 3).toUpperCase()]}${inteiro[3] ? `/${inteiro[3]}` : ''}${inteiro[4] ?? ''}` });
      continue;
    }
    if (/^\d{1,2}$/.test(t) && /^de$/i.test(partes[k + 1]?.s.trim() ?? '') && RE_MES.test(partes[k + 2]?.s.trim() ?? '')) {
      const mes = MESES[partes[k + 2].s.trim().slice(0, 3).toUpperCase()];
      const ano = /^\d{4}$/.test(partes[k + 3]?.s.trim() ?? '') ? partes[k + 3].s.trim() : null;
      if (mes) { out.push({ ...partes[k], s: `${t.padStart(2, '0')}/${mes}${ano ? `/${ano}` : ''}` }); k += ano ? 3 : 2; continue; }
    }
    out.push(partes[k]);
  }
  return out;
}

export function lerGenerico(itens: TextItem[]): FaturaLida {
  const linhas = linhasDoPdf(itens);
  const vencimento = acharVencimento(linhas);
  if (!vencimento) throw new LeitorError('Não encontrei a data de vencimento neste PDF. Use "Colar texto" ou "Lançar à mão".');
  const finalItem = itens.find((i) => RE_FINAL_CARTAO.test(i.s)) ?? itens.find((i) => /final\s*\d{4}/i.test(i.s));
  // também "4258 XXXX XXXX 8430" e "5361****5304" (o primeiro que aparece é o do titular)
  const mascarado = linhas.map((l) => l.texto.match(/\d[\d\s]{0,6}[X*•x+"'·]{2,}[\sX*•x+"'·.]*?(\d{4})\b/)).find(Boolean);
  const final4 = finalItem ? (finalItem.s.match(RE_FINAL_CARTAO)?.[1] ?? finalItem.s.match(/final\s*(\d{4})/i)?.[1] ?? null) : mascarado?.[1] ?? null;

  const lidas: LinhaFatura[] = [];
  const vistas = new Set<string>();
  // Seções de parcelas de faturas futuras não entram nesta fatura.
  const futuras = itens.filter((i) => /pr[óo]ximas faturas|lan[çc]amentos futuros|parcelas futuras|compras parceladas - pr/i.test(i.s));
  const ehFutura = (sg: { p: number; x: number; y: number }) => futuras.some((h) => h.p === sg.p && sg.y > h.y && sg.x >= h.x - 30);
  // Seções por cartão ("NOME - 4258 XXXX XXXX 7494"): cada lançamento fica com o final da seção acima dele.
  const RE_MASC = /\d[\d\s]{0,6}[X*•x+"'·]{2,}[\sX*•x+"'·.]*?(\d{4})\b/;
  const secoes = linhas.map((l) => ({ p: l.p, y: l.y, f: l.texto.match(RE_MASC)?.[1] ?? l.texto.match(/\bfinal\s*(\d{4})\b/i)?.[1] ?? l.texto.match(/\bNR\.?\s*(\d{4})\b/)?.[1] })).filter((s): s is { p: number; y: number; f: string } => Boolean(s.f));
  const finalDe = (sg: { p: number; y: number }) => [...secoes].reverse().find((s) => s.p < sg.p || (s.p === sg.p && s.y < sg.y))?.f ?? null;
  for (const seg of segmentos(itens)) {
    if (ehFutura(seg)) continue;
    const ini = seg.texto.match(RE_INICIO);
    if (!ini) continue;
    const resto = seg.texto.slice(ini[0].length);
    const fim = resto.match(RE_VALOR_FIM);
    if (!fim) continue;
    const desc = resto.slice(0, fim.index).replace(/\s*(R\$|US\$|USD)\s*$/i, '').trim();
    if (!desc || IGNORAR.test(desc)) continue;
    const negativo = Boolean(fim[1] || fim[2] || (fim[4] && /^(C|CR|-)$/i.test(fim[4])));
    const valor = (parseValorBR(fim[3]) ?? 0) * (negativo ? -1 : 1);
    if (!valor) continue;
    const ddmm = ini[1] ?? `${ini[3].padStart(2, '0')}/${MESES[ini[4].toUpperCase()]}`;
    // ano com 1 ou 3 dígitos é coluna cortada (ex.: "01/12/2" no boleto da Porto): o ano vem do vencimento
    const anoExplicito = ini[2] && (ini[2].length === 2 || ini[2].length === 4) ? (ini[2].length === 2 ? `20${ini[2]}` : ini[2]) : null;
    const sep = separarParcela(desc.replace(/\s*-?\s*parcela\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})$/i, (_m, a: string, b: string) => ` ${a.padStart(2, '0')}/${b.padStart(2, '0')}`));
    // "TAG PORTO ... 11/26" é mês/ano de referência (nov/26), não parcela 11 de 26: o "NN" é o mês da compra e o "AA" o ano do vencimento.
    const mesAno = sep.atual != null && sep.total != null && sep.atual === Number(ddmm.slice(3, 5)) && [Number(vencimento.slice(2, 4)), Number(vencimento.slice(2, 4)) - 1].includes(sep.total);
    const { descricao, atual, total } = mesAno ? { descricao: desc, atual: null, total: null } : sep;
    const data = anoExplicito ? `${anoExplicito}-${ddmm.slice(3, 5)}-${ddmm.slice(0, 2)}` : inferirData(ddmm, vencimento, atual);
    // Algumas faturas repetem o detalhamento (resumo + extrato): a mesma linha na mesma página só entra uma vez.
    const chave = `${seg.p}|${ddmm}|${descricao}|${valor}`;
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    lidas.push({ data, descricao, parcelaAtual: atual, parcelasTotal: total, valor: Math.round(valor * 100) / 100, cartaoFinal: finalDe(seg) });
  }
  if (!lidas.length) throw new LeitorError('Não reconheci lançamentos neste PDF (layout diferente). Use "Colar texto" e me envie uma fatura de amostra para criar o leitor deste banco.');
  return {
    emissor: 'generico', final4, vencimento, totalEsperado: acharTotal(linhas, Math.round(lidas.reduce((t, l) => t + l.valor, 0) * 100) / 100),
    origemTotal: 'Total impresso na fatura (leitor genérico: se houver saldo anterior, pagamento ou crédito fora do detalhamento, justifique a diferença)',
    linhas: lidas,
  };
}
