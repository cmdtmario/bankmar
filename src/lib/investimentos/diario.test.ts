import { describe, it, expect } from 'vitest';
import { primeiroDiaUtil, valorDaFoto, classificarNota, lerRecomendacoes, resumoRecomendacao } from '../../../supabase/functions/investimentos-diario/logica';

describe('Função diária de investimentos', () => {
  it('1º dia útil do mês gera a foto do mês anterior', () => {
    expect(primeiroDiaUtil('2026-12-01')).toBe('2026-11-01'); // terça
    expect(primeiroDiaUtil('2026-11-02')).toBe('2026-10-01'); // 1/11 é domingo
    expect(primeiroDiaUtil('2026-11-03')).toBeNull();
  });
  it('foto usa cotação para negociáveis, valor da posição para o resto e o último saldo manual', () => {
    const f = valorDaFoto(
      [{ classe: 'acao', codigo: 'PETR4', instituicao: 'Inter', quantidade: 10, valor: 300 }, { classe: 'renda_fixa', codigo: 'CDB1', instituicao: 'Inter', quantidade: 2, valor: 2090.01 }],
      new Map([['PETR4', 40]]),
      [{ instituicao: 'Brasilprev', produto: 'PGBL', classe: 'previdencia', saldo: 5000 }, { instituicao: 'Brasilprev', produto: 'PGBL', classe: 'previdencia', saldo: 4000 }],
    );
    expect(f.map((x) => [x.codigo, x.valor])).toEqual([['PETR4', 400], ['CDB1', 2090.01], ['PGBL', 5000]]);
  });
});

import { lerYahoo, pregaoAberto } from '../../../supabase/functions/investimentos-diario/logica';
describe('Cotação ao vivo (Yahoo)', () => {
  const t = (d: string) => Date.parse(d) / 1000;
  const resp = { chart: { result: [{ meta: { regularMarketPrice: 32.5, regularMarketTime: t('2026-11-26T15:30:00Z'), chartPreviousClose: 29 },
    timestamp: [t('2026-11-24T13:00:00Z'), t('2026-11-25T13:00:00Z'), t('2026-11-26T13:00:00Z')], indicators: { quote: [{ close: [30, 31, 32.1] }] } }] } };
  it('preço atual, fechamento do pregão anterior e dias', () => {
    const c = lerYahoo('PETR4', resp)!;
    expect(c.preco).toBe(32.5);
    expect(c.anterior).toBe(31);
    expect(c.dias).toEqual([{ data: '2026-11-24', preco: 30 }, { data: '2026-11-25', preco: 31 }, { data: '2026-11-26', preco: 32.5 }]);
  });
  it('resposta vazia ou sem preço não vira cotação', () => {
    expect(lerYahoo('XXXX3', { chart: { result: null } })).toBeNull();
    expect(lerYahoo('XXXX3', { chart: { result: [{ meta: { regularMarketPrice: 0 } }] } })).toBeNull();
  });
  it('pregão só em dia útil, das 10h às 18h15 de Brasília', () => {
    expect(pregaoAberto(new Date('2026-11-26T14:00:00Z'))).toBe(true);  // qui 11h
    expect(pregaoAberto(new Date('2026-11-26T12:00:00Z'))).toBe(false); // qui 9h
    expect(pregaoAberto(new Date('2026-11-28T14:00:00Z'))).toBe(false); // sábado
  });
});

describe('Recomendações de analistas (Yahoo)', () => {
  const agora = Date.parse('2026-12-01T12:00:00Z') / 1000;
  const dia = (s: string) => Date.parse(s + 'T15:00:00Z') / 1000;
  it('classifica as notas das casas', () => {
    expect(classificarNota('Outperform')).toBe('compra');
    expect(classificarNota('Strong Buy')).toBe('compra');
    expect(classificarNota('Market Outperform')).toBe('compra');
    expect(classificarNota('Overweight')).toBe('compra');
    expect(classificarNota('Neutral')).toBe('manter');
    expect(classificarNota('Market Perform')).toBe('manter');
    expect(classificarNota('Equal-Weight')).toBe('manter');
    expect(classificarNota('Underperform')).toBe('venda');
    expect(classificarNota('Underweight')).toBe('venda');
    expect(classificarNota('Sell')).toBe('venda');
    expect(classificarNota('')).toBeNull();
  });
  it('usa a última nota de cada casa nos últimos 12 meses', () => {
    const j = { quoteSummary: { result: [{
      upgradeDowngradeHistory: { history: [
        { epochGradeDate: dia('2026-11-20'), firm: 'Itaú BBA', toGrade: 'Outperform' },
        { epochGradeDate: dia('2026-05-10'), firm: 'Itaú BBA', toGrade: 'Market Perform' },
        { epochGradeDate: dia('2026-10-01'), firm: 'XP Investimentos', toGrade: 'Buy' },
        { epochGradeDate: dia('2026-09-15'), firm: 'Bradesco BBI', toGrade: 'Neutral' },
        { epochGradeDate: dia('2026-08-01'), firm: 'BTG Pactual', toGrade: 'Buy' },
        { epochGradeDate: dia('2024-01-01'), firm: 'Citi', toGrade: 'Sell' },
      ] },
      recommendationTrend: { trend: [{ period: '0m', strongBuy: 9, buy: 0, hold: 0, sell: 0, strongSell: 0 }] },
    }] } };
    const r = lerRecomendacoes('PETR4', j, agora)!;
    expect(r.fonte).toBe('casas');
    expect([r.compra, r.manter, r.venda]).toEqual([3, 1, 0]);
    expect(r.casas[0]).toEqual({ casa: 'Itaú BBA', nota: 'compra', original: 'Outperform', data: '2026-11-20' });
    expect(r.casas.map((c) => c.casa)).not.toContain('Citi');
    expect(resumoRecomendacao(r)).toEqual({ nota: 'compra', n: 3 });
  });
  it('sem casas, usa o consenso do mês; sem nada, null', () => {
    const j = { quoteSummary: { result: [{ recommendationTrend: { trend: [{ period: '0m', strongBuy: 2, buy: 3, hold: 4, sell: 1, strongSell: 0 }] } }] } };
    expect(lerRecomendacoes('VALE3', j, agora)).toEqual({ codigo: 'VALE3', compra: 5, manter: 4, venda: 1, casas: [], fonte: 'consenso' });
    expect(lerRecomendacoes('HGLG11', { quoteSummary: { result: [{}] } }, agora)).toBeNull();
    expect(lerRecomendacoes('X', { quoteSummary: { result: null, error: { code: 'Not Found' } } }, agora)).toBeNull();
  });
  it('empate vai para manter', () => {
    expect(resumoRecomendacao({ compra: 2, manter: 0, venda: 2 })).toEqual({ nota: 'manter', n: 2 });
    expect(resumoRecomendacao({ compra: 0, manter: 0, venda: 0 })).toBeNull();
  });
});

describe('Câmbio no Yahoo (candles à meia-noite de Londres)', () => {
  // 01/12 e 02/12 às 00:00 UTC = 21:00 do dia anterior em Brasília.
  const t = (d: string) => Date.parse(d + 'T00:00:00Z') / 1000;
  const resp = { chart: { result: [{
    meta: { regularMarketPrice: 5.40, regularMarketTime: Date.parse('2026-12-02T19:30:00Z') / 1000, chartPreviousClose: 5.30, exchangeTimezoneName: 'Europe/London', gmtoffset: 0 },
    timestamp: [t('2026-11-28'), t('2026-12-01'), t('2026-12-02')],
    indicators: { quote: [{ close: [5.35, 5.50, 5.40] }] },
  }] } };
  it('o fechamento anterior é o do dia útil anterior, não o próprio preço de hoje', () => {
    const c = lerYahoo('DOLAR', resp)!;
    expect(c.preco).toBe(5.40);
    expect(c.anterior).toBe(5.50);
    expect(c.dias.map((d) => d.data)).toEqual(['2026-11-28', '2026-12-01', '2026-12-02']);
  });
});
