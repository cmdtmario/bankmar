// Lógica pura da função diária (testada em src/lib/investimentos/diario.test.ts).

/** Se `hoje` (AAAA-MM-DD) é o 1º dia útil do mês (seg–sex, sem feriados), devolve a competência do mês anterior. */
export function primeiroDiaUtil(hoje: string): string | null {
  const d = new Date(hoje + 'T12:00:00Z');
  const p = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  while (p.getUTCDay() === 0 || p.getUTCDay() === 6) p.setUTCDate(p.getUTCDate() + 1);
  if (p.toISOString().slice(0, 10) !== hoje) return null;
  const ant = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  return ant.toISOString().slice(0, 10);
}

interface Pos { classe: string; codigo: string; instituicao: string; quantidade: number; valor: number | null }
interface Manual { instituicao: string; produto: string; classe: string; saldo: number }

/** Valor de cada linha da foto: negociáveis pela cotação do dia; demais pelo valor da posição; saldos manuais mais recentes. */
export function valorDaFoto(pos: Pos[], precos: Map<string, number>, manuais: Manual[]) {
  const out = new Map<string, { classe: string; instituicao: string; codigo: string; valor: number }>();
  const add = (classe: string, instituicao: string, codigo: string, valor: number) => {
    const k = `${classe}|${instituicao}|${codigo}`;
    const v = out.get(k);
    out.set(k, { classe, instituicao, codigo, valor: Math.round(((v?.valor ?? 0) + valor) * 100) / 100 });
  };
  for (const p of pos) {
    const preco = precos.get(p.codigo);
    add(p.classe, p.instituicao, p.codigo, preco != null ? preco * Number(p.quantidade) : Number(p.valor ?? 0));
  }
  const vistos = new Set<string>();
  for (const m of manuais) {
    const k = `${m.instituicao}|${m.produto}`;
    if (vistos.has(k)) continue;
    vistos.add(k);
    add(m.classe, m.instituicao, m.produto, Number(m.saldo));
  }
  return [...out.values()];
}

/** Data de Brasília (AAAA-MM-DD) de um instante em segundos. */
export function dataBrasilia(seg: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(seg * 1000));
}

/** Data (AAAA-MM-DD) de um instante no fuso informado; sem fuso válido, Brasília. */
export function dataNoFuso(fuso?: string): (seg: number) => string {
  let f: Intl.DateTimeFormat;
  try { f = new Intl.DateTimeFormat('en-CA', { timeZone: fuso || 'America/Sao_Paulo' }); }
  catch { f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }); }
  return (seg) => f.format(new Date(seg * 1000));
}

export interface CotacaoAoVivo { codigo: string; preco: number; anterior: number | null; hora: string; dias: { data: string; preco: number }[] }

/** Lê a resposta do gráfico do Yahoo: preço atual, fechamento do pregão anterior e os fechamentos diários. */
export function lerYahoo(codigo: string, j: unknown): CotacaoAoVivo | null {
  type Meta = { regularMarketPrice?: number; regularMarketTime?: number; chartPreviousClose?: number; exchangeTimezoneName?: string };
  const r = (j as { chart?: { result?: { meta?: Meta; timestamp?: number[]; indicators?: { quote?: { close?: (number | null)[] }[] } }[] } })?.chart?.result?.[0];
  const meta = r?.meta;
  const preco = meta?.regularMarketPrice;
  if (typeof preco !== 'number' || !(preco > 0)) return null;
  // Os candles diários vêm marcados no início do dia da bolsa: câmbio (USDBRL=X, EURBRL=X) à meia-noite
  // de Londres, que em Brasília ainda é o dia anterior. A data do pregão é lida no fuso da própria bolsa.
  const dataDoPregao = dataNoFuso(meta!.exchangeTimezoneName);
  const hoje = dataDoPregao(meta!.regularMarketTime ?? Date.now() / 1000);
  const ts = r?.timestamp ?? [];
  const fech = r?.indicators?.quote?.[0]?.close ?? [];
  const porDia = new Map<string, number>();
  ts.forEach((t, i) => { const v = fech[i]; if (typeof v === 'number' && v > 0) porDia.set(dataDoPregao(t), Math.round(v * 1e4) / 1e4); });
  porDia.set(hoje, preco);
  const dias = [...porDia.entries()].map(([data, p]) => ({ data, preco: p })).sort((a, b) => a.data.localeCompare(b.data));
  const antes = dias.filter((d) => d.data < hoje);
  const anterior = antes.length ? antes[antes.length - 1].preco : (typeof meta!.chartPreviousClose === 'number' ? meta!.chartPreviousClose : null);
  return { codigo, preco, anterior, hora: new Date((meta!.regularMarketTime ?? Date.now() / 1000) * 1000).toISOString(), dias };
}

/** Pregão da B3 (com margem para o leilão de fechamento): seg–sex, 10h00–18h15 de Brasília. */
export function pregaoAberto(agora: Date): boolean {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(agora);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  if (['Sat', 'Sun'].includes(g('weekday'))) return false;
  const min = Number(g('hour')) * 60 + Number(g('minute'));
  return min >= 600 && min <= 1095;
}

export const INDICES: Record<string, string> = { IBOV: '^BVSP', DOLAR: 'USDBRL=X', EURO: 'EURBRL=X' };

/** Códigos válidos para cotar (ticker da B3), sem repetição. */
export const codigoCotavel = (c: string) => /^[A-Z0-9]{4,6}\d{0,2}$/.test(c) && /\d$/.test(c);

/**
 * Ativos com saldo pelas negociações (compras − vendas > 0). Sem Posição da B3 a carteira é montada por eles,
 * então precisam de cotação. Com Posição, só entram os negociados depois dela.
 */
export function codigosComSaldo(negs: { codigo: string; tipo: string; quantidade: number | string; data: string }[], dataPosicao: string | null): string[] {
  const saldo = new Map<string, { q: number; ultimo: string }>();
  for (const n of negs) {
    const x = saldo.get(n.codigo) ?? { q: 0, ultimo: '' };
    x.q += (n.tipo === 'Compra' ? 1 : -1) * Number(n.quantidade);
    if (n.data > x.ultimo) x.ultimo = n.data;
    saldo.set(n.codigo, x);
  }
  return [...saldo].filter(([c, x]) => x.q > 1e-6 && codigoCotavel(c) && (!dataPosicao || x.ultimo > dataPosicao)).map(([c]) => c).sort();
}

// ---------------------------------------------------------------------------
// Recomendações de analistas (Yahoo Finance: upgradeDowngradeHistory + recommendationTrend).

export type Recomendacao = 'compra' | 'manter' | 'venda';
export interface CasaRecomendacao { casa: string; nota: Recomendacao; original: string; data: string }
export interface Recomendacoes { codigo: string; compra: number; manter: number; venda: number; casas: CasaRecomendacao[]; fonte: 'casas' | 'consenso' }

/** Traduz a nota da casa ("Outperform", "Equal-Weight", "Underperform"…) para compra, manter ou venda. */
export function classificarNota(nota: string): Recomendacao | null {
  const n = nota.toLowerCase().trim();
  if (!n) return null;
  if (/under|sell|reduce|negative|venda/.test(n)) return 'venda';
  if (/outperform|overweight|buy|accumulate|^add$|positive|top pick|compra/.test(n)) return 'compra';
  if (/hold|neutral|perform|equal|in-line|in line|sector weight|market weight|mantener|manter|neutro/.test(n)) return 'manter';
  return null;
}

/** Lê o quoteSummary do Yahoo. Prefere a última nota de cada casa nos últimos 12 meses;
 *  sem casas, usa o consenso do mês (recommendationTrend). Sem nada, devolve null. */
export function lerRecomendacoes(codigo: string, j: unknown, agoraSeg = Date.now() / 1000): Recomendacoes | null {
  type Hist = { epochGradeDate?: number; firm?: string; toGrade?: string };
  type Trend = { period?: string; strongBuy?: number; buy?: number; hold?: number; sell?: number; strongSell?: number };
  const r = (j as { quoteSummary?: { result?: { upgradeDowngradeHistory?: { history?: Hist[] }; recommendationTrend?: { trend?: Trend[] } }[] } })?.quoteSummary?.result?.[0];
  if (!r) return null;
  const limite = agoraSeg - 365 * 86400;
  const ultima = new Map<string, CasaRecomendacao & { t: number }>();
  for (const h of r.upgradeDowngradeHistory?.history ?? []) {
    const t = h.epochGradeDate ?? 0;
    const casa = (h.firm ?? '').trim();
    const nota = classificarNota(h.toGrade ?? '');
    if (!casa || !nota || t < limite) continue;
    const k = casa.toLowerCase();
    if ((ultima.get(k)?.t ?? -1) < t) ultima.set(k, { casa, nota, original: (h.toGrade ?? '').trim(), data: dataBrasilia(t), t });
  }
  if (ultima.size) {
    const casas = [...ultima.values()].sort((a, b) => b.t - a.t).map(({ t: _t, ...c }) => c);
    const conta = (n: Recomendacao) => casas.filter((c) => c.nota === n).length;
    return { codigo, compra: conta('compra'), manter: conta('manter'), venda: conta('venda'), casas, fonte: 'casas' };
  }
  const m = (r.recommendationTrend?.trend ?? []).find((x) => x.period === '0m');
  if (!m) return null;
  const compra = (m.strongBuy ?? 0) + (m.buy ?? 0), manter = m.hold ?? 0, venda = (m.sell ?? 0) + (m.strongSell ?? 0);
  return compra + manter + venda ? { codigo, compra, manter, venda, casas: [], fonte: 'consenso' } : null;
}

/** Resumo do selo: a recomendação com mais casas e quantas ("Compra +3"). Empate vai para manter. */
export function resumoRecomendacao(r: { compra: number; manter: number; venda: number }): { nota: Recomendacao; n: number } | null {
  const total = r.compra + r.manter + r.venda;
  if (!total) return null;
  if (r.compra > r.manter && r.compra > r.venda) return { nota: 'compra', n: r.compra };
  if (r.venda > r.manter && r.venda > r.compra) return { nota: 'venda', n: r.venda };
  return { nota: 'manter', n: r.manter || Math.max(r.compra, r.venda) };
}
