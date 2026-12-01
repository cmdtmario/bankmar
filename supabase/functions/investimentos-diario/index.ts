// Edge Function (Deno) — cotações (ao vivo, histórico diário) e foto mensal do patrimônio (RF-62, RF-67).
// Chamadas:
//   agendamento (Bearer CRON_SECRET): fechamento do dia para todos os usuários + foto no 1º dia útil;
//   app (JWT do usuário) {acao:'ao_vivo'}: preço atual, fechamento anterior e índices; grava o dia;
//   app (JWT do usuário) {acao:'historico', codigos}: carrega até 2 anos de fechamentos diários;
//   app (JWT do usuário) {acao:'recomendacoes', codigos}: recomendações de analistas, gravadas em inv_recomendacoes.
// Fonte gratuita, sem chave: Yahoo Finance (atraso de ~15 min, como o GOOGLEFINANCE).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { INDICES, codigoCotavel, codigosComSaldo, lerRecomendacoes, lerYahoo, primeiroDiaUtil, valorDaFoto, type CotacaoAoVivo, type Recomendacoes } from './logica.ts';

const env = (k: string) => Deno.env.get(k) ?? '';
const NEGOCIAVEIS = ['acao', 'bdr', 'etf', 'fii'];
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };

async function cotar(codigo: string, range: '5d' | '2y'): Promise<CotacaoAoVivo | null> {
  const simbolo = INDICES[codigo] ?? `${codigo}.SA`;
  try {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}?range=${range}&interval=1d`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    return r.ok ? lerYahoo(codigo, await r.json()) : null;
  } catch { return null; }
}
async function cotarVarios(codigos: string[], range: '5d' | '2y') {
  const out: CotacaoAoVivo[] = []; const falhas: string[] = [];
  for (let i = 0; i < codigos.length; i += 8) {
    const lote = await Promise.all(codigos.slice(i, i + 8).map((c) => cotar(c, range)));
    lote.forEach((x, j) => (x ? out.push(x) : falhas.push(codigos[i + j]))); // caso 9: sem cotação mantém a última
  }
  return { out, falhas };
}


// quoteSummary do Yahoo exige cookie + "crumb" (sessão anônima). Pega uma vez por chamada.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
async function sessaoYahoo(): Promise<{ cookie: string; crumb: string } | null> {
  try {
    const r = await fetch('https://fc.yahoo.com', { headers: { 'User-Agent': UA }, redirect: 'manual' });
    const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    await r.body?.cancel();
    if (!cookie) return null;
    const c = await fetch('https://query2.finance.yahoo.com/v1/test/getcrumb', { headers: { 'User-Agent': UA, cookie } });
    const crumb = (await c.text()).trim();
    return c.ok && crumb && !crumb.includes('<') ? { cookie, crumb } : null;
  } catch { return null; }
}
async function recomendar(codigo: string, s: { cookie: string; crumb: string }): Promise<Recomendacoes | null | 'falha'> {
  try {
    const url = `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(codigo + '.SA')}?modules=recommendationTrend,upgradeDowngradeHistory&crumb=${encodeURIComponent(s.crumb)}`;
    const r = await fetch(url, { headers: { 'User-Agent': UA, cookie: s.cookie } });
    if (r.status === 404) { await r.body?.cancel(); return null; } // sem cobertura
    return r.ok ? lerRecomendacoes(codigo, await r.json()) : 'falha';
  } catch { return 'falha'; }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const json = (d: unknown, status = 200) => Response.json(d, { status, headers: cors });
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const auth = req.headers.get('authorization') ?? '';
  const corpo = await req.json().catch(() => ({})) as { acao?: string; codigos?: string[] };
  const agendado = Boolean(env('CRON_SECRET')) && auth === `Bearer ${env('CRON_SECRET')}`;
  let usuarios: string[];
  if (agendado) {
    // Quem tem Posição ou só negociações (carteira montada pelo histórico).
    const { data } = await db.from('inv_posicoes').select('user_id');
    const { data: neg } = await db.from('inv_negociacoes').select('user_id').limit(1000);
    usuarios = [...new Set([...(data ?? []), ...(neg ?? [])].map((x) => x.user_id as string))];
  } else {
    const { data } = await db.auth.getUser(auth.replace(/^Bearer /, ''));
    if (!data.user) return json({ erro: 'não autorizado' }, 401);
    usuarios = [data.user.id];
  }
  const gravar = async (uid: string, cots: CotacaoAoVivo[]) => {
    const linhas = cots.flatMap((c) => c.dias.map((d) => ({ user_id: uid, codigo: c.codigo, data: d.data, preco: d.preco, fonte: 'yahoo', atualizado_em: new Date().toISOString() })));
    for (let i = 0; i < linhas.length; i += 1000) await db.from('inv_cotacoes').upsert(linhas.slice(i, i + 1000), { onConflict: 'user_id,codigo,data' });
  };
  const negociacoesDe = async (uid: string) => {
    const out: { codigo: string; tipo: string; quantidade: number; data: string }[] = [];
    for (let de = 0; ; de += 1000) {
      const { data } = await db.from('inv_negociacoes').select('codigo, tipo, quantidade, data').eq('user_id', uid).order('id').range(de, de + 999);
      out.push(...(data ?? []));
      if ((data ?? []).length < 1000) return out;
    }
  };
  // Posição mais recente + ativos com saldo pelas negociações depois dela (ou todos, sem Posição) + os pedidos pelo app.
  const codigosDe = async (uid: string, pedidos: string[]) => {
    const { data: ult } = await db.from('inv_posicoes').select('data_ref').eq('user_id', uid).order('data_ref', { ascending: false }).limit(1);
    const dataRef = ult?.[0]?.data_ref ?? null;
    const { data: pos } = dataRef ? await db.from('inv_posicoes').select('*').eq('user_id', uid).eq('data_ref', dataRef) : { data: [] };
    const daPosicao = (pos ?? []).filter((p) => NEGOCIAVEIS.includes(p.classe)).map((p) => p.codigo as string);
    const derivados = codigosComSaldo(await negociacoesDe(uid), dataRef);
    return { pos: pos ?? [], codigos: [...new Set([...daPosicao, ...derivados, ...pedidos.filter(codigoCotavel)])].slice(0, 300) };
  };

  if (!agendado && corpo.acao === 'historico') {
    const pedidos = (corpo.codigos ?? []).filter((c) => /^[A-Z0-9^=.]{2,12}$/.test(c)).slice(0, 60);
    const { out, falhas } = await cotarVarios(pedidos, '2y');
    await gravar(usuarios[0], out);
    return json({ dias: out.reduce((a, c) => a + c.dias.length, 0), falhas });
  }


  if (!agendado && corpo.acao === 'recomendacoes') {
    const pedidos = (corpo.codigos ?? []).filter(codigoCotavel).slice(0, 60);
    const sessao = await sessaoYahoo();
    if (!sessao) return json({ erro: 'Yahoo Finance indisponível agora' }, 502);
    const linhas: Record<string, unknown>[] = []; const falhas: string[] = [];
    for (let i = 0; i < pedidos.length; i += 6) {
      const lote = await Promise.all(pedidos.slice(i, i + 6).map((c) => recomendar(c, sessao)));
      lote.forEach((r, j) => {
        const codigo = pedidos[i + j];
        if (r === 'falha') { falhas.push(codigo); return; }
        // Sem cobertura também é gravado, para não perguntar de novo a cada abertura.
        linhas.push({ user_id: usuarios[0], codigo, compra: r?.compra ?? 0, manter: r?.manter ?? 0, venda: r?.venda ?? 0, casas: r?.casas ?? [], fonte: r?.fonte ?? 'nenhuma', atualizado_em: new Date().toISOString() });
      });
    }
    if (linhas.length) await db.from('inv_recomendacoes').upsert(linhas, { onConflict: 'user_id,codigo' });
    return json({ gravadas: linhas.length, falhas });
  }

  const resultado = { atualizadas: 0, falhas: [] as string[], fotos: 0, cotacoes: [] as Omit<CotacaoAoVivo, 'dias'>[] };
  for (const uid of usuarios) {
    const { pos, codigos } = await codigosDe(uid, agendado ? [] : (corpo.codigos ?? []));
    const { out, falhas } = await cotarVarios([...codigos, ...Object.keys(INDICES)], '5d');
    await gravar(uid, out);
    resultado.atualizadas += out.length;
    resultado.falhas.push(...falhas);
    if (!agendado) resultado.cotacoes = out.map(({ dias: _d, ...c }) => c);
    // RF-67: no 1º dia útil, foto do fechamento do mês anterior (só no agendamento)
    const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    const comp = agendado ? primeiroDiaUtil(hoje) : null;
    if (comp) {
      const { count } = await db.from('inv_fotos').select('id', { count: 'exact', head: true }).eq('user_id', uid).eq('competencia', comp);
      if (!count) {
        const precos = new Map(out.map((c) => [c.codigo, c.preco]));
        const { data: man } = await db.from('inv_saldos_manuais').select('*').eq('user_id', uid).order('competencia', { ascending: false });
        const linhas = valorDaFoto(pos, precos, man ?? []).map((l) => ({ ...l, user_id: uid, competencia: comp }));
        if (linhas.length) await db.from('inv_fotos').insert(linhas);
        resultado.fotos += linhas.length;
      }
    }
  }
  return json(resultado);
});
