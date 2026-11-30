import { supabase, ok } from '../supabase';
import { CATALOGO, linhasDoPlano, type Exercicio, type SerieFeita } from './index';

export interface Ficha { id: string; nome: string; dia_semana: number | null; tipo: 'musculacao' | 'cardio' | 'descanso'; ordem: number; obs: string | null }
export interface ItemFicha { id: string; ficha_id: string; exercicio: string; ordem: number; series: number; reps: string; carga: number | null; descanso_seg: number | null; obs: string | null }
export interface Sessao { id: string; ficha_id: string | null; nome: string; data: string; inicio: string | null; fim: string | null; duracao_min: number | null; distancia_m: number | null; obs: string | null }
export interface DadosTreino { fichas: Ficha[]; itens: ItemFicha[]; sessoes: Sessao[]; series: (SerieFeita & { sessao_id: string })[]; custom: Exercicio[] }

export async function carregarTreino(): Promise<DadosTreino> {
  const [f, i, s, sr, c] = await Promise.all([
    supabase.from('tr_fichas').select('*').order('ordem'),
    supabase.from('tr_itens').select('*').order('ordem'),
    supabase.from('tr_sessoes').select('*').order('data', { ascending: false }).limit(400),
    supabase.from('tr_series').select('sessao_id, exercicio, serie, reps, carga').limit(20000),
    supabase.from('tr_exercicios_custom').select('*').order('nome'),
  ]);
  const sessoes = ok(s) as Sessao[];
  const dataDe = new Map(sessoes.map((x) => [x.id, x.data]));
  return {
    fichas: ok(f) as Ficha[],
    itens: (ok(i) as ItemFicha[]).map((x) => ({ ...x, carga: x.carga != null ? Number(x.carga) : null })),
    sessoes,
    series: (ok(sr) as { sessao_id: string; exercicio: string; serie: number; reps: number | null; carga: number | null }[])
      .map((x) => ({ ...x, carga: x.carga != null ? Number(x.carga) : null, data: dataDe.get(x.sessao_id) ?? '' })),
    custom: (ok(c) as { id: string; nome: string; grupo: string; equipamento: string | null }[])
      .map((x) => ({ id: `custom:${x.id}`, nome: x.nome, grupo: x.grupo, secundarios: [], equipamento: x.equipamento ?? '', imagens: 0, custom: true })),
  };
}

export const catalogoCom = (d: Pick<DadosTreino, 'custom'> | null) => [...CATALOGO, ...(d?.custom ?? [])];

export async function semearPlano() {
  const { fichas, itens } = linhasDoPlano(() => crypto.randomUUID());
  ok(await supabase.from('tr_fichas').insert(fichas));
  ok(await supabase.from('tr_itens').insert(itens));
}
export const salvarFicha = async (f: Partial<Ficha> & { nome: string }) =>
  ok(await (f.id ? supabase.from('tr_fichas').update(f).eq('id', f.id) : supabase.from('tr_fichas').insert(f)).select().single()) as Ficha;
export const removerFicha = async (id: string) => ok(await supabase.from('tr_fichas').delete().eq('id', id));
export const salvarItem = async (i: Partial<ItemFicha>) =>
  ok(await (i.id ? supabase.from('tr_itens').update(i).eq('id', i.id) : supabase.from('tr_itens').insert(i)));
export const removerItem = async (id: string) => ok(await supabase.from('tr_itens').delete().eq('id', id));
/** Troca a ordem de dois itens. */
export async function trocarOrdem(a: ItemFicha, b: ItemFicha) {
  ok(await supabase.from('tr_itens').update({ ordem: b.ordem }).eq('id', a.id));
  ok(await supabase.from('tr_itens').update({ ordem: a.ordem }).eq('id', b.id));
}
export async function criarExercicio(nome: string, grupo: string, equipamento: string) {
  const r = ok(await supabase.from('tr_exercicios_custom').insert({ nome, grupo, equipamento }).select().single()) as { id: string };
  return `custom:${r.id}`;
}
export async function salvarSessao(s: Omit<Sessao, 'id'>, series: { exercicio: string; serie: number; reps: number | null; carga: number | null }[]) {
  const r = ok(await supabase.from('tr_sessoes').insert(s).select().single()) as Sessao;
  if (series.length) {
    const { error } = await supabase.from('tr_series').insert(series.map((x) => ({ ...x, sessao_id: r.id })));
    if (error) { await supabase.from('tr_sessoes').delete().eq('id', r.id); throw new Error(error.message); }
  }
  return r;
}
export const removerSessao = async (id: string) => ok(await supabase.from('tr_sessoes').delete().eq('id', id));
