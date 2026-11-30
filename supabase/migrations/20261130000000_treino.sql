-- Benefícios → Treino: fichas da semana, exercícios, execuções registradas.
create table public.tr_fichas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome text not null check (length(nome) between 1 and 80),
  dia_semana smallint check (dia_semana between 0 and 6),  -- 0 = domingo
  tipo text not null default 'musculacao' check (tipo in ('musculacao', 'cardio', 'descanso')),
  ordem smallint not null default 0,
  obs text check (length(obs) <= 500),
  created_at timestamptz not null default now()
);
create index on public.tr_fichas (user_id, dia_semana);

create table public.tr_exercicios_custom (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome text not null check (length(nome) between 1 and 80),
  grupo text not null,
  equipamento text
);

create table public.tr_itens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ficha_id uuid not null references public.tr_fichas(id) on delete cascade,
  exercicio text not null,              -- id do catálogo ou 'custom:<uuid>'
  ordem smallint not null default 0,
  series smallint not null default 3 check (series between 1 and 20),
  reps text not null default '10' check (length(reps) <= 20),   -- '8-12', '15', '45s', 'falha', '30 min'
  carga numeric(6,2) check (carga >= 0),
  descanso_seg smallint check (descanso_seg between 0 and 900),
  obs text check (length(obs) <= 300)
);
create index on public.tr_itens (ficha_id, ordem);

create table public.tr_sessoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ficha_id uuid references public.tr_fichas(id) on delete set null,
  nome text not null,
  data date not null,
  inicio timestamptz,
  fim timestamptz,
  duracao_min smallint check (duracao_min between 0 and 600),
  distancia_m integer check (distancia_m >= 0),
  obs text check (length(obs) <= 500)
);
create index on public.tr_sessoes (user_id, data desc);

create table public.tr_series (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sessao_id uuid not null references public.tr_sessoes(id) on delete cascade,
  exercicio text not null,
  serie smallint not null,
  reps smallint check (reps between 0 and 500),
  carga numeric(6,2) check (carga >= 0)
);
create index on public.tr_series (user_id, exercicio);

do $$
declare t text;
begin
  foreach t in array array['tr_fichas','tr_exercicios_custom','tr_itens','tr_sessoes','tr_series'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy dono_aal2 on public.%I for all to authenticated
                    using (user_id = auth.uid() and public.is_aal2())
                    with check (user_id = auth.uid() and public.is_aal2())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('create trigger trg_audit_%1$s after insert or update or delete on public.%1$s
                    for each row execute function public.audit_row()', t);
  end loop;
end $$;
