import { ChevronLeft, ChevronRight, FileUp, NotebookPen } from 'lucide-react';
// RF-20 a RF-28: faturas por cartão, importação (PDF, texto, manual) e lançamentos.
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase, ok } from '../lib/supabase';
import type { Cartao, FaturaResumo } from '../lib/dados';
import { lerFatura, LeitorError, type Emissor, type FaturaLida } from '../lib/faturas';
import { senhasParaTentar, salvarSenha } from '../lib/senhasPdf';
import { extrairItens } from '../lib/faturas/pdf';
import { faturaDeTexto } from '../lib/faturas/texto';
import { brl, dataBR, competenciaDe, hojeBrasilia, somaMeses, nomeMes, isoDeBR } from '../lib/formato';
import { contemNumeroCartao, type RegraDivisao } from '../lib/regras';
import { Carregando, EditorDivisao, Erro, Modal, numeroDe, rotuloDivisao, useAcao, useCadastros } from '../ui/comum';
import { Logo } from '../ui/Logo';
import { Revisao } from './Revisao';

export interface Importacao { cartao: Cartao; lida: FaturaLida; origem: 'pdf' | 'texto' | 'manual'; arquivo: string | null; avisos: string[] }

export function Faturas() {
  const { c, recarregar } = useCadastros();
  // Vindo do Mês: /faturas?cartao=<id>&comp=AAAA-MM-01 abre direto a fatura daquele cartão
  const [params, setParams] = useSearchParams();
  const [comp, setComp] = useState(params.get('comp') || competenciaDe(hojeBrasilia()));
  const alvo = useRef(params.get('cartao'));
  const [resumos, setResumos] = useState<FaturaResumo[] | null>(null);
  const [importando, setImportando] = useState<Importacao | null>(null);
  const [texto, setTexto] = useState<Cartao | null>(null);
  const [vendo, setVendo] = useState<{ cartao: Cartao; invoice: string } | null>(null);
  const { erro, rodar, setErro } = useAcao();

  const carregar = () => rodar(async () => setResumos(ok(await supabase.from('invoice_summary').select('*').eq('competencia', comp)) as FaturaResumo[]));
  useEffect(() => { setResumos(null); carregar(); }, [comp]); // eslint-disable-line react-hooks/exhaustive-deps

  // Como no Mês: se todas as faturas do mês atual estão pagas (ou zeradas e conferidas), abre direto o mês seguinte, uma vez.
  const avancou = useRef(Boolean(params.get('comp')));
  useEffect(() => {
    if (!resumos || !alvo.current) return;
    const k = c.cartoes.find((x) => x.id === alvo.current);
    const r = resumos.find((x) => x.card_id === alvo.current);
    alvo.current = null; setParams({}, { replace: true });
    if (k && r && (r.qtd_linhas > 0 || r.qtd_projetadas > 0)) setVendo({ cartao: k, invoice: r.invoice_id });
    else if (k) { setAviso(`A fatura do ${k.apelido} ainda não foi importada neste mês: use “Importar PDF” na linha dele.`); setTimeout(() => document.getElementById(`cartao-${k.id}`)?.scrollIntoView({ block: 'center' }), 50); }
  }, [resumos]); // eslint-disable-line react-hooks/exhaustive-deps
  const [aviso, setAviso] = useState<string | null>(null);
  useEffect(() => {
    if (!resumos || avancou.current || comp !== competenciaDe(hojeBrasilia())) return;
    avancou.current = true;
    const ativos = c.cartoes.filter((k) => k.ativo);
    if (!ativos.length) return;
    const ids = resumos.map((r) => r.invoice_id);
    (async () => {
      const pg = ids.length ? (ok(await supabase.from('payments').select('invoice_id, valor').in('invoice_id', ids)) as { invoice_id: string; valor: number }[]) : [];
      const quitada = (k: Cartao) => {
        const r = resumos.find((x) => x.card_id === k.id);
        if (!r) return false;
        const total = Math.round(Number(r.total) * 100);
        if (total === 0) return Boolean((r as FaturaResumo & { zerada_conferida_em?: string | null }).zerada_conferida_em);
        const pago = Math.round(pg.filter((p) => p.invoice_id === r.invoice_id).reduce((s, p) => s + Number(p.valor), 0) * 100);
        return r.confirmada && pago >= total;
      };
      if (ativos.every(quitada)) { setAviso(`As faturas de ${nomeMes(comp)} estão todas pagas. Mostrando o mês seguinte.`); setComp(somaMeses(comp, 1)); }
    })().catch(() => {});
  }, [resumos]); // eslint-disable-line react-hooks/exhaustive-deps

  const cartoes = c.cartoes.filter((k) => k.ativo || resumos?.some((r) => r.card_id === k.id));
  const desativados = c.cartoes.filter((k) => !cartoes.includes(k));
  const [verDesativados, setVerDesativados] = useState(false);
  const reativar = (id: string) => rodar(async () => { ok(await supabase.from('cards').update({ ativo: true, desativado_em: null }).eq('id', id)); await recarregar(); });
  const vencPadrao = (k: Cartao) => (k.dia_vencimento ? `${comp.slice(0, 8)}${String(k.dia_vencimento).padStart(2, '0')}` : null);

  /** Detecta o banco pelo texto do PDF (para quando o cartão não foi escolhido). */
  const emissorDoTexto = (t: string): Emissor => (/ita[uú]|personnalit/i.test(t) ? 'itau' : /caixa econ|\bcaixa\b/i.test(t) ? 'caixa' : 'outro');
  const [escolher, setEscolher] = useState<{ lida: FaturaLida; arquivo: string; candidatos: Cartao[] } | null>(null);

  /**
   * Importa um PDF. Com `k`, o cartão foi escolhido na linha; sem `k`, o sistema descobre o cartão pelo final do PDF.
   * Nos dois casos, se o final do PDF for de outro cartão cadastrado, a fatura vai para esse cartão (com aviso).
   */
  const importarPdf = (k: Cartao | null, arq: File) => rodar(async () => {
    try {
      let digitada: string | null = null;
      const salvas = await senhasParaTentar(k?.apelido);
      const itens = await extrairItens(arq,
        async (errada) => window.prompt(errada ? 'Senha incorreta. Tente de novo:' : salvas.length ? 'Este PDF tem senha e nenhuma das senhas guardadas neste aparelho serviu. Digite a senha:' : 'Este PDF tem senha. Digite para abrir:'),
        salvas, (s) => { digitada = s; }, (m) => setAviso(m || null));
      const texto = itens.map((i) => i.s).join(' ');
      const ativos = c.cartoes.filter((x) => x.ativo);
      let lida: FaturaLida;
      const ler = (e: Emissor) => lerFatura(e, itens);
      if (k) lida = ler(k.emissor);
      else { try { lida = ler(emissorDoTexto(texto)); } catch (e) { if (!(e instanceof LeitorError)) throw e; lida = ler('outro'); } }
      const avisos: string[] = [];
      const doFinal = lida.final4 ? ativos.filter((x) => x.final4 === lida.final4) : [];
      let alvo = k;
      if (doFinal.length === 1 && doFinal[0].id !== k?.id) {
        if (k) avisos.push(`Este PDF é do cartão final ${lida.final4}, que é o “${doFinal[0].apelido}” — não do “${k.apelido}”. Troquei para o cartão certo.`);
        alvo = doFinal[0];
        if (alvo.emissor !== (k?.emissor ?? alvo.emissor) || !k) { try { lida = ler(alvo.emissor); } catch { /* mantém a leitura anterior */ } }
      } else if (k && k.final4 && lida.final4 && k.final4 !== lida.final4) {
        avisos.push(`O PDF é do cartão final ${lida.final4}, mas o “${k.apelido}” tem final ${k.final4}. Se for um cartão adicional, tudo bem; senão, troque o cartão no topo.`);
      }
      if (digitada && window.confirm(`Guardar esta senha neste aparelho para abrir as próximas faturas${alvo ? ` do ${alvo.apelido}` : ''} sozinho?\n(Fica só neste navegador, cifrada; dá para apagar em Ajustes e importações.)`)) {
        await salvarSenha(alvo?.apelido ?? 'Fatura', digitada).catch(() => {});
      }
      if (!alvo) {
        const doBanco = ativos.filter((x) => x.emissor === emissorDoTexto(texto));
        setEscolher({ lida, arquivo: arq.name, candidatos: doBanco.length ? doBanco : ativos });
        return;
      }
      setImportando({ cartao: alvo, lida, origem: 'pdf', arquivo: arq.name, avisos });
    } catch (e) {
      // caso 1: nada é importado parcialmente
      if (e instanceof LeitorError) { setErro(`${e.message}\nNada foi importado. Você pode usar “Colar texto”.`); return; }
      throw e;
    }
  });

  return (
    <main>
      <div className="linha entre">
        <button onClick={() => setComp(somaMeses(comp, -1))} aria-label="Mês anterior" className="icone"><ChevronLeft size={20} /></button>
        <h1>{nomeMes(comp)}</h1>
        <button onClick={() => setComp(somaMeses(comp, 1))} aria-label="Próximo mês" className="icone"><ChevronRight size={20} /></button>
      </div>
      <label className="importar-auto">
        <span className="botao-arquivo pri"><FileUp size={17} aria-hidden="true" /> Importar fatura (PDF) — descubro o cartão</span>
        <input type="file" accept="application/pdf" style={{ width: 0, height: 0, opacity: 0 }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importarPdf(null, f); }} />
      </label>
      <Erro msg={erro} />
      {aviso && <div className="okmsg">{aviso}</div>}
      {!resumos ? <Carregando /> : !cartoes.length ? <p className="sub">Cadastre seus cartões em Menu → Cartões → “+ Cartão”.</p> : cartoes.map((k) => {
        const r = resumos.find((x) => x.card_id === k.id);
        return (
          <div className="fatura-bloco" key={k.id} id={`cartao-${k.id}`}>
            <div className="linha entre">
              <div className="grow">
                <strong className="com-logo"><Logo nome={k.apelido} sempre />{k.apelido}</strong>{k.final4 && <span className="sub"> · final {k.final4}</span>}
                <div className="sub">
                  {r?.confirmada ? `importada · ${r.qtd_linhas} lançamentos · vence ${dataBR(r.vencimento)}` : r?.qtd_projetadas ? `${r.qtd_projetadas} parcela(s) prevista(s)` : 'sem fatura'}
                  {k.emissor === 'outro' && ' · leitor automático genérico'}
                </div>
              </div>
              {r && <span className="num"><strong>{brl(Number(r.total))}</strong><div className="sub">meu {brl(Number(r.total_mario))}</div></span>}
            </div>
            <div className="acoes-fatura">
              {(
                <label style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <span className={`botao-arquivo ${r?.confirmada ? 'secundario' : ''}`}><FileUp size={16} aria-hidden="true" /> Importar PDF</span>
                  <input type="file" accept="application/pdf" style={{ width: 0, height: 0, opacity: 0 }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importarPdf(k, f); }} />
                </label>
              )}
              <button onClick={() => setTexto(k)}>Colar texto</button>
              <button onClick={() => setImportando({ cartao: k, origem: 'manual', arquivo: null, avisos: [], lida: { emissor: 'texto', final4: null, vencimento: r?.vencimento ?? vencPadrao(k), totalEsperado: null, origemTotal: 'Total informado por você', linhas: [] } })}>Lançar à mão</button>
              {r && (r.qtd_linhas > 0 || r.qtd_projetadas > 0) && <button className="destaque-acao" onClick={() => setVendo({ cartao: k, invoice: r.invoice_id })}>Ver lançamentos</button>}
            </div>
          </div>
        );
      })}
      {resumos && desativados.length > 0 && (
        <section className="desativados">
          <button className="link-acao" aria-expanded={verDesativados} onClick={() => setVerDesativados(!verDesativados)}>
            {verDesativados ? 'Esconder' : 'Não achou um cartão?'} {desativados.length} cartão(ões) desativado(s)
          </button>
          {verDesativados && (
            <>
              <p className="sub">Cartões desativados não aparecem nos meses. Se a fatura chegou, reative e ele volta a aparecer aqui e no Mês.</p>
              <ul className="onde-lista">{desativados.map((k) => (
                <li key={k.id}><span className="com-logo"><Logo nome={k.apelido} sempre />{k.apelido}</span><span className="sub">{k.final4 ? `final ${k.final4}` : ''}</span><button onClick={() => reativar(k.id)}>Reativar</button></li>
              ))}</ul>
            </>
          )}
        </section>
      )}
      {texto && <ColarTexto cartao={texto} venc={vencPadrao(texto)} onFechar={() => setTexto(null)} onPronto={(imp) => { setTexto(null); setImportando(imp); }} />}
      {importando && <Revisao key={importando.cartao.id} imp={importando} onFechar={() => setImportando(null)} onConfirmada={(c2) => { setImportando(null); setComp(c2); carregar(); }}
        onTrocarCartao={(k) => setImportando({ ...importando, cartao: k, avisos: importando.avisos.filter((a) => !a.includes('final')) })} />}
      {escolher && (
        <Modal titulo="De qual cartão é esta fatura?" onFechar={() => setEscolher(null)}>
          <p className="sub">{escolher.lida.final4 ? `O PDF é do cartão final ${escolher.lida.final4}, que não está em nenhum cartão cadastrado.` : 'Não achei o final do cartão no PDF.'} Escolha o cartão:</p>
          <ul className="onde-lista">{escolher.candidatos.map((k) => (
            <li key={k.id}><button className="linha-botao" onClick={() => { setImportando({ cartao: k, lida: escolher.lida, origem: 'pdf', arquivo: escolher.arquivo, avisos: [] }); setEscolher(null); }}>
              <span className="com-logo"><Logo nome={k.apelido} sempre />{k.apelido}</span><span className="sub">{k.final4 ? `final ${k.final4}` : ''}</span>
            </button></li>
          ))}</ul>
        </Modal>
      )}
      {vendo && <Lancamentos cartao={vendo.cartao} invoiceId={vendo.invoice} onFechar={() => { setVendo(null); carregar(); }} />}
    </main>
  );
}

function ColarTexto({ cartao, venc, onFechar, onPronto }: { cartao: Cartao; venc: string | null; onFechar: () => void; onPronto: (i: Importacao) => void }) {
  const [txt, setTxt] = useState('');
  const [vencimento, setVencimento] = useState(venc ?? '');
  const [total, setTotal] = useState('');
  const { erro, rodar } = useAcao();
  return (
    <Modal titulo={`Colar texto — ${cartao.apelido}`} onFechar={onFechar}>
      <p className="sub">Cole a tabela que o ChatGPT devolve, ou um CSV do banco, com as colunas: data (dd/mm/aaaa) | descrição | parcela atual | total de parcelas | valor. Créditos e estornos com sinal negativo.</p>
      <textarea value={txt} onChange={(e) => setTxt(e.target.value)} placeholder={'| 05/11/2026 | MERCADO LIVRE | 1 | 6 | 42,51 |'} />
      <div className="campos">
        <label>Vencimento da fatura<input type="date" value={vencimento} onChange={(e) => setVencimento(e.target.value)} /></label>
        <label>Total da fatura (para conferir)<input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} /></label>
      </div>
      <Erro msg={erro} />
      <button className="pri" onClick={() => rodar(async () => {
        if (!vencimento) throw new Error('Informe o vencimento.');
        if (contemNumeroCartao(txt)) throw new Error('O texto parece conter um número completo de cartão. Remova antes de importar.');
        const f = faturaDeTexto(txt, vencimento, numeroDe(total));
        if (!f.linhas.length) throw new Error(`Nenhuma linha válida.\n${f.erros.join('\n')}`);
        onPronto({ cartao, lida: f, origem: 'texto', arquivo: null, avisos: f.erros.map((e) => `Ignorada — ${e}`) });
      })}>Revisar</button>
    </Modal>
  );
}

interface Tx { id: string; purchase_id: string | null; data_compra: string | null; descricao: string; descricao_original: string | null; parcela_atual: number | null; parcelas_total: number | null; valor: number; category_id: string | null; split_rule: RegraDivisao; conferido: boolean; situacao: string }

/** Lançamentos já gravados: edição de descrição, categoria, divisão e conferência. */
function Lancamentos({ cartao, invoiceId, onFechar }: { cartao: Cartao; invoiceId: string; onFechar: () => void }) {
  const { c } = useCadastros();
  const [txs, setTxs] = useState<Tx[] | null>(null);
  const [edit, setEdit] = useState<Tx | null>(null);
  const { erro, rodar } = useAcao();
  const carregar = () => rodar(async () => setTxs(ok(await supabase.from('transactions').select('*').eq('invoice_id', invoiceId).order('situacao').order('ordem').order('data_compra')) as Tx[]));
  useEffect(() => { carregar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal titulo={`Lançamentos — ${cartao.apelido}`} onFechar={onFechar}>
      <Erro msg={erro} />
      {!txs ? <Carregando /> : txs.map((t) => (
        <div key={t.id} className="linha entre" style={{ borderBottom: '1px solid var(--linha)', padding: '6px 0' }}>
          <div className="grow">
            {t.descricao_original ?? t.descricao}{t.parcela_atual ? ` (${t.parcela_atual}/${t.parcelas_total})` : ''}
            {t.descricao_original && t.descricao !== t.descricao_original && <div className="sub"><NotebookPen size={13} aria-hidden="true" /> {t.descricao}</div>}
            <div className="sub">{dataBR(t.data_compra)} · {c.categorias.find((k) => k.id === t.category_id)?.nome ?? 'sem categoria'} · {rotuloDivisao(t.split_rule, c)}{t.situacao !== 'real' ? ` · ${t.situacao}` : ''}{t.conferido ? ' · ✓' : ''}</div>
          </div>
          <span className="num">{brl(Number(t.valor))}</span>
          <button onClick={() => setEdit(t)}>Editar</button>
        </div>
      ))}
      {edit && <EditarTx t={edit} onFechar={() => setEdit(null)} onSalvo={() => { setEdit(null); carregar(); }} />}
    </Modal>
  );
}

function EditarTx({ t, onFechar, onSalvo }: { t: Tx; onFechar: () => void; onSalvo: () => void }) {
  const { c } = useCadastros();
  const [f, setF] = useState(t);
  const [valor, setValor] = useState(String(t.valor).replace('.', ','));
  const [data, setData] = useState(t.data_compra ? dataBR(t.data_compra) : '');
  const { erro, ocupado, rodar } = useAcao();
  return (
    <Modal titulo="Editar lançamento" onFechar={onFechar}>
      <div className="campos">
        <label>Descrição da fatura<input value={t.descricao_original ?? t.descricao} disabled /></label>
        <label>Lembrete (opcional)<input value={t.descricao_original && f.descricao === t.descricao_original ? '' : f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} /></label>
        <label>Data<input value={data} onChange={(e) => setData(e.target.value)} placeholder="dd/mm/aaaa" /></label>
        <label>Valor<input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} /></label>
        <label>Categoria<select value={f.category_id ?? ''} onChange={(e) => setF({ ...f, category_id: e.target.value || null })}>
          <option value="">—</option>{c.categorias.map((k) => <option key={k.id} value={k.id}>{k.nome}</option>)}</select></label>
        <label>Conferido<select value={f.conferido ? '1' : '0'} onChange={(e) => setF({ ...f, conferido: e.target.value === '1' })}><option value="1">Sim</option><option value="0">Não</option></select></label>
      </div>
      <h2>Divisão</h2>
      <EditorDivisao valor={numeroDe(valor) ?? 0} regra={f.split_rule} onChange={(r) => setF({ ...f, split_rule: r })} />
      <Erro msg={erro} />
      <div className="linha">
        <button className="pri" disabled={ocupado} onClick={() => rodar(async () => {
          if (contemNumeroCartao(f.descricao)) throw new Error('A descrição parece conter um número de cartão.');
          ok(await supabase.from('transactions').update({ descricao: f.descricao.trim() || t.descricao_original || t.descricao, data_compra: data ? isoDeBR(data) : null, valor: numeroDe(valor) ?? 0, category_id: f.category_id, split_rule: f.split_rule, conferido: f.conferido }).eq('id', t.id));
          // parcelas: lembrete, categoria e divisão valem para as parcelas previstas da mesma compra
          if (t.purchase_id) {
            const desc = f.descricao.trim() || t.descricao_original || t.descricao;
            ok(await supabase.from('purchases').update({ descricao: desc, category_id: f.category_id, split_rule: f.split_rule }).eq('id', t.purchase_id));
            ok(await supabase.from('transactions').update({ descricao: desc, category_id: f.category_id, split_rule: f.split_rule }).eq('purchase_id', t.purchase_id).eq('situacao', 'projetada'));
          }
          onSalvo();
        })}>Salvar</button>
        <button className="perigo" onClick={() => rodar(async () => { if (confirm('Excluir este lançamento?')) { ok(await supabase.from('transactions').delete().eq('id', t.id)); onSalvo(); } })}>Excluir</button>
      </div>
    </Modal>
  );
}
