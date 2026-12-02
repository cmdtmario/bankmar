// Benefícios → Treino: semana de treinos (fichas), execução com descanso cronometrado, histórico e catálogo com demonstração.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronLeft, Dumbbell, Pencil, Play, Plus, Search, Timer, Trash2, Trophy } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DIAS, GRUPOS, imagensDe, recorde, repsAlvo, seriesPorGrupo, ultimaVez, volume, type Exercicio } from '../lib/treino';
import {
  carregarTreino, catalogoCom, criarExercicio, removerFicha, removerItem, removerSessao, salvarFicha, salvarItem, salvarSessao, semearPlano, trocarOrdem,
  type DadosTreino, type Ficha, type ItemFicha,
} from '../lib/treino/dados';
import { dataBR, hojeBrasilia } from '../lib/formato';
import { Carregando, Erro, Modal, numeroDe, useAcao } from '../ui/comum';
import { Personal } from './Personal';

type Aba = 'semana' | 'personal' | 'historico' | 'exercicios';
type Tela = { t: 'lista' } | { t: 'ficha'; id: string } | { t: 'sessao' };
const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0];
const CHAVE_SESSAO = 'treino.emAndamento';
const kg = (v: number | null | undefined) => (v == null ? '—' : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} kg`);
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;
const diaHoje = () => new Date(`${hojeBrasilia()}T12:00:00`).getDay();
const ler = <T,>(k: string): T | null => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : null; } catch { return null; } };
const gravar = (k: string, v: unknown) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } };

export function Beneficios() {
  return (
    <main>
      <h1 style={{ margin: '8px 0' }}>Benefícios</h1>
      <div className="segmentos" role="tablist" aria-label="Benefícios">
        <button role="tab" aria-selected className="ativo"><Dumbbell size={15} aria-hidden="true" /> Treino</button>
      </div>
      <Treino />
    </main>
  );
}

function Treino() {
  const [d, setD] = useState<DadosTreino | null>(null);
  const [aba, setAba] = useState<Aba>('semana');
  const [tela, setTela] = useState<Tela>(() => (ler(CHAVE_SESSAO) ? { t: 'sessao' } : { t: 'lista' }));
  const [msg, setMsg] = useState<string | null>(null);
  const { erro, rodar } = useAcao();
  const semeou = useRef(false);
  const carregar = () => rodar(async () => {
    let x = await carregarTreino();
    // Primeira vez: monta o plano sugerido (hipertrofia; Seg pernas, Ter remo, Qua costas, Qui peito, Sex remo, Sáb full body/ombros).
    if (!x.fichas.length && !x.sessoes.length && !semeou.current && !ler('treino.semeado')) {
      semeou.current = true; gravar('treino.semeado', true);
      await semearPlano(); x = await carregarTreino();
      setMsg('Montei um treino inicial para hipertrofia na sua semana. Ajuste à vontade: cargas, exercícios, séries e dias.');
    }
    setD(x);
  });
  useEffect(() => { carregar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const cat = useMemo(() => catalogoCom(d), [d]);

  if (!d) return <><Erro msg={erro} /><Carregando /></>;
  if (tela.t === 'sessao') return <SessaoTreino d={d} cat={cat} onFim={(m) => { setTela({ t: 'lista' }); setAba('historico'); if (m) setMsg(m); carregar(); }} />;
  const ficha = tela.t === 'ficha' ? d.fichas.find((f) => f.id === tela.id) : null;
  if (tela.t === 'ficha' && ficha) return <FichaDetalhe d={d} cat={cat} ficha={ficha} onVoltar={() => setTela({ t: 'lista' })} onMudou={carregar} onTreinar={() => iniciarSessao(d, ficha, () => setTela({ t: 'sessao' }))} />;

  return (
    <>
      <div className="segmentos sub-seg" role="tablist" aria-label="Treino">
        {([['semana', 'Semana'], ['personal', 'Personal'], ['historico', 'Histórico'], ['exercicios', 'Exercícios']] as const).map(([k, t]) =>
          <button key={k} role="tab" aria-selected={aba === k} className={aba === k ? 'ativo' : ''} onClick={() => setAba(k)}>{t}</button>)}
      </div>
      {msg && <div className="okmsg">{msg}</div>}
      <Erro msg={erro} />
      {aba === 'semana' ? <Semana d={d} cat={cat} onAbrir={(id) => setTela({ t: 'ficha', id })} onTreinar={(f) => iniciarSessao(d, f, () => setTela({ t: 'sessao' }))} onMudou={carregar} />
        : aba === 'personal' ? <Personal cat={cat} onTreinoMudou={carregar} />
        : aba === 'historico' ? <Historico d={d} cat={cat} onMudou={carregar} />
        : <Catalogo d={d} cat={cat} onMudou={carregar} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Demonstração: as duas fotos (início e fim do movimento) alternando.
function Demo({ ex, tamanho = 56 }: { ex: Exercicio | undefined; tamanho?: number }) {
  const fotos = ex ? imagensDe(ex) : [];
  if (!fotos.length) return <span className="demo demo-vazio" style={{ width: tamanho, height: tamanho }} aria-hidden="true"><Dumbbell size={tamanho * 0.4} /></span>;
  return (
    <span className="demo" style={{ width: tamanho, height: tamanho }} role="img" aria-label={`Demonstração: ${ex!.nome}`}>
      {fotos.map((f, i) => <img key={f} src={f} alt="" loading="lazy" className={i ? 'quadro-2' : ''} />)}
    </span>
  );
}

const resumoFicha = (itens: ItemFicha[], f: Ficha) => {
  if (f.tipo === 'descanso') return 'Descanso';
  const series = itens.reduce((s, i) => s + i.series, 0);
  const min = f.tipo === 'cardio' ? null : Math.round(itens.reduce((s, i) => s + i.series * (45 + (i.descanso_seg ?? 90)), 0) / 60);
  return `${itens.length} exercício${itens.length === 1 ? '' : 's'}${f.tipo === 'musculacao' ? ` · ${series} séries` : ''}${min ? ` · ~${min} min` : ''}`;
};

function Semana({ d, cat, onAbrir, onTreinar, onMudou }: { d: DadosTreino; cat: Exercicio[]; onAbrir: (id: string) => void; onTreinar: (f: Ficha) => void; onMudou: () => void }) {
  const hoje = diaHoje();
  const [nova, setNova] = useState(false);
  const { erro, rodar } = useAcao();
  const itensDe = (f: Ficha) => d.itens.filter((i) => i.ficha_id === f.id);
  const grupos = seriesPorGrupo(d.itens, cat);
  const max = Math.max(1, ...grupos.map((g) => g[1]));
  const feitoEm = (f: Ficha) => d.sessoes.find((s) => s.ficha_id === f.id && s.data === hojeBrasilia());
  const linhas = [...ORDEM_DIAS.map((dia) => ({ dia, fichas: d.fichas.filter((f) => f.dia_semana === dia) })), { dia: null as number | null, fichas: d.fichas.filter((f) => f.dia_semana == null) }];
  return (
    <>
      <ul className="semana">
        {linhas.filter((l) => l.dia != null || l.fichas.length).map((l) => (
          <li key={String(l.dia)} className={l.dia === hoje ? 'hoje' : ''}>
            <div className="semana-dia">{l.dia == null ? 'Sem dia' : DIAS[l.dia].slice(0, 3)}{l.dia === hoje && <span className="selo-inst">hoje</span>}</div>
            <div className="semana-fichas">
              {!l.fichas.length && <span className="sub">Livre</span>}
              {l.fichas.map((f) => {
                const its = itensDe(f);
                const gs = [...new Set(its.map((i) => cat.find((c) => c.id === i.exercicio)?.grupo).filter(Boolean))].slice(0, 4);
                return (
                  <div key={f.id} className="semana-ficha">
                    <button className="linha-botao" onClick={() => onAbrir(f.id)}>
                      <span className="grow"><strong>{f.nome}</strong><span className="sub" style={{ display: 'block' }}>{resumoFicha(its, f)}{gs.length ? ` · ${gs.join(', ')}` : ''}</span></span>
                    </button>
                    {feitoEm(f) ? <span className="pos feito"><Check size={16} aria-hidden="true" /> feito</span>
                      : f.tipo !== 'descanso' && l.dia === hoje && <button className="pri" onClick={() => onTreinar(f)}><Play size={15} aria-hidden="true" /> Treinar</button>}
                  </div>
                );
              })}
            </div>
          </li>
        ))}
      </ul>
      <div className="linha" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button onClick={() => setNova(true)}><Plus size={16} aria-hidden="true" /> Nova ficha</button>
        {!d.fichas.length && <button onClick={() => rodar(async () => { await semearPlano(); onMudou(); })}>Carregar treino sugerido</button>}
      </div>
      <Erro msg={erro} />
      {grupos.length > 0 && (
        <section style={{ marginTop: 18 }}>
          <h3 className="inspetor-sec">Séries por grupo na semana</h3>
          <ul className="barras-grupo">
            {grupos.map(([g, n]) => (
              <li key={g}><span>{g}</span><span className="barra" aria-hidden="true"><span style={{ width: `${(n / max) * 100}%` }} /></span><span className="num">{n}</span></li>
            ))}
          </ul>
          <p className="sub">Para hipertrofia, uma referência comum é de 10 a 20 séries por grupo na semana. Abaixo disso o grupo tende a crescer menos.</p>
        </section>
      )}
      {nova && <EditarFicha onFechar={() => setNova(false)} onSalvo={(f) => { setNova(false); onMudou(); onAbrir(f.id); }} />}
    </>
  );
}

function EditarFicha({ ficha, onFechar, onSalvo, onRemovida }: { ficha?: Ficha; onFechar: () => void; onSalvo: (f: Ficha) => void; onRemovida?: () => void }) {
  const [f, setF] = useState({ nome: ficha?.nome ?? '', dia: ficha?.dia_semana ?? diaHoje(), tipo: ficha?.tipo ?? 'musculacao', obs: ficha?.obs ?? '' });
  const [apagar, setApagar] = useState(false);
  const { erro, ocupado, rodar } = useAcao();
  return (
    <Modal titulo={ficha ? 'Editar ficha' : 'Nova ficha'} onFechar={onFechar}>
      <form onSubmit={(e) => { e.preventDefault(); rodar(async () => {
        if (!f.nome.trim()) throw new Error('Dê um nome à ficha (ex.: Costas e bíceps).');
        onSalvo(await salvarFicha({ id: ficha?.id, nome: f.nome.trim(), dia_semana: f.dia === -1 ? null : f.dia, tipo: f.tipo as Ficha['tipo'], obs: f.obs.trim() || null }));
      }); }}>
        <label>Nome<input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} placeholder="Ex.: Pernas" autoFocus /></label>
        <label>Dia da semana<select value={f.dia} onChange={(e) => setF({ ...f, dia: Number(e.target.value) })}>
          {ORDEM_DIAS.map((i) => <option key={i} value={i}>{DIAS[i]}</option>)}<option value={-1}>Sem dia fixo</option>
        </select></label>
        <label>Tipo<select value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as Ficha['tipo'] })}>
          <option value="musculacao">Musculação</option><option value="cardio">Cardio (remo, corrida…)</option><option value="descanso">Descanso / livre</option>
        </select></label>
        <label>Observação<textarea rows={2} value={f.obs} onChange={(e) => setF({ ...f, obs: e.target.value })} /></label>
        <Erro msg={erro} />
        <div className="linha entre" style={{ marginTop: 10 }}>
          <button className="pri" disabled={ocupado}>Salvar</button>
          {ficha && (apagar
            ? <button type="button" className="perigo-texto" onClick={() => rodar(async () => { await removerFicha(ficha.id); onRemovida?.(); })}>Confirmar: apagar ficha</button>
            : <button type="button" className="link-acao" onClick={() => setApagar(true)}><Trash2 size={15} aria-hidden="true" /> Apagar ficha</button>)}
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
function FichaDetalhe({ d, cat, ficha, onVoltar, onMudou, onTreinar }: { d: DadosTreino; cat: Exercicio[]; ficha: Ficha; onVoltar: () => void; onMudou: () => void; onTreinar: () => void }) {
  const itens = d.itens.filter((i) => i.ficha_id === ficha.id).sort((a, b) => a.ordem - b.ordem);
  const [editFicha, setEditFicha] = useState(false);
  const [editItem, setEditItem] = useState<ItemFicha | null>(null);
  const [adicionar, setAdicionar] = useState(false);
  const [info, setInfo] = useState<Exercicio | null>(null);
  const { erro, ocupado, rodar } = useAcao();
  const ex = (id: string) => cat.find((c) => c.id === id);
  const adicionarEx = (e: Exercicio) => rodar(async () => {
    const cardio = e.grupo === 'Cardio';
    await salvarItem({ ficha_id: ficha.id, exercicio: e.id, ordem: (itens.at(-1)?.ordem ?? -1) + 1, series: cardio ? 1 : 3, reps: cardio ? '30 min' : '10-12', descanso_seg: cardio ? 0 : 90 });
    setAdicionar(false); onMudou();
  });
  return (
    <>
      <button className="link-acao voltar" onClick={onVoltar}><ChevronLeft size={16} aria-hidden="true" /> Semana</button>
      <div className="linha entre" style={{ alignItems: 'flex-start', gap: 10 }}>
        <div>
          <h2 style={{ margin: '4px 0 2px' }}>{ficha.nome}</h2>
          <span className="sub">{ficha.dia_semana != null ? DIAS[ficha.dia_semana] : 'Sem dia fixo'} · {resumoFicha(itens, ficha)}</span>
        </div>
        <button className="icone" aria-label="Editar ficha" onClick={() => setEditFicha(true)}><Pencil size={17} /></button>
      </div>
      {ficha.obs && <p className="sub">{ficha.obs}</p>}
      {ficha.tipo !== 'descanso' && itens.length > 0 && <button className="pri" style={{ margin: '6px 0 12px' }} onClick={onTreinar}><Play size={16} aria-hidden="true" /> Treinar agora</button>}
      <ol className="itens-ficha">
        {itens.map((i, n) => {
          const e = ex(i.exercicio);
          return (
            <li key={i.id}>
              <button className="demo-botao" onClick={() => e && setInfo(e)} aria-label={`Ver execução de ${e?.nome ?? 'exercício'}`}><Demo ex={e} /></button>
              <div className="grow">
                <strong>{e?.nome ?? 'Exercício removido'}</strong>
                <span className="sub" style={{ display: 'block' }}>{e?.grupo}{e?.equipamento ? ` · ${e.equipamento}` : ''}</span>
                <span className="meta-item"><span>{i.series} × {i.reps}</span>{i.carga != null && <span>{kg(i.carga)}</span>}{i.descanso_seg ? <span><Timer size={13} aria-hidden="true" /> {mmss(i.descanso_seg)}</span> : null}</span>
                {i.obs && <span className="sub" style={{ display: 'block' }}>{i.obs}</span>}
              </div>
              <div className="acoes-item">
                <button className="icone" aria-label="Subir" disabled={!n || ocupado} onClick={() => rodar(async () => { await trocarOrdem(i, itens[n - 1]); onMudou(); })}><ArrowUp size={16} /></button>
                <button className="icone" aria-label="Descer" disabled={n === itens.length - 1 || ocupado} onClick={() => rodar(async () => { await trocarOrdem(i, itens[n + 1]); onMudou(); })}><ArrowDown size={16} /></button>
                <button className="icone" aria-label={`Editar ${e?.nome ?? 'exercício'}`} onClick={() => setEditItem(i)}><Pencil size={16} /></button>
              </div>
            </li>
          );
        })}
      </ol>
      {!itens.length && <p className="sub">{ficha.tipo === 'descanso' ? 'Dia de descanso. Se quiser, adicione uma atividade opcional.' : 'Nenhum exercício ainda.'}</p>}
      <button onClick={() => setAdicionar(true)}><Plus size={16} aria-hidden="true" /> Adicionar exercício</button>
      <Erro msg={erro} />
      {editFicha && <EditarFicha ficha={ficha} onFechar={() => setEditFicha(false)} onSalvo={() => { setEditFicha(false); onMudou(); }} onRemovida={() => { setEditFicha(false); onVoltar(); onMudou(); }} />}
      {editItem && <EditarItem item={editItem} cat={cat} onFechar={() => setEditItem(null)} onSalvo={() => { setEditItem(null); onMudou(); }} />}
      {adicionar && <Seletor d={d} cat={cat} titulo="Adicionar exercício" onFechar={() => setAdicionar(false)} onEscolher={adicionarEx} onMudou={onMudou} />}
      {info && <InfoExercicio d={d} ex={info} onFechar={() => setInfo(null)} />}
    </>
  );
}

const DESCANSOS = [0, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300];
function EditarItem({ item, cat, onFechar, onSalvo }: { item: ItemFicha; cat: Exercicio[]; onFechar: () => void; onSalvo: () => void }) {
  const [v, setV] = useState({ exercicio: item.exercicio, series: item.series, reps: item.reps, carga: item.carga != null ? String(item.carga).replace('.', ',') : '', descanso: item.descanso_seg ?? 90, obs: item.obs ?? '' });
  const [trocar, setTrocar] = useState(false);
  const [apagar, setApagar] = useState(false);
  const { erro, ocupado, rodar } = useAcao();
  const e = cat.find((c) => c.id === v.exercicio);
  if (trocar) return <Seletor d={null} cat={cat} titulo="Trocar exercício" onFechar={() => setTrocar(false)} onEscolher={(x) => { setV({ ...v, exercicio: x.id }); setTrocar(false); }} />;
  return (
    <Modal titulo={e?.nome ?? 'Exercício'} onFechar={onFechar}>
      <div className="linha" style={{ gap: 12, alignItems: 'center' }}><Demo ex={e} tamanho={84} /><button type="button" className="link-acao" onClick={() => setTrocar(true)}>Trocar exercício</button></div>
      <form onSubmit={(ev) => { ev.preventDefault(); rodar(async () => {
        if (!v.reps.trim()) throw new Error('Informe as repetições (ex.: 8-12, 15, 45s, falha).');
        await salvarItem({ id: item.id, exercicio: v.exercicio, series: v.series, reps: v.reps.trim(), carga: numeroDe(v.carga), descanso_seg: v.descanso, obs: v.obs.trim() || null });
        onSalvo();
      }); }}>
        <div className="grade-campos">
          <label>Séries<div className="stepper">
            <button type="button" aria-label="Menos uma série" onClick={() => setV({ ...v, series: Math.max(1, v.series - 1) })}>−</button>
            <span className="num">{v.series}</span>
            <button type="button" aria-label="Mais uma série" onClick={() => setV({ ...v, series: Math.min(20, v.series + 1) })}>+</button>
          </div></label>
          <label>Repetições<input value={v.reps} onChange={(x) => setV({ ...v, reps: x.target.value })} placeholder="8-12" /></label>
          <label>Carga (kg)<input inputMode="decimal" value={v.carga} onChange={(x) => setV({ ...v, carga: x.target.value })} placeholder="—" /></label>
          <label>Descanso<select value={v.descanso} onChange={(x) => setV({ ...v, descanso: Number(x.target.value) })}>
            {[...new Set([...DESCANSOS, v.descanso])].sort((a, b) => a - b).map((s) => <option key={s} value={s}>{s ? mmss(s) : 'Sem descanso'}</option>)}
          </select></label>
        </div>
        <label>Observação<input value={v.obs} onChange={(x) => setV({ ...v, obs: x.target.value })} placeholder="Ex.: pegada neutra, banco no 3" /></label>
        <Erro msg={erro} />
        <div className="linha entre" style={{ marginTop: 10 }}>
          <button className="pri" disabled={ocupado}>Salvar</button>
          {apagar ? <button type="button" className="perigo-texto" onClick={() => rodar(async () => { await removerItem(item.id); onSalvo(); })}>Confirmar: remover</button>
            : <button type="button" className="link-acao" onClick={() => setApagar(true)}><Trash2 size={15} aria-hidden="true" /> Remover da ficha</button>}
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
function Seletor({ d, cat, titulo, onFechar, onEscolher, onMudou }: { d: DadosTreino | null; cat: Exercicio[]; titulo: string; onFechar: () => void; onEscolher: (e: Exercicio) => void; onMudou?: () => void }) {
  const [q, setQ] = useState('');
  const [grupo, setGrupo] = useState<string | null>(null);
  const [criar, setCriar] = useState(false);
  void d;
  const lista = filtrar(cat, q, grupo);
  return (
    <Modal titulo={titulo} onFechar={onFechar}>
      <Filtros q={q} setQ={setQ} grupo={grupo} setGrupo={setGrupo} />
      <ul className="lista-exercicios">
        {lista.map((e) => (
          <li key={e.id}><button className="linha-botao" onClick={() => onEscolher(e)}>
            <Demo ex={e} tamanho={44} /><span className="grow">{e.nome}<span className="sub" style={{ display: 'block' }}>{e.grupo} · {e.equipamento}</span></span><Plus size={16} aria-hidden="true" />
          </button></li>
        ))}
        {!lista.length && <li className="sub">Nada encontrado.</li>}
      </ul>
      {onMudou && <button className="link-acao" onClick={() => setCriar(true)}><Plus size={15} aria-hidden="true" /> Criar exercício que não está na lista</button>}
      {criar && <CriarExercicio onFechar={() => setCriar(false)} onCriado={async (id, nome, g) => { setCriar(false); onMudou?.(); onEscolher({ id, nome, grupo: g, secundarios: [], equipamento: '', imagens: 0, custom: true }); }} />}
    </Modal>
  );
}

const sem = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const filtrar = (cat: Exercicio[], q: string, grupo: string | null) =>
  cat.filter((e) => (!grupo || e.grupo === grupo || e.secundarios.includes(grupo)) && (!q.trim() || sem(`${e.nome} ${e.grupo} ${e.equipamento}`).includes(sem(q.trim()))))
    .sort((a, b) => Number(b.grupo === grupo) - Number(a.grupo === grupo) || a.nome.localeCompare(b.nome, 'pt-BR'));

function Filtros({ q, setQ, grupo, setGrupo }: { q: string; setQ: (s: string) => void; grupo: string | null; setGrupo: (g: string | null) => void }) {
  return (
    <>
      <label className="busca"><Search size={16} aria-hidden="true" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar exercício" aria-label="Buscar exercício" /></label>
      <div className="chips-grupos">
        {GRUPOS.map((g) => <button key={g} type="button" aria-pressed={grupo === g} className={grupo === g ? 'ativo' : ''} onClick={() => setGrupo(grupo === g ? null : g)}>{g}</button>)}
      </div>
    </>
  );
}

function CriarExercicio({ onFechar, onCriado }: { onFechar: () => void; onCriado: (id: string, nome: string, grupo: string) => void }) {
  const [v, setV] = useState({ nome: '', grupo: 'Peito', equipamento: '' });
  const { erro, ocupado, rodar } = useAcao();
  return (
    <Modal titulo="Novo exercício" onFechar={onFechar}>
      <form onSubmit={(e) => { e.preventDefault(); rodar(async () => {
        if (!v.nome.trim()) throw new Error('Dê um nome ao exercício.');
        onCriado(await criarExercicio(v.nome.trim(), v.grupo, v.equipamento.trim()), v.nome.trim(), v.grupo);
      }); }}>
        <label>Nome<input value={v.nome} onChange={(e) => setV({ ...v, nome: e.target.value })} autoFocus /></label>
        <label>Grupo muscular<select value={v.grupo} onChange={(e) => setV({ ...v, grupo: e.target.value })}>{GRUPOS.map((g) => <option key={g}>{g}</option>)}</select></label>
        <label>Equipamento<input value={v.equipamento} onChange={(e) => setV({ ...v, equipamento: e.target.value })} placeholder="Ex.: máquina, halteres" /></label>
        <Erro msg={erro} />
        <button className="pri" disabled={ocupado} style={{ marginTop: 10 }}>Criar</button>
      </form>
    </Modal>
  );
}

function InfoExercicio({ d, ex, onFechar }: { d: DadosTreino; ex: Exercicio; onFechar: () => void }) {
  const rec = recorde(d.series, ex.id);
  const porData = [...new Set(d.series.filter((s) => s.exercicio === ex.id && s.carga).map((s) => s.data))].sort()
    .map((data) => ({ data, carga: Math.max(...d.series.filter((s) => s.exercicio === ex.id && s.data === data).map((s) => s.carga ?? 0)) }));
  return (
    <Modal titulo={ex.nome} onFechar={onFechar}>
      <div className="demo-grande"><Demo ex={ex} tamanho={260} /></div>
      <p><strong>{ex.grupo}</strong>{ex.secundarios.length ? <span className="sub"> · também trabalha {ex.secundarios.join(', ').toLowerCase()}</span> : ''}<br /><span className="sub">{ex.equipamento}</span></p>
      {rec && <p className="recorde"><Trophy size={16} aria-hidden="true" /> Maior carga {kg(rec.carga)} · 1RM estimado {kg(rec.rm1)}</p>}
      {porData.length > 1 && (
        <div style={{ height: 150 }}>
          <ResponsiveContainer><LineChart data={porData} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--linha)" vertical={false} />
            <XAxis dataKey="data" tickFormatter={(x: string) => `${x.slice(8)}/${x.slice(5, 7)}`} tick={{ fill: 'var(--sub)', fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: 'var(--sub)', fontSize: 11 }} axisLine={false} tickLine={false} width={36} />
            <Tooltip formatter={(v) => [kg(Number(v)), 'Carga máxima']} labelFormatter={(x) => dataBR(String(x))} contentStyle={{ background: 'var(--card)', border: '1px solid var(--linha)' }} />
            <Line dataKey="carga" stroke="var(--ouro)" strokeWidth={2} dot={{ r: 3 }} />
          </LineChart></ResponsiveContainer>
        </div>
      )}
      {!ex.custom && <p className="sub" style={{ fontSize: '.75rem' }}>Imagens: Free Exercise DB (domínio público).</p>}
    </Modal>
  );
}

function Catalogo({ d, cat, onMudou }: { d: DadosTreino; cat: Exercicio[]; onMudou: () => void }) {
  const [q, setQ] = useState('');
  const [grupo, setGrupo] = useState<string | null>(null);
  const [info, setInfo] = useState<Exercicio | null>(null);
  const [criar, setCriar] = useState(false);
  const lista = filtrar(cat, q, grupo);
  return (
    <>
      <Filtros q={q} setQ={setQ} grupo={grupo} setGrupo={setGrupo} />
      <ul className="grade-exercicios">
        {lista.map((e) => <li key={e.id}><button onClick={() => setInfo(e)}><Demo ex={e} tamanho={96} /><span>{e.nome}</span><span className="sub">{e.grupo}</span></button></li>)}
      </ul>
      <button onClick={() => setCriar(true)}><Plus size={16} aria-hidden="true" /> Criar exercício</button>
      {criar && <CriarExercicio onFechar={() => setCriar(false)} onCriado={() => { setCriar(false); onMudou(); }} />}
      {info && <InfoExercicio d={d} ex={info} onFechar={() => setInfo(null)} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Execução do treino
interface LinhaSerie { reps: string; carga: string; feita: boolean }
interface EmAndamento { fichaId: string; nome: string; tipo: Ficha['tipo']; inicio: string; blocos: { itemId: string; exercicio: string; descanso: number; meta: string; series: LinhaSerie[] }[]; duracao: string; distancia: string; obs: string; atualizarCargas: boolean }

function iniciarSessao(d: DadosTreino, f: Ficha, abrir: () => void) {
  if (!ler(CHAVE_SESSAO)) {
    const itens = d.itens.filter((i) => i.ficha_id === f.id).sort((a, b) => a.ordem - b.ordem);
    const s: EmAndamento = {
      fichaId: f.id, nome: f.nome, tipo: f.tipo, inicio: new Date().toISOString(), duracao: '', distancia: '', obs: '', atualizarCargas: true,
      blocos: itens.map((i) => {
        const ult = ultimaVez(d.series, i.exercicio);
        return { itemId: i.id, exercicio: i.exercicio, descanso: i.descanso_seg ?? 90, meta: `${i.series} × ${i.reps}`,
          series: Array.from({ length: i.series }, (_, n) => {
            const u = ult?.series[n] ?? ult?.series.at(-1);
            const carga = i.carga ?? u?.carga ?? null;
            return { reps: '', carga: carga != null ? String(carga).replace('.', ',') : '', feita: false };
          }) };
      }),
    };
    gravar(CHAVE_SESSAO, s);
  }
  abrir();
}

function SessaoTreino({ d, cat, onFim }: { d: DadosTreino; cat: Exercicio[]; onFim: (msg?: string) => void }) {
  const [s, setS] = useState<EmAndamento | null>(() => ler<EmAndamento>(CHAVE_SESSAO));
  const [agora, setAgora] = useState(Date.now());
  const [descanso, setDescanso] = useState<{ ate: number; total: number } | null>(null);
  const [descartar, setDescartar] = useState(false);
  const { erro, ocupado, rodar } = useAcao();
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (s) gravar(CHAVE_SESSAO, s); }, [s]);
  const resta = descanso ? Math.round((descanso.ate - agora) / 1000) : 0;
  useEffect(() => { if (descanso && resta <= 0) { try { navigator.vibrate?.([200, 100, 200]); } catch { /* sem vibração */ } setDescanso(null); } }, [resta, descanso]);
  useEffect(() => { if (!s) onFim(); }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return null;
  const decorrido = Math.round((agora - new Date(s.inicio).getTime()) / 1000);
  const muda = (b: number, n: number, campo: Partial<LinhaSerie>) => setS({ ...s, blocos: s.blocos.map((x, i) => i !== b ? x : { ...x, series: x.series.map((y, j) => (j === n ? { ...y, ...campo } : y)) }) });
  const feitas = s.blocos.reduce((t, b) => t + b.series.filter((x) => x.feita).length, 0);
  const total = s.blocos.reduce((t, b) => t + b.series.length, 0);

  const concluir = () => rodar(async () => {
    const series = s.blocos.flatMap((b) => b.series.map((x, n) => ({ x, n, b })).filter(({ x }) => x.feita)
      .map(({ x, n, b }) => ({ exercicio: b.exercicio, serie: n + 1, reps: numeroDe(x.reps) != null ? Math.round(numeroDe(x.reps)!) : repsAlvo(b.meta.split('× ')[1] ?? ''), carga: numeroDe(x.carga) })));
    if (s.tipo !== 'cardio' && !series.length) throw new Error('Marque ao menos uma série feita (✓) ou descarte o treino.');
    await salvarSessao({ ficha_id: s.fichaId, nome: s.nome, data: hojeBrasilia(), inicio: s.inicio, fim: new Date().toISOString(),
      duracao_min: s.tipo === 'cardio' ? numeroDe(s.duracao) : Math.round(decorrido / 60), distancia_m: s.tipo === 'cardio' && numeroDe(s.distancia) != null ? Math.round(numeroDe(s.distancia)!) : null, obs: s.obs.trim() || null }, series);
    let atualizadas = 0;
    if (s.atualizarCargas) for (const b of s.blocos) {
      const cargas = b.series.filter((x) => x.feita).map((x) => numeroDe(x.carga)).filter((x): x is number => x != null);
      const item = d.itens.find((i) => i.id === b.itemId);
      if (item && cargas.length && Math.max(...cargas) !== item.carga) { await salvarItem({ id: item.id, carga: Math.max(...cargas) }); atualizadas++; }
    }
    gravar(CHAVE_SESSAO, null);
    onFim(`Treino salvo: ${series.length} séries, volume ${volume(series).toLocaleString('pt-BR')} kg.${atualizadas ? ` Cargas da ficha atualizadas em ${atualizadas} exercício(s).` : ''}`);
  });

  return (
    <section className="sessao">
      <div className="sessao-topo">
        <div><h2 style={{ margin: 0 }}>{s.nome}</h2><span className="sub">{feitas}/{total} séries</span></div>
        <span className="cronometro num"><Timer size={16} aria-hidden="true" /> {mmss(decorrido)}</span>
      </div>
      {s.tipo === 'cardio' ? (
        <div className="grade-campos">
          {s.blocos.map((b) => <p key={b.itemId} style={{ gridColumn: '1 / -1', display: 'flex', gap: 10, alignItems: 'center' }}><Demo ex={cat.find((c) => c.id === b.exercicio)} tamanho={64} /><span>{cat.find((c) => c.id === b.exercicio)?.nome} · meta {b.meta.replace(/^1 × /, '')}</span></p>)}
          <label>Duração (min)<input inputMode="numeric" value={s.duracao} onChange={(e) => setS({ ...s, duracao: e.target.value })} placeholder={String(Math.round(decorrido / 60))} /></label>
          <label>Distância (m)<input inputMode="numeric" value={s.distancia} onChange={(e) => setS({ ...s, distancia: e.target.value })} placeholder="Ex.: 7000" /></label>
        </div>
      ) : s.blocos.map((b, bi) => {
        const e = cat.find((c) => c.id === b.exercicio);
        const ult = ultimaVez(d.series, b.exercicio);
        const rec = recorde(d.series, b.exercicio);
        return (
          <div key={b.itemId} className="bloco-exercicio">
            <div className="linha" style={{ gap: 10, alignItems: 'center' }}>
              <Demo ex={e} tamanho={60} />
              <div className="grow"><strong>{e?.nome ?? b.exercicio}</strong>
                <span className="sub" style={{ display: 'block' }}>Meta {b.meta}{ult ? ` · última vez ${dataBR(ult.data).slice(0, 5)}: ${ult.series.map((x) => `${x.carga ?? '—'}×${x.reps ?? '—'}`).join(', ')}` : ''}</span>
                {rec && <span className="sub recorde" style={{ display: 'block' }}><Trophy size={12} aria-hidden="true" /> recorde {kg(rec.carga)}</span>}
              </div>
            </div>
            <table className="tabela-series">
              <thead><tr><th>Série</th><th>kg</th><th>Reps</th><th><span className="sr-only">Feita</span></th></tr></thead>
              <tbody>{b.series.map((x, n) => (
                <tr key={n} className={x.feita ? 'feita' : ''}>
                  <td className="num">{n + 1}</td>
                  <td><input inputMode="decimal" aria-label={`Carga da série ${n + 1}`} value={x.carga} onChange={(ev) => muda(bi, n, { carga: ev.target.value })} placeholder="—" /></td>
                  <td><input inputMode="numeric" aria-label={`Repetições da série ${n + 1}`} value={x.reps} onChange={(ev) => muda(bi, n, { reps: ev.target.value })} placeholder={String(repsAlvo(b.meta.split('× ')[1] ?? '') ?? b.meta.split('× ')[1])} /></td>
                  <td><button className={`check-serie ${x.feita ? 'ativo' : ''}`} aria-label={`Série ${n + 1} feita`} aria-pressed={x.feita} onClick={() => {
                    muda(bi, n, { feita: !x.feita });
                    if (!x.feita && b.descanso) setDescanso({ ate: Date.now() + b.descanso * 1000, total: b.descanso });
                  }}><Check size={16} /></button></td>
                </tr>
              ))}</tbody>
            </table>
            <button className="link-acao" onClick={() => setS({ ...s, blocos: s.blocos.map((y, i) => i !== bi ? y : { ...y, series: [...y.series, { ...(y.series.at(-1) ?? { reps: '', carga: '' }), feita: false }] }) })}><Plus size={14} aria-hidden="true" /> Série</button>
          </div>
        );
      })}
      <label>Observação do treino<input value={s.obs} onChange={(e) => setS({ ...s, obs: e.target.value })} placeholder="Como foi?" /></label>
      {s.tipo !== 'cardio' && <label className="check"><input type="checkbox" checked={s.atualizarCargas} onChange={(e) => setS({ ...s, atualizarCargas: e.target.checked })} /> Atualizar as cargas da ficha com as deste treino</label>}
      <Erro msg={erro} />
      <div className="linha entre" style={{ marginTop: 10, flexWrap: 'wrap', gap: 8 }}>
        <button className="pri" disabled={ocupado} onClick={concluir}><Check size={16} aria-hidden="true" /> Concluir treino</button>
        {descartar ? <button className="perigo-texto" onClick={() => { gravar(CHAVE_SESSAO, null); onFim(); }}>Confirmar: descartar sem salvar</button>
          : <button className="link-acao" onClick={() => setDescartar(true)}>Descartar</button>}
      </div>
      {descanso && resta > 0 && (
        <div className="barra-descanso" role="timer" aria-live="polite">
          <span>Descanso</span><strong className="num">{mmss(resta)}</strong>
          <span className="barra" aria-hidden="true"><span style={{ width: `${(resta / descanso.total) * 100}%` }} /></span>
          <button onClick={() => setDescanso({ ...descanso, ate: descanso.ate + 15000, total: descanso.total + 15 })}>+15s</button>
          <button onClick={() => setDescanso(null)}>Pular</button>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
function Historico({ d, cat, onMudou }: { d: DadosTreino; cat: Exercicio[]; onMudou: () => void }) {
  const [aberta, setAberta] = useState<string | null>(null);
  const [apagar, setApagar] = useState<string | null>(null);
  const { erro, rodar } = useAcao();
  const hoje = hojeBrasilia();
  const seteDias = new Date(new Date(`${hoje}T12:00:00`).getTime() - 6 * 86400000).toISOString().slice(0, 10);
  const naSemana = d.sessoes.filter((s) => s.data >= seteDias).length;
  const doMes = d.sessoes.filter((s) => s.data.slice(0, 7) === hoje.slice(0, 7)).length;
  if (!d.sessoes.length) return <p className="sub">Nenhum treino registrado ainda. Abra a ficha do dia e toque em “Treinar agora”.</p>;
  return (
    <>
      <dl className="numeros-linha">
        <div><dt>Últimos 7 dias</dt><dd>{naSemana} treino{naSemana === 1 ? '' : 's'}</dd></div>
        <div><dt>Neste mês</dt><dd>{doMes}</dd></div>
        <div><dt>Volume (7 dias)</dt><dd>{volume(d.series.filter((x) => x.data >= seteDias)).toLocaleString('pt-BR')} kg</dd></div>
      </dl>
      <ul className="lista-sessoes">
        {d.sessoes.map((s) => {
          const ser = d.series.filter((x) => x.sessao_id === s.id);
          const porEx = [...new Set(ser.map((x) => x.exercicio))];
          return (
            <li key={s.id}>
              <button className="linha-botao" aria-expanded={aberta === s.id} onClick={() => setAberta(aberta === s.id ? null : s.id)}>
                <span className="grow"><strong>{s.nome}</strong><span className="sub" style={{ display: 'block' }}>{dataBR(s.data)}{s.duracao_min ? ` · ${s.duracao_min} min` : ''}{s.distancia_m ? ` · ${(s.distancia_m / 1000).toLocaleString('pt-BR')} km` : ''}{ser.length ? ` · ${ser.length} séries · ${volume(ser).toLocaleString('pt-BR')} kg` : ''}</span></span>
              </button>
              {aberta === s.id && (
                <div className="sessao-detalhe">
                  {porEx.map((ex) => <p key={ex}><strong>{cat.find((c) => c.id === ex)?.nome ?? ex}</strong><br /><span className="sub">{ser.filter((x) => x.exercicio === ex).sort((a, b) => a.serie - b.serie).map((x) => `${x.carga ?? '—'} kg × ${x.reps ?? '—'}`).join(' · ')}</span></p>)}
                  {s.obs && <p className="sub">{s.obs}</p>}
                  {apagar === s.id ? <button className="perigo-texto" onClick={() => rodar(async () => { await removerSessao(s.id); onMudou(); })}>Confirmar: apagar este treino</button>
                    : <button className="link-acao" onClick={() => setApagar(s.id)}><Trash2 size={14} aria-hidden="true" /> Apagar</button>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <Erro msg={erro} />
    </>
  );
}
