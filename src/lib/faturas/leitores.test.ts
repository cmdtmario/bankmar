import { describe, it, expect } from 'vitest';
import itauFix from './__fixtures__/itau-azul-2026-07.json';
import caixaFix from './__fixtures__/caixa-2026-08.json';
import { lerItau } from './itau';
import { lerCaixa } from './caixa';
import { lerFatura } from './index';
import { lerTextoTabular } from './texto';
import { separarParcela, inferirData } from './comum';
import { somaCentavos } from '../formato';
import { LeitorError, type TextItem } from './tipos';

const soma = (ls: { valor: number }[]) => somaCentavos(ls.map((l) => l.valor));

describe('Leitor Itaú (amostra Itaú Azul Infinite, venc. 08/07/2026)', () => {
  const f = lerItau(itauFix as TextItem[]);
  it('lê cabeçalho sem dados pessoais (RF-21a)', () => {
    expect(f.vencimento).toBe('2026-07-08');
    expect(f.final4).toBe('2781');
    expect(f.totalEsperado).toBe(4057.0);
    expect(JSON.stringify(f)).not.toMatch(/TITULAR|ENDERECO|000\.000\.000/);
  });
  it('soma das linhas confere com o total impresso (RF-26)', () => {
    expect(soma(f.linhas)).toBe(4057.0);
  });
  it('não importa pagamentos nem "próximas faturas"', () => {
    expect(f.linhas.some((l) => /PAGAMENTO/i.test(l.descricao))).toBe(false);
    // ZARA aparece 01/02 nesta fatura e 02/02 em "próximas faturas": só a 01/02 entra
    expect(f.linhas.filter((l) => l.descricao.startsWith('ZARA')).map((l) => l.parcelaAtual)).toEqual([1]);
  });
  it('separa parcela e infere o ano da compra', () => {
    const azul = f.linhas.find((l) => l.descricao === 'AZULCLFQGT')!;
    expect([azul.parcelaAtual, azul.parcelasTotal, azul.data]).toEqual([12, 12, '2025-07-25']);
    const samsung = f.linhas.find((l) => l.descricao.startsWith('EC*SAMSUNG'))!;
    expect([samsung.parcelaAtual, samsung.parcelasTotal, samsung.data, samsung.valor]).toEqual([5, 18, '2026-02-26', 459.76]);
  });
  it('mantém estornos negativos (RF-27)', () => {
    expect(f.linhas.find((l) => l.descricao === 'UNIDAS LOCADORA SA')!.valor).toBe(-0.01);
  });
  it('recusa PDF de outro banco sem importar nada (caso 1)', () => {
    expect(() => lerItau(caixaFix as TextItem[])).toThrow(LeitorError);
  });
});

describe('Leitor Caixa (amostra Caixa Visa/Elo, venc. 08/08/2026)', () => {
  const f = lerCaixa(caixaFix as TextItem[]);
  it('lê cabeçalho', () => {
    expect(f.vencimento).toBe('2026-08-08');
    expect(f.final4).toBe('4570');
    expect(f.totalEsperado).toBe(2197.44);
  });
  it('soma das linhas confere com o total impresso (RF-26)', () => {
    expect(soma(f.linhas)).toBe(2197.44);
    expect(f.linhas).toHaveLength(8);
  });
  it('trata crédito, parcela e compra internacional', () => {
    expect(f.linhas.find((l) => l.descricao.startsWith('IOF Zero'))!.valor).toBe(-42.77);
    const af = f.linhas.find((l) => l.descricao.startsWith('AF INTERNET'))!;
    expect([af.parcelaAtual, af.parcelasTotal, af.valor]).toEqual([1, 4, 623.14]);
    expect(f.linhas.find((l) => l.descricao.startsWith('PTL*'))!.valor).toBe(1207.22);
  });
  it('ignora saldo anterior e pagamento', () => {
    expect(f.linhas.some((l) => /ANTERIOR|OBRIGADO/.test(l.descricao))).toBe(false);
  });
});

describe('Escolha do leitor por emissor', () => {
  it('usa o leitor do emissor do cartão', () => {
    expect(lerFatura('itau', itauFix as TextItem[]).emissor).toBe('itau');
    expect(() => lerFatura('caixa', itauFix as TextItem[])).toThrow(/Caixa não reconheceu/);
    expect(lerFatura('outro', caixaFix as TextItem[]).emissor).toBe('generico');
  });
});

describe('Plano B — texto tabular (RF-22)', () => {
  it('aceita tabela markdown do ChatGPT', () => {
    const r = lerTextoTabular(`| Data | Descrição | Parcela | De | Valor |
|---|---|---|---|---|
| 29/01/2026 | AZULVA*N2769c8d201 TURISMO | 10 | 21 | 172,79 |
| 09/10/2026 | 99Food *Caminito | 1 | 1 | R$ 15,98 |
| 12/10/2026 | Estorno Drogaria | | | -33,18 |`);
    expect(r.erros).toEqual([]);
    expect(r.linhas).toHaveLength(3);
    expect(r.linhas[0]).toEqual({ data: '2026-01-29', descricao: 'AZULVA*N2769c8d201 TURISMO', parcelaAtual: 10, parcelasTotal: 21, valor: 172.79 });
    expect(r.linhas[2]).toMatchObject({ parcelaAtual: null, valor: -33.18 });
  });
  it('aceita CSV com ponto e vírgula e TAB e aponta linhas inválidas', () => {
    const r = lerTextoTabular('data;descricao;parcela;total;valor\n05/11/2026;Mercado;1;1;1.234,56\n31/02/2026;Data ruim;1;1;10,00\n05/11/2026\tPadaria\t\t\t12,00');
    expect(r.linhas.map((l) => l.valor)).toEqual([1234.56, 12]);
    expect(r.erros[0]).toMatch(/linha 3/);
  });
  it('texto vazio não importa nada', () => {
    expect(() => lerTextoTabular('   ')).toThrow(LeitorError);
  });
});

describe('Utilidades', () => {
  it('separarParcela', () => {
    expect(separarParcela('Lyra *A 02/12')).toEqual({ descricao: 'Lyra *A', atual: 2, total: 12 });
    expect(separarParcela('PG *NIO FIBRARIO DE JAN')).toEqual({ descricao: 'PG *NIO FIBRARIO DE JAN', atual: null, total: null });
  });
  it('inferirData recua ano de parcela antiga', () => {
    expect(inferirData('10/07', '2026-08-08', 14)).toBe('2025-07-10');
    expect(inferirData('09/12', '2027-01-10', null)).toBe('2026-12-09');
  });
});

import { lerGenerico } from './generico';
describe('Leitor genérico (cartões sem leitor próprio)', () => {
  it('lê a fatura da Caixa sem conhecer o layout e confere com o leitor próprio', () => {
    const g = lerGenerico(caixaFix as TextItem[]);
    expect([g.vencimento, g.linhas.length, soma(g.linhas)]).toEqual(['2026-08-08', 8, 2197.44]);
  });
  it('não mistura colunas nem lê parcelas de faturas futuras (Itaú em duas colunas)', () => {
    const g = lerGenerico(itauFix as TextItem[]);
    expect(g.linhas.length).toBeGreaterThanOrEqual(38);
    expect(g.linhas.some((l) => /Limite de cr/i.test(l.descricao))).toBe(false);
    expect(g.linhas.find((l) => l.descricao === 'AZULCLFQGT')?.parcelaAtual).toBe(12);
  });
  it('formato com mês por extenso, crédito negativo, dólar + real e "Parcela x/y"', () => {
    const t = (y: number, ...partes: [number, string][]) => partes.map(([x, s]) => ({ p: 1, x, y, s }));
    const itens: TextItem[] = [
      ...t(40, [20, 'Data de vencimento'], [200, '15 DEZ 2026']),
      ...t(60, [20, 'Total desta fatura'], [200, 'R$ 1.234,56']),
      ...t(100, [20, '03 NOV'], [80, 'Mercado Livre - Parcela 2/6'], [400, 'R$ 150,00']),
      ...t(115, [20, '05 NOV'], [80, 'Estorno de compra'], [400, '−R$ 20,00']),
      ...t(130, [20, '07 NOV'], [80, 'Netflix.com USD 10,00'], [330, '10,00'], [400, '55,90']),
      ...t(145, [20, '10 NOV'], [80, 'Pagamento recebido'], [400, '−R$ 900,00']),
    ];
    const g = lerGenerico(itens);
    expect(g.vencimento).toBe('2026-12-15');
    expect(g.totalEsperado).toBe(1234.56);
    expect(g.linhas.map((l) => [l.data, l.descricao, l.parcelaAtual, l.valor])).toEqual([
      ['2026-11-03', 'Mercado Livre', 2, 150], ['2026-11-05', 'Estorno de compra', null, -20], ['2026-11-07', 'Netflix.com USD 10,00', null, 55.9],
    ]);
  });
});

describe('Leitor genérico — faturas lidas por OCR (Inter, Santander)', () => {
  // palavras soltas, como o OCR devolve; valores e nomes fictícios
  const w = (p: number, x: number, y: number, s: string) => ({ p, x, y, s });
  const inter = [
    w(1, 40, 100, 'Data'), w(1, 70, 100, 'de'), w(1, 85, 100, 'Vencimento'), w(1, 40, 112, '07/12/2026'),
    w(1, 40, 140, 'Total'), w(1, 62, 140, 'a'), w(1, 70, 140, 'pagar'), w(1, 300, 140, 'R$'), w(1, 315, 140, '182,62'),
    w(1, 40, 160, 'CARTÃO'), w(1, 80, 160, '5361****5304'),
    w(3, 33, 316, '28'), w(3, 43, 316, 'de'), w(3, 53, 316, 'nov.'), w(3, 68, 316, '2026'), w(3, 104, 316, 'LOJA'), w(3, 121, 316, 'EXEMPLO'),
    w(3, 400, 314, '-'), w(3, 524, 317, 'R$'), w(3, 536, 317, '179,99'),
    w(3, 33, 340, 'Total'), w(3, 60, 340, 'da'), w(3, 75, 340, 'sua'), w(3, 90, 340, 'fatura'), w(3, 536, 340, '179,99'),
  ];
  it('data por extenso, traço de coluna vazia e total que bate com a soma', () => {
    const r = lerGenerico(inter);
    expect(r.linhas).toEqual([{ data: '2026-11-28', descricao: 'LOJA EXEMPLO', parcelaAtual: null, parcelasTotal: null, valor: 179.99, cartaoFinal: '5304' }]);
    expect([r.vencimento, r.final4, r.totalEsperado]).toEqual(['2026-12-07', '5304', 179.99]);
  });
  it('final mascarado com X e parcelas', () => {
    const r = lerGenerico([
      w(1, 10, 10, 'NOME'), w(1, 111, 10, '4258'), w(1, 135, 10, 'XXXX'), w(1, 160, 10, 'XXXX'), w(1, 185, 10, '8430'),
      w(1, 10, 30, 'Vencimento'), w(1, 80, 30, '08/12/2026'),
      w(3, 34, 454, '02/12'), w(3, 53, 453, 'COMPRA'), w(3, 80, 453, 'A'), w(3, 169, 454, '12/12'), w(3, 208, 454, '233,33'),
    ]);
    expect(r.final4).toBe('8430');
    expect(r.linhas[0]).toMatchObject({ data: '2025-12-02', parcelaAtual: 12, parcelasTotal: 12, valor: 233.33 });
  });
});

describe('Cartão adicional', () => {
  const w = (p: number, x: number, y: number, s: string) => ({ p, x, y, s });
  it('cada lançamento fica com o final da seção do cartão', () => {
    const r = lerGenerico([
      w(1, 10, 10, 'Vencimento'), w(1, 80, 10, '08/12/2026'),
      w(1, 10, 40, 'MARIO'), w(1, 111, 40, '4258'), w(1, 135, 40, 'XXXX'), w(1, 160, 40, 'XXXX'), w(1, 185, 40, '8430'),
      w(1, 34, 60, '02/12'), w(1, 53, 60, 'MERCADO'), w(1, 208, 60, '100,00'),
      w(1, 10, 90, 'DIEGO'), w(1, 111, 90, '4258'), w(1, 135, 90, 'XXXX'), w(1, 160, 90, 'XXXX'), w(1, 185, 90, '7494'),
      w(1, 34, 110, '03/12'), w(1, 53, 110, 'FARMACIA'), w(1, 208, 110, '50,00'),
    ]);
    expect(r.linhas.map((l) => [l.descricao, l.cartaoFinal])).toEqual([['MERCADO', '8430'], ['FARMACIA', '7494']]);
  });
});

describe('Boleto da fatura Porto (leitor genérico, venc. 08/12/2026)', async () => {
  const portoFix = (await import('./__fixtures__/porto-boleto-2026-12.json')).default as TextItem[];
  const f = lerFatura('outro', portoFix);
  it('lê vencimento, final e total', () => {
    expect(f.vencimento).toBe('2026-12-08');
    expect(f.final4).toBe('8006');
    expect(f.totalEsperado).toBe(545.45);
  });
  it('data com ano cortado ("01/12/2") vira data completa pelo vencimento', () => {
    const iof = f.linhas.find((l) => l.descricao.startsWith('IOF TRANSACOES'))!;
    expect(iof.data).toBe('2026-12-01');
    expect(f.linhas.find((l) => l.descricao.startsWith('PG *BELEZA NA WEB'))).toMatchObject({ data: '2026-10-13', parcelaAtual: 2, parcelasTotal: 2, valor: 97.45 });
  });
  it('soma confere com o total; pagamento da fatura anterior fica fora', () => {
    expect(f.linhas.some((l) => /PGTO FATURA/.test(l.descricao))).toBe(false);
    expect(soma(f.linhas)).toBe(545.45);
    expect(f.linhas).toHaveLength(7);
  });
  it('"11/26" no fim da TAG é mês/ano de referência, não parcela', () => {
    expect(f.linhas.find((l) => l.descricao.startsWith('TAG PORTO'))).toMatchObject({ data: '2026-11-09', parcelaAtual: null, descricao: 'TAG PORTO BANK SSL-0A56 11/26' });
  });
  it('cada lançamento fica com o final da seção "NR.0000"', () => {
    expect(f.linhas.find((l) => l.descricao.startsWith('TAG PORTO'))!.cartaoFinal).toBe('8113');
    expect(f.linhas.find((l) => l.descricao.startsWith('GetYourGuide'))!.cartaoFinal).toBe('0217');
  });
});
