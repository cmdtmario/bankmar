import { describe, expect, it } from 'vitest';

import { extratoPessoa } from './resumo';
describe('Extrato da pessoa mês a mês', () => {
  const itens = [{ competencia: '2026-09-01', valor: 1000 }, { competencia: '2026-10-01', valor: 800 }, { competencia: '2026-11-01', valor: 600 }, { competencia: '2026-12-01', valor: 1400 }];
  it('recebimentos quitam os meses mais antigos; mês seguinte fica a vencer', () => {
    const e = extratoPessoa(itens, [{ data: '2026-10-10', valor: 1200 }], '2026-11-01');
    expect(e.meses.map((m) => m.emAberto)).toEqual([0, 600, 600, 1400]);
    expect([e.anteriores, e.doMes, e.aVencer, e.saldo]).toEqual([600, 600, 1400, 1200]);
  });
  it('recebido a mais vira crédito', () => {
    const e = extratoPessoa(itens.slice(0, 1), [{ data: '2026-09-20', valor: 1500 }], '2026-11-01');
    expect([e.credito, e.saldo]).toEqual([500, -500]);
  });
});
