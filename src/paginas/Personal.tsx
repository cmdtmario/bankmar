// Treino → Personal: conversa com o personal de hipertrofia (IA), revisão automática e plano aplicado com um toque.
import { useEffect, useRef, useState } from 'react';
import { Check, Send, Sparkles } from 'lucide-react';
import { DIAS, type Exercicio } from '../lib/treino';
import { aplicarPlano, carregarPersonal, conversarPersonal, revisaoVencida, salvarPerfilTreino, type MsgPersonal, type PerfilTreino, type PlanoPersonal } from '../lib/treino/dados';
import { dataBR, hojeBrasilia } from '../lib/formato';
import { Carregando, Erro, numeroDe, useAcao } from '../ui/comum';

const ATALHOS = ['Revise meu treino agora', 'Como foi minha evolução nas últimas semanas?', 'Senti dor durante um exercício', 'Não tenho um dos equipamentos', 'O treino de hoje foi pesado demais'];

export function Personal({ cat, onTreinoMudou }: { cat: Exercicio[]; onTreinoMudou: () => void }) {
  const [perfil, setPerfil] = useState<PerfilTreino | null | undefined>(undefined);
  const [msgs, setMsgs] = useState<MsgPersonal[]>([]);
  const [texto, setTexto] = useState('');
  const [pensando, setPensando] = useState<string | null>(null);
  const [editarPerfil, setEditarPerfil] = useState(false);
  const { erro, setErro, rodar } = useAcao();
  const fim = useRef<HTMLDivElement>(null);
  const revisou = useRef(false);

  const carregar = () => rodar(async () => { const r = await carregarPersonal(); setPerfil(r.perfil); setMsgs(r.msgs); });
  useEffect(() => {
    rodar(async () => {
      const r = await carregarPersonal(); setPerfil(r.perfil); setMsgs(r.msgs);
      // revisão automática vencida: o personal revisa ao abrir
      if (r.perfil?.proxima_revisao && r.perfil.proxima_revisao <= hojeBrasilia() && !revisou.current) { revisou.current = true; falar(null); }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }); }, [msgs.length, pensando]);

  const falar = (t: string | null) => {
    setErro(null);
    setPensando(t == null ? 'Seu personal está revisando os últimos treinos…' : 'Pensando…');
    if (t) setMsgs((m) => [...m, { id: `tmp-${Date.now()}`, papel: 'aluno', texto: t, automatica: false, plano: null, aplicado_em: null, created_at: new Date().toISOString() }]);
    (t == null ? revisaoVencida() : conversarPersonal(t))
      .then(async () => { const r = await carregarPersonal(); setPerfil(r.perfil); setMsgs(r.msgs); })
      .catch((e) => setErro(e instanceof Error ? e.message : String(e)))
      .finally(() => setPensando(null));
  };
  const enviar = () => { const t = texto.trim(); if (!t || pensando) return; setTexto(''); falar(t); };

  if (perfil === undefined) return <><Erro msg={erro} /><Carregando /></>;
  if (!perfil || editarPerfil) return <FormPerfil perfil={perfil} onSalvo={(novo) => { setEditarPerfil(false); carregar(); if (novo) falar('Acabei de configurar meu perfil. Analise minha semana de treino atual e me diga o que ajustar.'); }} onCancelar={perfil ? () => setEditarPerfil(false) : undefined} />;

  return (
    <section className="personal">
      <div className="personal-topo">
        <span className="personal-avatar" aria-hidden="true"><Sparkles size={18} /></span>
        <div className="grow"><strong>Seu personal</strong><span className="sub" style={{ display: 'block' }}>Hipertrofia · {perfil.proxima_revisao ? `próxima revisão automática em ${dataBR(perfil.proxima_revisao)}` : `revisa a cada ${perfil.revisao_dias} dias`}</span></div>
        <button className="link-acao" onClick={() => setEditarPerfil(true)}>Meu perfil</button>
      </div>
      <div className="chat" aria-live="polite">
        {!msgs.length && !pensando && <p className="sub">Pergunte qualquer coisa sobre o seu treino ou toque em “Revise meu treino agora”. Ele vê suas fichas e os treinos que você registrou.</p>}
        {msgs.map((m) => (
          <div key={m.id} className={`balao ${m.papel}`}>
            {m.automatica && m.papel === 'aluno' ? <span className="sub">Revisão automática</span> : <Texto t={m.texto} />}
            {m.plano && <CartaoPlano m={m} cat={cat} onAplicado={() => { carregar(); onTreinoMudou(); }} />}
          </div>
        ))}
        {pensando && <div className="balao personal pensando">{pensando}</div>}
        <div ref={fim} />
      </div>
      <Erro msg={erro} />
      <div className="atalhos">{ATALHOS.map((a) => <button key={a} disabled={Boolean(pensando)} onClick={() => falar(a)}>{a}</button>)}</div>
      <form className="chat-entrada" onSubmit={(e) => { e.preventDefault(); enviar(); }}>
        <textarea rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escreva para o seu personal" aria-label="Mensagem para o personal"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(); } }} />
        <button className="pri" disabled={!texto.trim() || Boolean(pensando)} aria-label="Enviar"><Send size={17} /></button>
      </form>
      <p className="sub" style={{ fontSize: '.75rem' }}>Orientação geral de treino feita por IA. Sentiu dor, pare e procure um profissional de saúde.</p>
    </section>
  );
}

/** Texto com quebras de linha, listas simples e **negrito**. */
function Texto({ t }: { t: string }) {
  return <>{t.split('\n').map((l, i) => {
    const partes = l.replace(/^\s*[-*•]\s+/, '• ').split(/\*\*(.+?)\*\*/g).map((p, j) => (j % 2 ? <strong key={j}>{p}</strong> : p));
    return l.trim() ? <p key={i}>{partes}</p> : <br key={i} />;
  })}</>;
}

function CartaoPlano({ m, cat, onAplicado }: { m: MsgPersonal; cat: Exercicio[]; onAplicado: () => void }) {
  const [ver, setVer] = useState(false);
  const { erro, ocupado, rodar } = useAcao();
  const p = m.plano as PlanoPersonal;
  const nome = (id: string) => cat.find((c) => c.id === id)?.nome ?? id;
  return (
    <div className="cartao-plano">
      <strong>Plano proposto</strong>
      <p className="sub">{p.resumo}</p>
      <button className="link-acao" style={{ padding: 0 }} aria-expanded={ver} onClick={() => setVer(!ver)}>{ver ? 'Esconder a semana' : 'Ver a semana'}</button>
      {ver && <ul className="plano-semana">{p.fichas.map((f, i) => (
        <li key={i}><strong>{f.dia_semana != null ? DIAS[f.dia_semana] : 'Sem dia'} · {f.nome}</strong>
          {f.itens.length > 0 && <span className="sub" style={{ display: 'block' }}>{f.itens.map((x) => `${nome(x.exercicio)} ${x.series}×${x.reps}${x.carga != null ? ` @${String(x.carga).replace('.', ',')} kg` : ''}`).join(' · ')}</span>}</li>
      ))}</ul>}
      <Erro msg={erro} />
      {m.aplicado_em ? <span className="pos" style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}><Check size={15} aria-hidden="true" /> Aplicado em {dataBR(m.aplicado_em.slice(0, 10))}</span>
        : <button className="pri" disabled={ocupado} onClick={() => rodar(async () => { await aplicarPlano(m.id, p); onAplicado(); })}>{ocupado ? 'Aplicando…' : 'Aplicar ao meu treino'}</button>}
    </div>
  );
}

function FormPerfil({ perfil, onSalvo, onCancelar }: { perfil: PerfilTreino | null; onSalvo: (novo: boolean) => void; onCancelar?: () => void }) {
  const [v, setV] = useState({ idade: String(perfil?.idade ?? ''), peso: perfil?.peso != null ? String(perfil.peso).replace('.', ',') : '', altura: String(perfil?.altura ?? ''), tempo: perfil?.tempo_treino ?? '', lesoes: perfil?.lesoes ?? '', dias: perfil?.revisao_dias ?? 14 });
  const { erro, ocupado, rodar } = useAcao();
  return (
    <section className="personal">
      <h2 style={{ marginTop: 4 }}><Sparkles size={18} aria-hidden="true" /> {perfil ? 'Meu perfil' : 'Conheça seu personal'}</h2>
      {!perfil && <p className="sub">Um personal de hipertrofia com base em evidência: vê suas fichas e os treinos registrados, conversa com você e revisa o treino sozinho de tempos em tempos. Os ajustes aparecem aqui para você aplicar com um toque.</p>}
      <form onSubmit={(e) => { e.preventDefault(); rodar(async () => {
        await salvarPerfilTreino({ idade: numeroDe(v.idade), peso: numeroDe(v.peso), altura: numeroDe(v.altura), tempo_treino: v.tempo.trim() || null, lesoes: v.lesoes.trim() || null, revisao_dias: v.dias,
          proxima_revisao: perfil?.proxima_revisao ?? null, ...(perfil ? {} : { objetivo: 'Hipertrofia' }) });
        onSalvo(!perfil);
      }); }}>
        <div className="grade-campos">
          <label>Idade<input inputMode="numeric" value={v.idade} onChange={(e) => setV({ ...v, idade: e.target.value })} /></label>
          <label>Peso (kg)<input inputMode="decimal" value={v.peso} onChange={(e) => setV({ ...v, peso: e.target.value })} /></label>
          <label>Altura (cm)<input inputMode="numeric" value={v.altura} onChange={(e) => setV({ ...v, altura: e.target.value })} /></label>
          <label>Treina há<input value={v.tempo} onChange={(e) => setV({ ...v, tempo: e.target.value })} placeholder="Ex.: 3 anos" /></label>
        </div>
        <label>Lesões ou dores<input value={v.lesoes} onChange={(e) => setV({ ...v, lesoes: e.target.value })} placeholder="Ex.: ombro direito incomoda no supino" /></label>
        <label>Revisão automática a cada<select value={v.dias} onChange={(e) => setV({ ...v, dias: Number(e.target.value) })}>
          <option value={14}>14 dias (ajuste de cargas e volume)</option><option value={21}>21 dias</option><option value={28}>28 dias (fim de mesociclo)</option><option value={42}>42 dias</option>
        </select></label>
        <Erro msg={erro} />
        <div className="linha" style={{ gap: 8, marginTop: 10 }}>
          <button className="pri" disabled={ocupado}>{perfil ? 'Salvar' : 'Começar com o personal'}</button>
          {onCancelar && <button type="button" onClick={onCancelar}>Cancelar</button>}
        </div>
      </form>
    </section>
  );
}
