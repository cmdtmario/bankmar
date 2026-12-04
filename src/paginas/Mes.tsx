import { ChevronLeft, ChevronRight, Pencil, Plus, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { FormConta } from './Contas';
import { folhasRecebidasEm } from '../lib/dadosIr';
import type { Mensal } from '../lib/ir';
import { supabase, ok } from '../lib/supabase';
// RF-12, RF-13, RF-14, RF-16: tela "Mês" (equivalente à aba mensal da planilha).
import { useEffect, useRef, useState } from 'react';
import { dadosDoMes, salvarRenda, adicionarPagamento, removerPagamento, type Conta, type FaturaResumo, type PagamentoDb } from '../lib/dados';
import { statusConta } from '../lib/regras';
import { pctBR, brl, dataBR, hojeBrasilia, competenciaDe, somaMeses, nomeMes, somaCentavos } from '../lib/formato';
import { Carregando, Erro, Modal, Situacao, numeroDe, useAcao, useCadastros } from '../ui/comum';
import { Logo, marcaDe } from '../ui/Logo';

type FiltroMes = 'todas' | 'pendentes' | 'falta' | 'agendado' | 'pago' | 'zerada';
const FILTROS: [FiltroMes, string][] = [['todas', 'Todas'], ['pendentes', 'Pendências'], ['falta', 'Falta pagar'], ['agendado', 'Agendadas'], ['pago', 'Pagas'], ['zerada', 'Zeradas']];

export type Item = { tipo: 'conta' | 'fatura'; id: string; nome: string; vencimento: string | null; valor: number; mario: number; pagamentos: PagamentoDb[]; banco: string | null; obs?: string | null; extra?: string; irPlano?: string | null; cardId?: string; zerada?: 'conferida' | 'confirmar'; aguardando?: number };

export function Mes() {
  const { c } = useCadastros();
  const [comp, setComp] = useState(competenciaDe(hojeBrasilia()));
  const [dados, setDados] = useState<Awaited<ReturnType<typeof dadosDoMes>> | null>(null);
  const [renda, setRenda] = useState('');
  const [pagando, setPagando] = useState<Item | null>(null);
  const [detalhe, setDetalhe] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<FiltroMes>('todas');
  const [editando, setEditando] = useState<Partial<Conta> | null>(null);
  const [folhas, setFolhas] = useState<Mensal[]>([]);
  const [rapido, setRapido] = useState<{ valor: string; vencimento: string } | null>(null);
  const { erro, rodar } = useAcao();
  const hoje = hojeBrasilia();

  const carregar = () => rodar(async () => {
    const [d, f] = await Promise.all([dadosDoMes(comp), folhasRecebidasEm(comp).catch(() => [])]);
    setDados(d);
    setFolhas(f);
    setRenda(d.mes?.renda != null ? String(d.mes.renda).replace('.', ',') : '');
  });
  useEffect(() => { setDados(null); carregar(); }, [comp]); // eslint-disable-line react-hooks/exhaustive-deps

  const itens: Item[] = dados
    ? [
        ...dados.contas.map((k: Conta): Item => ({ tipo: 'conta', id: k.id, nome: k.descricao, vencimento: k.vencimento, valor: k.valor, mario: k.total_mario ?? 0, pagamentos: k.pagamentos, banco: k.banco_pagamento, obs: k.observacao, irPlano: (k as Conta & { ir_plano?: string | null }).ir_plano })),
        // Toda fatura de cartão ativo aparece, mesmo zerada ou ainda não importada.
        ...c.cartoes.filter((k) => k.ativo || dados.faturas.some((f) => f.card_id === k.id)).map((k): Item => {
          const f = dados.faturas.find((x: FaturaResumo) => x.card_id === k.id) as (FaturaResumo & { zerada_conferida_em?: string | null }) | undefined;
          const venc = f?.vencimento ?? (k.dia_vencimento ? `${comp.slice(0, 8)}${String(Math.min(k.dia_vencimento, 28)).padStart(2, '0')}` : null);
          const temReal = f && (f.confirmada || f.qtd_linhas > 0);
          const zero = !f || (Number(f.total) === 0 && !f.pagamentos.length);
          return {
            tipo: 'fatura', id: f?.invoice_id ?? `cartao:${k.id}`, cardId: k.id, nome: k.apelido, vencimento: venc, valor: f ? Number(f.total) : 0, mario: f ? Number(f.total_mario) : 0,
            pagamentos: f?.pagamentos ?? [], banco: k.banco_pagamento ?? null,
            extra: f?.qtd_nao_conferidas ? `${f.qtd_nao_conferidas} lançamento(s) não conferido(s)` : undefined,
            zerada: zero && (!temReal || Number(f?.total) === 0) && !(f && f.qtd_projetadas > 0 && !temReal) ? (f?.zerada_conferida_em ? 'conferida' : 'confirmar') : undefined,
            aguardando: f && !temReal && f.qtd_projetadas > 0 ? f.qtd_projetadas : undefined,
          };
        }),
      ].sort((a, b) => (a.vencimento ?? '9').localeCompare(b.vencimento ?? '9'))
    : [];
  const rendaNum = dados?.mes?.renda ?? null;
  const total = somaCentavos(itens.map((i) => i.valor));
  const totalMario = somaCentavos(itens.map((i) => i.mario));
  const pendentes = itens.filter((i) => i.zerada ? i.zerada === 'confirmar' : i.aguardando ? true : ['FALTA', 'VERIFICAR', 'CONFERIR HOJE'].includes(statusConta(i.valor, i.pagamentos, hoje).tipo));
  // Filtro da lista por situação (fica escolhido ao trocar de mês).
  const grupoDe = (i: Item): Exclude<FiltroMes, 'todas' | 'pendentes'> | null => {
    if (i.zerada) return 'zerada';
    if (i.aguardando) return null;
    const t = statusConta(i.valor, i.pagamentos, hoje).tipo;
    return t === 'PAGO' ? 'pago' : t === 'FALTA' ? 'falta' : t === 'AGENDADO' ? 'agendado' : null;
  };
  const contagem = (f: FiltroMes) => f === 'todas' ? itens.length : f === 'pendentes' ? pendentes.length : itens.filter((i) => grupoDe(i) === f).length;
  const visiveis = filtro === 'todas' ? itens : filtro === 'pendentes' ? pendentes : itens.filter((i) => grupoDe(i) === filtro);

  // Mês todo pago (e faturas zeradas conferidas): abre direto o mês seguinte, uma vez.
  const avancou = useRef(false);
  const [aviso, setAviso] = useState<string | null>(null);
  useEffect(() => {
    if (!dados || avancou.current) return;
    avancou.current = true;
    if (comp === competenciaDe(hoje) && itens.length && !pendentes.length) {
      setAviso(`${nomeMes(comp)} está todo pago. Mostrando o mês seguinte.`);
      setComp(somaMeses(comp, 1));
    }
  }, [dados]); // eslint-disable-line react-hooks/exhaustive-deps
  const conferirZerada = (i: Item, sim: boolean) => rodar(async () => {
    ok(await supabase.from('invoices').upsert({ card_id: i.cardId, competencia: comp, vencimento: i.vencimento, zerada_conferida_em: sim ? new Date().toISOString() : null }, { onConflict: 'user_id,card_id,competencia' }));
    await carregar();
  });

  const aberto = itens.find((i) => i.tipo + i.id === detalhe) ?? null;
  return (
    <main>
      <div className="linha entre">
        <button onClick={() => setComp(somaMeses(comp, -1))} aria-label="Mês anterior" className="icone"><ChevronLeft size={20} /></button>
        <h1>{nomeMes(comp)}</h1>
        <button onClick={() => setComp(somaMeses(comp, 1))} aria-label="Próximo mês" className="icone"><ChevronRight size={20} /></button>
      </div>
      <div className="barra-ferramentas"><button onClick={() => setEditando({ competencia: comp, descricao: '', valor: 0, split_rule: { tipo: 'mario' }, origem: 'manual' } as Partial<Conta>)}><Plus size={16} aria-hidden="true" /> Conta avulsa ou boleto</button></div>
      <Erro msg={erro} />
      {aviso && <div className="okmsg">{aviso}</div>}
      {!dados ? <Carregando /> : (
        <>
          <dl className="numeros-linha">
            <div><dt>Total do mês</dt><dd>{brl(total)}</dd></div>
            <div><dt>Sua parte</dt><dd>{brl(totalMario)}</dd></div>
            <div><dt>Da renda</dt><dd>{rendaNum ? pctBR(totalMario / rendaNum) : '—'}</dd></div>
            <div><dt>Pendências</dt><dd className={pendentes.length ? 'alerta-txt' : ''}>{pendentes.length ? <button className="link-acao" style={{ padding: 0, font: 'inherit', color: 'inherit' }} onClick={() => setFiltro('pendentes')} title="Mostrar só as pendências">{pendentes.length}</button> : 0}</dd></div>
          </dl>
          {folhas.length ? (
            <div className="renda-ir">
              <div><span className="sub">Renda líquida do mês</span><strong className="num">{brl(rendaNum ?? 0)}</strong></div>
              <p className="sub">Vem do Imposto de Renda: {folhas.map((f) => [f.salario_liquido ? `folha de ${nomeMes(f.competencia).toLowerCase().replace(/ de \d{4}/, '')}` : null, f.ferias_terco ? 'férias' : null, f.decimo_terceiro ? '13º' : null].filter(Boolean).join(', ')).join(' + ')}. <Link to="/ir" className="link-acao" style={{ padding: 0 }}>Corrigir no IR</Link></p>
            </div>
          ) : (
          <div className="campos renda-linha">
            <label>Renda líquida do mês
              <input inputMode="decimal" value={renda} placeholder={dados.rendaSugerida != null ? `sugestão: ${brl(dados.rendaSugerida)}` : ''}
                onChange={(e) => setRenda(e.target.value)} onBlur={() => rodar(async () => { await salvarRenda(comp, numeroDe(renda)); await carregar(); })} />
            </label>
            {rendaNum == null && dados.rendaSugerida != null && (
              <button onClick={() => rodar(async () => { await salvarRenda(comp, dados.rendaSugerida); await carregar(); })}>Usar {brl(dados.rendaSugerida)}</button>
            )}
            <p className="sub campo-largo" style={{ margin: 0 }}>Dica: lançando a folha em Imposto de Renda → Mês a mês, a renda passa a vir de lá sozinha.</p>
          </div>
          )}
          {!itens.length && <p className="sub">Nenhuma conta ou fatura neste mês. Cadastre contas recorrentes em “Contas” ou importe faturas em “Faturas”.</p>}
          {itens.length > 0 && (
            <div className="filtros-mes" role="group" aria-label="Filtrar por situação">
              <div className="chips">
                {FILTROS.filter(([f]) => f === 'todas' || f === filtro || contagem(f) > 0).map(([f, nome]) => (
                  <button key={f} aria-pressed={filtro === f} className={filtro === f ? 'ativo' : ''} onClick={() => setFiltro(f)}>{nome} <span className="chip-n">{contagem(f)}</span></button>
                ))}
              </div>
              {filtro !== 'todas' && <p className="sub" style={{ margin: '4px 0 0' }}>{visiveis.length ? `${visiveis.length} ${visiveis.length === 1 ? 'item' : 'itens'} · ${brl(somaCentavos(visiveis.map((i) => i.valor)))}` : `Nada em “${FILTROS.find(([f]) => f === filtro)?.[1]}” neste mês.`}</p>}
            </div>
          )}
          <ul className="razao">
            {visiveis.map((i) => {
              const st = statusConta(i.valor, i.pagamentos, hoje);
              return (
                <li key={i.tipo + i.id}>
                  <button className="razao-linha" onClick={() => setDetalhe(i.tipo + i.id)}>
                    <span className="razao-cod com-logo"><Logo nome={marcaDe(i.nome) ? i.nome : marcaDe(i.banco) ? i.banco : i.nome} sempre />{i.nome}{i.tipo === 'fatura' && <span className="selo-inst">fatura</span>}{i.irPlano && <span className="selo-inst" title="Entra no Imposto de Renda como contribuição de previdência">IR</span>}</span>
                    <span className="razao-valor num">{brl(i.valor)}</span>
                    <span className="razao-det">vence {dataBR(i.vencimento).slice(0, 5)}{i.mario !== i.valor ? ` · sua parte ${brl(i.mario)}` : ''}{i.extra && <> · <span className="alerta-txt">{i.extra}</span></>}</span>
                    <span className="razao-var num">{i.zerada ? <span className={`situacao ${i.zerada === 'conferida' ? 'ok' : 'alerta'}`}>{i.zerada === 'conferida' ? 'Zerada · conferida' : 'Zerada? confirme'}</span>
                      : i.aguardando ? <span className="situacao neutro">Aguardando a fatura</span>
                      : <Situacao tipo={st.tipo} diferenca={'diferenca' in st ? st.diferenca : undefined} vencimento={i.vencimento} hoje={hoje} />}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {aberto && !pagando && !editando && (
        <Modal titulo={aberto.nome} onFechar={() => { setDetalhe(null); setRapido(null); }}>
          {rapido ? (
            <div className="campos">
              <label>Valor deste mês<input inputMode="decimal" autoFocus value={rapido.valor} onChange={(e) => setRapido({ ...rapido, valor: e.target.value })} /></label>
              <label>Vencimento<input type="date" value={rapido.vencimento} onChange={(e) => setRapido({ ...rapido, vencimento: e.target.value })} /></label>
              <div className="linha campo-largo">
                <button className="pri" onClick={() => rodar(async () => {
                  const v = numeroDe(rapido.valor);
                  if (v == null) throw new Error('Informe o valor.');
                  // Como na edição completa (Contas): o mês da conta acompanha o vencimento, senão a parte de quem divide fica no mês antigo.
                  ok(await supabase.from('bills').update({ valor: v, vencimento: rapido.vencimento || null, ...(rapido.vencimento ? { competencia: competenciaDe(rapido.vencimento) } : {}) }).eq('id', aberto.id));
                  setRapido(null); await carregar();
                })}>Salvar</button>
                <button onClick={() => setRapido(null)}>Cancelar</button>
              </div>
            </div>
          ) : (
          <dl className="inspetor-numeros">
            <div><dt>Valor</dt><dd>{brl(aberto.valor)}</dd></div>
            <div><dt>Vencimento</dt><dd>{dataBR(aberto.vencimento)}</dd></div>
            <div><dt>Sua parte</dt><dd>{brl(aberto.mario)}{rendaNum ? ` (${pctBR(aberto.mario / rendaNum, 2)} da renda)` : ''}</dd></div>
            {aberto.banco && <div><dt>Banco de pagamento</dt><dd>{aberto.banco}</dd></div>}
            {aberto.irPlano && <div><dt>Imposto de Renda</dt><dd>previdência {aberto.irPlano}: o valor desta conta vai para o IR</dd></div>}
          </dl>
          )}
          {!rapido && (aberto.tipo === 'conta' ? (
            <div className="acoes-fatura" style={{ marginTop: 0 }}>
              <button className="destaque-acao" onClick={() => setRapido({ valor: aberto.valor.toFixed(2).replace('.', ','), vencimento: aberto.vencimento ?? '' })}><Pencil size={14} aria-hidden="true" /> Alterar valor ou vencimento</button>
              <button onClick={() => { const k = dados?.contas.find((x) => x.id === aberto.id); if (k) setEditando(k); }}>Divisão, categoria e mais</button>
            </div>
          ) : (
            <div className="acoes-fatura" style={{ marginTop: 0 }}><Link to={`/faturas?cartao=${aberto.cardId ?? ''}&comp=${comp}`} className="destaque-acao">Abrir a fatura do {aberto.nome}</Link></div>
          ))}
          {aberto.obs && <p className="sub">{aberto.obs}</p>}
          {aberto.extra && <p className="alerta-txt">{aberto.extra}. Confira em Faturas.</p>}
          <h3 className="inspetor-sec">Pagamentos</h3>
          {!aberto.pagamentos.length && <p className="sub">Nenhum pagamento registrado.</p>}
          <ul className="onde-lista">
            {aberto.pagamentos.map((p) => (
              <li key={p.id}>
                <span>{dataBR(p.data)} {p.data > hoje && <span className="sub">(agendado)</span>}</span>
                <span className="sub">{p.banco ?? ''}</span>
                <span className="num">{brl(p.valor)} <button className="icone perigo" onClick={() => rodar(async () => { await removerPagamento(p.id); await carregar(); })} aria-label={`Remover pagamento de ${dataBR(p.data)}`}><X size={16} /></button></span>
              </li>
            ))}
          </ul>
          {aberto.zerada ? (
            <div className="zerada-box">
              <p>{aberto.zerada === 'conferida' ? 'Você conferiu que esta fatura veio zerada. Não precisa pagar.' : 'Esta fatura está sem lançamentos e zerada: não precisa pagar. Confira no app do banco e marque abaixo.'}</p>
              <label className="check"><input type="checkbox" checked={aberto.zerada === 'conferida'} onChange={(e) => conferirZerada(aberto, e.target.checked)} /> Conferi: a fatura veio zerada</label>
            </div>
          ) : aberto.aguardando ? <p className="sub">A fatura ainda não foi importada. Há {aberto.aguardando} parcela(s) prevista(s) para este mês. <Link to="/faturas" className="link-acao" style={{ padding: 0 }}>Importar em Faturas</Link></p>
          : aberto.pagamentos.length < 2 && <button className="pri" onClick={() => setPagando(aberto)}>Registrar pagamento</button>}
        </Modal>
      )}
      {editando && <FormConta k={editando} onFechar={() => setEditando(null)} onSalvo={() => { setEditando(null); setDetalhe(null); carregar(); }} />}
      {pagando && <FormPagamento item={pagando} hoje={hoje} onFechar={() => setPagando(null)} onSalvo={() => { setPagando(null); carregar(); }} />}
    </main>
  );
}

export function FormPagamento({ item, hoje, onFechar, onSalvo }: { item: Item; hoje: string; onFechar: () => void; onSalvo: () => void }) {
  const restante = somaCentavos([item.valor, ...item.pagamentos.map((p) => -p.valor)]);
  const [data, setData] = useState(hoje);
  const [banco, setBanco] = useState(item.banco ?? '');
  const [valor, setValor] = useState(restante.toFixed(2).replace('.', ','));
  const { erro, ocupado, rodar } = useAcao();
  return (
    <Modal titulo={`Pagamento — ${item.nome}`} onFechar={onFechar}>
      <div className="campos">
        <label>Data<input type="date" value={data} onChange={(e) => setData(e.target.value)} /></label>
        <label>Banco<input value={banco} onChange={(e) => setBanco(e.target.value)} /></label>
        <label>Valor<input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} /></label>
      </div>
      <p className="sub">Data futura = pagamento agendado. Cada item aceita até 2 pagamentos.</p>
      <Erro msg={erro} />
      <button className="pri" disabled={ocupado} onClick={() => rodar(async () => {
        const v = numeroDe(valor);
        if (v == null || !data) throw new Error('Informe data e valor.');
        await adicionarPagamento({ [item.tipo === 'conta' ? 'bill_id' : 'invoice_id']: item.id, data, banco: banco || null, valor: v });
        onSalvo();
      })}>Salvar</button>
    </Modal>
  );
}
