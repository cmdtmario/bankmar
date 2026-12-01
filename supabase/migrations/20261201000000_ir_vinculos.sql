-- IR mês a mês com mais de um vínculo de trabalho (ex.: SEST e SENAT): uma linha por mês e vínculo.
-- A renda do Mês (recalcular_renda) e os totais do ano já somam todas as linhas do mês.
alter table public.ir_mensal add column vinculo text not null default 'SEST' check (char_length(vinculo) between 1 and 40);
alter table public.ir_mensal drop constraint ir_mensal_user_id_competencia_key;
alter table public.ir_mensal add constraint ir_mensal_user_comp_vinculo_key unique (user_id, competencia, vinculo);
