import { describe, it, expect } from 'vitest';
import { calcular, resumoDecisao, variacaoPorPeriodo } from './indicadores';
import type { Ativo } from './carteira';

const base: Ativo = {
  codigo: 'HGLG11', classe: 'fii', nome: 'CSHG Log', instituicoes: ['Inter'], quantidade: 100, pm: 160, origemPm: 'histórico B3', custoCompleto: true,
  investido: 16000, preco: 150, dataPreco: '2026-11-26', mercado: 15000, resultado: -1000, resultadoPct: -0.0625, proventos: 1200, retornoTotal: 200,
  alvo: 170, atingiuAlvo: false, cnpj: null,
};
const provs = [
  { data: '2026-10-15', codigo: 'HGLG11', tipo: 'rendimento' as const, valor: 110, instituicao: 'Inter' },
  { data: '2026-09-15', codigo: 'HGLG11', tipo: 'rendimento' as const, valor: 110, instituicao: 'Inter' },
  { data: '2024-01-15', codigo: 'HGLG11', tipo: 'rendimento' as const, valor: 980, instituicao: 'Inter' },
];

describe('Indicadores do ativo', () => {
  const i = calcular(base, provs, { preco: 150, anterior: 148, data: '2026-11-26' }, 60000, [{ data: '2026-03-01', preco: 140 }, { data: '2026-06-01', preco: 165 }], '2026-11-26');
  it('variação do dia e desde a entrada', () => {
    expect(i.varDia).toBeCloseTo(150 / 148 - 1);
    expect(i.varDiaValor).toBe(200);
    expect(i.varEntrada).toBeCloseTo(-0.0625);
  });
  it('proventos, retorno total e preço de equilíbrio', () => {
    expect(i.proventosTotal).toBe(1200);
    expect(i.proventos12m).toBe(220);
    expect(i.retornoTotal).toBe(200);
    expect(i.equilibrio).toBe(148); // (16000 − 1200) / 100
    expect(i.yoc).toBeCloseTo(220 / 16000);
    expect(i.dy12m).toBeCloseTo(2.2 / 150);
    expect(i.numeroMagico).toBe(Math.ceil(150 / (2.2 / 12)));
    expect(i.peso).toBe(0.25);
    expect([i.minimo52, i.maximo52]).toEqual([140, 165]);
  });
  it('texto de decisão mostra prejuízo de preço compensado pelos proventos', () => {
    const t = resumoDecisao(base, i, 150).join(' ').replace(/\u00a0/g, ' ');
    expect(t).toContain('prejuízo de 6,3% (−R$ 1.000,00)');
    expect(t).toContain('Os proventos já cobrem a queda do preço.');
    expect(t).toContain('acima de R$ 148,00');
  });
  it('sem preço médio pede o dado em vez de inventar resultado', () => {
    const s = calcular({ ...base, pm: null, investido: null }, provs, undefined, 60000, [], '2026-11-26');
    expect(s.retornoTotal).toBeNull();
    expect(resumoDecisao({ ...base, pm: null }, s, 150)[0]).toContain('Sem preço médio');
  });
});

describe('Variação por período de uma instituição', () => {
  const cot = new Map([['AAA', { preco: 11, anterior: 10, data: '2026-12-01' }], ['BBB', { preco: 20, anterior: 21, data: '2026-12-01' }]]);
  const hist = new Map([
    ['AAA', [{ data: '2026-10-30', preco: 8 }, { data: '2026-11-20', preco: 9 }, { data: '2026-11-24', preco: 10 }, { data: '2026-11-28', preco: 10 }]],
    ['BBB', [{ data: '2026-11-24', preco: 25 }]],
  ]);
  const v = variacaoPorPeriodo([{ codigo: 'AAA', quantidade: 100 }, { codigo: 'BBB', quantidade: 10 }, { codigo: 'CDB1', quantidade: 1 }], cot, hist, '2026-12-01');
  it('hoje usa o fechamento anterior', () => {
    expect(v.dia!.valor).toBe(90); // 100×(11−10) + 10×(20−21)
    expect(v.dia!.pct).toBeCloseTo(90 / 1210);
    expect(v.dia!.cobertos).toBe(2);
    expect(v.dia!.total).toBe(3);
  });
  it('7 dias usa o último fechamento até a data alvo', () => {
    expect(v.semana!.valor).toBe(50); // AAA ref 10 (24/11): +100; BBB ref 25: −50
  });
  it('30 dias ignora ativo sem histórico até a data', () => {
    expect(v.mes!.valor).toBe(300); // só AAA (ref 8 em 30/10); BBB sem preço até 31/10
    expect(v.mes!.cobertos).toBe(1);
  });
  it('sem nenhum preço de referência devolve null', () => {
    expect(variacaoPorPeriodo([{ codigo: 'CDB1', quantidade: 1 }], cot, hist, '2026-12-01').semana).toBeNull();
  });
});
