// RF-60: leitura dos arquivos exportados da Área do Investidor B3 (.xlsx), reconhecidos pelas colunas.
import * as XLSX from 'xlsx';

export interface Negociacao { data: string; tipo: 'Compra' | 'Venda'; mercado: string; instituicao: string; codigo: string; quantidade: number; preco: number; valor: number; chave: string }
export interface Movimentacao { data: string; entrada: boolean; tipo: string; produto: string; codigo: string; instituicao: string; quantidade: number; preco: number | null; valor: number | null; chave: string }
export interface ProventoReceber { codigo: string; produto: string; tipo: string; evento: string; previsao: string | null; instituicao: string; quantidade: number; valor: number; chave: string }
export type Classe = 'acao' | 'bdr' | 'etf' | 'fii' | 'fundo' | 'renda_fixa' | 'tesouro' | 'coe' | 'previdencia' | 'outro';
export interface Posicao { classe: Classe; codigo: string; produto: string; instituicao: string; cnpj: string | null; isin: string | null; emissor: string | null; indexador: string | null; vencimento: string | null; quantidade: number; preco: number | null; valor: number | null; valorAplicado: number | null }

/** `avisos`: o que não foi lido e por quê (abas ou linhas ignoradas). Nada é descartado sem aparecer aqui. */
export type ArquivoB3 = { ignoradas: number; avisos: string[] } & (
  | { tipo: 'negociacao'; linhas: Negociacao[] }
  | { tipo: 'movimentacao'; linhas: Movimentacao[] }
  | { tipo: 'proventos'; linhas: ProventoReceber[] }
  | { tipo: 'posicao'; linhas: Posicao[] }
  | { tipo: 'recebidos'; linhas: Movimentacao[] });

export class ArquivoB3Error extends Error {}

type Cel = string | number | null | undefined;
const s = (v: Cel) => (v == null ? '' : String(v).trim());
const n = (v: Cel): number | null => {
  if (typeof v === 'number') return v;
  const t = s(v);
  if (!t || t === '-') return null;
  const x = Number(t.replace(/\./g, '').replace(',', '.'));
  return isFinite(x) ? x : null;
};
const d = (v: Cel): string | null => {
  const m = s(v).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
/** "PETR4F" (fracionário) -> "PETR4" (RF-60a). */
export const codigoBase = (c: string) => {
  const t = c.trim().toUpperCase();
  return /^[A-Z0-9]{4}\d{1,2}F$/.test(t) ? t.slice(0, -1) : t;
};
/** "CPTS11 - CAPITANIA ..." -> "CPTS11" */
export const codigoDoProduto = (p: string) => codigoBase(p.split(' - ')[0]);
const chave = (...partes: (string | number | null)[]) => partes.map((x) => String(x ?? '')).join('|');

const COLS = {
  negociacao: ['Data do Negócio', 'Tipo de Movimentação', 'Mercado', 'Instituição', 'Código de Negociação', 'Quantidade', 'Preço', 'Valor'],
  movimentacao: ['Entrada/Saída', 'Data', 'Movimentação', 'Produto', 'Instituição', 'Quantidade'],
  proventos: ['Produto', 'Tipo de Evento', 'Previsão de pagamento', 'Valor líquido'],
  recebidos: ['Produto', 'Pagamento', 'Tipo de Evento', 'Valor líquido'],
};

function tabela(ws: XLSX.WorkSheet): Record<string, Cel>[] {
  return XLSX.utils.sheet_to_json<Record<string, Cel>>(ws, { raw: true, defval: null });
}
const temColunas = (linhas: Record<string, Cel>[], cols: string[]) => linhas.length > 0 && cols.every((c) => c in linhas[0]);

/** Nome da aba sem acento, caixa ou espaços extras: "Ações " -> "acoes". */
const normalizar = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const CLASSE_ABA: [RegExp, Classe][] = [
  [/^aco(es)?$|^acao$/, 'acao'], [/^bdrs?$/, 'bdr'], [/^etfs?$/, 'etf'],
  [/^fundos? (de investimentos?|imobiliarios?)$|^fiis?$/, 'fii'], [/^renda fixa$/, 'renda_fixa'],
  [/^tesouro( direto)?$/, 'tesouro'], [/^coes?$/, 'coe'],
];
/** Classe da aba da Posição pelo nome (tolerante a acento, plural e espaços). */
export const classeDaAba = (aba: string): Classe | null => CLASSE_ABA.find(([r]) => r.test(normalizar(aba)))?.[1] ?? null;
/** Aba com cara de Posição (produto, instituição e quantidade) mesmo que o nome não seja conhecido. */
const COLS_POSICAO = ['Produto', 'Instituição', 'Quantidade'];

export function lerArquivoB3(dados: ArrayBuffer | Uint8Array): ArquivoB3 {
  const wb = XLSX.read(dados, { type: 'array' });
  const primeira = tabela(wb.Sheets[wb.SheetNames[0]]);
  let ignoradas = 0;
  const avisos: string[] = [];
  const aviso = (n: number, motivo: string) => { if (n) avisos.push(`${n} linha(s) ignorada(s): ${motivo}.`); };

  if (temColunas(primeira, COLS.negociacao)) {
    const linhas: Negociacao[] = [];
    const vistas = new Map<string, number>();
    for (const r of primeira) {
      const data = d(r['Data do Negócio']);
      const tipo = s(r['Tipo de Movimentação']);
      const q = n(r['Quantidade']);
      if (!data || (tipo !== 'Compra' && tipo !== 'Venda') || q == null) { ignoradas++; continue; }
      const base = chave(data, tipo, s(r['Instituição']), s(r['Código de Negociação']), q, n(r['Preço']), n(r['Valor']));
      const k = (vistas.get(base) ?? 0) + 1; // linhas idênticas no mesmo dia são negócios distintos
      vistas.set(base, k);
      linhas.push({ data, tipo, mercado: s(r['Mercado']), instituicao: s(r['Instituição']), codigo: codigoBase(s(r['Código de Negociação'])), quantidade: q, preco: n(r['Preço']) ?? 0, valor: n(r['Valor']) ?? 0, chave: `${base}|${k}` });
    }
    aviso(ignoradas, 'sem data, sem Compra/Venda ou sem quantidade');
    return { tipo: 'negociacao', linhas, ignoradas, avisos };
  }

  if (temColunas(primeira, COLS.movimentacao)) {
    const linhas: Movimentacao[] = [];
    const vistas = new Map<string, number>();
    for (const r of primeira) {
      const data = d(r['Data']);
      const q = n(r['Quantidade']);
      if (!data || q == null) { ignoradas++; continue; }
      const produto = s(r['Produto']);
      const base = chave(data, s(r['Entrada/Saída']), s(r['Movimentação']), produto, s(r['Instituição']), q, n(r['Preço unitário']), n(r['Valor da Operação']));
      const k = (vistas.get(base) ?? 0) + 1;
      vistas.set(base, k);
      linhas.push({ data, entrada: /cr[eé]dito/i.test(s(r['Entrada/Saída'])), tipo: s(r['Movimentação']), produto, codigo: codigoDoProduto(produto), instituicao: s(r['Instituição']), quantidade: q, preco: n(r['Preço unitário']), valor: n(r['Valor da Operação']), chave: `${base}|${k}` });
    }
    aviso(ignoradas, 'sem data ou sem quantidade');
    return { tipo: 'movimentacao', linhas, ignoradas, avisos };
  }

  // Proventos recebidos: viram lançamentos de provento como os da Movimentação (sem duplicar os que já vieram de lá).
  if (temColunas(primeira, COLS.recebidos)) {
    const linhas: Movimentacao[] = [];
    const nomeEvento = (e: string) => (/divid/i.test(e) ? 'Dividendo' : /juros sobre capital|jcp/i.test(e) ? 'Juros Sobre Capital Próprio' : /rendimento/i.test(e) ? 'Rendimento' : /juros/i.test(e) ? 'Juros' : e);
    for (const r of primeira) {
      const produto = s(r['Produto']);
      const data = d(r['Pagamento']);
      const valor = n(r['Valor líquido']);
      if (!produto || !data || valor == null) { ignoradas++; continue; }
      const evento = nomeEvento(s(r['Tipo de Evento']));
      linhas.push({ data, entrada: true, tipo: evento, produto, codigo: codigoDoProduto(produto), instituicao: s(r['Instituição']), quantidade: n(r['Quantidade']) ?? 0, preco: n(r['Preço unitário']), valor,
        chave: chave('recebido', data, evento, produto, s(r['Instituição']), valor) });
    }
    aviso(ignoradas, 'sem produto, data de pagamento ou valor');
    return { tipo: 'recebidos', linhas, ignoradas, avisos };
  }

  if (temColunas(primeira, COLS.proventos)) {
    const linhas: ProventoReceber[] = [];
    for (const r of primeira) {
      const produto = s(r['Produto']);
      const valor = n(r['Valor líquido']);
      if (!produto || valor == null) { ignoradas++; continue; }
      const previsao = d(r['Previsão de pagamento']);
      linhas.push({ codigo: codigoDoProduto(produto), produto, tipo: s(r['Tipo']), evento: s(r['Tipo de Evento']), previsao, instituicao: s(r['Instituição']), quantidade: n(r['Quantidade']) ?? 0, valor, chave: chave(produto, s(r['Tipo de Evento']), previsao, s(r['Instituição']), valor) });
    }
    aviso(ignoradas, 'sem produto ou valor (linha de total)');
    return { tipo: 'proventos', linhas, ignoradas, avisos };
  }

  // Posição: uma aba por classe. Reconhece pelo nome da aba; aba desconhecida com colunas de posição entra como "outro".
  const abasPosicao = wb.SheetNames.map((aba) => ({ aba, classe: classeDaAba(aba), linhas: tabela(wb.Sheets[aba]) }))
    .filter((x) => x.classe || temColunas(x.linhas, COLS_POSICAO));
  if (abasPosicao.length) {
    const linhas: Posicao[] = [];
    for (const outra of wb.SheetNames.filter((a) => !abasPosicao.some((x) => x.aba === a))) {
      const qtd = tabela(wb.Sheets[outra]).length;
      if (qtd) { ignoradas += qtd; avisos.push(`Aba "${outra}" não reconhecida como posição: ${qtd} linha(s) ignorada(s).`); }
    }
    for (const { aba, classe: daAba, linhas: rs } of abasPosicao) {
      const classe = daAba ?? 'outro';
      if (!daAba) avisos.push(`Aba "${aba}" com nome desconhecido: lida como "Outros".`);
      let semQtd = 0;
      for (const r of rs) {
        const produto = s(r['Produto']);
        const q = n(r['Quantidade']);
        if (!produto || q == null) { if (produto) semQtd++; ignoradas++; continue; }
        const codigo = codigoBase(s(r['Código de Negociação']) || s(r['Código']) || s(r['Código ISIN']) || produto);
        const ehFii = classe === 'fii' && /FII|IMOB|FIAGRO|AGRO|INFRA/i.test(produto);
        linhas.push({
          classe: classe === 'fii' && !ehFii ? 'fundo' : classe,
          codigo, produto,
          instituicao: s(r['Instituição']),
          cnpj: s(r['CNPJ da Empresa']) || s(r['CNPJ do Fundo']) || null,
          isin: (s(r['Código ISIN / Distribuição']) || s(r['Código ISIN'])).split(' - ')[0] || null,
          emissor: s(r['Emissor']) || s(r['Escriturador']) || s(r['Administrador']) || null,
          indexador: s(r['Indexador']) || null,
          vencimento: d(r['Vencimento']),
          quantidade: q,
          preco: n(r['Preço de Fechamento']) ?? n(r['Preço Atualizado CURVA']) ?? n(r['Preço Atualizado MTM']),
          valor: n(r['Valor Atualizado']) ?? n(r['Valor Atualizado CURVA']) ?? n(r['Valor Atualizado MTM']) ?? n(r['Valor Atualizado FECHAMENTO']) ?? n(r['Valor Aplicado']),
          valorAplicado: n(r['Valor Aplicado']),
        });
      }
      if (semQtd) avisos.push(`Aba "${aba}": ${semQtd} linha(s) sem quantidade ignorada(s).`);
    }
    return { tipo: 'posicao', linhas, ignoradas, avisos };
  }


  // caso extremo 10: formato desconhecido — nada é importado
  const cols = Object.keys(primeira[0] ?? {}).join(', ') || '(planilha vazia)';
  throw new ArquivoB3Error(`Arquivo da B3 não reconhecido. Abas: ${wb.SheetNames.join(', ')}. Colunas da primeira aba: ${cols}. Esperado: Negociação, Movimentação, Posição, Proventos recebidos ou Proventos a receber.`);
}
