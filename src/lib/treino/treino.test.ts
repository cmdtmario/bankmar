import { describe, expect, it } from 'vitest';
import { CATALOGO, PLANO_SUGERIDO, linhasDoPlano, recorde, repsAlvo, seriesPorGrupo, ultimaVez, volume } from './index';

describe('Treino', () => {
  it('todo exercício do plano sugerido existe no catálogo e a semana segue o pedido', () => {
    for (const f of PLANO_SUGERIDO) for (const [ex] of f.itens) expect(CATALOGO.some((c) => c.id === ex), ex).toBe(true);
    expect(PLANO_SUGERIDO.map((f) => `${f.dia}:${f.tipo}`)).toEqual(['1:musculacao', '2:cardio', '3:musculacao', '4:musculacao', '5:cardio', '6:musculacao', '0:descanso']);
  });
  it('gera fichas e itens ligados', () => {
    let n = 0; const { fichas, itens } = linhasDoPlano(() => `id${n++}`);
    expect(fichas).toHaveLength(7);
    expect(itens.every((i) => fichas.some((f) => f.id === i.ficha_id))).toBe(true);
  });
  it('reps alvo, última vez, recorde, volume e séries por grupo', () => {
    expect([repsAlvo('8-12'), repsAlvo('15'), repsAlvo('45s'), repsAlvo('falha')]).toEqual([8, 15, null, null]);
    const s = [
      { exercicio: 'A', serie: 1, reps: 10, carga: 40, data: '2026-11-20' }, { exercicio: 'A', serie: 1, reps: 8, carga: 50, data: '2026-11-27' },
      { exercicio: 'A', serie: 2, reps: 6, carga: 50, data: '2026-11-27' },
    ];
    expect(ultimaVez(s, 'A')!.series.map((x) => x.reps)).toEqual([8, 6]);
    expect(recorde(s, 'A')).toEqual({ carga: 50, rm1: 63.3 });
    expect(volume(s)).toBe(1100);
    expect(seriesPorGrupo([{ exercicio: 'Barbell_Squat', series: 4 }, { exercicio: 'Rowing_Stationary', series: 1 }], CATALOGO)).toEqual([['Quadríceps', 4]]);
  });
});
