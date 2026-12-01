-- Recomendações de analistas por ativo (Yahoo Finance), guardadas por usuário e renovadas a cada ~20h pelo app.
create table public.inv_recomendacoes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  codigo text not null,
  compra int not null default 0, manter int not null default 0, venda int not null default 0,
  casas jsonb not null default '[]'::jsonb,           -- [{casa, nota, original, data}]
  fonte text not null default 'casas' check (fonte in ('casas','consenso','nenhuma')),
  atualizado_em timestamptz not null default now(),
  primary key (user_id, codigo)
);
alter table public.inv_recomendacoes enable row level security;
create policy dono_aal2 on public.inv_recomendacoes for all to authenticated
  using (user_id = auth.uid() and public.is_aal2())
  with check (user_id = auth.uid() and public.is_aal2());
grant select, insert, update, delete on public.inv_recomendacoes to authenticated;
grant all on public.inv_recomendacoes to service_role;
revoke all on public.inv_recomendacoes from anon;
