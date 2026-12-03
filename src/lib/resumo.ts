// RF-37 / RF-39 / RF-39a: resumo por pessoa, agrupado por marcador.
import { brl, dataBR, somaCentavos } from './formato';

export interface ItemPessoa {
  data: string | null;
  descricao: string;
  parcela_atual: number | null;
  parcelas_total: number | null;
  cartao: string | null;
  marcador: string | null;
  valor: number;
}

export interface Grupo { marcador: string | null; itens: ItemPessoa[]; subtotal: number }

export function agruparPorMarcador(itens: ItemPessoa[]): Grupo[] {
  const mapa = new Map<string | null, ItemPessoa[]>();
  for (const i of itens) {
    const k = i.marcador ?? null;
    mapa.set(k, [...(mapa.get(k) ?? []), i]);
  }
  return [...mapa.entries()]
    .sort(([a], [b]) => (a == null ? -1 : b == null ? 1 : a.localeCompare(b)))
    .map(([marcador, its]) => ({
      marcador,
      itens: its.sort((x, y) => (x.data ?? '').localeCompare(y.data ?? '')),
      subtotal: somaCentavos(its.map((i) => i.valor)),
    }));
}

export const rotuloParcela = (i: ItemPessoa) => (i.parcela_atual && i.parcelas_total ? ` (${i.parcela_atual}/${i.parcelas_total})` : '');

// Sem emojis: abertos pelo link wa.me no WhatsApp do Windows, viram "�". Só a formatação do WhatsApp (*negrito*, _itálico_).
export function textoWhatsApp(p: { pessoa: string; periodo: string; itens: ItemPessoa[]; recebido: number; pix: string | null; link?: string | null }) {
  const grupos = agruparPorMarcador(p.itens);
  const total = somaCentavos(p.itens.map((i) => i.valor));
  const aPagar = somaCentavos([total, -p.recebido]);
  const linhas = [`*Resumo ${p.pessoa} — ${p.periodo}*`, ''];
  for (const g of grupos) {
    linhas.push(`*${g.marcador ?? 'Pessoal'}*`);
    for (const i of g.itens) linhas.push(`• ${dataBR(i.data)} ${i.descricao}${rotuloParcela(i)}: ${brl(i.valor)}`);
    linhas.push(`_Subtotal: ${brl(g.subtotal)}_`, '');
  }
  linhas.push(`*Total: ${brl(total)}*`);
  if (p.recebido) linhas.push(`Já recebido: ${brl(p.recebido)}`);
  linhas.push(`*A pagar: ${brl(aPagar)}*`);
  if (p.link) linhas.push('', `Confira e pague pelo Pix: ${p.link}`);
  else if (p.pix) linhas.push('', `Pix: ${p.pix}`);
  return linhas.join('\n');
}

/** Mensagem curta para mandar o link de consulta: valor a pagar e o link (o detalhe fica na página). */
export function textoLinkWhatsApp(p: { pessoa: string; periodo: string; aPagar: number; link: string }) {
  const nome = p.pessoa.split(' ')[0];
  return [
    `Oi, ${nome}!`,
    `Seu resumo de *${p.periodo}* está pronto.`,
    p.aPagar > 0 ? `*A pagar: ${brl(p.aPagar)}*` : 'Está tudo pago!',
    '',
    p.aPagar > 0 ? 'Confira os itens e pague pelo Pix (copia e cola) aqui:' : 'Os itens estão aqui:',
    p.link,
  ].join('\n');
}

/**
 * Extrato mês a mês do que uma pessoa deve: o devido de cada mês, o recebido (pela data do recebimento),
 * o saldo acumulado e quanto de cada mês ainda está em aberto — os recebimentos quitam primeiro os meses mais antigos.
 * Meses depois de `compAtual` (contas já geradas do mês seguinte) aparecem como "a vencer" e não entram no saldo de agora.
 */
export function extratoPessoa(itens: { competencia: string; valor: number }[], recs: { data: string; valor: number }[], compAtual: string) {
  const c = (v: number) => Math.round(v * 100);
  const devido = new Map<string, number>();
  for (const i of itens) devido.set(i.competencia.slice(0, 7), (devido.get(i.competencia.slice(0, 7)) ?? 0) + c(Number(i.valor)));
  const recebido = new Map<string, number>();
  for (const r of recs) recebido.set(r.data.slice(0, 7), (recebido.get(r.data.slice(0, 7)) ?? 0) + c(Number(r.valor)));
  const meses = [...new Set([...devido.keys(), ...recebido.keys()])].sort();
  let pago = [...recebido.values()].reduce((a, b) => a + b, 0);
  let acum = 0;
  const atual = compAtual.slice(0, 7);
  const linhas = meses.map((m) => {
    const d = devido.get(m) ?? 0; const r = recebido.get(m) ?? 0;
    acum += d - r;
    const usado = Math.min(Math.max(pago, 0), Math.max(d, 0)); pago -= usado;
    return { mes: m, devido: d / 100, recebido: r / 100, acumulado: acum / 100, emAberto: (d - usado) / 100, futuro: m > atual };
  });
  const soma = (f: (l: (typeof linhas)[number]) => boolean) => Math.round(linhas.filter(f).reduce((s, l) => s + c(l.emAberto), 0)) / 100;
  const sobra = Math.max(0, pago) / 100; // recebido a mais que o devido (crédito)
  return {
    meses: linhas,
    anteriores: soma((l) => l.mes < atual),
    doMes: soma((l) => l.mes === atual),
    aVencer: soma((l) => l.futuro),
    credito: sobra,
    /** saldo de agora: tudo até o mês atual, menos crédito */
    saldo: Math.round((soma((l) => !l.futuro) - sobra) * 100) / 100,
  };
}
