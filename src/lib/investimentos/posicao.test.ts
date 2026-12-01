// Posição da B3 (colunas reais da exportação da Área do Investidor) e o bug de 01/12/2026:
// sem Posição gravada, a carteira vinha só das negociações e sem cotação — patrimônio zerado.
import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { lerArquivoB3, classeDaAba, ArquivoB3Error, type Negociacao, type Posicao } from './b3';
import { calcularCustos, consolidar, criarAgrupador, posicoesDerivadas } from './carteira';
import { codigosComSaldo, codigoCotavel } from '../../../supabase/functions/investimentos-diario/logica';

const ACOES = ['Produto', 'Instituição', 'Conta', 'Código de Negociação', 'CNPJ da Empresa', 'Código ISIN / Distribuição', 'Tipo', 'Escriturador', 'Quantidade', 'Quantidade Disponível', 'Quantidade Indisponível', 'Motivo', 'Preço de Fechamento', 'Valor Atualizado'];
const FUNDOS = ['Produto', 'Instituição', 'Conta', 'Código de Negociação', 'CNPJ do Fundo', 'Código ISIN / Distribuição', 'Tipo', 'Administrador', 'Quantidade', 'Quantidade Disponível', 'Quantidade Indisponível', 'Motivo', 'Preço de Fechamento', 'Valor Atualizado'];
const RENDA_FIXA = ['Produto', 'Instituição', 'Emissor', 'Código', 'Indexador', 'Tipo de regime', 'Data de Emissão', 'Vencimento', 'Quantidade', 'Quantidade Disponível', 'Quantidade Indisponível', 'Motivo', 'Contraparte', 'Preço Atualizado MTM', 'Valor Atualizado MTM', 'Preço Atualizado CURVA', 'Valor Atualizado CURVA'];
const TESOURO = ['Produto', 'Instituição', 'Código ISIN', 'Indexador', 'Vencimento', 'Quantidade', 'Quantidade Disponível', 'Quantidade Indisponível', 'Motivo', 'Valor Aplicado', 'Valor bruto', 'Valor líquido', 'Valor Atualizado'];

/** Aba no formato da B3: cabeçalho, linhas, linha em branco e a linha "Total" no fim. */
const aba = (cols: string[], linhas: (string | number)[][], total?: number) =>
  XLSX.utils.aoa_to_sheet([cols, ...linhas, [], ...(total != null ? [[...Array(cols.length - 2).fill(''), 'Total', total]] : [])]);
const arquivo = (abas: [string, XLSX.WorkSheet][]) => {
  const wb = XLSX.utils.book_new();
  for (const [nome, ws] of abas) XLSX.utils.book_append_sheet(wb, ws, nome);
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
};

const POSICAO_REAL = (nomes: { acoes: string; fundos: string } = { acoes: 'Acoes', fundos: 'Fundo de Investimento' }) => arquivo([
  [nomes.acoes, aba(ACOES, [
    ['PETR4 - PETROLEO BRASILEIRO S.A. PETROBRAS', 'NU INVEST CORRETORA DE VALORES S.A.', '1234', 'PETR4', '33.000.167/0001-01', 'BRPETRACNPR6', 'PN', 'BANCO BRADESCO', 54, 54, 0, '-', 31.2, 1684.8],
    ['NUBR33 - NU HOLDINGS LTD.', 'INTER DISTRIBUIDORA DE TITULOS E VALORES MOBILIARIOS LTDA', '9', 'NUBR33', '-', 'BRROXOBDR006', 'BDR', 'ITAU', 37, 37, 0, '-', 12.5, 462.5],
  ], 2147.3)],
  ['BDR', aba(ACOES, [['JEPI39 - JPMORGAN', 'XP INVESTIMENTOS CCTVM S/A', '5', 'JEPI39', '-', 'BRJEPIBDR005', 'BDR', 'ITAU', 22, 22, 0, '-', 60, 1320]], 1320)],
  ['ETF', aba(ACOES, [['BOVA11 - ISHARES BOVA', 'XP INVESTIMENTOS CCTVM S/A', '5', 'BOVA11', '10.406.511/0001-61', 'BRBOVACTF003', 'ETF', 'BRADESCO', 50, 50, 0, '-', 150, 7500]], 7500)],
  [nomes.fundos, aba(FUNDOS, [
    ['SNEL11 - SUNO ENERGIAS LIMPAS FIAGRO', 'XP INVESTIMENTOS CCTVM S/A', '5', 'SNEL11', '41.000.000/0001-00', 'BRSNELCTF000', 'Cotas', 'BTG', 1740, 1740, 0, '-', 8.1, 14094],
    ['BTCI11 - BTG PACTUAL CREDITO IMOBILIARIO FII', 'XP INVESTIMENTOS CCTVM S/A', '5', 'BTCI11', '09.000.000/0001-00', 'BRBTCICTF000', 'Cotas', 'BTG', 30, 30, 0, '-', 9, 270],
  ], 14364)],
  ['Renda Fixa', aba(RENDA_FIXA, [['CDB - BANCO INTER S/A', 'INTER DISTRIBUIDORA DE TITULOS E VALORES MOBILIARIOS LTDA', 'BANCO INTER S/A', 'CDB224ABCDE', 'DI', 'Depositado', '01/02/2025', '01/02/2027', 1, 1, 0, '-', '-', '-', 1050.33, 1050.33]], 1050.33)],
  ['Tesouro Direto', aba(TESOURO, [['Tesouro IPCA+ 2035', 'NU INVEST CORRETORA DE VALORES S.A.', 'BRSTNCNTB0O7', 'IPCA', '15/05/2035', 0.5, 0.5, 0, '-', 1500, 1702.1, 1690.2, 1702.1]], 1702.1)],
]);

describe('Posição da B3 (colunas reais)', () => {
  it('lê todas as abas, ignora a linha Total e avisa', () => {
    const r = lerArquivoB3(POSICAO_REAL());
    expect(r.tipo).toBe('posicao');
    const p = r.linhas as Posicao[];
    expect(p.map((x) => [x.codigo, x.classe, x.quantidade, x.valor])).toEqual([
      ['PETR4', 'acao', 54, 1684.8], ['NUBR33', 'acao', 37, 462.5], ['JEPI39', 'bdr', 22, 1320], ['BOVA11', 'etf', 50, 7500],
      ['SNEL11', 'fii', 1740, 14094], ['BTCI11', 'fii', 30, 270], ['CDB224ABCDE', 'renda_fixa', 1, 1050.33], ['BRSTNCNTB0O7', 'tesouro', 0.5, 1702.1],
    ]);
    expect(p.find((x) => x.codigo === 'BRSTNCNTB0O7')).toMatchObject({ valorAplicado: 1500, vencimento: '2035-05-15' });
    expect(r.ignoradas).toBe(6); // a linha "Total" de cada aba
    expect(r.avisos).toEqual([]);
  });

  it('reconhece abas com acento, plural e espaços (antes eram rejeitadas)', () => {
    expect(['Ações', 'Acoes', ' ações ', 'AÇÕES', 'Ação'].map(classeDaAba)).toEqual(['acao', 'acao', 'acao', 'acao', 'acao']);
    expect(['BDRs', 'ETFs', 'Fundos de Investimento', 'Fundos Imobiliários', 'Tesouro', 'COE'].map(classeDaAba)).toEqual(['bdr', 'etf', 'fii', 'fii', 'tesouro', 'coe']);
    const r = lerArquivoB3(POSICAO_REAL({ acoes: 'Ações ', fundos: 'Fundos de Investimento' }));
    expect(r.tipo).toBe('posicao');
    expect(r.linhas).toHaveLength(8);
  });

  it('aba desconhecida não some: com colunas de posição vira "Outros", sem elas é contada e avisada', () => {
    const r = lerArquivoB3(arquivo([
      ['Acoes', aba(ACOES, [['PETR4 - PETROBRAS', 'NU INVEST', '1', 'PETR4', '-', '-', 'PN', '-', 10, 10, 0, '-', 30, 300]])],
      ['Debêntures', aba(RENDA_FIXA, [['DEB - CEMIG', 'XP', 'CEMIG', 'CMIG19', 'IPCA', 'Depositado', '01/01/2024', '01/01/2030', 2, 2, 0, '-', '-', '-', 2100, 2100]])],
      ['Empréstimos', XLSX.utils.aoa_to_sheet([['Ativo', 'Taxa'], ['VALE3', 0.1]])],
    ]));
    expect(r.tipo).toBe('posicao');
    expect((r.linhas as Posicao[]).map((x) => [x.codigo, x.classe])).toEqual([['PETR4', 'acao'], ['CMIG19', 'outro']]);
    expect(r.ignoradas).toBe(1);
    expect(r.avisos).toEqual(['Aba "Empréstimos" não reconhecida como posição: 1 linha(s) ignorada(s).', 'Aba "Debêntures" com nome desconhecido: lida como "Outros".']);
  });

  it('linha com produto e sem quantidade é contada e avisada', () => {
    const r = lerArquivoB3(arquivo([['Acoes', aba(ACOES, [['PETR4 - PETROBRAS', 'NU', '1', 'PETR4', '-', '-', 'PN', '-', '-', '-', 0, '-', 30, 300]])]]));
    expect([r.linhas.length, r.ignoradas, r.avisos]).toEqual([0, 1, ['Aba "Acoes": 1 linha(s) sem quantidade ignorada(s).']]);
  });

  it('arquivo não reconhecido diz as abas encontradas', () => {
    expect(() => lerArquivoB3(arquivo([['Resumo', XLSX.utils.aoa_to_sheet([['A'], [1]])]]))).toThrow(/Abas: Resumo/);
    expect(() => lerArquivoB3(arquivo([['Resumo', XLSX.utils.aoa_to_sheet([['A'], [1]])]]))).toThrow(ArquivoB3Error);
  });
});

describe('Negociação: linhas ignoradas aparecem', () => {
  it('conta e explica', () => {
    const cols = ['Data do Negócio', 'Tipo de Movimentação', 'Mercado', 'Prazo/Vencimento', 'Instituição', 'Código de Negociação', 'Quantidade', 'Preço', 'Valor'];
    const r = lerArquivoB3(arquivo([['Negociação', XLSX.utils.aoa_to_sheet([cols, ['05/11/2026', 'Compra', 'Mercado Fracionário', '-', 'NU INVEST', 'WEGE3F', 3, 50, 150], ['', '', '', '', '', '', '', '', '']])]]));
    expect(r.tipo).toBe('negociacao');
    expect((r.linhas as Negociacao[])[0]).toMatchObject({ codigo: 'WEGE3', quantidade: 3 });
    expect(r.avisos).toEqual(['1 linha(s) ignorada(s): sem data, sem Compra/Venda ou sem quantidade.']);
  });
});

describe('Bug 01/12/2026: sem Posição o patrimônio ficava zerado', () => {
  const neg = (codigo: string, data: string, tipo: 'Compra' | 'Venda', q: number, preco: number): Negociacao => ({ data, tipo, mercado: 'Mercado à Vista', instituicao: 'XP INVESTIMENTOS', codigo, quantidade: q, preco, valor: q * preco, chave: `${codigo}${data}${tipo}` });
  const negs = [neg('SNEL11', '2026-08-13', 'Compra', 1740, 8), neg('WEGE3', '2026-11-05', 'Compra', 33, 50), neg('VALE3', '2024-01-01', 'Compra', 10, 60), neg('VALE3', '2025-04-16', 'Venda', 10, 55), neg('WINJ22', '2022-03-03', 'Compra', 1, 100), neg('WINJ22', '2022-03-03', 'Venda', 1, 101)];
  const custos = calcularCustos(negs, []);
  const derivadas = posicoesDerivadas(custos, negs, [], [], null);
  const montar = (cot: Map<string, { preco: number; data: string }>) => consolidar({ posicoes: derivadas, custos, ajustes: [], proventos: [], cotacoes: cot, dataPosicao: null, agrupar: criarAgrupador([]) });

  it('reproduz: ativos derivados sem cotação valem zero', () => {
    const a = montar(new Map());
    expect(a.map((x) => x.codigo).sort()).toEqual(['SNEL11', 'WEGE3']);
    expect(a.reduce((s, x) => s + x.mercado, 0)).toBe(0);
  });

  it('a função de cotações agora cota os ativos com saldo pelas negociações', () => {
    // antes: sem Posição, a lista de códigos era vazia e só os índices eram cotados
    expect(codigosComSaldo(negs.map((n) => ({ ...n, quantidade: String(n.quantidade) })), null)).toEqual(['SNEL11', 'WEGE3']);
    expect(codigosComSaldo(negs, '2026-09-01')).toEqual(['WEGE3']); // com Posição, só o negociado depois dela
    expect(['PETR4', 'BPAC11', 'ROXO34', 'TESOURO IPCA+ 2035', 'CDB', 'BBFI11B'].map(codigoCotavel)).toEqual([true, true, true, false, false, false]);
    const a = montar(new Map([['SNEL11', { preco: 8.1, data: '2026-12-01' }], ['WEGE3', { preco: 52, data: '2026-12-01' }]]));
    expect(a.reduce((s, x) => s + x.mercado, 0)).toBeCloseTo(14094 + 1716, 2);
  });
});
