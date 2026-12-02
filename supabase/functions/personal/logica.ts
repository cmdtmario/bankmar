// Personal de hipertrofia: monta o contexto do aluno, o pedido à IA e interpreta a resposta (sem dependências do Deno).

export interface ExCat { id: string; nome: string; grupo: string }
export interface Perfil { idade: number | null; peso: number | null; altura: number | null; tempo_treino: string | null; lesoes: string | null; objetivo: string; revisao_dias: number; proxima_revisao: string | null }
export interface FichaC { id: string; nome: string; dia_semana: number | null; tipo: string; obs: string | null }
export interface ItemC { ficha_id: string; exercicio: string; ordem: number; series: number; reps: string; carga: number | null; descanso_seg: number | null; obs: string | null }
export interface SessaoC { id: string; nome: string; data: string; duracao_min: number | null; distancia_m: number | null; obs: string | null }
export interface SerieC { sessao_id: string; exercicio: string; serie: number; reps: number | null; carga: number | null }
export interface MsgC { papel: 'aluno' | 'personal'; texto: string; plano: unknown | null; aplicado_em: string | null }

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export const SISTEMA = `Você é o personal trainer do aluno dentro do app BankMaR, especializado em hipertrofia (ganho de massa magra) para homem adulto, com base em evidência científica. Fale em português do Brasil, direto e prático, como um bom personal fala com o aluno. Respostas curtas, legíveis no celular: no máximo 12 linhas de texto, use listas curtas quando ajudar. Explique o porquê de cada mudança em uma frase.

Princípios:
- Volume: 10 a 20 séries efetivas por grupo muscular por semana; comece no meio da faixa e ajuste pela resposta e recuperação.
- Frequência: cada grupo ao menos 2x por semana tende a ser melhor que 1x com o mesmo volume total.
- Esforço: séries a 0–3 repetições da falha (RIR 0–3); multiarticulares pesados RIR 1–3, isoladores mais perto da falha.
- Repetições: 6–10 nos multiarticulares, 10–20 nos isoladores (5–30 funciona com esforço alto).
- Progressão dupla: completou todas as séries no topo da faixa com boa técnica → sobe a carga (~2,5–5% ou o menor incremento) e volta ao começo da faixa.
- Descanso: 2–3 min multiarticulares, 60–120 s isoladores.
- Mesociclo de ~4–6 semanas com a mesma seleção de exercícios. A cada ~14 dias, check de ajuste (cargas, reps, volume) sem trocar a estrutura; trocas de exercício no fim do mesociclo, ou antes só por dor ou falta de equipamento.
- Deload (volume ~40–50% menor) quando houver queda de desempenho por 2 sessões seguidas, dor articular persistente, sono ruim ou fadiga acumulada, ou planejado a cada 4–8 semanas.
- Cardio (remo) moderado é compatível; evite intensidade alta logo antes de pernas e costas.

Segurança: dor aguda, dor articular que piora, formigamento ou tontura → parar o exercício e procurar médico ou fisioterapeuta; não diagnostique. Você não vê a execução: em exercícios técnicos dê pontos-chave e sugira gravar vídeo ou pedir ajuda presencial. Nutrição só no geral (proteína ~1,6–2,2 g/kg/dia, leve superávit, sono 7–9 h); dieta detalhada → nutricionista. Suplementos só creatina e whey; nada hormonal.

Se faltar dado do perfil (peso, altura, idade, tempo de treino, lesões) e ele importar para a decisão, pergunte antes de prescrever.

Quando mudar o treino (séries, reps, carga sugerida, descanso, exercícios ou dias), chame a ferramenta propor_plano com a SEMANA COMPLETA revisada (todas as fichas, inclusive as que não mudaram), usando só ids de exercício do catálogo informado. O aluno aplica com um toque. No texto, resuma só o que mudou. Se não houver mudança, não chame a ferramenta.`;

export const FERRAMENTA = {
  name: 'propor_plano',
  description: 'Propõe a semana de treino completa revisada para o aluno aplicar no app com um toque.',
  input_schema: {
    type: 'object',
    properties: {
      resumo: { type: 'string', description: 'O que mudou, em até 3 frases.' },
      proxima_revisao_dias: { type: 'integer', minimum: 7, maximum: 60, description: 'Em quantos dias revisar de novo.' },
      fichas: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            nome: { type: 'string' },
            dia_semana: { type: ['integer', 'null'], minimum: 0, maximum: 6, description: '0 = domingo' },
            tipo: { type: 'string', enum: ['musculacao', 'cardio', 'descanso'] },
            obs: { type: ['string', 'null'] },
            itens: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  exercicio: { type: 'string', description: 'id do catálogo' },
                  series: { type: 'integer', minimum: 1, maximum: 20 },
                  reps: { type: 'string', description: "ex.: '8-12', '15', '45s', 'falha', '30 min'" },
                  carga: { type: ['number', 'null'] },
                  descanso_seg: { type: ['integer', 'null'], minimum: 0, maximum: 900 },
                  obs: { type: ['string', 'null'] },
                },
                required: ['exercicio', 'series', 'reps'],
              },
            },
          },
          required: ['nome', 'tipo', 'itens'],
        },
      },
    },
    required: ['resumo', 'fichas'],
  },
};

const kg = (v: number | null) => (v == null ? '—' : String(v).replace('.', ','));

/** Contexto do aluno em texto compacto: perfil, semana atual, histórico recente e catálogo. */
export function contexto(p: { hoje: string; perfil: Perfil | null; fichas: FichaC[]; itens: ItemC[]; sessoes: SessaoC[]; series: SerieC[]; catalogo: ExCat[] }) {
  const nome = (id: string) => p.catalogo.find((c) => c.id === id)?.nome ?? id;
  const pf = p.perfil;
  const linhas: string[] = [`Hoje: ${p.hoje}.`];
  linhas.push(`Perfil: ${pf ? [pf.idade ? `${pf.idade} anos` : 'idade não informada', pf.peso ? `${String(pf.peso).replace('.', ',')} kg` : 'peso não informado', pf.altura ? `${pf.altura} cm` : 'altura não informada', pf.tempo_treino ? `treina há ${pf.tempo_treino}` : 'tempo de treino não informado', pf.lesoes ? `lesões/dores: ${pf.lesoes}` : 'sem lesões informadas', `objetivo: ${pf.objetivo}`].join('; ') : 'não preenchido'}.`);
  linhas.push('', 'Semana atual:');
  const ordem = [1, 2, 3, 4, 5, 6, 0, null];
  for (const d of ordem) for (const f of p.fichas.filter((x) => x.dia_semana === d)) {
    linhas.push(`- ${d == null ? 'Sem dia' : DIAS[d]}: ${f.nome} (${f.tipo})${f.obs ? ` — ${f.obs}` : ''}`);
    for (const i of p.itens.filter((x) => x.ficha_id === f.id).sort((a, b) => a.ordem - b.ordem))
      linhas.push(`  • ${nome(i.exercicio)} [${i.exercicio}]: ${i.series}×${i.reps}${i.carga != null ? ` @ ${kg(i.carga)} kg` : ''}${i.descanso_seg ? `, descanso ${i.descanso_seg}s` : ''}${i.obs ? ` (${i.obs})` : ''}`);
  }
  linhas.push('', 'Treinos feitos (mais recentes primeiro):');
  if (!p.sessoes.length) linhas.push('- nenhum registrado ainda');
  for (const s of p.sessoes) {
    const ss = p.series.filter((x) => x.sessao_id === s.id);
    const ex = [...new Set(ss.map((x) => x.exercicio))].map((e) => `${nome(e)} ${ss.filter((x) => x.exercicio === e).sort((a, b) => a.serie - b.serie).map((x) => `${kg(x.carga)}×${x.reps ?? '—'}`).join(', ')}`);
    linhas.push(`- ${s.data} ${s.nome}${s.duracao_min ? ` (${s.duracao_min} min)` : ''}${s.distancia_m ? ` ${s.distancia_m} m` : ''}: ${ex.join('; ') || 'sem séries'}${s.obs ? ` — obs: ${s.obs}` : ''}`);
  }
  linhas.push('', `Catálogo de exercícios (id: nome — grupo): ${p.catalogo.map((c) => `${c.id}: ${c.nome} — ${c.grupo}`).join(' | ')}`);
  return linhas.join('\n');
}

/** Histórico da conversa no formato da API (só texto; planos viram uma nota). */
export function historico(msgs: MsgC[]) {
  const out: { role: 'user' | 'assistant'; content: string }[] = [];
  for (const m of msgs) {
    const role = m.papel === 'aluno' ? 'user' : 'assistant';
    const texto = m.texto + (m.plano ? `\n[Propus um plano${m.aplicado_em ? ' — o aluno aplicou' : ' — ainda não aplicado'}]` : '');
    if (out.length && out.at(-1)!.role === role) out.at(-1)!.content += `\n\n${texto}`;
    else out.push({ role, content: texto });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

export interface PlanoProposto { resumo: string; proxima_revisao_dias?: number; fichas: { nome: string; dia_semana: number | null; tipo: string; obs?: string | null; itens: { exercicio: string; series: number; reps: string; carga?: number | null; descanso_seg?: number | null; obs?: string | null }[] }[] }

/** Lê a resposta da API: texto e, se houver, o plano proposto (só com exercícios conhecidos). */
export function lerResposta(r: { content?: { type: string; text?: string; name?: string; input?: unknown }[] }, idsValidos: Set<string>) {
  const texto = (r.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n').trim();
  const uso = (r.content ?? []).find((c) => c.type === 'tool_use' && c.name === 'propor_plano');
  let plano: PlanoProposto | null = null;
  if (uso?.input && typeof uso.input === 'object') {
    const p = uso.input as PlanoProposto;
    if (Array.isArray(p.fichas) && p.fichas.length) {
      plano = { ...p, fichas: p.fichas.map((f) => ({ ...f, dia_semana: f.dia_semana ?? null, itens: (f.itens ?? []).filter((i) => idsValidos.has(i.exercicio)) })) };
    }
  }
  return { texto: texto || (plano ? plano.resumo : 'Sem resposta.'), plano };
}

export function somaDias(data: string, dias: number) {
  const d = new Date(`${data}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
