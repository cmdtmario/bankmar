// RF-40: página pública do link de consulta (sem login). Mostra só o que o banco devolve.
// A pessoa confere o resumo e, em "Conferido, pagar", recebe o Pix copia e cola já com o valor;
// o toque avisa o Mário (tela inicial), que confirma quando o dinheiro cair.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Copy, Receipt, Scissors, User, BellRing, PartyPopper } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { agruparPorMarcador, rotuloParcela, type ItemPessoa } from '../lib/resumo';
import { brl, dataBR } from '../lib/formato';
import { pixCopiaECola } from '../lib/pix';
import { Carregando } from '../ui/comum';
import { Logo } from '../ui/Logo';

interface Resumo {
  disponivel: boolean; pessoa?: string; pix?: string | null; inicio?: string; fim?: string; itens?: ItemPessoa[];
  total?: number; recebido?: number; saldo?: number; aviso?: { valor: number; avisado_em: string } | null;
}

const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const IconeGrupo = ({ nome }: { nome: string | null }) => (nome && /sal[aã]o/i.test(nome) ? <Scissors size={16} aria-hidden="true" /> : <User size={16} aria-hidden="true" />);

export function Compartilhado() {
  const { token } = useParams();
  const [r, setR] = useState<Resumo | null>(null);
  const [pagando, setPagando] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [avisadoEm, setAvisadoEm] = useState<string | null>(null);
  useEffect(() => {
    supabase.rpc('get_shared_summary', { p_token: token ?? '' }).then(({ data }) => {
      const x = (data as Resumo) ?? { disponivel: false };
      setR(x);
      if (x.aviso?.avisado_em) setAvisadoEm(x.aviso.avisado_em);
    });
  }, [token]);

  const saldo = Math.round(Number(r?.saldo ?? 0) * 100) / 100;
  const codigo = r?.pix && saldo > 0 ? pixCopiaECola({ chave: r.pix, valor: saldo, mensagem: `BankMaR ${r.pessoa ?? ''}` }) : null;

  useEffect(() => {
    if (!pagando || !codigo) return;
    let vivo = true;
    import('qrcode').then((m) => m.toDataURL(codigo, { margin: 1, width: 240, color: { dark: '#111111', light: '#ffffff' } })).then((u) => vivo && setQr(u)).catch(() => {});
    return () => { vivo = false; };
  }, [pagando, codigo]);

  if (!r) return <main><Carregando /></main>;
  if (!r.disponivel) return <main className="pub"><Cabecalho /><div className="card">Este link não está mais disponível.</div></main>;

  const grupos = agruparPorMarcador((r.itens ?? []).map((i) => ({ ...i, valor: Number(i.valor) })));
  const pagar = async () => {
    setPagando(true);
    const { data } = await supabase.rpc('avisar_pagamento_link', { p_token: token ?? '' });
    const d = data as { ok?: boolean; avisado_em?: string } | null;
    if (d?.ok && d.avisado_em) setAvisadoEm(d.avisado_em);
    setTimeout(() => document.getElementById('pagar')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  return (
    <main className="pub">
      <Cabecalho />
      <h1 className="pub-ola">Olá, {r.pessoa}!</h1>
      <p className="sub">Resumo de {dataBR(r.inicio)} a {dataBR(r.fim)}</p>

      <section className="card pub-total" aria-label="Valor a pagar">
        <span className="sub">{saldo > 0 ? 'A pagar' : 'Situação'}</span>
        <div className="pub-valor">{saldo > 0 ? brl(saldo) : <><PartyPopper size={22} aria-hidden="true" /> Tudo pago</>}</div>
        <div className="pub-total-linhas">
          <span><span className="sub">Total do período</span> {brl(Number(r.total))}</span>
          {Number(r.recebido) > 0 && <span><span className="sub">Já recebido</span> {brl(Number(r.recebido))}</span>}
        </div>
      </section>

      {grupos.map((g) => (
        <section className="card pub-grupo" key={g.marcador ?? '-'}>
          <header className="linha entre"><span className="linha"><IconeGrupo nome={g.marcador} /><strong>{g.marcador ?? 'Pessoal'}</strong></span><strong className="num">{brl(g.subtotal)}</strong></header>
          <ul>
            {g.itens.map((i, k) => (
              <li key={k}>
                {i.cartao ? <Logo nome={i.cartao} tamanho={26} sempre /> : <span className="pub-ico"><Receipt size={15} aria-hidden="true" /></span>}
                <span className="grow">{i.descricao}{rotuloParcela(i)}<span className="sub pub-det">{dataBR(i.data)} · {i.cartao ?? 'conta'}</span></span>
                <span className={`num ${i.valor < 0 ? 'pub-credito' : ''}`}>{brl(i.valor)}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {saldo > 0 && (
        <section id="pagar" className="card pub-pagar" aria-label="Pagamento">
          {!pagando ? (
            <>
              {avisadoEm && <p className="pub-aviso"><BellRing size={15} aria-hidden="true" /> Você já avisou o pagamento em {quando(avisadoEm)}. O Mario confirma quando cair.</p>}
              <button className="pri pub-botao" onClick={pagar} disabled={!codigo}><CheckCircle2 size={18} aria-hidden="true" /> Conferido, pagar {brl(saldo)}</button>
              {!codigo && <p className="sub">Chave Pix não configurada. Combine o pagamento com o Mario.</p>}
            </>
          ) : codigo && (
            <>
              <strong>Pague com Pix</strong>
              <p className="sub">Abra o app do seu banco, escolha <b>Pix copia e cola</b> (ou leia o QR) e confira o valor de {brl(saldo)}.</p>
              <div className="pub-qr">{qr ? <img src={qr} width={200} height={200} alt="QR code do Pix" /> : <Carregando />}</div>
              <textarea readOnly value={codigo} aria-label="Código Pix copia e cola" onFocus={(e) => e.currentTarget.select()} />
              <button className="pri pub-botao" onClick={async () => { await navigator.clipboard.writeText(codigo); setCopiado(true); setTimeout(() => setCopiado(false), 2500); }}>
                <Copy size={17} aria-hidden="true" /> {copiado ? 'Código copiado!' : 'Copiar código Pix'}
              </button>
              {avisadoEm && <p className="pub-aviso ok"><BellRing size={15} aria-hidden="true" /> O Mario foi avisado ({quando(avisadoEm)}) e confirma assim que o Pix cair.</p>}
            </>
          )}
        </section>
      )}
      <p className="sub pub-rodape">Enviado pelo BankMaR</p>
    </main>
  );
}

function Cabecalho() {
  return <div className="pub-marca"><img src={`${import.meta.env.BASE_URL}monograma.png`} alt="" width={28} height={28} /><span>BankMaR</span></div>;
}
