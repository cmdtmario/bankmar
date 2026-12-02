-- Treino → Personal: conversa com o personal (IA) dentro do app e revisão automática periódica.
create table public.tr_perfil (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  idade smallint check (idade between 10 and 100),
  peso numeric(5,1) check (peso between 20 and 300),
  altura smallint check (altura between 100 and 250),
  tempo_treino text check (length(tempo_treino) <= 80),
  lesoes text check (length(lesoes) <= 500),
  objetivo text not null default 'Hipertrofia' check (length(objetivo) <= 120),
  revisao_dias smallint not null default 14 check (revisao_dias between 7 and 60),
  proxima_revisao date,
  updated_at timestamptz not null default now()
);

create table public.tr_personal_msgs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  papel text not null check (papel in ('aluno', 'personal')),
  texto text not null check (length(texto) <= 20000),
  automatica boolean not null default false,
  plano jsonb,                 -- semana proposta pelo personal (para aplicar com um toque)
  aplicado_em timestamptz,
  created_at timestamptz not null default now()
);
create index on public.tr_personal_msgs (user_id, created_at);

do $$
declare t text;
begin
  foreach t in array array['tr_perfil','tr_personal_msgs'] loop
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
