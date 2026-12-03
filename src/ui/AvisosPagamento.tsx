// Tela inicial: avisos de quem tocou em "Conferido, pagar" no link de consulta.
// Confirmar dá baixa (cria o recebimento); ignorar só fecha o aviso.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, Check, X } from 'lucide-react';
import { supabase, ok } from '../lib/supabase';
import { brl } from '../lib/formato';
import { Erro, useAcao } from './comum';

interface Aviso { id: string; person_id: string; valor: number; avisado_em: string; people: { nome: string } | null; share_links: { inicio: string; fim: string } | null }

const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const periodo = (l: Aviso['share_links']) => (l ? new Date(l.inicio + 'T12:00:00Z').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');

export function AvisosPagamento({ onBaixa }: { onBaixa?: () => void }) {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const [feito, setFeito] = useState<string | null>(null);
  const { erro, ocupado, rodar } = useAcao();
  const carregar = async () => {
    const r = await supabase.from('payment_notices').select('id, person_id, valor, avisado_em, people(nome), share_links(inicio, fim)').eq('status', 'pendente').order('avisado_em', { ascending: false });
    if (!r.error) setAvisos((r.data ?? []) as unknown as Aviso[]);
  };
  useEffect(() => { carregar(); }, []);
  if (!avisos.length && !feito) return null;
  return (
    <section className="card avisos-pagamento" aria-label="Avisos de pagamento">
      {avisos.map((a) => (
        <div key={a.id} className="aviso-pg">
          <BellRing size={18} aria-hidden="true" className="aviso-pg-ico" />
          <div className="grow">
            <strong>{a.people?.nome ?? 'Alguém'} conferiu e foi pagar {brl(Number(a.valor))}</strong>
            <div className="sub">Pelo link de {periodo(a.share_links)} · {quando(a.avisado_em)}. Confirme quando o Pix cair.</div>
          </div>
          <div className="linha">
            <button className="pri" disabled={ocupado} onClick={() => rodar(async () => {
              ok(await supabase.rpc('confirmar_aviso_pagamento', { p_id: a.id }));
              setFeito(`Baixa de ${brl(Number(a.valor))} registrada para ${a.people?.nome ?? 'a pessoa'}.`);
              await carregar(); onBaixa?.();
            })}><Check size={16} aria-hidden="true" /> Confirmar pagamento</button>
            <button disabled={ocupado} aria-label={`Ignorar aviso de ${a.people?.nome ?? ''}`} onClick={() => rodar(async () => {
              ok(await supabase.from('payment_notices').update({ status: 'ignorado', resolvido_em: new Date().toISOString() }).eq('id', a.id));
              await carregar();
            })}><X size={16} aria-hidden="true" /> Ignorar</button>
          </div>
        </div>
      ))}
      {feito && <div className="okmsg">{feito} <Link to="/pessoas">Ver em Pessoas</Link></div>}
      <Erro msg={erro} />
    </section>
  );
}
