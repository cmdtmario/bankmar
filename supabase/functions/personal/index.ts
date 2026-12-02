// Edge Function (Deno) — Personal de hipertrofia dentro do app.
// App (JWT do usuário, aal2): { acao: 'conversar', texto } ou { acao: 'revisar' } (revisão automática vencida).
// Agendamento (Bearer CRON_SECRET): roda a revisão de todo mundo com revisão vencida e avisa por push.
// Requer o segredo ANTHROPIC_API_KEY (opcional: ANTHROPIC_MODEL).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3';
import catalogo from './catalogo.json' with { type: 'json' };
import { FERRAMENTA, SISTEMA, contexto, historico, lerResposta, somaDias, type MsgC, type Perfil } from './logica.ts';

const env = (k: string) => Deno.env.get(k) ?? '';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const CAT = (catalogo as { id: string; nome: string; grupo: string }[]).map(({ id, nome, grupo }) => ({ id, nome, grupo }));
const hojeBR = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

function aalDoToken(jwt: string) {
  try { return JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal as string; } catch { return ''; }
}

async function rodar(db: SupabaseClient, user: string, pedido: string, automatica: boolean) {
  const hoje = hojeBR();
  const desde = somaDias(hoje, -42);
  const [{ data: perfil }, { data: fichas }, { data: itens }, { data: sessoes }, { data: msgs }, { data: custom }] = await Promise.all([
    db.from('tr_perfil').select('*').eq('user_id', user).maybeSingle(),
    db.from('tr_fichas').select('id, nome, dia_semana, tipo, obs, ordem').eq('user_id', user).order('ordem'),
    db.from('tr_itens').select('ficha_id, exercicio, ordem, series, reps, carga, descanso_seg, obs').eq('user_id', user),
    db.from('tr_sessoes').select('id, nome, data, duracao_min, distancia_m, obs').eq('user_id', user).gte('data', desde).order('data', { ascending: false }).limit(40),
    db.from('tr_personal_msgs').select('papel, texto, plano, aplicado_em').eq('user_id', user).order('created_at', { ascending: false }).limit(30),
    db.from('tr_exercicios_custom').select('id, nome, grupo').eq('user_id', user),
  ]);
  const ids = (sessoes ?? []).map((s) => s.id);
  const { data: series } = ids.length ? await db.from('tr_series').select('sessao_id, exercicio, serie, reps, carga').in('sessao_id', ids) : { data: [] };
  const cat = [...CAT, ...(custom ?? []).map((c) => ({ id: `custom:${c.id}`, nome: c.nome, grupo: c.grupo }))];
  const ctx = contexto({ hoje, perfil: perfil as Perfil | null, fichas: fichas ?? [], itens: (itens ?? []).map((i) => ({ ...i, carga: i.carga != null ? Number(i.carga) : null })), sessoes: sessoes ?? [], series: (series ?? []).map((x) => ({ ...x, carga: x.carga != null ? Number(x.carga) : null })), catalogo: cat });

  await db.from('tr_personal_msgs').insert({ user_id: user, papel: 'aluno', texto: pedido, automatica });
  const conversa = historico([...((msgs ?? []) as MsgC[]).reverse(), { papel: 'aluno', texto: pedido, plano: null, aplicado_em: null }]);

  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': env('ANTHROPIC_API_KEY'), 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: env('ANTHROPIC_MODEL') || 'claude-sonnet-5-5',
      max_tokens: 4000,
      system: [{ type: 'text', text: SISTEMA }, { type: 'text', text: `Dados do aluno (atualizados agora):\n${ctx}` }],
      tools: [FERRAMENTA],
      messages: conversa,
    }),
    signal: AbortSignal.timeout(110_000),
  });
  if (!r.ok) throw new Error(`IA respondeu ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const { texto, plano } = lerResposta(await r.json(), new Set(cat.map((c) => c.id)));
  const { data: salva } = await db.from('tr_personal_msgs').insert({ user_id: user, papel: 'personal', texto, plano, automatica }).select().single();
  const dias = plano?.proxima_revisao_dias ?? (perfil as Perfil | null)?.revisao_dias ?? 14;
  await db.from('tr_perfil').upsert({ user_id: user, proxima_revisao: somaDias(hoje, dias), updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  return salva;
}

async function avisar(db: SupabaseClient, user_id: string, referencia: string, titulo: string, corpo: string) {
  const { error } = await db.from('notification_log').insert({ user_id, referencia, canal: 'push' });
  if (error || !env('VAPID_PRIVATE_KEY')) return;
  webpush.setVapidDetails(env('VAPID_SUBJECT') || 'mailto:avisos@example.com', env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'));
  const { data: subs } = await db.from('push_subscriptions').select('*').eq('user_id', user_id);
  for (const s of subs ?? []) {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ titulo, corpo, url: '/beneficios' })); } catch { /* assinatura expirada */ }
  }
}

const PEDIDO_REVISAO = 'Revisão automática: analise meus treinos desde a última revisão, diga como estou progredindo e ajuste o que for preciso (cargas, repetições, volume; troca de exercício só se for fim de mesociclo, dor ou estagnação). Se não precisar mudar nada, diga isso.';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const json = (d: unknown, status = 200) => Response.json(d, { status, headers: cors });
  if (!env('ANTHROPIC_API_KEY')) return json({ erro: 'O personal ainda não foi ligado: falta configurar a chave ANTHROPIC_API_KEY nos segredos das Edge Functions do Supabase.' }, 503);
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const auth = req.headers.get('authorization') ?? '';
  try {
    if (env('CRON_SECRET') && auth === `Bearer ${env('CRON_SECRET')}`) {
      const { data: vencidos } = await db.from('tr_perfil').select('user_id').lte('proxima_revisao', hojeBR());
      let feitas = 0;
      for (const v of vencidos ?? []) {
        await rodar(db, v.user_id, PEDIDO_REVISAO, true);
        await avisar(db, v.user_id, `personal:${v.user_id}:${hojeBR()}`, 'Seu personal revisou o treino', 'Veja os ajustes em Benefícios → Treino → Personal.');
        feitas++;
      }
      return json({ feitas });
    }
    const token = auth.replace(/^Bearer /, '');
    const { data } = await db.auth.getUser(token);
    if (!data.user) return json({ erro: 'não autorizado' }, 401);
    if (aalDoToken(token) !== 'aal2') return json({ erro: 'Entre com o código do autenticador para usar o personal.' }, 403);
    const corpo = await req.json().catch(() => ({})) as { acao?: string; texto?: string };
    if (corpo.acao === 'revisar') {
      const { data: p } = await db.from('tr_perfil').select('proxima_revisao').eq('user_id', data.user.id).maybeSingle();
      if (p?.proxima_revisao && p.proxima_revisao > hojeBR()) return json({ msg: null });
      return json({ msg: await rodar(db, data.user.id, PEDIDO_REVISAO, true) });
    }
    const texto = (corpo.texto ?? '').trim().slice(0, 4000);
    if (!texto) return json({ erro: 'Mensagem vazia.' }, 400);
    return json({ msg: await rodar(db, data.user.id, texto, false) });
  } catch (e) {
    return json({ erro: String(e instanceof Error ? e.message : e) }, 500);
  }
});
