// Acesso a dados de investimentos (Supabase) e montagem da carteira para as telas.
import { supabase, ok } from '../supabase';
import type { ArquivoB3, Movimentacao, Negociacao, Posicao, Classe } from './b3';
import { calcularCustos, consolidar, criarAgrupador, extrairProventos, posicoesDerivadas, type Ajuste, type Ativo, type Provento, type CustoAtivo } from './carteira';
import { hojeBrasilia, somaCentavos } from '../formato';
import type { Cotacao } from './indicadores';

export const INDICES = ['IBOV', 'DOLAR', 'EURO'] as const;

async function todas<T>(tabela: string, ordem: string, filtro?: (q: ReturnType<typeof supabase.from>) => unknown): Promise<T[]> {
  const out: T[] = [];
  for (let de = 0; ; de += 1000) {
    let q = supabase.from(tabela).select('*').order(ordem).range(de, de + 999);
    if (filtro) q = filtro(q as never) as typeof q;
    const lote = ok(await q) as T[];
    out.push(...lote);
    if (lote.length < 1000) return out;
  }
}

async function inserirEmLotes(tabela: string, linhas: Record<string, unknown>[], conflito?: string) {
  let novas = 0;
  for (let i = 0; i < linhas.length; i += 500) {
    const lote = linhas.slice(i, i + 500);
    const r = conflito
      ? await supabase.from(tabela).upsert(lote, { onConflict: conflito, ignoreDuplicates: true }).select('id')
      : await supabase.from(tabela).insert(lote).select('id');
    novas += (ok(r) as unknown[]).length;
  }
  return novas;
}

/** RF-60 / RF-61: grava um arquivo da B3 sem duplicar. */
export async function importarArquivoB3(arq: ArquivoB3, nome: string): Promise<{ novas: number; total: number; dataRef?: string }> {
  let novas = 0;
  let dataRef: string | undefined;
  if (arq.tipo === 'negociacao') {
    novas = await inserirEmLotes('inv_negociacoes', arq.linhas.map(({ data, tipo, mercado, instituicao, codigo, quantidade, preco, valor, chave }) => ({ data, tipo, mercado, instituicao, codigo, quantidade, preco, valor, chave })), 'user_id,chave');
  } else if (arq.tipo === 'movimentacao') {
    novas = await inserirEmLotes('inv_movimentacoes', arq.linhas.map(({ data, entrada, tipo, produto, codigo, instituicao, quantidade, preco, valor, chave }) => ({ data, entrada, tipo, produto, codigo, instituicao, quantidade, preco, valor, chave })), 'user_id,chave');
  } else if (arq.tipo === 'recebidos') {
    // Não duplica o que já veio da Movimentação (mesmo ativo, dia, tipo e valor).
    const datas = arq.linhas.map((l) => l.data).sort();
    const ja = datas.length ? (ok(await supabase.from('inv_movimentacoes').select('data, codigo, tipo, valor').gte('data', datas[0]).lte('data', datas.at(-1)!)) as { data: string; codigo: string; tipo: string; valor: number | null }[]) : [];
    const existe = (l: Movimentacao) => ja.some((m) => m.data === l.data && m.codigo === l.codigo && m.tipo.toLowerCase() === l.tipo.toLowerCase() && Math.abs(Number(m.valor ?? 0) - (l.valor ?? 0)) < 0.02);
    const novasLinhas = arq.linhas.filter((l) => !existe(l));
    novas = await inserirEmLotes('inv_movimentacoes', novasLinhas.map(({ data, entrada, tipo, produto, codigo, instituicao, quantidade, preco, valor, chave }) => ({ data, entrada, tipo, produto, codigo, instituicao, quantidade, preco, valor, chave })), 'user_id,chave');
  } else if (arq.tipo === 'proventos') {
    ok(await supabase.from('inv_proventos_receber').delete().gte('id', 0));
    novas = await inserirEmLotes('inv_proventos_receber', arq.linhas.map(({ codigo, produto, tipo, evento, previsao, instituicao, quantidade, valor }) => ({ codigo, produto, tipo, evento, previsao, instituicao, quantidade, valor })));
  } else {
    dataRef = nome.match(/(\d{4}-\d{2}-\d{2})/)?.[1] ?? new Date().toISOString().slice(0, 10);
    ok(await supabase.from('inv_posicoes').delete().eq('data_ref', dataRef));
    novas = await inserirEmLotes('inv_posicoes', arq.linhas.map((p) => ({ data_ref: dataRef, classe: p.classe, codigo: p.codigo, produto: p.produto, instituicao: p.instituicao, cnpj: p.cnpj, isin: p.isin, emissor: p.emissor, indexador: p.indexador, vencimento: p.vencimento, quantidade: p.quantidade, preco: p.preco, valor: p.valor, valor_aplicado: p.valorAplicado })));
  }
  ok(await supabase.from('import_log').insert({ tipo: `b3_${arq.tipo}`, arquivo: nome, importadas: novas, ignoradas: arq.ignoradas + (arq.linhas.length - novas), detalhes: { linhas: arq.linhas.length, dataRef, avisos: arq.avisos } }));
  return { novas, total: arq.linhas.length, dataRef };
}

/** Arquivo rejeitado (formato não reconhecido ou erro ao gravar) também fica no histórico de importações. */
export async function registrarFalhaB3(nome: string, erro: string) {
  await supabase.from('import_log').insert({ tipo: 'b3_falha', arquivo: nome, importadas: 0, ignoradas: 0, detalhes: { erro: erro.slice(0, 500) } });
}

export interface SaldoManual { id: string; instituicao: string; produto: string; classe: Classe; competencia: string; saldo: number; aportes: number | null }
export interface ProventoReceberDb { codigo: string; produto: string; evento: string; previsao: string | null; instituicao: string; valor: number }

export interface Carteira {
  ativos: Ativo[];
  manuais: SaldoManual[]; // último saldo de cada produto fora da B3
  proventos: Provento[];
  aReceber: ProventoReceberDb[];
  custos: Map<string, CustoAtivo>;
  fotos: { competencia: string; valor: number }[];
  dataPosicao: string | null;
  totalB3: number;
  /** ativos cuja posição foi montada pelas negociações (sem arquivo de Posição) */
  derivados: string[];
  totalManual: number;
  agrupar: (i: string) => string;
  temDados: boolean;
  cotacoes: Map<string, Cotacao>;
  /** Recalcula os ativos com cotações novas (ao vivo), sem ir ao banco. */
  comCotacoes: (novas: Map<string, Cotacao>) => Carteira;
}

export async function carregarCarteira(): Promise<Carteira> {
  const ultimaPos = ok(await supabase.from('inv_posicoes').select('data_ref').order('data_ref', { ascending: false }).limit(1)) as { data_ref: string }[];
  const dataPosicao = ultimaPos[0]?.data_ref ?? null;
  const [negs, movs, posicoes, ajustes, cot, receber, manuais, fotos, inst] = await Promise.all([
    todas<Negociacao>('inv_negociacoes', 'id'),
    todas<Movimentacao>('inv_movimentacoes', 'id'),
    dataPosicao ? todas<Posicao & { valor_aplicado: number | null }>('inv_posicoes', 'id', (q) => (q as unknown as { eq: (a: string, b: string) => unknown }).eq('data_ref', dataPosicao)) : Promise.resolve([]),
    supabase.from('inv_ajustes').select('*'),
    supabase.from('inv_cotacoes_recentes').select('*'),
    supabase.from('inv_proventos_receber').select('*').order('previsao'),
    supabase.from('inv_saldos_manuais').select('*').order('competencia', { ascending: false }),
    supabase.from('inv_fotos').select('competencia, valor'),
    supabase.from('inv_instituicoes').select('*'),
  ]);
  const num = <T extends object>(x: T, campos: string[]): T => { const r = x as Record<string, unknown>; for (const c of campos) if (r[c] != null) r[c] = Number(r[c]); return x; };
  const n2 = negs.map((x) => num(x, ['quantidade', 'preco', 'valor']));
  const m2 = movs.map((x) => num(x, ['quantidade', 'preco', 'valor']));
  const p2 = posicoes.map((x) => ({ ...num(x, ['quantidade', 'preco', 'valor', 'valor_aplicado']), valorAplicado: x.valor_aplicado != null ? Number(x.valor_aplicado) : null })) as Posicao[];
  const cotacoes = new Map<string, Cotacao>();
  for (const c of ok(cot) as { codigo: string; data: string; preco: number; anterior: number | null; atualizado_em: string }[])
    cotacoes.set(c.codigo, { preco: Number(c.preco), anterior: c.anterior != null ? Number(c.anterior) : null, data: c.data, hora: c.atualizado_em });
  const agrupar = criarAgrupador(ok(inst) as { nome_original: string; grupo: string }[]);
  const custos = calcularCustos(n2, m2);
  const proventos = extrairProventos(m2);
  const ajustesN = (ok(ajustes) as Ajuste[]).map((a) => ({ ...a, preco_medio: a.preco_medio != null ? Number(a.preco_medio) : null, preco_alvo: a.preco_alvo != null ? Number(a.preco_alvo) : null }));
  // Sem Posição importada (ou com negócios depois dela): completa pela história de negociações e movimentações.
  const derivadas = posicoesDerivadas(custos, n2, m2, p2, dataPosicao);
  p2.push(...derivadas);
  const ativos = consolidar({ posicoes: p2, custos, ajustes: ajustesN, proventos, cotacoes, dataPosicao, agrupar });
  const ultimos = new Map<string, SaldoManual>();
  for (const s of ok(manuais) as SaldoManual[]) { const k = `${s.instituicao}|${s.produto}`; if (!ultimos.has(k)) ultimos.set(k, { ...s, saldo: Number(s.saldo) }); }
  const porMes = new Map<string, number>();
  for (const f of ok(fotos) as { competencia: string; valor: number }[]) porMes.set(f.competencia, somaCentavos([porMes.get(f.competencia) ?? 0, Number(f.valor)]));
  const totalB3 = somaCentavos(ativos.map((a) => a.mercado));
  const totalManual = somaCentavos([...ultimos.values()].map((s) => s.saldo));
  const carteira: Carteira = {
    cotacoes, comCotacoes: (novas) => {
      const todas = new Map([...carteira.cotacoes, ...novas]);
      const at = consolidar({ posicoes: p2, custos, ajustes: ajustesN, proventos, cotacoes: todas, dataPosicao, agrupar });
      return { ...carteira, cotacoes: todas, ativos: at, totalB3: somaCentavos(at.map((a) => a.mercado)) };
    },
    ativos, manuais: [...ultimos.values()], proventos, custos, derivados: derivadas.map((x) => x.codigo),
    aReceber: (ok(receber) as ProventoReceberDb[]).map((r) => ({ ...r, valor: Number(r.valor) })),
    fotos: [...porMes.entries()].map(([competencia, valor]) => ({ competencia, valor })).sort((a, b) => a.competencia.localeCompare(b.competencia)),
    dataPosicao, totalB3, totalManual, agrupar, temDados: Boolean(dataPosicao || negs.length),
  };
  return carteira;
}

export async function salvarAjuste(codigo: string, campos: { preco_medio?: number | null; preco_alvo?: number | null; origem?: string }) {
  ok(await supabase.from('inv_ajustes').upsert({ codigo, ...campos }, { onConflict: 'user_id,codigo' }));
}

/** RF-62: cotação ao vivo (atraso de ~15 min). Também grava o dia no histórico.
 *  `codigos`: ativos negociáveis da carteira — inclui os montados pelas negociações, que não estão na Posição. */
export async function cotacoesAoVivo(codigos: string[] = []): Promise<{ cotacoes: Map<string, Cotacao>; falhas: string[] }> {
  const { data, error } = await supabase.functions.invoke('investimentos-diario', { body: { acao: 'ao_vivo', codigos } });
  if (error) throw new Error('Não foi possível buscar as cotações agora. Os valores mostrados são os da última atualização.');
  const r = data as { cotacoes: { codigo: string; preco: number; anterior: number | null; hora: string }[]; falhas: string[] };
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  return { cotacoes: new Map(r.cotacoes.map((c) => [c.codigo, { preco: c.preco, anterior: c.anterior, data: hoje, hora: c.hora }])), falhas: r.falhas };
}

/** Fechamentos diários de um ativo (até 2 anos). Se ainda não houver histórico guardado, busca e guarda. */
export async function historicoDe(codigo: string): Promise<{ data: string; preco: number }[]> {
  const ler = async () => (ok(await supabase.from('inv_cotacoes').select('data, preco').eq('codigo', codigo).order('data').limit(800)) as { data: string; preco: number }[]).map((x) => ({ data: x.data, preco: Number(x.preco) }));
  let h = await ler();
  if (h.length < 30) {
    await supabase.functions.invoke('investimentos-diario', { body: { acao: 'historico', codigos: [codigo] } });
    h = await ler();
  }
  return h;
}

/** Fechamentos diários dos últimos ~40 dias de vários ativos, para a variação de 7 e 30 dias.
 *  Quem ainda não tem fechamento de 30 dias atrás guardado tem o histórico buscado uma vez (até 60 ativos). */
export async function fechamentosRecentes(codigos: string[], hoje = hojeBrasilia()): Promise<Map<string, { data: string; preco: number }[]>> {
  const dia = (n: number) => new Date(Date.parse(hoje + 'T12:00:00Z') - n * 864e5).toISOString().slice(0, 10);
  const desde = dia(40), alvo = dia(30);
  const ler = async () => {
    const m = new Map<string, { data: string; preco: number }[]>();
    if (!codigos.length) return m;
    for (let de = 0; de < 20000; de += 1000) {
      const lote = ok(await supabase.from('inv_cotacoes').select('codigo, data, preco').in('codigo', codigos).gte('data', desde)
        .order('data').order('codigo').range(de, de + 999)) as { codigo: string; data: string; preco: number }[];
      for (const x of lote) { const l = m.get(x.codigo) ?? []; l.push({ data: x.data, preco: Number(x.preco) }); m.set(x.codigo, l); }
      if (lote.length < 1000) break;
    }
    for (const l of m.values()) l.sort((a, b) => a.data.localeCompare(b.data));
    return m;
  };
  let m = await ler();
  const faltam = codigos.filter((c) => !(m.get(c) ?? []).some((x) => x.data <= alvo));
  if (faltam.length) {
    await supabase.functions.invoke('investimentos-diario', { body: { acao: 'historico', codigos: faltam.slice(0, 60) } });
    m = await ler();
  }
  return m;
}

export type { CasaRecomendacao, Recomendacao } from '../../../supabase/functions/investimentos-diario/logica';
export interface RecomendacaoAtivo { codigo: string; compra: number; manter: number; venda: number; casas: import('../../../supabase/functions/investimentos-diario/logica').CasaRecomendacao[]; fonte: 'casas' | 'consenso' | 'nenhuma'; atualizado_em: string }

/** Recomendações de analistas guardadas; as que faltam ou têm mais de 20h são renovadas no Yahoo (lotes de 60). */
export async function recomendacoesDe(codigos: string[]): Promise<Map<string, RecomendacaoAtivo>> {
  const ler = async () => new Map((ok(await supabase.from('inv_recomendacoes').select('*').in('codigo', codigos)) as RecomendacaoAtivo[]).map((r) => [r.codigo, r]));
  if (!codigos.length) return new Map();
  let m = await ler();
  const velho = Date.now() - 20 * 3600e3;
  const renovar = codigos.filter((c) => { const r = m.get(c); return !r || Date.parse(r.atualizado_em) < velho; });
  if (renovar.length) {
    for (let i = 0; i < renovar.length; i += 60)
      await supabase.functions.invoke('investimentos-diario', { body: { acao: 'recomendacoes', codigos: renovar.slice(i, i + 60) } });
    m = await ler();
  }
  return m;
}
