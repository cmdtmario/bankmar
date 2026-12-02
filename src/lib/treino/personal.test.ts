import { describe, expect, it } from 'vitest';
import { contexto, historico, lerResposta, somaDias } from '../../../supabase/functions/personal/logica';
import catFn from '../../../supabase/functions/personal/catalogo.json';
import { CATALOGO } from './index';

describe('Personal (IA)', () => {
  it('o catálogo da função é o mesmo do app', () => expect(catFn).toEqual(CATALOGO));
  it('contexto traz perfil, semana, histórico e catálogo', () => {
    const t = contexto({ hoje: '2026-12-02', perfil: { idade: 36, peso: 80, altura: 178, tempo_treino: '5 anos', lesoes: null, objetivo: 'Hipertrofia', revisao_dias: 14, proxima_revisao: null },
      fichas: [{ id: 'f1', nome: 'Pernas', dia_semana: 1, tipo: 'musculacao', obs: null }],
      itens: [{ ficha_id: 'f1', exercicio: 'Barbell_Squat', ordem: 0, series: 4, reps: '6-10', carga: 60, descanso_seg: 150, obs: null }],
      sessoes: [{ id: 's1', nome: 'Pernas', data: '2026-12-01', duracao_min: 60, distancia_m: null, obs: null }],
      series: [{ sessao_id: 's1', exercicio: 'Barbell_Squat', serie: 1, reps: 8, carga: 60 }],
      catalogo: CATALOGO });
    expect(t).toContain('36 anos; 80 kg; 178 cm');
    expect(t).toContain('Segunda: Pernas');
    expect(t).toContain('Agachamento livre [Barbell_Squat]: 4×6-10 @ 60 kg');
    expect(t).toContain('2026-12-01 Pernas (60 min): Agachamento livre 60×8');
  });
  it('histórico começa no aluno e junta mensagens seguidas', () => {
    const h = historico([{ papel: 'personal', texto: 'oi', plano: null, aplicado_em: null }, { papel: 'aluno', texto: 'a', plano: null, aplicado_em: null }, { papel: 'aluno', texto: 'b', plano: null, aplicado_em: null }, { papel: 'personal', texto: 'ok', plano: {}, aplicado_em: null }]);
    expect(h).toEqual([{ role: 'user', content: 'a\n\nb' }, { role: 'assistant', content: 'ok\n[Propus um plano — ainda não aplicado]' }]);
  });
  it('lê texto e plano, descartando exercício desconhecido', () => {
    const r = lerResposta({ content: [{ type: 'text', text: 'Subi a carga.' }, { type: 'tool_use', name: 'propor_plano', input: { resumo: 'x', fichas: [{ nome: 'Pernas', dia_semana: 1, tipo: 'musculacao', itens: [{ exercicio: 'Barbell_Squat', series: 4, reps: '6-8', carga: 62.5 }, { exercicio: 'Inventado', series: 3, reps: '10' }] }] } }] }, new Set(['Barbell_Squat']));
    expect(r.texto).toBe('Subi a carga.');
    expect(r.plano!.fichas[0].itens.map((i) => i.exercicio)).toEqual(['Barbell_Squat']);
    expect(somaDias('2026-12-25', 14)).toBe('2027-01-08');
  });
});
