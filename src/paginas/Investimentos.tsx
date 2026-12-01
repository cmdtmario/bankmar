// Entrega 3 — Investimentos (RF-60 a RF-69).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { Area, AreaChart, Bar, BarChart, Cell, Line, LineChart, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, CalendarClock, FileUp, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { supabase, ok } from '../lib/supabase';
import { carregarCarteira, importarArquivoB3, registrarFalhaB3, salvarAjuste, cotacoesAoVivo, historicoDe, fechamentosRecentes, recomendacoesDe, INDICES, type Carteira, type RecomendacaoAtivo } from '../lib/investimentos/dados';
import { calcular, resumoDecisao, variacaoPorPeriodo, type Indicadores } from '../lib/investimentos/indicadores';
import { pregaoAberto, resumoRecomendacao } from '../../supabase/functions/investimentos-diario/logica';
import { lerArquivoB3, type Classe } from '../lib/investimentos/b3';
import { NOME_CLASSE, recortar, type Ativo } from '../lib/investimentos/carteira';
import { lerPlanilhaAntiga, conciliar, type Divergencia } from '../lib/investimentos/planilhaAntiga';
import { brl, dataBR, pctBR, somaCentavos, competenciaDe, hojeBrasilia, somaMeses, nomeMes } from '../lib/formato';
import { Contador, Esqueleto } from '../ui/animacao';
import { Erro, Modal, numeroDe, useAcao } from '../ui/comum';
import { Logo } from '../ui/Logo';
import { TEMA } from '../ui/tema';

type Aba = 'resumo' | 'ativos' | 'proventos' | 'importar';
const ABAS: [Aba, string][] = [['resumo', 'Resumo'], ['ativos', 'Ativos'], ['proventos', 'Proventos'], ['importar', 'Importar']];
const brlCurto = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil` : v.toLocaleString('pt-BR', { maximumFractionDigits: 0 }));

function Dica({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color?: string }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="dica">
      {label && <div className="sub">{/^\d{4}-\d{2}/.test(label) ? nomeMes(label.slice(0, 7) + '-01') : label}</div>}
      {payload.map((p) => <div key={p.name}><span style={{ color: p.color }}>●</span> {p.name}: <strong>{brl(Number(p.value))}</strong></div>)}
    </div>
  );
}

const NOME_INDICE: Record<string, string> = { IBOV: 'Ibovespa', DOLAR: 'Dólar', EURO: 'Euro' };
const NEGOCIAVEL = ['acao', 'bdr', 'etf', 'fii'];
const sinalPct = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${pctBR(Math.abs(v))}`;
const sinalBrl = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${brl(Math.abs(v))}`;
const classeVar = (v: number | null | undefined) => (v == null || Math.abs(v) < 1e-9 ? '' : v > 0 ? 'pos' : 'neg');
const horaBR = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }) : '');

/** Indicadores de todos os ativos, calculados uma vez por carteira. */
function useIndicadores(c: Carteira | null) {
  return useMemo(() => {
    const m = new Map<string, Indicadores>();
    if (!c) return m;
    const total = somaCentavos([c.totalB3, c.totalManual]);
    for (const a of c.ativos) m.set(a.codigo, calcular(a, c.proventos, NEGOCIAVEL.includes(a.classe) ? c.cotacoes.get(a.codigo) : undefined, total));
    return m;
  }, [c]);
}

export function Investimentos() {
  const [aba, setAba] = useState<Aba>('resumo');
  const [c, setC] = useState<Carteira | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [vivo, setVivo] = useState<{ hora: string; aberto: boolean } | null>(null);
  const { erro, ocupado, rodar } = useAcao();
  const base = useRef<Carteira | null>(null);
  const carregar = () => rodar(async () => { const k = await carregarCarteira(); base.current = k; setC(k); });
  const aoVivo = useCallback(async (avisar: boolean) => {
    if (!base.current?.temDados) return;
    try {
      const r = await cotacoesAoVivo(base.current.ativos.filter((a) => NEGOCIAVEL.includes(a.classe)).map((a) => a.codigo));
      base.current = base.current.comCotacoes(r.cotacoes);
      setC(base.current);
      setVivo({ hora: new Date().toISOString(), aberto: pregaoAberto(new Date()) });
      if (avisar) setMsg(r.falhas.length ? `Sem cotação agora para: ${r.falhas.join(', ')}. Ficou o último preço guardado.` : null);
    } catch (e) { if (avisar) setMsg(e instanceof Error ? e.message : String(e)); }
  }, []);
  useEffect(() => { carregar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (c && !c.temDados) setAba('importar'); }, [c?.temDados]); // eslint-disable-line react-hooks/exhaustive-deps
  // Ao vivo: busca ao abrir e a cada 5 min durante o pregão, só com a tela visível.
  const temDados = Boolean(c?.temDados);
  useEffect(() => {
    if (!temDados) return;
    aoVivo(false);
    const t = setInterval(() => { if (document.visibilityState === 'visible' && pregaoAberto(new Date())) aoVivo(false); }, 5 * 60 * 1000);
    return () => clearInterval(t);
  }, [temDados, aoVivo]);
  const ind = useIndicadores(c);

  return (
    <main className="largo">
      <div className="linha entre">
        <h1 style={{ margin: '8px 0' }}>Investimentos</h1>
        {c?.temDados && (
          <button disabled={ocupado} aria-label="Atualizar cotações" onClick={() => rodar(() => aoVivo(true))}>
            <RefreshCw size={16} aria-hidden="true" /> Cotações
          </button>
        )}
      </div>
      {c?.temDados && <FaixaMercado c={c} ind={ind} vivo={vivo} />}
      <div className="segmentos" role="tablist">
        {ABAS.map(([k, t]) => <button key={k} role="tab" aria-selected={aba === k} className={aba === k ? 'ativo' : ''} onClick={() => setAba(k)}>{t}</button>)}
      </div>
      <Erro msg={erro} />
      {msg && <div className="aviso">{msg}</div>}
      {!c ? <Esqueleto altura={320} /> : aba === 'resumo' ? <Resumo c={c} ind={ind} /> : aba === 'ativos' ? <Ativos c={c} ind={ind} onSalvo={carregar} /> : aba === 'proventos' ? <Proventos c={c} /> : <Importar c={c} onImportado={carregar} />}
    </main>
  );
}

function FaixaMercado({ c, ind, vivo }: { c: Carteira; ind: Map<string, Indicadores>; vivo: { hora: string; aberto: boolean } | null }) {
  const hoje = somaCentavos([...ind.values()].map((i) => i.varDiaValor ?? 0));
  const antes = c.totalB3 - hoje;
  const ultima = [...c.cotacoes.values()].map((x) => x.hora ?? '').sort().pop();
  const semPreco = c.ativos.filter((a) => NEGOCIAVEL.includes(a.classe) && a.preco == null).map((a) => a.codigo);
  return (
    <section className="faixa" aria-label="Mercado hoje">
      <div className="faixa-item">
        <span className="sub">Sua carteira hoje</span>
        <strong className={classeVar(hoje)}>{sinalBrl(hoje)}</strong>
        <span className={`sub ${classeVar(hoje)}`}>{antes > 0 ? `${hoje / antes > 0 ? '+' : hoje / antes < 0 ? '−' : ''}${pctBR(Math.abs(hoje / antes), 2)}` : '—'}</span>
      </div>
      {INDICES.map((k) => {
        const x = c.cotacoes.get(k);
        const v = x?.anterior ? x.preco / x.anterior - 1 : null;
        return (
          <div className="faixa-item" key={k}>
            <span className="sub">{NOME_INDICE[k]}</span>
            <strong>{x ? (k === 'IBOV' ? x.preco.toLocaleString('pt-BR', { maximumFractionDigits: 0 }) : brl(x.preco)) : '—'}</strong>
            <span className={`sub ${classeVar(v)}`}>{v != null ? sinalPct(v) : ''}</span>
          </div>
        );
      })}
      <p className="sub faixa-status">
        {vivo?.aberto ? <><span className="pulso" aria-hidden="true" /> Pregão aberto · atualizado às {horaBR(vivo.hora)} (atraso de ~15 min)</>
          : `Pregão fechado · variação do último pregão${ultima ? ` · cotações de ${horaBR(ultima)}` : ''}`}
        {c.dataPosicao && ` · posição B3 de ${dataBR(c.dataPosicao)}`}
      </p>
      {semPreco.length > 0 && <p className="aviso" style={{ margin: '6px 0 0' }}>{semPreco.length} ativo(s) sem cotação ({semPreco.slice(0, 8).join(', ')}{semPreco.length > 8 ? '…' : ''}): o valor deles fica fora do patrimônio até a próxima atualização de <strong>Cotações</strong>.</p>}
      {c.derivados.length > 0 && <p className="aviso" style={{ margin: '6px 0 0' }}>{c.derivados.length} ativo(s) montados pelas suas negociações{c.dataPosicao ? ` depois da posição de ${dataBR(c.dataPosicao)}` : ', porque ainda não há arquivo de Posição'}. Para conferir as quantidades, importe a <strong>Posição</strong> da B3 (Extratos → Posição).</p>}
    </section>
  );
}

// ---------------------------------------------------------------------------
function Resumo({ c, ind }: { c: Carteira; ind: Map<string, Indicadores> }) {
  const reduzir = useReducedMotion();
  const total = somaCentavos([c.totalB3, c.totalManual]);
  const comCusto = c.ativos.filter((a) => a.investido != null);
  const resultado = somaCentavos(comCusto.map((a) => a.resultado ?? 0));
  const ini12 = somaMeses(competenciaDe(hojeBrasilia()), -11);
  const prov12 = somaCentavos(c.proventos.filter((p) => p.data >= ini12).map((p) => p.valor));
  const porClasse = new Map<string, number>();
  for (const a of c.ativos) porClasse.set(NOME_CLASSE[a.classe], somaCentavos([porClasse.get(NOME_CLASSE[a.classe]) ?? 0, a.mercado]));
  for (const m of c.manuais) porClasse.set(NOME_CLASSE[m.classe], somaCentavos([porClasse.get(NOME_CLASSE[m.classe]) ?? 0, m.saldo]));
  const classes = [...porClasse.entries()].map(([nome, valor]) => ({ nome, valor })).sort((a, b) => b.valor - a.valor);
  const porInst = new Map<string, number>();
  // Um ativo pode estar em várias corretoras: cada uma recebe só a sua parte (mesma fonte da aba Ativos).
  const somaInst = (i: string, v: number) => porInst.set(i, somaCentavos([porInst.get(i) ?? 0, v]));
  for (const a of c.ativos) {
    if (a.porInstituicao.length) for (const p of a.porInstituicao) somaInst(p.instituicao, p.valor);
    else somaInst(a.instituicoes[0] ?? '—', a.mercado);
  }
  for (const m of c.manuais) porInst.set(c.agrupar(m.instituicao), somaCentavos([porInst.get(c.agrupar(m.instituicao)) ?? 0, m.saldo]));
  const instituicoes = [...porInst.entries()].map(([nome, valor]) => ({ nome, valor })).sort((a, b) => b.valor - a.valor);
  const top10 = c.ativos.slice(0, 10).map((a) => ({ nome: a.codigo, valor: a.mercado, pct: total ? a.mercado / total : 0 }));
  const pesoTop10 = total ? somaCentavos(top10.map((t) => t.valor)) / total : 0;
  const evolucao = [...c.fotos, { competencia: competenciaDe(hojeBrasilia()), valor: total }];

  return (
    <>
      <section className="card destaque">
        <div className="sub">Patrimônio total</div>
        <div className="valor-grande" style={{ fontSize: 'clamp(1.6rem, 7vw, 2.2rem)' }}><Contador valor={total} /></div>
        <dl className="resumo-numeros" style={{ marginTop: 10 }}>
          <div><dt>Na B3</dt><dd><Contador valor={c.totalB3} /></dd></div>
          <div><dt>Fora da B3 (previdência etc.)</dt><dd><Contador valor={c.totalManual} /></dd></div>
          <div><dt>Resultado dos ativos com custo</dt><dd className={resultado < 0 ? 'neg' : 'pos'}>{brl(resultado)}</dd></div>
          <div><dt>Proventos em 12 meses</dt><dd><Contador valor={prov12} /></dd></div>
        </dl>
      </section>

      <AltasBaixas c={c} ind={ind} />

      {c.aReceber.length > 0 && (
        <section className="card">
          <h2 style={{ marginTop: 0 }}><CalendarClock size={18} aria-hidden="true" /> Próximos pagamentos</h2>
          <ul className="lista-simples">
            {c.aReceber.map((r, i) => <li key={i} className="linha entre" style={{ padding: '8px 0' }}><span><strong>{r.codigo}</strong> <span className="sub">{r.evento.toLowerCase()} · {dataBR(r.previsao)}</span></span><span className="num">{brl(r.valor)}</span></li>)}
          </ul>
          <p className="sub">Total previsto: {brl(somaCentavos(c.aReceber.map((r) => r.valor)))}</p>
        </section>
      )}

      <div className="grade-2">
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Por classe</h2>
          <div className="rosca">
            <div style={{ width: 170, height: 170 }}>
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={classes} dataKey="valor" nameKey="nome" innerRadius={52} outerRadius={80} paddingAngle={2} stroke="none" isAnimationActive={!reduzir}>
                    {classes.map((_, i) => <Cell key={i} fill={TEMA.serie[i % TEMA.serie.length]} />)}
                  </Pie>
                  <Tooltip content={<Dica />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="legenda">
              {classes.map((x, i) => <li key={x.nome}><span className="ponto" style={{ background: TEMA.serie[i % TEMA.serie.length] }} />{x.nome}<span className="num">{pctBR(total ? x.valor / total : 0, 0)}</span></li>)}
            </ul>
          </div>
        </section>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Por instituição</h2>
          <div style={{ height: Math.max(100, instituicoes.length * 30) }}>
            <ResponsiveContainer>
              <BarChart data={instituicoes} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="nome" width={110} tick={{ fill: TEMA.texto, fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip content={<Dica />} cursor={{ fill: 'rgba(212,171,92,.08)' }} />
                <Bar dataKey="valor" name="Valor" fill="#6e6455" radius={[0, 3, 3, 0]} barSize={14} isAnimationActive={!reduzir} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <div className="grade-2">
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Evolução</h2>
          {evolucao.length < 2 ? <p className="sub">A evolução aparece a partir da primeira foto mensal (1º dia útil de cada mês).</p> : (
            <div style={{ height: 200 }}>
              <ResponsiveContainer>
                <AreaChart data={evolucao} margin={{ top: 8, right: 4, left: -6, bottom: 0 }}>
                  <defs><linearGradient id="areaOuro" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={TEMA.ouro} stopOpacity={0.5} /><stop offset="100%" stopColor={TEMA.ouro} stopOpacity={0} /></linearGradient></defs>
                  <XAxis dataKey="competencia" tickFormatter={(v: string) => `${v.slice(5, 7)}/${v.slice(2, 4)}`} tick={{ fill: TEMA.textoSuave, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tickFormatter={brlCurto} tick={{ fill: TEMA.textoSuave, fontSize: 11 }} axisLine={false} tickLine={false} width={64} />
                  <Tooltip content={<Dica />} />
                  <Area dataKey="valor" name="Patrimônio" stroke={TEMA.ouro} fill="url(#areaOuro)" strokeWidth={2} isAnimationActive={!reduzir} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Concentração</h2>
          <p className="sub" style={{ marginTop: 0 }}>Os 10 maiores ativos somam {pctBR(pesoTop10, 0)} do patrimônio.</p>
          {top10.map((t) => (
            <div key={t.nome} style={{ marginBottom: 6 }}>
              <div className="linha entre" style={{ fontSize: '.9rem' }}><span>{t.nome}</span><span className="num">{pctBR(t.pct)}</span></div>
              <div className="barra discreta"><div style={{ width: `${Math.min(100, t.pct * 100 / Math.max(top10[0]?.pct ?? 1, 0.0001))}%` }} /></div>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}

function AltasBaixas({ c, ind }: { c: Carteira; ind: Map<string, Indicadores> }) {
  const lista = c.ativos.filter((a) => ind.get(a.codigo)?.varDia != null).map((a) => ({ a, i: ind.get(a.codigo)! }));
  if (!lista.length) return null;
  const ord = [...lista].sort((x, y) => y.i.varDia! - x.i.varDia!);
  const altas = ord.filter((x) => x.i.varDia! > 0).slice(0, 3);
  const baixas = ord.filter((x) => x.i.varDia! < 0).reverse().slice(0, 3);
  const linha = ({ a, i }: (typeof lista)[number]) => (
    <li key={a.codigo} className="linha entre" style={{ padding: '6px 0' }}>
      <span><strong>{a.codigo}</strong> <span className="sub">{brl(c.cotacoes.get(a.codigo)?.preco ?? a.preco)}</span></span>
      <span className={`num ${classeVar(i.varDia)}`}>{sinalPct(i.varDia!)} <span className="sub">{sinalBrl(i.varDiaValor ?? 0)}</span></span>
    </li>
  );
  return (
    <div className="grade-2">
      <section className="card"><h2 style={{ marginTop: 0 }}><TrendingUp size={18} aria-hidden="true" /> Maiores altas do dia</h2>{altas.length ? <ul className="lista-simples">{altas.map(linha)}</ul> : <p className="sub">Nenhum ativo subiu.</p>}</section>
      <section className="card"><h2 style={{ marginTop: 0 }}><TrendingDown size={18} aria-hidden="true" /> Maiores quedas do dia</h2>{baixas.length ? <ul className="lista-simples">{baixas.map(linha)}</ul> : <p className="sub">Nenhum ativo caiu.</p>}</section>
    </div>
  );
}

// ---------------------------------------------------------------------------
type Metrica = 'dia' | 'compra' | 'total';
const METRICAS: [Metrica, string][] = [['dia', 'Hoje'], ['compra', 'Desde a compra'], ['total', 'Com proventos']];
type Coluna = 'ativo' | 'preco' | 'dia' | 'pm' | 'compra' | 'proventos' | 'total' | 'valor' | 'peso';
const COLUNAS: [Coluna, string][] = [['ativo', 'Ativo'], ['preco', 'Preço'], ['dia', 'Hoje'], ['pm', 'Preço médio'], ['compra', 'Desde a compra'], ['proventos', 'Proventos'], ['total', 'Com proventos'], ['valor', 'Valor'], ['peso', 'Peso']];

interface LinhaAtivo { chave: string; grupo: string; a: Ativo; i: Indicadores }

/** Texto curto de onde o ativo está: "Nubank" ou "Nubank 120 · Inter 80" ou "3 instituições". */
function ondeEsta(a: Ativo, negociavel: boolean) {
  const p = a.porInstituicao;
  if (p.length <= 1) return p[0]?.instituicao ?? '';
  if (p.length > 2) return `${p.length} instituições`;
  return p.map((x) => (negociavel ? `${x.instituicao} ${x.quantidade.toLocaleString('pt-BR')}` : x.instituicao)).join(' · ');
}

/** Selo de recomendação de analistas ("Compra +3"). Ao passar o mouse: cada casa, a nota e a data. */
const NOME_NOTA = { compra: 'Compra', manter: 'Manter', venda: 'Venda' } as const;
function textoRecomendacao(r: RecomendacaoAtivo) {
  const linhas = r.fonte === 'casas'
    ? r.casas.map((x) => `${x.casa}: ${NOME_NOTA[x.nota]} (${x.original}) · ${dataBR(x.data)}`)
    : [`Consenso de ${r.compra + r.manter + r.venda} analistas: ${r.compra} compra, ${r.manter} manter, ${r.venda} venda`];
  return [...linhas, 'Fonte: Yahoo Finance (últimos 12 meses). Não é recomendação do BankMaR.'].join('\n');
}
function SeloRecomendacao({ r }: { r: RecomendacaoAtivo | undefined }) {
  const s = r && r.fonte !== 'nenhuma' ? resumoRecomendacao(r) : null;
  if (!r || !s) return null;
  const t = textoRecomendacao(r);
  return <span className={`selo-rec ${s.nota}`} title={t} aria-label={`Analistas: ${NOME_NOTA[s.nota]} ${s.n}. ${t}`}>{NOME_NOTA[s.nota]} +{s.n}</span>;
}

/** Cartão da instituição filtrada: total e variação de hoje, 7 e 30 dias (só ativos de bolsa). */
function ResumoInstituicao({ inst, linhas, totalVisivel, total, cotacoes }: { inst: string; linhas: LinhaAtivo[]; totalVisivel: number; total: number; cotacoes: Carteira['cotacoes'] }) {
  const partes = useMemo(() => linhas.filter((l) => NEGOCIAVEL.includes(l.a.classe)).map((l) => ({ codigo: l.a.codigo, quantidade: l.a.quantidade })), [linhas]);
  const chave = partes.map((p) => p.codigo).sort().join(',');
  const [hist, setHist] = useState<Map<string, { data: string; preco: number }[]> | null>(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    let vivo = true; setHist(null); setFalhou(false);
    fechamentosRecentes(chave ? chave.split(',') : []).then((h) => vivo && setHist(h)).catch(() => vivo && setFalhou(true));
    return () => { vivo = false; };
  }, [chave]);
  const v = hist ? variacaoPorPeriodo(partes, cotacoes, hist, hojeBrasilia()) : null;
  const valorBolsa = somaCentavos(linhas.filter((l) => NEGOCIAVEL.includes(l.a.classe)).map((l) => l.a.mercado));
  const periodos: [keyof NonNullable<typeof v>, string][] = [['dia', 'Hoje'], ['semana', '7 dias'], ['mes', '30 dias']];
  return (
    <section className="card resumo-inst" aria-label={`Resumo em ${inst}`}>
      <div className="entre" style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <span className="com-logo"><Logo nome={inst} tamanho={18} sempre /><strong>{inst}</strong></span>
        <span className="sub">{pctBR(total ? totalVisivel / total : 0)} do patrimônio</span>
      </div>
      <div className="valor-grande" style={{ fontSize: 'clamp(1.4rem, 6vw, 1.9rem)', margin: '6px 0 10px' }}>{brl(totalVisivel)}</div>
      <dl className="resumo-numeros resumo-periodos">
        {periodos.map(([k, t]) => {
          const x = v?.[k] ?? null;
          return (
            <div key={k}>
              <dt>{t}</dt>
              <dd className={classeVar(x?.valor)}>{x ? sinalBrl(x.valor) : hist || falhou || !partes.length ? '—' : <Esqueleto altura={18} />}</dd>
              {x && <dd className={`sub ${classeVar(x.pct)}`}>{sinalPct(x.pct)}{x.cobertos < x.total ? ` · ${x.cobertos} de ${x.total}` : ''}</dd>}
            </div>
          );
        })}
      </dl>
      <p className="sub" style={{ margin: '8px 0 0' }}>
        {partes.length
          ? `Variação dos ativos de bolsa (${brl(valorBolsa)}), com a quantidade de hoje. Renda fixa e Tesouro ficam fora: a B3 só informa o valor na data da Posição.`
          : 'Só renda fixa e Tesouro nesta instituição: a B3 só informa o valor na data da Posição, então não há variação diária.'}
        {falhou && ' Não foi possível buscar o histórico agora.'}
        {' '}Preço médio é o da carteira toda; a B3 não informa custo por corretora.
      </p>
    </section>
  );
}

function Ativos({ c, ind, onSalvo }: { c: Carteira; ind: Map<string, Indicadores>; onSalvo: () => void }) {
  const [filtro, setFiltro] = useState<Classe | 'todas' | 'incompletos'>('todas');
  const [inst, setInst] = useState<string>('todas');
  const [agrupar, setAgrupar] = useState<'classe' | 'instituicao'>('classe');
  const [ordem, setOrdem] = useState<{ col: Coluna; desc: boolean }>({ col: 'valor', desc: true });
  const [metrica, setMetrica] = useState<Metrica>('dia');
  const [edit, setEdit] = useState<Ativo | null>(null);
  const [foco, setFoco] = useState<string | null>(null);
  const [recs, setRecs] = useState<Map<string, RecomendacaoAtivo>>(new Map());
  const codigosRec = c.ativos.filter((a) => ['acao', 'bdr', 'fii'].includes(a.classe)).map((a) => a.codigo).sort().join(',');
  useEffect(() => {
    let vivo = true;
    if (codigosRec) recomendacoesDe(codigosRec.split(',')).then((m) => vivo && setRecs(m)).catch(() => {});
    return () => { vivo = false; };
  }, [codigosRec]);
  const negociavel = (a: Ativo) => NEGOCIAVEL.includes(a.classe);
  const precoDe = (a: Ativo) => (negociavel(a) ? (c.cotacoes.get(a.codigo)?.preco ?? a.preco) : null);
  const total = somaCentavos([c.totalB3, c.totalManual]);
  const instituicoes = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of c.ativos) for (const p of a.porInstituicao) m.set(p.instituicao, (m.get(p.instituicao) ?? 0) + p.valor);
    return [...m.entries()].sort((x, y) => y[1] - x[1]).map(([k]) => k);
  }, [c]);

  // Linhas: o ativo inteiro, ou a parte dele em cada instituição (quando filtra ou agrupa por instituição).
  const linhas = useMemo<LinhaAtivo[]>(() => {
    const out: LinhaAtivo[] = [];
    const parte = (a: Ativo, nome: string, grupo: string) => {
      const r = recortar(a, nome);
      if (!r) return;
      const provs = c.proventos.filter((p) => p.codigo === a.codigo && c.agrupar(p.instituicao) === nome);
      out.push({ chave: `${grupo}|${a.codigo}|${nome}`, grupo, a: r, i: calcular(r, provs, negociavel(a) ? c.cotacoes.get(a.codigo) : undefined, total) });
    };
    for (const a of c.ativos) {
      if (filtro === 'incompletos' ? !(negociavel(a) && a.pm == null) : filtro !== 'todas' && a.classe !== filtro) continue;
      if (agrupar === 'instituicao') { for (const p of a.porInstituicao) if (inst === 'todas' || p.instituicao === inst) parte(a, p.instituicao, p.instituicao); }
      else if (inst !== 'todas') parte(a, inst, a.classe);
      else out.push({ chave: `${a.classe}|${a.codigo}`, grupo: a.classe, a, i: ind.get(a.codigo)! });
    }
    return out;
  }, [c, ind, filtro, inst, agrupar, total]); // eslint-disable-line react-hooks/exhaustive-deps

  const valorCol = (l: LinhaAtivo, col: Coluna): number | string => {
    const { a, i } = l;
    switch (col) {
      case 'ativo': return a.codigo;
      case 'preco': return precoDe(a) ?? -Infinity;
      case 'dia': return i.varDia ?? -Infinity;
      case 'pm': return a.pm ?? -Infinity;
      case 'compra': return i.varEntrada ?? a.resultadoPct ?? -Infinity;
      case 'proventos': return i.proventosTotal;
      case 'total': return i.retornoTotalPct ?? -Infinity;
      case 'peso': case 'valor': return a.mercado;
    }
  };
  const ordenar = (ls: LinhaAtivo[]) => [...ls].sort((x, y) => {
    const vx = valorCol(x, ordem.col), vy = valorCol(y, ordem.col);
    const r = typeof vx === 'string' ? vx.localeCompare(String(vy)) : (vx as number) - (vy as number);
    return ordem.desc ? -r : r;
  });
  const nomeGrupo = (g: string) => (agrupar === 'classe' ? NOME_CLASSE[g as Classe] : g);
  const grupos = [...new Set(linhas.map((l) => l.grupo))]
    .map((g) => { const itens = linhas.filter((l) => l.grupo === g); return { g, itens: ordenar(itens), valor: somaCentavos(itens.map((l) => l.a.mercado)) }; })
    .sort((x, y) => y.valor - x.valor);
  const totalVisivel = somaCentavos(linhas.map((l) => l.a.mercado));
  const incompletos = c.ativos.filter((a) => negociavel(a) && a.pm == null).length;
  const classes = [...new Set(c.ativos.map((a) => a.classe))];
  const linhaFoco = linhas.find((l) => l.chave === foco) ?? grupos[0]?.itens[0] ?? null;
  const clicarCol = (col: Coluna) => setOrdem((o) => ({ col, desc: o.col === col ? !o.desc : col !== 'ativo' }));
  const metricaDe = ({ a, i }: LinhaAtivo): number | null => (metrica === 'dia' ? i.varDia : metrica === 'compra' ? (i.varEntrada ?? a.resultadoPct) : i.retornoTotalPct);
  const pctOuTraco = (v: number | null | undefined) => (v == null ? <span className="vazio-num">—</span> : <span className={classeVar(v)}>{sinalPct(v)}</span>);
  const detalhe = (l: LinhaAtivo) => {
    const { a } = l; const neg = negociavel(a);
    const qtd = neg ? `${a.quantidade.toLocaleString('pt-BR')} ${a.quantidade === 1 ? 'cota' : 'cotas'}` : a.nome.slice(0, 26);
    const onde = agrupar === 'instituicao' || inst !== 'todas' ? '' : ondeEsta(a, neg);
    return { qtd, onde };
  };
  const abrir = (l: LinhaAtivo) => setEdit(c.ativos.find((x) => x.codigo === l.a.codigo) ?? l.a);

  return (
    <>
      <div className="barra-ferramentas">
        <label className="campo-inline">Instituição
          <select value={inst} onChange={(e) => setInst(e.target.value)}>
            <option value="todas">Todas</option>
            {instituicoes.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
        <div className="alternador" role="radiogroup" aria-label="Agrupar por">
          <span className="sub">Agrupar por</span>
          <button role="radio" aria-checked={agrupar === 'classe'} onClick={() => setAgrupar('classe')}>Classe</button>
          <button role="radio" aria-checked={agrupar === 'instituicao'} onClick={() => setAgrupar('instituicao')}>Instituição</button>
        </div>
        {incompletos > 0 && (
          <button className="alerta-linha" aria-pressed={filtro === 'incompletos'} onClick={() => setFiltro(filtro === 'incompletos' ? 'todas' : 'incompletos')}>
            <AlertTriangle size={14} aria-hidden="true" /> {incompletos === 1 ? '1 ativo sem preço médio' : `${incompletos} ativos sem preço médio`}
          </button>
        )}
      </div>
      <div className="abas-texto" role="group" aria-label="Filtrar por classe">
        <button aria-pressed={filtro === 'todas'} onClick={() => setFiltro('todas')}>Todas as classes</button>
        {classes.map((k) => <button key={k} aria-pressed={filtro === k} onClick={() => setFiltro(k)}>{NOME_CLASSE[k]}</button>)}
      </div>
      {inst !== 'todas' && <ResumoInstituicao inst={inst} linhas={linhas} totalVisivel={totalVisivel} total={total} cotacoes={c.cotacoes} />}
      {filtro === 'incompletos' && <p className="sub">O histórico da B3 não explica a quantidade atual destes ativos (IPO, oferta ou conversão). Abra o ativo para informar o preço médio, ou use “Conferir com a planilha antiga” em Importar.</p>}
      {!linhas.length && <p className="sub">Nenhum ativo com esse filtro.</p>}

      {/* Celular: lista em duas linhas, uma métrica por vez */}
      <div className="so-celular">
        <div className="metricas" role="radiogroup" aria-label="Variação mostrada">
          <span className="sub metricas-rotulo">Variação</span>
          {METRICAS.map(([k, t]) => <button key={k} role="radio" aria-checked={metrica === k} onClick={() => setMetrica(k)}>{t}</button>)}
        </div>
        {grupos.map((g) => (
          <section key={g.g} className="grupo">
            <h3 className="grupo-titulo"><span className="com-logo">{agrupar === 'instituicao' && <Logo nome={g.g} tamanho={16} sempre />}{nomeGrupo(g.g)}</span><span className="num">{brl(g.valor)}</span></h3>
            <ul className="razao">
              {g.itens.map((l) => {
                const { a } = l; const p = precoDe(a); const d = detalhe(l);
                return (
                  <li key={l.chave}>
                    <button className="razao-linha" onClick={() => abrir(l)}>
                      <span className="razao-cod">{a.codigo}{negociavel(a) && a.pm == null && <AlertTriangle size={13} className="icone-alerta" aria-label="sem preço médio" />}<SeloRecomendacao r={recs.get(a.codigo)} />{d.onde && <span className="selo-inst">{d.onde}</span>}</span>
                      <span className="razao-valor num">{brl(a.mercado)}</span>
                      <span className="razao-det">{negociavel(a) ? `${a.quantidade.toLocaleString('pt-BR')} × ${p != null ? brl(p) : '—'}` : a.nome.slice(0, 28)}</span>
                      <span className="razao-var num">{pctOuTraco(metricaDe(l))}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      {/* Computador: livro-razão com colunas e painel do ativo sob o mouse */}
      <div className="so-computador razao-mesa">
        <div className="razao-tabela">
          <table>
            <thead>
              <tr>{COLUNAS.map(([k, t]) => (
                <th key={k} className={k === 'ativo' ? '' : 'num'} aria-sort={ordem.col === k ? (ordem.desc ? 'descending' : 'ascending') : 'none'}>
                  <button className="cabecalho" onClick={() => clicarCol(k)}>{t}{ordem.col === k && <span aria-hidden="true">{ordem.desc ? ' ↓' : ' ↑'}</span>}</button>
                </th>
              ))}</tr>
            </thead>
            {grupos.map((g) => (
              <tbody key={g.g}>
                <tr className="linha-grupo"><th colSpan={7} scope="rowgroup"><span className="com-logo">{agrupar === 'instituicao' && <Logo nome={g.g} tamanho={16} sempre />}{nomeGrupo(g.g)}</span> <span className="sub">{g.itens.length}</span></th><td className="num">{brl(g.valor)}</td><td className="num">{pctBR(total ? g.valor / total : 0)}</td></tr>
                {g.itens.map((l) => {
                  const { a, i } = l; const p = precoDe(a); const d = detalhe(l);
                  return (
                    <tr key={l.chave} className={linhaFoco?.chave === l.chave ? 'focado' : ''} tabIndex={0}
                      onMouseEnter={() => setFoco(l.chave)} onFocus={() => setFoco(l.chave)} onClick={() => abrir(l)}
                      onKeyDown={(e) => { if (e.key === 'Enter') abrir(l); }}>
                      <td><strong>{a.codigo}</strong>{negociavel(a) && a.pm == null && <AlertTriangle size={13} className="icone-alerta" aria-label="sem preço médio" />}<SeloRecomendacao r={recs.get(a.codigo)} />
                        <div className="sub nome-ativo">{d.qtd}{d.onde && <> · <span className="onde">{d.onde}</span></>}</div></td>
                      <td className="num">{p != null ? brl(p) : <span className="vazio-num">—</span>}</td>
                      <td className="num">{pctOuTraco(i.varDia)}</td>
                      <td className="num">{a.pm != null ? brl(a.pm) : <span className="vazio-num">—</span>}</td>
                      <td className="num">{pctOuTraco(i.varEntrada ?? a.resultadoPct)}</td>
                      <td className="num">{i.proventosTotal ? brl(i.proventosTotal) : <span className="vazio-num">—</span>}</td>
                      <td className="num">{pctOuTraco(i.retornoTotalPct)}</td>
                      <td className="num"><strong>{brl(a.mercado)}</strong></td>
                      <td className="num sub">{pctBR(i.peso)}</td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
        {linhaFoco && <Inspetor a={linhaFoco.a} completo={c.ativos.find((x) => x.codigo === linhaFoco.a.codigo) ?? linhaFoco.a} i={linhaFoco.i} preco={precoDe(linhaFoco.a)} rec={recs.get(linhaFoco.a.codigo)} onAbrir={() => abrir(linhaFoco)} />}
      </div>
      {edit && <EditarAtivo a={edit} c={c} i={ind.get(edit.codigo)!} onFechar={() => setEdit(null)} onSalvo={() => { setEdit(null); onSalvo(); }} />}
    </>
  );
}

/** Lista de onde o ativo está, com a fatia de cada instituição. */
function OndeEsta({ a }: { a: Ativo }) {
  const neg = NEGOCIAVEL.includes(a.classe);
  return (
    <ul className="onde-lista">
      {a.porInstituicao.map((p) => (
        <li key={p.instituicao}>
          <span className="com-logo"><Logo nome={p.instituicao} tamanho={16} sempre />{p.instituicao}</span>
          <span className="num sub">{neg ? `${p.quantidade.toLocaleString('pt-BR')} ${p.quantidade === 1 ? 'cota' : 'cotas'}` : ''}</span>
          <span className="num">{brl(p.valor)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Painel lateral: o resumo de venda do ativo sob o mouse (ou com foco do teclado). */
function Inspetor({ a, completo, i, preco, rec, onAbrir }: { a: Ativo; completo: Ativo; i: Indicadores; preco: number | null; rec?: RecomendacaoAtivo; onAbrir: () => void }) {
  const frases = resumoDecisao(a, i, preco);
  return (
    <aside className="inspetor" aria-live="polite">
      <div className="inspetor-cab">
        <div><strong className="inspetor-cod">{a.codigo}</strong><div className="sub">{a.nome.slice(0, 40)}</div>{a.porInstituicao.length === 1 && completo.porInstituicao.length > 1 && <div className="sub">Só a parte em {a.porInstituicao[0].instituicao}</div>}</div>
        {preco != null && <div className="num"><div className="inspetor-preco">{brl(preco)}</div>{i.varDia != null && <div className={classeVar(i.varDia)}>{sinalPct(i.varDia)} hoje</div>}</div>}
      </div>
      <dl className="inspetor-numeros">
        <div><dt>Resultado do preço</dt><dd className={classeVar(i.resultadoPreco)}>{i.resultadoPreco != null ? sinalBrl(i.resultadoPreco) : '—'}</dd></div>
        <div><dt>Proventos recebidos</dt><dd>{brl(i.proventosTotal)}</dd></div>
        <div className="soma"><dt>Resultado com proventos</dt><dd className={classeVar(i.retornoTotal)}>{i.retornoTotal != null ? sinalBrl(i.retornoTotal) : '—'}</dd></div>
      </dl>
      <h3 className="inspetor-sec">Onde está</h3>
      <OndeEsta a={completo} />
      {rec && rec.fonte !== 'nenhuma' && (
        <>
          <h3 className="inspetor-sec">Analistas <SeloRecomendacao r={rec} /></h3>
          <ul className="inspetor-recs">{textoRecomendacao(rec).split('\n').map((t, k) => <li key={k} className={k === textoRecomendacao(rec).split('\n').length - 1 ? 'sub' : ''}>{t}</li>)}</ul>
        </>
      )}
      <ul className="inspetor-frases">{frases.slice(i.varDia != null ? 1 : 0).map((f, k) => <li key={k}>{f}</li>)}</ul>
      <button className="pequeno" onClick={onAbrir}>Abrir gráfico e indicadores</button>
    </aside>
  );
}

function Grafico({ a, c, i }: { a: Ativo; c: Carteira; i: Indicadores }) {
  const reduzir = useReducedMotion();
  const [hist, setHist] = useState<{ data: string; preco: number }[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [periodo, setPeriodo] = useState<30 | 180 | 365 | 730>(365);
  useEffect(() => { historicoDe(a.codigo).then(setHist).catch(() => setFalhou(true)); }, [a.codigo]);
  if (falhou) return <p className="sub">Não foi possível carregar o histórico de preços agora.</p>;
  if (!hist) return <Esqueleto altura={180} />;
  const atual = c.cotacoes.get(a.codigo);
  const serie = [...hist.filter((h) => h.data !== atual?.data), ...(atual ? [{ data: atual.data, preco: atual.preco }] : [])].sort((x, y) => x.data.localeCompare(y.data));
  const corte = new Date(Date.now() - periodo * 864e5).toISOString().slice(0, 10);
  const dados = serie.filter((h) => h.data >= corte);
  if (dados.length < 2) return <p className="sub">Ainda não há histórico de preços. Ele é guardado todo dia útil a partir de agora.</p>;
  const ano = serie.filter((h) => h.data >= new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10)).map((h) => h.preco);
  const linhas: [number | null | undefined, string, string][] = [[a.pm, 'Preço médio', TEMA.renda], [i.equilibrio !== a.pm ? i.equilibrio : null, 'Equilíbrio c/ proventos', TEMA.ok], [a.alvo, 'Alvo', TEMA.alerta]];
  const vals = [...dados.map((d) => d.preco), ...linhas.map(([v]) => v).filter((v): v is number => v != null)];
  return (
    <>
      <div className="chips" style={{ marginTop: 4 }}>
        {([[30, '1 mês'], [180, '6 meses'], [365, '1 ano'], [730, '2 anos']] as const).map(([d, t]) => <button key={d} className={periodo === d ? 'ativo' : ''} onClick={() => setPeriodo(d)}>{t}</button>)}
      </div>
      <div style={{ height: 190 }}>
        <ResponsiveContainer>
          <LineChart data={dados} margin={{ top: 8, right: 6, left: -8, bottom: 0 }}>
            <XAxis dataKey="data" tickFormatter={(v: string) => `${v.slice(8, 10)}/${v.slice(5, 7)}`} tick={{ fill: TEMA.textoSuave, fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={24} />
            <YAxis domain={[Math.min(...vals) * 0.97, Math.max(...vals) * 1.03]} tickFormatter={(v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: v >= 100 ? 0 : 2 })} tick={{ fill: TEMA.textoSuave, fontSize: 10 }} axisLine={false} tickLine={false} width={48} />
            <Tooltip content={<DicaPreco />} />
            {linhas.map(([v, nome, cor]) => v != null && <ReferenceLine key={nome} y={v} stroke={cor} strokeDasharray="4 4" />)}
            <Line dataKey="preco" name="Preço" stroke={TEMA.ouro} dot={false} strokeWidth={2} isAnimationActive={!reduzir} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ul className="legenda" style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        <li style={{ border: 0 }}><span className="ponto" style={{ background: TEMA.ouro }} />Preço</li>
        {linhas.filter(([v]) => v != null).map(([v, nome, cor]) => <li key={nome} style={{ border: 0 }}><span className="ponto" style={{ background: cor }} />{nome} {brl(v!)}</li>)}
      </ul>
      {ano.length > 5 && <p className="sub">Faixa de 12 meses: {brl(Math.min(...ano))} a {brl(Math.max(...ano))}.</p>}
    </>
  );
}

function DicaPreco({ active, payload, label }: { active?: boolean; payload?: { value: number }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return <div className="dica"><div className="sub">{dataBR(label ?? '')}</div><strong>{brl(payload[0].value)}</strong></div>;
}

function EditarAtivo({ a, c, i, onFechar, onSalvo }: { a: Ativo; c: Carteira; i: Indicadores; onFechar: () => void; onSalvo: () => void }) {
  const [pm, setPm] = useState(a.origemPm && a.origemPm !== 'histórico B3' && a.pm != null ? String(a.pm).replace('.', ',') : '');
  const [alvo, setAlvo] = useState(a.alvo != null ? String(a.alvo).replace('.', ',') : '');
  const { erro, ocupado, rodar } = useAcao();
  const hist = c.custos.get(a.codigo);
  const neg = NEGOCIAVEL.includes(a.classe);
  const preco = neg ? (c.cotacoes.get(a.codigo)?.preco ?? a.preco) : null;
  const num = (v: number | null, f: (x: number) => string) => (v == null ? '—' : f(v));
  return (
    <Modal titulo={`${a.codigo} — ${a.nome.slice(0, 30)}`} onFechar={onFechar}>
      <div className="visao-fixa">{resumoDecisao(a, i, preco).map((t, k) => <p key={k}>{t}</p>)}</div>
      <h3 className="inspetor-sec">Onde está</h3>
      <OndeEsta a={a} />
      {neg && <Grafico a={a} c={c} i={i} />}
      <dl className="indicadores">
        <div><dt>Preço atual</dt><dd>{num(preco, brl)}</dd></div>
        <div><dt>Hoje</dt><dd className={classeVar(i.varDia)}>{num(i.varDia, sinalPct)}</dd></div>
        <div><dt>Preço médio{a.origemPm && a.origemPm !== 'histórico B3' ? ` (${a.origemPm})` : ''}</dt><dd>{num(a.pm, brl)}</dd></div>
        <div><dt>Desde a compra</dt><dd className={classeVar(i.varEntrada)}>{num(i.varEntrada, sinalPct)}</dd></div>
        <div><dt>Quantidade (B3)</dt><dd>{a.quantidade.toLocaleString('pt-BR')}</dd></div>
        <div><dt>Investido</dt><dd>{brl(a.investido)}</dd></div>
        <div><dt>Valor hoje</dt><dd>{brl(a.mercado)}</dd></div>
        <div><dt>Resultado do preço</dt><dd className={classeVar(i.resultadoPreco)}>{num(i.resultadoPreco, sinalBrl)}</dd></div>
        <div><dt>Proventos recebidos</dt><dd>{brl(i.proventosTotal)}</dd></div>
        <div><dt>Retorno com proventos</dt><dd className={classeVar(i.retornoTotal)}>{num(i.retornoTotal, sinalBrl)}{i.retornoTotalPct != null ? ` (${sinalPct(i.retornoTotalPct)})` : ''}</dd></div>
        <div><dt>Preço de equilíbrio</dt><dd>{num(i.equilibrio, brl)}</dd></div>
        <div><dt>Proventos 12 meses</dt><dd>{brl(i.proventos12m)}</dd></div>
        <div><dt>Dividend yield 12m</dt><dd>{num(i.dy12m, (v) => pctBR(v))}</dd></div>
        <div><dt>Yield sobre o custo</dt><dd>{num(i.yoc, (v) => pctBR(v))}</dd></div>
        <div><dt>Peso na carteira</dt><dd>{pctBR(i.peso)}</dd></div>
        {i.numeroMagico != null && <div><dt>Número mágico</dt><dd>{i.numeroMagico.toLocaleString('pt-BR')} cotas</dd></div>}
      </dl>
      <p className="sub">
        Histórico da B3: {hist ? `${hist.quantidade.toLocaleString('pt-BR')} cotas calculadas, PM ${hist.pm != null ? brl(hist.pm) : '—'}, ${hist.vendas.length} venda(s)` : 'sem negociações'}.
        {hist?.eventosSemCusto.length ? ` Eventos sem custo: ${hist.eventosSemCusto.join(', ')}.` : ''}
        {!a.custoCompleto && ' O histórico não bate com a posição atual, então o PM calculado não é usado.'}
        {i.numeroMagico != null && ' Número mágico: quantas cotas você precisa para que um mês de rendimento compre uma cota nova.'}
      </p>
      <div className="campos">
        <label>Preço médio manual (vazio = usar o histórico)<input inputMode="decimal" value={pm} onChange={(e) => setPm(e.target.value)} /></label>
        <label>Preço-alvo de saída (opcional)<input inputMode="decimal" value={alvo} onChange={(e) => setAlvo(e.target.value)} /></label>
      </div>
      <Erro msg={erro} />
      <button className="pri" disabled={ocupado} onClick={() => rodar(async () => { await salvarAjuste(a.codigo, { preco_medio: numeroDe(pm), preco_alvo: numeroDe(alvo), origem: numeroDe(pm) != null ? 'manual' : null as unknown as string }); onSalvo(); })}>Salvar</button>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
const TIPOS: [string, string, string][] = [['rendimento', 'Rendimentos (FII)', TEMA.ouroClaro], ['dividendo', 'Dividendos', TEMA.ouro], ['jcp', 'JCP', TEMA.ouroEscuro], ['juros', 'Juros (renda fixa)', TEMA.renda]];
function Proventos({ c }: { c: Carteira }) {
  const reduzir = useReducedMotion();
  const anos = [...new Set(c.proventos.map((p) => p.data.slice(0, 4)))].sort().reverse();
  const [ano, setAno] = useState(anos[0] ?? String(new Date().getFullYear()));
  const doAno = c.proventos.filter((p) => p.data.startsWith(ano));
  const meses = Array.from({ length: 12 }, (_, i) => `${ano}-${String(i + 1).padStart(2, '0')}`);
  const dados = meses.map((m) => {
    const o: Record<string, number | string> = { mes: m };
    for (const [t] of TIPOS) o[t] = somaCentavos(doAno.filter((p) => p.data.startsWith(m) && p.tipo === t).map((p) => p.valor));
    return o;
  });
  const porAno = anos.map((a) => ({ ano: a, total: somaCentavos(c.proventos.filter((p) => p.data.startsWith(a)).map((p) => p.valor)) }));
  const porAtivo = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of doAno) m.set(p.codigo, somaCentavos([m.get(p.codigo) ?? 0, p.valor]));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);
  }, [doAno]);
  if (!c.proventos.length) return <p className="sub">Importe o arquivo de Movimentação da B3 para ver os proventos.</p>;
  return (
    <>
      <div className="chips">{anos.map((a) => <button key={a} className={a === ano ? 'ativo' : ''} onClick={() => setAno(a)}>{a}</button>)}</div>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>{ano}: {brl(somaCentavos(doAno.map((p) => p.valor)))}</h2>
        <div style={{ height: 220 }}>
          <ResponsiveContainer>
            <BarChart data={dados} margin={{ top: 8, right: 4, left: -6, bottom: 0 }}>
              <XAxis dataKey="mes" tickFormatter={(v: string) => new Date(v + '-15T12:00:00Z').toLocaleDateString('pt-BR', { month: 'short', timeZone: 'UTC' }).replace('.', '')} tick={{ fill: TEMA.textoSuave, fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={brlCurto} tick={{ fill: TEMA.textoSuave, fontSize: 11 }} axisLine={false} tickLine={false} width={56} />
              <Tooltip content={<Dica />} cursor={{ fill: 'rgba(212,171,92,.08)' }} />
              {TIPOS.map(([t, nome, cor], i) => <Bar key={t} dataKey={t} name={nome} stackId="p" fill={cor} radius={i === TIPOS.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={!reduzir} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <ul className="legenda" style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          {TIPOS.map(([t, nome, cor]) => <li key={t} style={{ border: 0 }}><span className="ponto" style={{ background: cor }} />{nome}</li>)}
        </ul>
      </section>
      <div className="grade-2">
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Quem mais pagou em {ano}</h2>
          <ul className="lista-simples">{porAtivo.map(([k, v]) => <li key={k} className="linha entre" style={{ padding: '6px 0' }}><span>{k}</span><span className="num">{brl(v)}</span></li>)}</ul>
        </section>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Por ano</h2>
          <ul className="lista-simples">{porAno.map((a) => <li key={a.ano} className="linha entre" style={{ padding: '6px 0' }}><span>{a.ano}</span><span className="num">{brl(a.total)}</span></li>)}</ul>
        </section>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
function Importar({ c, onImportado }: { c: Carteira; onImportado: () => void }) {
  const [resultados, setResultados] = useState<string[]>([]);
  const [div, setDiv] = useState<Divergencia[] | null>(null);
  const [pmsPlanilha, setPmsPlanilha] = useState<{ codigo: string; pm: number }[]>([]);
  const [manual, setManual] = useState({ instituicao: '', produto: '', classe: 'previdencia', competencia: competenciaDe(hojeBrasilia()).slice(0, 7), saldo: '', aportes: '' });
  const { erro, ocupado, rodar } = useAcao();

  const importar = (arquivos: FileList) => rodar(async () => {
    const msgs: string[] = [];
    for (const f of [...arquivos]) {
      try {
        const arq = lerArquivoB3(new Uint8Array(await f.arrayBuffer()));
        const r = await importarArquivoB3(arq, f.name);
        msgs.push(`${f.name}: ${({ negociacao: 'negociação', movimentacao: 'movimentação', posicao: 'posição', proventos: 'proventos a receber', recebidos: 'proventos recebidos (sem repetir os da Movimentação)' } as Record<string, string>)[arq.tipo] ?? arq.tipo} — ${r.novas} nova(s) de ${r.total} linha(s)${r.dataRef ? `, posição de ${dataBR(r.dataRef)}` : ''}.${arq.avisos.length ? ' ' + arq.avisos.join(' ') : ''}`);
      } catch (e) {
        const texto = e instanceof Error ? e.message : String(e);
        msgs.push(`${f.name}: ${texto} Nada deste arquivo foi gravado.`);
        await registrarFalhaB3(f.name, texto).catch(() => undefined);
      }
    }
    setResultados(msgs);
    onImportado();
  });

  const conferir = (f: File) => rodar(async () => {
    const { resumo } = lerPlanilhaAntiga(new Uint8Array(await f.arrayBuffer()));
    setDiv(conciliar(resumo, c.ativos, c.proventos));
    setPmsPlanilha(c.ativos.filter((a) => ['acao', 'bdr', 'etf', 'fii'].includes(a.classe) && a.pm == null && resumo.has(a.codigo)).map((a) => ({ codigo: a.codigo, pm: Math.round(resumo.get(a.codigo)!.pm * 1e4) / 1e4 })));
  });

  const grupos = div ? (['quantidade', 'preço médio', 'proventos'] as const).map((campo) => ({ campo, itens: div.filter((d) => d.campo === campo) })) : [];
  return (
    <>
      <section className="card">
        <h2 style={{ marginTop: 0 }}><FileUp size={18} aria-hidden="true" /> Arquivos da B3</h2>
        <p className="sub">Área do Investidor → Extratos: exporte <strong>Negociação</strong> e <strong>Movimentação</strong> (período mais longo possível), <strong>Posição</strong>, <strong>Proventos recebidos</strong> e <strong>Proventos a receber</strong>. Pode enviar todos de uma vez; o que já foi importado não se repete.</p>
        <label className="linha"><span className="botao-arquivo"><FileUp size={16} aria-hidden="true" /> Escolher arquivos</span>
          <input type="file" accept=".xlsx" multiple style={{ width: 0, height: 0, opacity: 0 }} disabled={ocupado} onChange={(e) => { if (e.target.files?.length) importar(e.target.files); e.target.value = ''; }} />
        </label>
        {ocupado && <p className="sub">Importando…</p>}
        {resultados.map((r, i) => <div key={i} className={/Nada deste/.test(r) ? 'erro' : 'okmsg'}>{r}</div>)}
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Previdência e aplicações fora da B3</h2>
        <p className="sub">Informe o saldo do mês de cada plano (Brasilprev, Icatu, Itaú, Porto, Bradesco…). Vale sempre o saldo mais recente.</p>
        <div className="campos">
          <label>Instituição<input value={manual.instituicao} onChange={(e) => setManual({ ...manual, instituicao: e.target.value })} /></label>
          <label>Produto<input value={manual.produto} placeholder="ex.: PGBL Brasilprev RT" onChange={(e) => setManual({ ...manual, produto: e.target.value })} /></label>
          <label>Tipo<select value={manual.classe} onChange={(e) => setManual({ ...manual, classe: e.target.value })}><option value="previdencia">Previdência</option><option value="renda_fixa">Renda fixa</option><option value="fundo">Fundo</option><option value="outro">Outro</option></select></label>
          <label>Mês<input type="month" value={manual.competencia} onChange={(e) => setManual({ ...manual, competencia: e.target.value })} /></label>
          <label>Saldo<input inputMode="decimal" value={manual.saldo} onChange={(e) => setManual({ ...manual, saldo: e.target.value })} /></label>
          <label>Aportes no mês (opcional)<input inputMode="decimal" value={manual.aportes} onChange={(e) => setManual({ ...manual, aportes: e.target.value })} /></label>
        </div>
        <button className="pri" style={{ marginTop: 8 }} disabled={ocupado} onClick={() => rodar(async () => {
          const saldo = numeroDe(manual.saldo);
          if (!manual.instituicao.trim() || !manual.produto.trim() || saldo == null) throw new Error('Informe instituição, produto e saldo.');
          ok(await supabase.from('inv_saldos_manuais').upsert({ instituicao: manual.instituicao.trim(), produto: manual.produto.trim(), classe: manual.classe, competencia: manual.competencia + '-01', saldo, aportes: numeroDe(manual.aportes) }, { onConflict: 'user_id,instituicao,produto,competencia' }));
          setManual({ ...manual, saldo: '', aportes: '' });
          onImportado();
        })}>Salvar saldo</button>
        {c.manuais.length > 0 && (
          <ul className="lista-simples" style={{ marginTop: 8 }}>
            {c.manuais.map((m) => <li key={m.id} className="linha entre" style={{ padding: '6px 0' }}><span>{m.instituicao} · {m.produto} <span className="sub">({nomeMes(m.competencia).toLowerCase()})</span></span><span className="num">{brl(m.saldo)}</span></li>)}
          </ul>
        )}
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Conferir com a planilha antiga</h2>
        <p className="sub">Envie o INVESTIMENTOS.xlsx. Ele é lido só para comparar: nada da planilha substitui os dados da B3.</p>
        <label className="linha"><span className="botao-arquivo"><FileUp size={16} aria-hidden="true" /> Escolher planilha</span>
          <input type="file" accept=".xlsx" style={{ width: 0, height: 0, opacity: 0 }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) conferir(f); }} />
        </label>
        {pmsPlanilha.length > 0 && (
          <div className="aviso" style={{ marginTop: 8 }}>
            {pmsPlanilha.length} ativo(s) sem preço médio têm preço de compra na planilha ({pmsPlanilha.map((p) => p.codigo).join(', ')}).
            <button className="pri pequeno" style={{ marginLeft: 8 }} disabled={ocupado} onClick={() => rodar(async () => {
              for (const p of pmsPlanilha) await salvarAjuste(p.codigo, { preco_medio: p.pm, origem: 'planilha' });
              setPmsPlanilha([]);
              onImportado();
            })}>Usar preço da planilha</button>
          </div>
        )}
        {div && (div.length === 0 ? <div className="okmsg">Nenhuma diferença entre a planilha e a B3.</div> : grupos.filter((g) => g.itens.length).map((g) => (
          <details key={g.campo} open={g.campo !== 'proventos'}>
            <summary>{g.itens.length} diferença(s) de {g.campo}</summary>
            <div className="rolar"><table>
              <thead><tr><th>Ativo</th><th className="num">Planilha</th><th className="num">B3</th><th>Obs.</th></tr></thead>
              <tbody>{g.itens.map((d, i) => <tr key={i}><td>{d.codigo}</td><td className="num">{d.planilha}</td><td className="num">{d.b3}</td><td className="sub">{d.detalhe ?? ''}</td></tr>)}</tbody>
            </table></div>
          </details>
        )))}
      </section>
      <Erro msg={erro} />
    </>
  );
}
