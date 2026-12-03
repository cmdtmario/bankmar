-- Aviso de pagamento pelo link de consulta: a pessoa confere o resumo, toca em "Conferido, pagar"
-- (abre o Pix copia e cola) e o aviso aparece na tela inicial para o Mário confirmar; confirmar dá baixa
-- criando o recebimento. O valor do aviso é sempre o calculado aqui, nunca o que vem do navegador.

create table public.payment_notices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  share_link_id uuid not null references public.share_links(id) on delete cascade,
  valor numeric(12,2) not null check (valor > 0),
  avisado_em timestamptz not null default now(),
  status text not null default 'pendente' check (status in ('pendente', 'confirmado', 'ignorado')),
  resolvido_em timestamptz,
  receipt_id uuid references public.receipts(id) on delete set null
);
-- No máximo um aviso pendente por link: tocar de novo só atualiza valor e horário.
create unique index payment_notices_um_pendente on public.payment_notices (share_link_id) where status = 'pendente';
create index payment_notices_pendentes on public.payment_notices (user_id) where status = 'pendente';

alter table public.payment_notices enable row level security;
create policy dono_aal2 on public.payment_notices for all to authenticated
  using (user_id = auth.uid() and public.is_aal2())
  with check (user_id = auth.uid() and public.is_aal2());
grant select, update, delete on public.payment_notices to authenticated;
grant all on public.payment_notices to service_role;
revoke all on public.payment_notices from anon;

-- Resumo público: igual ao anterior, mais o aviso pendente deste link (para a página mostrar "você já avisou").
create or replace function public.get_shared_summary(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  l public.share_links;
  pessoa public.people;
  itens jsonb;
  total numeric; pago numeric;
  aviso jsonb;
begin
  select * into l from public.share_links
   where token_hash = encode(digest(p_token, 'sha256'), 'hex');
  if not found or l.revogado_em is not null or l.expira_em < now() then
    return jsonb_build_object('disponivel', false);
  end if;
  select * into pessoa from public.people where id = l.person_id;
  select coalesce(jsonb_agg(jsonb_build_object(
           'data', pi.data, 'descricao', pi.descricao, 'parcela_atual', pi.parcela_atual,
           'parcelas_total', pi.parcelas_total, 'cartao', pi.cartao, 'marcador', pi.tag_nome,
           'valor', pi.valor) order by pi.tag_nome nulls first, pi.data), '[]'::jsonb),
         coalesce(sum(pi.valor), 0)
    into itens, total
    from public.person_items pi
   where pi.person_id = l.person_id and pi.competencia between date_trunc('month', l.inicio) and l.fim;
  select coalesce(sum(r.valor), 0) into pago
    from public.receipts r
   where r.person_id = l.person_id and r.data between l.inicio and l.fim;
  select jsonb_build_object('valor', n.valor, 'avisado_em', n.avisado_em) into aviso
    from public.payment_notices n
   where n.share_link_id = l.id and n.status = 'pendente';
  return jsonb_build_object('disponivel', true, 'pessoa', pessoa.nome, 'pix', pessoa.pix,
                            'inicio', l.inicio, 'fim', l.fim, 'itens', itens,
                            'total', total, 'recebido', pago, 'saldo', total - pago, 'aviso', aviso);
end $$;
revoke all on function public.get_shared_summary(text) from public;
grant execute on function public.get_shared_summary(text) to anon, authenticated;

-- Chamada pela página pública ao tocar em "Conferido, pagar". Só funciona com link válido e saldo a pagar.
create or replace function public.avisar_pagamento_link(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  l public.share_links;
  resumo jsonb;
  saldo numeric;
  n public.payment_notices;
begin
  select * into l from public.share_links
   where token_hash = encode(digest(p_token, 'sha256'), 'hex');
  if not found or l.revogado_em is not null or l.expira_em < now() then
    return jsonb_build_object('ok', false);
  end if;
  resumo := public.get_shared_summary(p_token);
  saldo := round((resumo->>'saldo')::numeric, 2);
  if saldo is null or saldo <= 0 then
    return jsonb_build_object('ok', false, 'motivo', 'nada a pagar');
  end if;
  insert into public.payment_notices (user_id, person_id, share_link_id, valor)
  values (l.user_id, l.person_id, l.id, saldo)
  on conflict (share_link_id) where status = 'pendente'
  do update set valor = excluded.valor, avisado_em = now()
  returning * into n;
  return jsonb_build_object('ok', true, 'valor', n.valor, 'avisado_em', n.avisado_em);
end $$;
revoke all on function public.avisar_pagamento_link(text) from public;
grant execute on function public.avisar_pagamento_link(text) to anon, authenticated;

-- Confirmar na tela inicial: cria o recebimento (baixa) e fecha o aviso. Roda com as permissões do Mário (RLS).
create or replace function public.confirmar_aviso_pagamento(p_id uuid) returns uuid
language plpgsql volatile security invoker set search_path = public as $$
declare
  n public.payment_notices;
  rid uuid;
begin
  select * into n from public.payment_notices where id = p_id and status = 'pendente' for update;
  if not found then raise exception 'Aviso não encontrado ou já resolvido.'; end if;
  insert into public.receipts (person_id, data, valor, observacao)
  values (n.person_id, (now() at time zone 'America/Sao_Paulo')::date, n.valor, 'Pix pelo link de consulta')
  returning id into rid;
  update public.payment_notices set status = 'confirmado', resolvido_em = now(), receipt_id = rid where id = p_id;
  return rid;
end $$;
revoke all on function public.confirmar_aviso_pagamento(uuid) from public;
grant execute on function public.confirmar_aviso_pagamento(uuid) to authenticated;
