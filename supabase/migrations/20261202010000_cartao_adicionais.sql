-- Cartões adicionais: o final de cada adicional e de quem é (ex.: adicional do Diego → 100% dele na importação).
alter table public.cards add column adicionais jsonb not null default '[]'::jsonb
  check (jsonb_typeof(adicionais) = 'array');
