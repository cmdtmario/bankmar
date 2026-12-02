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

// ---------------------------------------------------------------------------
// Personal (IA)
export interface PerfilTreino { idade: number | null; peso: number | null; altura: number | null; tempo_treino: string | null; lesoes: string | null; objetivo: string; revisao_dias: number; proxima_revisao: string | null }
export interface PlanoPersonal { resumo: string; proxima_revisao_dias?: number; fichas: { nome: string; dia_semana: number | null; tipo: Ficha['tipo']; obs?: string | null; itens: { exercicio: string; series: number; reps: string; carga?: number | null; descanso_seg?: number | null; obs?: string | null }[] }[] }
export interface MsgPersonal { id: string; papel: 'aluno' | 'personal'; texto: string; automatica: boolean; plano: PlanoPersonal | null; aplicado_em: string | null; created_at: string }

export async function carregarPersonal() {
  const [p, m] = await Promise.all([
    supabase.from('tr_perfil').select('*').maybeSingle(),
    supabase.from('tr_personal_msgs').select('*').order('created_at').limit(200),
  ]);
  const perfil = ok(p) as PerfilTreino | null;
  return { perfil: perfil ? { ...perfil, peso: perfil.peso != null ? Number(perfil.peso) : null } : null, msgs: ok(m) as MsgPersonal[] };
}
export const salvarPerfilTreino = async (p: Partial<PerfilTreino>) =>
  ok(await supabase.from('tr_perfil').upsert({ ...p, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }));

async function chamarPersonal(body: Record<string, unknown>): Promise<MsgPersonal | null> {
  const { data, error } = await supabase.functions.invoke('personal', { body });
  if (error) {
    let msg = error.message;
    try { const j = await (error as { context?: Response }).context?.json(); if (j?.erro) msg = j.erro; } catch { /* corpo não é JSON */ }
    throw new Error(msg);
  }
  return (data as { msg: MsgPersonal | null }).msg;
}
export const conversarPersonal = (texto: string) => chamarPersonal({ acao: 'conversar', texto });
export const revisaoVencida = () => chamarPersonal({ acao: 'revisar' });

/** Aplica a semana proposta: cria as fichas novas e só depois apaga as antigas (o histórico de treinos fica). */
export async function aplicarPlano(msgId: string, plano: PlanoPersonal) {
  const antigas = (ok(await supabase.from('tr_fichas').select('id')) as { id: string }[]).map((f) => f.id);
  const fichas = plano.fichas.map((f, i) => ({ id: crypto.randomUUID(), nome: f.nome.slice(0, 80), dia_semana: f.dia_semana, tipo: f.tipo, ordem: i, obs: f.obs ?? null }));
  ok(await supabase.from('tr_fichas').insert(fichas));
  const itens = plano.fichas.flatMap((f, i) => f.itens.map((x, ordem) => ({ ficha_id: fichas[i].id, exercicio: x.exercicio, ordem, series: x.series, reps: String(x.reps).slice(0, 20), carga: x.carga ?? null, descanso_seg: x.descanso_seg ?? null, obs: x.obs ?? null })));
  if (itens.length) {
    const { error } = await supabase.from('tr_itens').insert(itens);
    if (error) { await supabase.from('tr_fichas').delete().in('id', fichas.map((f) => f.id)); throw new Error(error.message); }
  }
  if (antigas.length) ok(await supabase.from('tr_fichas').delete().in('id', antigas));
  ok(await supabase.from('tr_personal_msgs').update({ aplicado_em: new Date().toISOString() }).eq('id', msgId));
}
