// Treino: catálogo (base pública free-exercise-db, Unlicense), plano sugerido e cálculos.
import catalogoBruto from './catalogo.json';

export interface Exercicio { id: string; nome: string; grupo: string; secundarios: string[]; equipamento: string; imagens: number; custom?: boolean }
export const CATALOGO = catalogoBruto as Exercicio[];
export const GRUPOS = ['Peito', 'Costas', 'Ombros', 'Bíceps', 'Tríceps', 'Quadríceps', 'Posterior de coxa', 'Glúteos', 'Panturrilha', 'Abdômen', 'Trapézio', 'Lombar', 'Adutores', 'Antebraço', 'Cardio'];
export const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export const imagensDe = (e: Pick<Exercicio, 'id' | 'imagens' | 'custom'>) =>
  e.custom ? [] : Array.from({ length: e.imagens }, (_, i) => `/exercicios/${e.id}/${i}.webp`);

type ItemPlano = [exercicio: string, series: number, reps: string, descanso: number, obs?: string];
type FichaPlano = { nome: string; dia: number; tipo: 'musculacao' | 'cardio' | 'descanso'; obs?: string; itens: ItemPlano[] };

/**
 * Plano sugerido para hipertrofia (36 anos): Seg pernas, Ter remo, Qua costas e bíceps, Qui peito e tríceps,
 * Sex remo, Sáb full body com foco em ombros, Dom descanso ativo opcional. Cargas ficam em branco para você preencher.
 */
export const PLANO_SUGERIDO: FichaPlano[] = [
  { nome: 'Pernas', dia: 1, tipo: 'musculacao', obs: 'Aqueça 5–10 min e faça 2 séries leves de aquecimento no primeiro exercício.', itens: [
    ['Barbell_Squat', 4, '6-10', 150], ['Leg_Press', 4, '10-12', 120], ['Romanian_Deadlift', 4, '8-10', 120],
    ['Leg_Extensions', 3, '12-15', 75], ['Lying_Leg_Curls', 3, '10-12', 75], ['Barbell_Hip_Thrust', 3, '8-12', 90],
    ['Standing_Calf_Raises', 4, '12-15', 60], ['Plank', 3, '45s', 45]] },
  { nome: 'Remo', dia: 2, tipo: 'cardio', obs: 'Ritmo moderado; dá para alternar com tiros (1 min forte / 2 min leve).', itens: [['Rowing_Stationary', 1, '30-40 min', 0]] },
  { nome: 'Costas e bíceps', dia: 3, tipo: 'musculacao', itens: [
    ['Pullups', 4, '6-10', 120, 'Se não fechar as repetições, use o graviton ou troque por puxada.'], ['Wide-Grip_Lat_Pulldown', 3, '10-12', 90],
    ['Bent_Over_Barbell_Row', 4, '8-10', 120], ['One-Arm_Dumbbell_Row', 3, '10-12', 75], ['Seated_Cable_Rows', 3, '10-12', 75],
    ['Straight-Arm_Pulldown', 3, '12-15', 60], ['Barbell_Curl', 3, '8-12', 75], ['Hammer_Curls', 3, '10-12', 60]] },
  { nome: 'Peito e tríceps', dia: 4, tipo: 'musculacao', itens: [
    ['Barbell_Bench_Press_-_Medium_Grip', 4, '6-10', 150], ['Incline_Dumbbell_Press', 4, '8-12', 120], ['Butterfly', 3, '12-15', 75],
    ['Cable_Crossover', 3, '12-15', 60], ['Dips_-_Chest_Version', 3, 'falha', 90], ['Triceps_Pushdown_-_Rope_Attachment', 3, '10-12', 60],
    ['Lying_Triceps_Press', 3, '10-12', 75], ['Cable_Rope_Overhead_Triceps_Extension', 3, '12-15', 60]] },
  { nome: 'Remo', dia: 5, tipo: 'cardio', itens: [['Rowing_Stationary', 1, '30-40 min', 0]] },
  { nome: 'Full body · foco em ombros', dia: 6, tipo: 'musculacao', obs: 'Ombros primeiro, com volume maior; o resto do corpo com volume de manutenção.', itens: [
    ['Seated_Dumbbell_Press', 4, '8-10', 120], ['Side_Lateral_Raise', 4, '12-15', 60], ['Reverse_Flyes', 3, '12-15', 60],
    ['Face_Pull', 3, '15', 60], ['Front_Dumbbell_Raise', 2, '12', 60], ['Goblet_Squat', 3, '10-12', 90],
    ['Dumbbell_Bench_Press', 3, '10', 90], ['Seated_Cable_Rows', 3, '10', 75], ['Barbell_Shrug', 3, '12', 60], ['Reverse_Crunch', 3, '12-15', 45]] },
  { nome: 'Descanso ativo (opcional)', dia: 0, tipo: 'descanso', obs: 'Livre: caminhada, bike, alongamento ou remo leve — ou descanso total.', itens: [] },
];

/** Linhas para inserir no banco a partir do plano sugerido (ids das fichas gerados aqui). */
export function linhasDoPlano(uuid: () => string) {
  const fichas = PLANO_SUGERIDO.map((f, i) => ({ id: uuid(), nome: f.nome, dia_semana: f.dia, tipo: f.tipo, ordem: i, obs: f.obs ?? null }));
  const itens = PLANO_SUGERIDO.flatMap((f, i) => f.itens.map(([exercicio, series, reps, descanso, obs], ordem) =>
    ({ ficha_id: fichas[i].id, exercicio, ordem, series, reps, carga: null, descanso_seg: descanso, obs: obs ?? null })));
  return { fichas, itens };
}

/** Repetições-alvo: menor número de uma faixa ('8-12' → 8), ou null para tempo/falha. */
export function repsAlvo(reps: string): number | null {
  const m = reps.trim().match(/^(\d+)(?:\s*-\s*\d+)?$/);
  return m ? Number(m[1]) : null;
}

export interface SerieFeita { exercicio: string; serie: number; reps: number | null; carga: number | null; data: string }
/** Última vez que fez o exercício: as séries daquela sessão, na ordem. */
export function ultimaVez(series: SerieFeita[], exercicio: string) {
  const doEx = series.filter((s) => s.exercicio === exercicio);
  if (!doEx.length) return null;
  const data = doEx.map((s) => s.data).sort().at(-1)!;
  return { data, series: doEx.filter((s) => s.data === data).sort((a, b) => a.serie - b.serie) };
}
/** Recorde: maior carga e o 1RM estimado (Epley) do exercício. */
export function recorde(series: SerieFeita[], exercicio: string) {
  const v = series.filter((s) => s.exercicio === exercicio && s.carga && s.reps);
  if (!v.length) return null;
  const rm = (s: SerieFeita) => s.carga! * (1 + s.reps! / 30);
  const melhor = v.reduce((a, b) => (rm(b) > rm(a) ? b : a));
  return { carga: Math.max(...v.map((s) => s.carga!)), rm1: Math.round(rm(melhor) * 10) / 10 };
}
/** Volume (séries × reps × carga) de um conjunto de séries. */
export const volume = (series: { reps: number | null; carga: number | null }[]) =>
  Math.round(series.reduce((s, x) => s + (x.reps ?? 0) * (x.carga ?? 0), 0));

/** Séries por grupo muscular na semana planejada (para ver o equilíbrio do treino). */
export function seriesPorGrupo(itens: { exercicio: string; series: number }[], catalogo: Exercicio[]) {
  const m = new Map<string, number>();
  for (const i of itens) {
    const e = catalogo.find((x) => x.id === i.exercicio);
    if (!e || e.grupo === 'Cardio') continue;
    m.set(e.grupo, (m.get(e.grupo) ?? 0) + i.series);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}
