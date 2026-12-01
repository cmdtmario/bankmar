-- "IR vínculo único" era uma simulação: sai do IR.
alter table public.ir_mensal drop column if exists ir_vinculo_unico;
