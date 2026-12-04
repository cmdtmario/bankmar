"""Teste de telas do BankMaR com Playwright (skill webapp-testing).

Abre o app com um Supabase SIMULADO (dados de demonstração, nenhum dado real), navega por todas as
telas em celular (375x812) e desktop (1280x900), tira prints e falha se houver erro no console.

Uso:
  python tests/e2e/with_server.py --server "npm run e2e:server" --port 5179 -- python tests/e2e/telas.py
Prints em tests/e2e/prints/.
"""
import base64
import json
import os
import re
import sys
import time
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlparse, parse_qs

from playwright.sync_api import sync_playwright

BASE = os.environ.get("E2E_URL", "http://localhost:5179")
SAIDA = Path(__file__).parent / "prints"
SAIDA.mkdir(exist_ok=True)
USER = "00000000-0000-0000-0000-00000000000a"
HOJE = date.today()


def b64(d):
    return base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")


def jwt():
    exp = int(time.time()) + 3600 * 24
    return f"{b64({'alg': 'HS256', 'typ': 'JWT'})}.{b64({'sub': USER, 'aal': 'aal2', 'role': 'authenticated', 'exp': exp, 'amr': [{'method': 'totp', 'timestamp': exp - 100}]})}.assinatura"


SESSAO = {
    "access_token": jwt(), "refresh_token": "r", "token_type": "bearer", "expires_in": 86400,
    "expires_at": int(time.time()) + 86400,
    "user": {"id": USER, "aud": "authenticated", "role": "authenticated", "email": "demo@bankmar.app",
             "factors": [{"id": "f1", "factor_type": "totp", "status": "verified"}]},
}


def mes(d, n):
    m = d.month - 1 + n
    return date(d.year + m // 12, m % 12 + 1, 1)


COMP = mes(HOJE, 0)
CATS = [("c1", "Moradia"), ("c2", "Mercado"), ("c3", "Delivery"), ("c4", "Viagem"), ("c5", "Salão do Diego"), ("c6", "Assinaturas"), ("c7", "Saúde")]
DADOS = {
    "categories": [{"id": i, "nome": n, "ativo": True, "user_id": USER} for i, n in CATS],
    "people": [{"id": "p3", "nome": "Ana", "apelido": None, "pix": None, "ativo": True},
               {"id": "p1", "nome": "Diego", "apelido": None, "pix": "diego@pix.exemplo", "ativo": True},
               {"id": "p2", "nome": "Jessy", "apelido": None, "pix": None, "ativo": True}],
    "tags": [{"id": "t1", "nome": "Salão"}],
    "cards": [{"id": "k1", "apelido": "Itaú Azul", "emissor": "itau", "final4": "1234", "dia_vencimento": 8, "banco_pagamento": "Itaú", "ativo": True, "bandeira": "Visa", "anuidade": 1200,
               "vip_acessos": 4, "vip_renovacao": (HOJE + timedelta(days=200)).isoformat(), "vip_obs": "Dependente tem acesso", "pontos_nacional": 3, "pontos_internacional": 3.5,
               "mil_conta_id": "mc2", "cashback_pct": 1, "link": "https://example.com/beneficios", "beneficio_status": "alterado", "beneficio_verificado_em": HOJE.isoformat() + "T12:00:00Z"},
              {"id": "k2", "apelido": "Caixa Visa", "emissor": "caixa", "final4": "5678", "dia_vencimento": 8, "banco_pagamento": "Caixa", "ativo": True},
              {"id": "k3", "apelido": "Nubank", "emissor": "outro", "final4": None, "dia_vencimento": 15, "banco_pagamento": "Nubank", "ativo": True, "vip_acessos": 999},
              {"id": "k4", "apelido": "Cartão Antigo", "emissor": "outro", "final4": "9999", "dia_vencimento": 10, "banco_pagamento": None, "ativo": False, "desativado_em": "2025-10-20"},
              {"id": "k5", "apelido": "Inter Black", "emissor": "outro", "final4": "4321", "dia_vencimento": 20, "banco_pagamento": "Inter", "ativo": True}],
    "card_isencoes": [{"id": "is1", "card_id": "k1", "tipo": "gasto_mensal", "meta": 8000, "meses": None, "ate": None, "observacao": None},
                      {"id": "is2", "card_id": "k2", "tipo": "promocional", "meta": None, "meses": None, "ate": (HOJE + timedelta(days=40)).isoformat(), "observacao": "Isenção promocional"},
                      {"id": "is3", "card_id": "k3", "tipo": "gasto_periodo", "meta": 30000, "meses": 3, "ate": None, "observacao": None}],
    "card_vip_usos": [{"id": "vu1", "card_id": "k1", "data": (HOJE - timedelta(days=20)).isoformat(), "aeroporto": "BSB"}],
    "card_beneficios": [{"id": "cb1", "card_id": "k1", "capturado_em": HOJE.isoformat() + "T12:00:00Z", "situacao": "pendente",
                         "diff": {"removidas": ["Sala VIP: 4 acessos por ano para o titular."], "adicionadas": ["Sala VIP: 2 acessos por ano para o titular."]}}],
    "mil_programas": [{"id": "pg1", "nome": "Smiles", "tipo": "aereo", "limite_cpfs": 25, "periodo_cpfs": "ano_civil", "ativo": True, "cotacao_milheiro": 16.5},
                      {"id": "pg2", "nome": "TudoAzul", "tipo": "aereo", "limite_cpfs": None, "periodo_cpfs": "ano_civil", "ativo": True, "cotacao_milheiro": None},
                      {"id": "pg3", "nome": "Latam Pass", "tipo": "aereo", "limite_cpfs": 24, "periodo_cpfs": "ano_civil", "ativo": False, "cotacao_milheiro": None}],
    "mil_saldos": [{"conta_id": "mc1", "programa_id": "pg1", "programa": "Smiles", "titular": "Mário", "de_terceiro": False, "ativa": True, "entradas": 240000, "saidas": 60000, "vendidas": 90000, "saldo": 90000, "custos": 2100, "custo_milheiro": 8.75, "receita_vendas": 1410, "programa_ativo": True},
                   {"conta_id": "mc2", "programa_id": "pg2", "programa": "TudoAzul", "titular": "Mário", "de_terceiro": False, "ativa": True, "entradas": 180000, "saidas": 20000, "vendidas": 0, "saldo": 160000, "custos": 2700, "custo_milheiro": 15, "receita_vendas": 0, "programa_ativo": True},
                   {"conta_id": "mc4", "programa_id": "pg3", "programa": "Latam Pass", "titular": "Mário", "de_terceiro": False, "ativa": True, "entradas": 5000, "saidas": 0, "vendidas": 0, "saldo": 5000, "custos": 0, "custo_milheiro": None, "receita_vendas": 0, "programa_ativo": False},
                   {"conta_id": "mc3", "programa_id": "pg1", "programa": "Smiles", "titular": "Diego", "de_terceiro": True, "ativa": True, "entradas": 12000, "saidas": 0, "vendidas": 0, "saldo": 12000, "custos": 500, "custo_milheiro": 41.67, "receita_vendas": 0, "programa_ativo": True}],
    "mil_movimentos": [{"id": f"mm{i}", "conta_id": "mc1" if i % 2 else "mc2", "data": (HOJE - timedelta(days=12 * i)).isoformat(), "tipo": "entrada" if i % 3 else "custo",
                        "origem": "clube" if i % 3 else "clube", "pontos": None if i % 3 == 0 else 2000 + i * 100, "valor": 42.0 if i % 3 == 0 else None,
                        "descricao": "Clube Smiles" if i % 2 else "Clube TudoAzul", "invoice_id": None, "previsto": None, "transferencia_id": None} for i in range(14)],
    "mil_vendas": [{"id": "vd1", "conta_id": "mc1", "plataforma": "Balcão", "data": (HOJE - timedelta(days=30)).isoformat(), "quantidade": 90000, "valor_total": 1410, "prazo_dias": 0, "data_pagamento": (HOJE - timedelta(days=30)).isoformat(), "cpfs": 2, "status": "pago"}],
    "mil_emissoes": [{"id": "em1", "conta_id": "mc1", "data": (HOJE - timedelta(days=60)).isoformat(), "localizador": "ABC123", "data_voo": "10/01/2027", "trecho": "BSB>GRU", "card_id": "k1", "cartao_texto": None,
                      "milhas": 60000, "valor": 98.5, "cashback": 0, "status": "emitida", "reembolsado": 0, "cpfs": 2}],
    "months": [{"id": f"m{i}", "competencia": mes(HOJE, -i).isoformat(), "renda": 15200.0 + (i % 3) * 300} for i in range(12)],
    "gastos_categoria": [
        {"competencia": mes(HOJE, -i).isoformat(), "category_id": c, "total": v * (1.3 if c in ("c1", "c2") else 1) * (1 + (i % 4) / 10),
         "total_mario": v * (1 + (i % 4) / 10)}
        for i in range(12) for c, v in [("c1", 2900), ("c2", 1350), ("c3", 640), ("c4", 900 if i % 3 == 0 else 120), ("c5", 0), ("c6", 210), ("c7", 330)]
    ],
    "bills": [
        {"id": "b1", "competencia": COMP.isoformat(), "template_id": None, "descricao": "Aluguel", "vencimento": (HOJE + timedelta(days=1)).isoformat(), "valor": 2800, "banco_pagamento": "BB", "category_id": "c1", "split_rule": {"tipo": "pct", "partes": [{"pessoa_id": "p1", "pct": 50}]}, "observacao": None, "origem": "recorrente"},
        {"id": "b2", "competencia": COMP.isoformat(), "template_id": None, "descricao": "Neoenergia", "vencimento": (HOJE - timedelta(days=3)).isoformat(), "valor": 287.4, "banco_pagamento": None, "category_id": "c1", "split_rule": {"tipo": "mario"}, "observacao": None, "origem": "boleto"},
        {"id": "b3", "competencia": COMP.isoformat(), "template_id": None, "descricao": "Condomínio", "vencimento": (HOJE + timedelta(days=6)).isoformat(), "valor": 980, "banco_pagamento": "Itaú", "category_id": "c1", "split_rule": {"tipo": "mario"}, "observacao": None, "origem": "manual"},
        {"id": "b4", "competencia": COMP.isoformat(), "template_id": None, "descricao": "Internet", "vencimento": (HOJE - timedelta(days=10)).isoformat(), "valor": 119.9, "banco_pagamento": None, "category_id": "c6", "split_rule": {"tipo": "mario"}, "observacao": None, "origem": "manual"},
    ],
    "bill_summary": [{"bill_id": "b1", "total_mario": 1400}, {"bill_id": "b2", "total_mario": 287.4}, {"bill_id": "b3", "total_mario": 980}, {"bill_id": "b4", "total_mario": 119.9}],
    "invoice_summary": [
        {"invoice_id": "i1", "card_id": "k1", "competencia": COMP.isoformat(), "vencimento": HOJE.isoformat(), "total_impresso": 4057, "confirmada": True, "total": 4057, "total_mario": 3110.5, "qtd_linhas": 42, "qtd_projetadas": 0, "qtd_nao_conferidas": 4},
        {"invoice_id": "i2", "card_id": "k2", "competencia": COMP.isoformat(), "vencimento": (HOJE + timedelta(days=9)).isoformat(), "total_impresso": 2197.44, "confirmada": True, "total": 2197.44, "total_mario": 1890, "qtd_linhas": 8, "qtd_projetadas": 0, "qtd_nao_conferidas": 0},
        {"invoice_id": "i3", "card_id": "k3", "competencia": COMP.isoformat(), "vencimento": None, "total_impresso": None, "confirmada": False, "total": 0, "total_mario": 0, "qtd_linhas": 0, "qtd_projetadas": 3, "qtd_nao_conferidas": 0},
        {"invoice_id": "i5", "card_id": "k5", "competencia": COMP.isoformat(), "vencimento": (HOJE + timedelta(days=12)).isoformat(), "total_impresso": 0, "confirmada": True, "total": 0, "total_mario": 0, "qtd_linhas": 0, "qtd_projetadas": 0, "qtd_nao_conferidas": 0, "zerada_conferida_em": None},
    ],
    "payments": [{"id": "pg1", "bill_id": "b4", "invoice_id": None, "data": (HOJE - timedelta(days=11)).isoformat(), "valor": 119.9, "banco": "Nubank"}],
    "person_items": [
        {"person_id": "p1", "tag_id": None, "tag_nome": None, "valor": 1400, "origem": "conta", "item_id": "b1", "data": HOJE.isoformat(), "descricao": "Aluguel", "parcela_atual": None, "parcelas_total": None, "cartao": None, "competencia": COMP.isoformat()},
        {"person_id": "p1", "tag_id": "t1", "tag_nome": "Salão", "valor": 171.92, "origem": "fatura", "item_id": "x1", "data": HOJE.isoformat(), "descricao": "Google ADS", "parcela_atual": None, "parcelas_total": None, "cartao": "Itaú Azul", "competencia": COMP.isoformat()},
        {"person_id": "p1", "tag_id": None, "tag_nome": None, "valor": 86.39, "origem": "fatura", "item_id": "x2", "data": HOJE.isoformat(), "descricao": "Passagem Azul", "parcela_atual": 10, "parcelas_total": 21, "cartao": "Itaú Azul", "competencia": COMP.isoformat()},
        {"person_id": "p2", "tag_id": None, "tag_nome": None, "valor": 159, "origem": "fatura", "item_id": "x3", "data": HOJE.isoformat(), "descricao": "Presente", "parcela_atual": None, "parcelas_total": None, "cartao": "Caixa Visa", "competencia": COMP.isoformat()},
    ],
    "receipts": [{"id": "r1", "person_id": "p1", "data": HOJE.isoformat(), "valor": 1000, "observacao": "Pix"}],
    "share_links": [], "bill_templates": [
        {"id": "tp1", "descricao": "Aluguel", "dia_vencimento": 10, "valor_padrao": 2800, "banco_pagamento": "BB", "category_id": "c1", "split_rule": {"tipo": "pct", "partes": [{"pessoa_id": "p1", "pct": 50}]}, "ativo": True, "inicio": "2026-01-01"}],
    "category_rules": [{"id": "cr1", "padrao": "99FOOD", "category_id": "c3"}],
    "transactions": [
        {"id": "x1", "invoice_id": "i1", "purchase_id": None, "data_compra": HOJE.isoformat(), "descricao_original": "GOOGLE ADS", "descricao": "Google ADS - salão", "parcela_atual": None, "parcelas_total": None, "valor": 171.92, "category_id": "c5", "split_rule": {"tipo": "total", "pessoa_id": "p1", "tag_id": "t1"}, "conferido": True, "situacao": "real", "ordem": 1},
        {"id": "x2", "invoice_id": "i1", "purchase_id": "pu1", "data_compra": "2026-01-29", "descricao_original": "AZULVA*N2769", "descricao": "Passagem Azul", "parcela_atual": 10, "parcelas_total": 21, "valor": 172.79, "category_id": "c4", "split_rule": {"tipo": "pct", "partes": [{"pessoa_id": "p1", "pct": 50}]}, "conferido": False, "situacao": "real", "ordem": 2},
    ],
    "invoices": [{"id": "i1"}, {"id": "i2"}],
    "notification_settings": [], "import_log": [{"id": "l1", "tipo": "planilha_2026", "arquivo": "Contabilidade.xlsx", "em": HOJE.isoformat() + "T12:00:00Z", "importadas": 1615, "ignoradas": 12, "alteradas": 0}],
    "purchases": [], "learned_rules": [],
}

# Investimentos fictícios (nada do Mario)
_POS = [("PETR4", "acao", "Petrobras PN", 120, 38.1, "INTER DTVM"), ("PETR4", "acao", "Petrobras PN", 80, 38.1, "NU INVEST CORRETORA DE VALORES S.A."), ("ITSA4", "acao", "Itaúsa PN", 500, 11.2, "NU INVEST"),
        ("HGLG11", "fii", "CSHG Logística FII", 40, 158.4, "INTER DTVM"), ("MXRF11", "fii", "Maxi Renda FII", 900, 9.6, "XP INVESTIMENTOS"),
        ("BOVA11", "etf", "iShares Ibovespa", 30, 128.0, "NU INVEST"), ("WEGE3", "acao", "WEG ON", 60, 52.3, "C6 CTVM")]
DADOS.update({
    "inv_posicoes": [{"id": i, "data_ref": HOJE.isoformat(), "classe": c, "codigo": k, "produto": f"{k} - {n}", "instituicao": inst, "cnpj": "33000167000101" if k == "PETR4" else None, "isin": None, "emissor": None,
                      "indexador": None, "vencimento": None, "quantidade": q, "preco": pr, "valor": q * pr, "valor_aplicado": None} for i, (k, c, n, q, pr, inst) in enumerate(_POS)]
                    + [{"id": 99, "data_ref": HOJE.isoformat(), "classe": "renda_fixa", "codigo": "CDB-BANCO-X", "produto": "CDB Banco X 110% CDI", "instituicao": "INTER DTVM",
                        "cnpj": None, "isin": None, "emissor": "Banco X", "indexador": "CDI", "vencimento": "2028-05-10", "quantidade": 10, "preco": 1180.5, "valor": 11805, "valor_aplicado": 10000}],
    "inv_negociacoes": [{"id": i, "data": f"2024-0{1 + i % 8}-10", "tipo": "Compra", "mercado": "Mercado à Vista", "instituicao": inst, "codigo": k, "quantidade": q, "preco": pr * 0.85,
                         "valor": q * pr * 0.85, "chave": f"n{i}"} for i, (k, c, n, q, pr, inst) in enumerate(_POS) if k != "WEGE3" and not (k == "PETR4" and "NU" in inst)] + [{"id": 50, "data": "2024-03-10", "tipo": "Compra", "mercado": "Mercado à Vista", "instituicao": "NU INVEST", "codigo": "PETR4", "quantidade": 80, "preco": 33.0, "valor": 2640.0, "chave": "n50"},
                         {"id": 51, "data": f"{HOJE.year}-03-15", "tipo": "Venda", "mercado": "Mercado à Vista", "instituicao": "NU INVEST", "codigo": "ITSA4", "quantidade": 100, "preco": 11.5, "valor": 1150.0, "chave": "n51"},
                         {"id": 52, "data": f"{HOJE.year}-03-15", "tipo": "Compra", "mercado": "Mercado à Vista", "instituicao": "NU INVEST", "codigo": "ITSA4", "quantidade": 100, "preco": 9.52, "valor": 952.0, "chave": "n52"}],
    "inv_movimentacoes": [{"id": 100 + j, "data": f"{2025 + j // 12}-{1 + j % 12:02d}-15", "entrada": True, "tipo": "Rendimento" if k.endswith("11") else "Dividendo", "produto": k, "codigo": k,
                           "instituicao": "INTER DTVM", "quantidade": None, "preco": None, "valor": v, "chave": f"m{j}{k}"}
                          for j in range(23) for k, v in [("HGLG11", 44.0), ("MXRF11", 90.0)] + ([("PETR4", 140.0)] if j % 3 == 0 else [])],
    "inv_proventos_receber": [{"id": 1, "codigo": "MXRF11", "produto": "MXRF11", "tipo": "Rendimento", "evento": "RENDIMENTO", "previsao": (HOJE + timedelta(days=4)).isoformat(), "instituicao": "XP", "quantidade": 900, "valor": 90.0},
                              {"id": 2, "codigo": "PETR4", "produto": "PETR4", "tipo": "Dividendo", "evento": "DIVIDENDO", "previsao": (HOJE + timedelta(days=18)).isoformat(), "instituicao": "INTER", "quantidade": 200, "valor": 128.4}],
    "inv_ajustes": [{"codigo": "HGLG11", "preco_medio": None, "preco_alvo": 175, "origem": None, "observacao": None}],
    "inv_instituicoes": [],
    "ir_mensal": [{"id": f"ir{i}", "competencia": f"{HOJE.year}-{i:02d}-01", "recebido_em": None, "salario_liquido": 12000.0, "ferias_terco": 6000.0 if i == 10 else None,
                   "inss_folha": 900.0, "inss_ferias": None, "ir_folha": 2800.0, "ir_ferias": 900.0 if i == 10 else None, "plano_saude": 210.0 if i % 4 == 0 else None,
                   "odontologico": None, "ensino": None, "medico_fora": 350.0 if i == 5 else None, "obs_medico": "Consulta dermatologista" if i == 5 else None} for i in range(1, 11)],
    "ir_previdencia": [{"id": f"pv{i}", "competencia": f"{HOJE.year}-{i:02d}-01", "plano": "Plano Exemplo", "tipo": "PGBL", "valor": 800.0} for i in range(1, 11)],
    "ir_config": [{"ano": HOJE.year, "renda_tributavel": 210000.0, "codigos": {}, "parametros": {}, "revisado_em": None}],
    "ir_conferencia": [{"item": "bem:PETR4", "situacao": "conferido", "observacao": None}],
    "inv_saldos_manuais": [{"id": "s1", "instituicao": "Previdência Exemplo", "produto": "PGBL Exemplo", "classe": "previdencia", "competencia": COMP.isoformat(), "saldo": 42000, "aportes": 500}],
    "inv_fotos": [{"competencia": mes(HOJE, -i).isoformat(), "valor": 118000 - i * 2100} for i in range(1, 9)],
})
import math
_VAR = {"PETR4": 0.018, "ITSA4": -0.006, "HGLG11": -0.011, "MXRF11": 0.003, "BOVA11": 0.009, "WEGE3": -0.024, "IBOV": 0.0072, "DOLAR": -0.0041, "EURO": 0.0012}
_BASE = {k: pr for k, c, n, q, pr, inst in _POS} | {"IBOV": 158200.0, "DOLAR": 5.42, "EURO": 6.21}
# treino: ficha de hoje e de quarta, uma sessão anterior
_DIA = HOJE.isoweekday() % 7
DADOS.update({
    "tr_fichas": [{"id": "f1", "nome": "Pernas", "dia_semana": _DIA, "tipo": "musculacao", "ordem": 0, "obs": "Aqueça antes."},
                  {"id": "f2", "nome": "Remo", "dia_semana": (_DIA + 1) % 7, "tipo": "cardio", "ordem": 1, "obs": None}],
    "tr_itens": [{"id": "it1", "ficha_id": "f1", "exercicio": "Barbell_Squat", "ordem": 0, "series": 3, "reps": "6-10", "carga": 60, "descanso_seg": 90, "obs": None},
                 {"id": "it2", "ficha_id": "f1", "exercicio": "Leg_Extensions", "ordem": 1, "series": 3, "reps": "12-15", "carga": None, "descanso_seg": 60, "obs": None},
                 {"id": "it3", "ficha_id": "f2", "exercicio": "Rowing_Stationary", "ordem": 0, "series": 1, "reps": "30-40 min", "carga": None, "descanso_seg": 0, "obs": None}],
    "tr_sessoes": [{"id": "ss1", "ficha_id": "f1", "nome": "Pernas", "data": (HOJE - timedelta(days=7)).isoformat(), "inicio": None, "fim": None, "duracao_min": 58, "distancia_m": None, "obs": None}],
    "tr_series": [{"sessao_id": "ss1", "exercicio": "Barbell_Squat", "serie": n, "reps": 8, "carga": 57.5} for n in (1, 2, 3)],
    "tr_exercicios_custom": [],
    "tr_perfil": [{"idade": 36, "peso": 80, "altura": 178, "tempo_treino": "5 anos", "lesoes": None, "objetivo": "Hipertrofia", "revisao_dias": 14, "proxima_revisao": (HOJE + timedelta(days=10)).isoformat()}],
    "tr_personal_msgs": [
        {"id": "pm1", "papel": "aluno", "texto": "Revise meu treino agora", "automatica": False, "plano": None, "aplicado_em": None, "created_at": "2026-12-01T10:00:00Z"},
        {"id": "pm2", "papel": "personal", "texto": "Seu agachamento progrediu bem.\n- **Subi** a carga para 62,5 kg\n- Mantive o resto", "automatica": False, "aplicado_em": None, "created_at": "2026-12-01T10:00:05Z",
         "plano": {"resumo": "Agachamento 4×6-8 com 62,5 kg.", "fichas": [{"nome": "Pernas", "dia_semana": _DIA, "tipo": "musculacao", "itens": [{"exercicio": "Barbell_Squat", "series": 4, "reps": "6-8", "carga": 62.5, "descanso_seg": 150}]}]}},
    ],
})
DADOS["payment_notices"] = [{"id": "n1", "person_id": "p1", "valor": 658.31, "avisado_em": HOJE.isoformat() + "T12:40:00Z", "status": "pendente",
                            "people": {"nome": "Diego"}, "share_links": {"inicio": COMP.isoformat(), "fim": (mes(HOJE, 1) - timedelta(days=1)).isoformat()}}]
DADOS["inv_cotacoes"] = [{"codigo": k, "data": (HOJE - timedelta(days=d)).isoformat(), "preco": round(v * (1 + 0.08 * math.sin(d / 23 + len(k)) - 0.0003 * d), 2)}
                         for k, v in _BASE.items() for d in range(1, 400) if (HOJE - timedelta(days=d)).weekday() < 5]
DADOS["inv_cotacoes_recentes"] = [{"codigo": k, "data": HOJE.isoformat(), "preco": v, "anterior": round(v / (1 + _VAR[k]), 4), "atualizado_em": HOJE.isoformat() + "T13:30:00Z", "data_anterior": None} for k, v in _BASE.items()]
VIVO = {"atualizadas": len(_BASE), "falhas": [], "fotos": 0, "cotacoes": [{"codigo": x["codigo"], "preco": x["preco"], "anterior": x["anterior"], "hora": x["atualizado_em"]} for x in DADOS["inv_cotacoes_recentes"]]}


def responder(route):
    req = route.request
    u = urlparse(req.url)
    if "/auth/v1/" in u.path:
        return route.fulfill(status=200, content_type="application/json", body=json.dumps(SESSAO["user"]))
    if "/functions/v1/personal" in u.path:
        return route.fulfill(status=200, content_type="application/json", headers={"access-control-allow-origin": "*"}, body=json.dumps({"msg": DADOS["tr_personal_msgs"][-1]}))
    if "/functions/v1/" in u.path:
        return route.fulfill(status=200, content_type="application/json", headers={"access-control-allow-origin": "*"}, body=json.dumps(VIVO))
    m = re.search(r"/rest/v1/(rpc/)?([a-z_]+)", u.path)
    if not m:
        return route.fulfill(status=404, body="{}")
    if m.group(1):
        corpo = {"disponivel": True, "pessoa": "Diego", "pix": "diego@pix.exemplo", "inicio": COMP.isoformat(), "fim": (mes(HOJE, 1) - timedelta(days=1)).isoformat(),
                 "itens": [{k: i[k] for k in ("data", "descricao", "parcela_atual", "parcelas_total", "cartao", "valor")} | {"marcador": i["tag_nome"]} for i in DADOS["person_items"] if i["person_id"] == "p1"],
                 "total": 1658.31, "recebido": 1000, "saldo": 658.31, "aviso": None} if m.group(2) == "get_shared_summary" else \
                {"ok": True, "valor": 658.31, "avisado_em": HOJE.isoformat() + "T15:00:00Z"} if m.group(2) == "avisar_pagamento_link" else {}
        return route.fulfill(status=200, content_type="application/json", body=json.dumps(corpo))
    tabela = m.group(2)
    linhas = DADOS.get(tabela, [])
    if req.method == "HEAD":
        return route.fulfill(status=200, headers={"content-range": f"0-0/{len(linhas)}"}, body="")
    if req.method != "GET":
        return route.fulfill(status=201, content_type="application/json", body="[]")
    # filtros simples eq.
    q = parse_qs(u.query)
    ops = {"eq": lambda a, b: a == b, "lt": lambda a, b: a < b, "lte": lambda a, b: a <= b, "gt": lambda a, b: a > b, "gte": lambda a, b: a >= b}
    for campo, vals in q.items():
        if campo in ("select", "order", "limit", "offset"):
            continue
        for v in vals:
            op, _, alvo = v.partition(".")
            if op in ops:
                linhas = [l for l in linhas if l.get(campo) is not None and ops[op](str(l.get(campo)).lower() if isinstance(l.get(campo), bool) else str(l.get(campo)), alvo)]
    if "limit" in q:
        linhas = linhas[: int(q["limit"][0])]
    if "vnd.pgrst.object" in (req.headers.get("accept") or ""):
        if not linhas:
            if os.environ.get("E2E_DEBUG"): print("406", req.url)
            return route.fulfill(status=406, content_type="application/json", body=json.dumps({"code": "PGRST116", "details": "The result contains 0 rows", "hint": None, "message": "JSON object requested, multiple (or no) rows returned"}))
        return route.fulfill(status=200, content_type="application/json", body=json.dumps(linhas[0]))
    return route.fulfill(status=200, content_type="application/json", body=json.dumps(linhas))


TELAS = ["/", "/mes", "/faturas", "/contas", "/pessoas", "/pessoas/p1", "/categorias", "/mais", "/investimentos", "/cartoes", "/milhas", "/ir"]
TAMANHOS = {"celular": (375, 812), "deitado": (812, 375), "tablet": (768, 1024), "desktop": (1280, 900)}


def main():
    erros = []
    with sync_playwright() as p:
        nav = p.chromium.launch(headless=True, executable_path=os.environ.get("CHROME") or None)
        for nome_tam, (w, h) in TAMANHOS.items():
            ctx = nav.new_context(viewport={"width": w, "height": h}, reduced_motion="reduce", locale="pt-BR", timezone_id="America/Sao_Paulo")
            ctx.route("https://demo.supabase.co/**", responder)
            # logos dos bancos vêm do site de cada instituição; no teste (sem internet) entra um quadrado neutro
            ctx.route(re.compile(r"^https://(?!demo\.supabase\.co).*/(apple-touch-icon\.png|favicon\.ico)$"),
                      lambda r: r.fulfill(status=200, content_type="image/svg+xml", body='<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="6" fill="#8a7d66"/></svg>'))
            # login sem sessão
            pg = ctx.new_page()
            atual = {"tela": "login"}
            pg.on("console", lambda m: m.type == "error" and erros.append(f"[{nome_tam} {atual['tela']}] {m.text}"))
            pg.on("pageerror", lambda e: erros.append(f"[{nome_tam} {atual['tela']}] {e}"))
            pg.goto(BASE + "/")
            pg.wait_for_load_state("networkidle")
            assert pg.get_by_role("button", name="Entrar").is_visible(), "tela de login não apareceu"
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-00-login.png"), full_page=True)
            # sessão com 2 etapas (simulada)
            pg.evaluate("s => localStorage.setItem('sb-demo-auth-token', s)", json.dumps(SESSAO))
            for i, tela in enumerate(TELAS, 1):
                atual["tela"] = tela
                pg.goto(BASE + tela)
                pg.wait_for_load_state("networkidle")
                pg.wait_for_timeout(700)
                assert pg.locator(".menu-lateral" if nome_tam == "desktop" else "nav.abas").is_visible(), f"{tela}: navegação ausente"
                assert not pg.locator(".erro").count(), f"{tela}: mensagem de erro na tela: {pg.locator('.erro').first.inner_text()}"
                sem_rolagem = pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
                assert sem_rolagem, f"{tela}: rolagem horizontal em {nome_tam}"
                pg.screenshot(path=str(SAIDA / f"{nome_tam}-{i:02d}{tela.replace('/', '-') or '-inicio'}.png"), full_page=True)
            # painel: conteúdo essencial
            pg.goto(BASE + "/")
            pg.wait_for_load_state("networkidle")
            assert pg.get_by_text("A pagar nos próximos dias").is_visible()
            assert pg.get_by_text("Diego conferiu e foi pagar").is_visible(), "aviso de pagamento não aparece no painel"
            assert pg.get_by_role("button", name="Confirmar pagamento").is_visible()
            pg.locator(".avisos-pagamento").screenshot(path=str(SAIDA / f"{nome_tam}-19-aviso-pagamento.png"))
            assert pg.get_by_text("Neoenergia").is_visible(), "conta atrasada não aparece no painel"
            assert pg.get_by_text("venceu há 3 dias").is_visible()
            pg.get_by_role("button", name="Pagar").first.click()
            assert pg.get_by_role("dialog").is_visible(), "modal de pagamento não abriu"
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-20-pagar.png"))
            # investimentos: abas
            pg.goto(BASE + "/investimentos")
            pg.wait_for_load_state("networkidle")
            assert pg.get_by_text("Patrimônio total").is_visible()
            assert pg.get_by_text("Próximos pagamentos").is_visible()
            for n, aba in enumerate(["Ativos", "Proventos", "Importar"], 1):
                atual["tela"] = "/investimentos " + aba
                pg.get_by_role("tab", name=aba).click()
                pg.wait_for_timeout(500)
                assert not pg.locator(".erro").count(), f"investimentos {aba}: erro na tela"
                assert pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), f"investimentos {aba}: rolagem horizontal em {nome_tam}"
                pg.screenshot(path=str(SAIDA / f"{nome_tam}-4{n}-investimentos-{aba.lower()}.png"), full_page=True)
            pg.get_by_role("tab", name="Ativos").click()
            assert pg.get_by_text("sem preço médio").first.is_visible(), "WEGE3 sem histórico deveria pedir preço médio"
            assert pg.get_by_text("Sua carteira hoje").is_visible(), "faixa do mercado ausente"
            linha = pg.locator(".razao-linha:visible, .razao-tabela tbody tr:visible", has_text="HGLG11").first
            if nome_tam == "desktop":
                linha.hover()
                pg.wait_for_timeout(200)
                assert pg.locator(".inspetor").get_by_text("Se vender hoje").first.is_visible(), "painel do ativo não mostra o resumo de venda"
                pg.screenshot(path=str(SAIDA / f"{nome_tam}-44-investimentos-hover.png"))
            linha.click()
            assert pg.get_by_role("dialog").is_visible()
            pg.wait_for_timeout(800)
            assert pg.get_by_text("Preço de equilíbrio").is_visible()
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-45-investimentos-editar.png"), full_page=True)
            pg.keyboard.press("Escape")
            pg.wait_for_timeout(300)
            pg.locator("select").filter(has_text="Todas").first.select_option("Nubank")
            pg.wait_for_timeout(300)
            assert pg.get_by_role("region", name="Resumo em Nubank").is_visible(), "filtro por instituição não aplicou"
            assert pg.get_by_text("30 dias").first.is_visible(), "cartão da instituição sem os períodos"
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-46-investimentos-nubank.png"), full_page=True)
            pg.locator("select").filter(has_text="Todas").first.select_option("todas")
            pg.get_by_role("radio", name="Instituição").click()
            pg.wait_for_timeout(300)
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-47-investimentos-por-instituicao.png"), full_page=True)
            # menu: gaveta no celular/tablet, lateral no computador
            if nome_tam != "desktop":
                pg.goto(BASE + "/")
                pg.wait_for_load_state("networkidle")
                pg.get_by_role("button", name="Abrir menu").click()
                pg.wait_for_timeout(300)
                assert pg.get_by_role("dialog", name="Menu").is_visible(), "gaveta não abriu"
                pg.screenshot(path=str(SAIDA / f"{nome_tam}-70-menu.png"))
                pg.get_by_role("dialog", name="Menu").get_by_role("link", name="Cartões").click()
                pg.wait_for_url("**/cartoes")
                pg.wait_for_timeout(500)
                assert not pg.get_by_role("dialog", name="Menu").count(), "gaveta não fechou ao escolher"
            else:
                assert pg.locator(".menu-lateral").is_visible(), "menu lateral ausente no computador"
            # mês: filtro por situação
            pg.goto(BASE + "/mes")
            pg.wait_for_load_state("networkidle")
            filtros = pg.get_by_role("group", name="Filtrar por situação")
            total_linhas = pg.locator(".razao-linha").count()
            filtros.get_by_role("button", name=re.compile("^Zeradas")).click()
            assert pg.locator(".razao-linha").count() < total_linhas, "filtro não reduziu a lista"
            assert pg.locator(".razao-linha", has_text="Inter Black").is_visible(), "fatura zerada some no filtro Zeradas"
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-70-mes-filtro.png"))
            filtros.get_by_role("button", name=re.compile("^Todas")).click()
            assert pg.locator(".razao-linha").count() == total_linhas
            # mês: atalho para alterar o valor
            pg.locator(".razao-linha", has_text="Neoenergia").first.click()
            pg.get_by_role("button", name="Alterar valor ou vencimento").click()
            assert pg.get_by_label("Valor deste mês").is_visible(), "edição rápida do valor"
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-71-mes-editar-valor.png"))
            pg.keyboard.press("Escape")
            pg.wait_for_timeout(400)
            assert pg.locator(".razao-linha", has_text="Inter Black").get_by_text("Zerada? confirme").is_visible(), "fatura zerada aparece no mês"
            pg.locator(".razao-linha", has_text="Inter Black").click()
            assert pg.get_by_label("Conferi: a fatura veio zerada").is_visible(), "confirmação da fatura zerada"
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-72-mes-fatura-zerada.png"))
            pg.keyboard.press("Escape")
            pg.wait_for_timeout(400)
            # pessoa: extrato mês a mês e quitação
            pg.goto(BASE + "/pessoas/p1")
            pg.wait_for_load_state("networkidle")
            assert pg.get_by_role("heading", name="Mês a mês").is_visible(), "extrato mês a mês da pessoa"
            assert pg.get_by_text("De meses anteriores").is_visible()
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-74-pessoa-extrato.png"), full_page=True)
            # benefícios: treino da semana, ficha, execução com descanso
            pg.goto(BASE + "/beneficios")
            pg.wait_for_load_state("networkidle")
            assert pg.locator(".semana li.hoje").get_by_text("Pernas").is_visible(), "ficha do dia na semana"
            assert pg.get_by_role("heading", name="Séries por grupo na semana").is_visible()
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-80-treino-semana.png"), full_page=True)
            pg.locator(".semana li.hoje").get_by_text("Pernas").click()
            assert pg.get_by_text("Agachamento livre").is_visible(), "exercício da ficha"
            assert pg.locator(".itens-ficha .demo img").first.get_attribute("src").endswith("/0.webp"), "demonstração"
            pg.get_by_role("button", name="Editar Agachamento livre").click()
            assert pg.get_by_role("button", name="Mais uma série").is_visible()
            pg.keyboard.press("Escape")
            pg.wait_for_timeout(300)
            pg.get_by_role("button", name="Adicionar exercício").click()
            pg.get_by_role("dialog").locator(".chips-grupos").get_by_role("button", name="Ombros", exact=True).click()
            assert pg.get_by_role("dialog").get_by_text("Elevação lateral").first.is_visible(), "catálogo por grupo"
            pg.keyboard.press("Escape")
            pg.wait_for_timeout(300)
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-81-treino-ficha.png"), full_page=True)
            pg.get_by_role("button", name="Treinar agora").click()
            assert pg.get_by_text("última vez").first.is_visible(), "mostra a última execução"
            assert pg.get_by_label("Carga da série 1").first.input_value() == "60", "carga pré-preenchida"
            pg.get_by_role("button", name="Série 1 feita").first.click()
            assert pg.get_by_role("timer").is_visible(), "descanso cronometrado"
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-82-treino-execucao.png"))
            pg.get_by_role("button", name="Pular").click()
            pg.get_by_role("button", name="Concluir treino").click()
            pg.wait_for_timeout(800)
            assert pg.get_by_text("Treino salvo").is_visible(), "treino salvo: " + (pg.locator(".erro").first.inner_text() if pg.locator(".erro").count() else pg.locator("main").inner_text()[:300])
            assert pg.get_by_text("Últimos 7 dias").is_visible()
            # personal: conversa, plano proposto e envio de mensagem
            pg.goto(BASE + "/beneficios")
            pg.wait_for_load_state("networkidle")
            pg.get_by_role("tab", name="Personal").click()
            pg.get_by_text("Seu agachamento progrediu bem.").wait_for(timeout=8000)
            assert pg.get_by_role("button", name="Aplicar ao meu treino").is_visible(), "plano para aplicar"
            pg.get_by_role("button", name="Ver a semana").click()
            assert pg.locator(".plano-semana").get_by_text("Agachamento livre 4×6-8 @62,5 kg").is_visible()
            pg.get_by_label("Mensagem para o personal").fill("Posso trocar o leg press?")
            pg.get_by_role("button", name="Enviar").click()
            pg.wait_for_timeout(600)
            assert not pg.get_by_text("Pensando…").count(), "resposta chegou"
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-83-personal.png"), full_page=True)
            # fatura em PDF sem texto (letras como imagem): lida por OCR no navegador
            pdf_img = str(Path(__file__).parent / "fatura-imagem.pdf")  # fatura fictícia, só imagem (sem texto)
            pg.goto(BASE + "/faturas")
            pg.wait_for_load_state("networkidle")
            pg.locator(".importar-auto input[type=file]").set_input_files(pdf_img)
            dlg = pg.get_by_role("dialog")
            dlg.wait_for(timeout=90000)
            pg.wait_for_timeout(500)
            assert dlg.get_by_text("LOJA EXEMPLO").first.is_visible(), "OCR leu o lançamento: " + dlg.inner_text()[:600]
            assert "Inter Black" in dlg.inner_text(), "achou o cartão pelo final"
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-74-fatura-ocr.png"))
            pg.keyboard.press("Escape")
            pg.get_by_role("button", name="Fechar sem salvar").click()
            # faturas: lançamento manual criado sem querer pode ser removido; motivo de não confirmar aparece
            pg.goto(BASE + "/faturas")
            pg.wait_for_load_state("networkidle")
            assert pg.get_by_text("Importar fatura (PDF) — descubro o cartão").is_visible(), "importação com detecção do cartão"
            pg.get_by_role("button", name="Não achou um cartão?").click()
            assert pg.locator(".desativados").get_by_text("Cartão Antigo").is_visible(), "cartão desativado listado nas faturas"
            assert pg.locator(".desativados").get_by_role("button", name="Reativar").is_visible()
            pg.get_by_role("button", name="Lançar à mão").first.click()
            dlg = pg.get_by_role("dialog")
            dlg.get_by_role("button", name="+ Lançamento manual").click()
            assert dlg.get_by_role("button", name="Remover lançamento manual").is_visible(), "botão de remover a linha manual"
            assert dlg.get_by_text("Não há lançamentos para confirmar.").is_visible(), "linha manual vazia é descartada e o motivo aparece"
            dlg.get_by_placeholder("descrição").fill("Pix pão")
            dlg.get_by_label("Total para conferir", exact=False).fill("10,50")
            dlg.get_by_role("button", name="Lançar a diferença", exact=False).click()
            assert dlg.get_by_placeholder("descrição").last.input_value() == "IOF / encargos", "diferença vira lançamento"
            assert not dlg.get_by_text("A soma não bate com o total").count(), "soma bate depois de lançar a diferença"
            dlg.get_by_role("button", name="Remover lançamento manual").last.click()
            dlg.get_by_role("button", name="Remover lançamento manual").click()
            assert dlg.get_by_role("button", name="Remover lançamento manual").count() == 0, "linha removida"
            # editar um lançamento marca como conferido
            dlg.get_by_role("button", name="+ Lançamento manual").click()
            ck = dlg.get_by_label("Conferido").last
            ck.uncheck()
            dlg.get_by_label("Lembrete").last.fill("pão")
            assert ck.is_checked(), "editar marca conferido"
            # divisão: Diego vem marcado; marcador Salão vira 100% do Diego
            dlg.get_by_role("button", name="Editar").last.click()
            ed = pg.get_by_role("dialog").last
            ed.get_by_label("Tipo de divisão").select_option("pct")
            assert ed.get_by_label("Pessoa").first.input_value() == "p1", "Diego marcado por padrão"
            ed.get_by_label("Tipo de divisão").select_option("mario")
            ed.get_by_label("Marcador").select_option("t1")
            assert ed.get_by_label("Tipo de divisão").input_value() == "total", "Salão vira 100% de outra pessoa"
            assert ed.get_by_label("Pessoa").first.input_value() == "p1"
            ed.get_by_role("button", name="Fechar").click()
            pg.wait_for_timeout(300)
            dlg.get_by_role("button", name="Remover lançamento manual").click()
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-73-revisao-motivos.png"))
            pg.mouse.click(5, 300)
            assert dlg.is_visible(), "clique fora não fecha a revisão"
            pg.keyboard.press("Escape")
            assert pg.get_by_text("Fechar e perder o que você editou aqui?").is_visible(), "pede confirmação antes de descartar"
            pg.get_by_role("button", name="Fechar sem salvar").click()
            pg.wait_for_timeout(400)
            # do Mês direto para a fatura do cartão
            pg.goto(BASE + "/mes")
            pg.wait_for_load_state("networkidle")
            pg.locator(".razao-linha", has_text="Itaú Azul").first.click()
            pg.get_by_role("link", name="Abrir a fatura do Itaú Azul").click()
            pg.wait_for_url("**/faturas**")
            pg.get_by_role("dialog").wait_for(timeout=8000)
            assert "faturas" in pg.url, "abriu a fatura a partir do Mês"
            pg.keyboard.press("Escape")
            pg.wait_for_timeout(400)
            # cartões: detalhe com isenção, VIP e benefícios alterados
            pg.goto(BASE + "/cartoes")
            pg.wait_for_load_state("networkidle")
            assert pg.get_by_text("Cartão Antigo").count() == 0, "cartão cancelado não deveria aparecer na lista principal"
            assert pg.get_by_text("Chegou na sala? Use").is_visible(), "qual cartão usar na sala VIP"
            pg.get_by_role("button", name="Ver a ordem completa").click()
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-49-salas-vip.png"), full_page=True)
            pg.locator(".razao-linha", has_text="Itaú Azul").first.click()
            assert pg.get_by_role("dialog").get_by_text("3 de 4", exact=True).is_visible(), "contador de sala VIP"
            assert pg.get_by_text("Sala VIP: 2 acessos por ano").first.is_visible(), "mudança de benefício"
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-50-cartao-detalhe.png"), full_page=True)
            pg.keyboard.press("Escape")
            # milhas: abas
            pg.goto(BASE + "/milhas")
            pg.wait_for_load_state("networkidle")
            # painel por programa (padrão): saldo, grade mês a mês e potencial pela cotação
            assert pg.locator(".painel-prog").get_by_text("160.000").first.is_visible(), "abre no programa de maior saldo"
            pg.locator(".chips-programas button", has_text="Smiles").first.click()
            assert pg.locator(".painel-prog").get_by_text("90.000").first.is_visible(), "saldo do programa"
            assert pg.get_by_text("Mês a mês").is_visible(), "grade mensal"
            assert not pg.get_by_text("Nenhum movimento nesta conta").count(), "movimentos da conta escolhida"
            assert pg.get_by_text("Se vender tudo hoje").is_visible()
            assert not pg.locator(".chips-programas").get_by_text("Latam Pass").count(), "programa desabilitado não aparece"
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-55-milhas-programa.png"), full_page=True)
            pg.get_by_role("button", name="Programas que uso").click()
            assert pg.get_by_role("dialog").get_by_text("Latam Pass").is_visible(), "lista de programas"
            pg.keyboard.press("Escape")
            pg.wait_for_timeout(400)
            pg.get_by_role("tab", name="Visão geral").click()
            assert pg.get_by_text("Pontos de cartão a confirmar").is_visible()
            for n, aba in enumerate(["Vendas", "Emissões"], 1):
                pg.get_by_role("tab", name=aba).click()
                pg.wait_for_timeout(300)
                assert not pg.locator(".erro").count(), f"milhas {aba}: erro na tela"
                assert pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), f"milhas {aba}: rolagem horizontal em {nome_tam}"
                pg.screenshot(path=str(SAIDA / f"{nome_tam}-5{n}-milhas-{aba.lower()}.png"), full_page=True)
            # imposto de renda: abas e botão de copiar
            pg.goto(BASE + "/ir")
            pg.wait_for_load_state("networkidle")
            assert pg.get_by_text("Código 01").first.is_visible(), "bens com código"
            if nome_tam == "desktop":
                ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=BASE)
                pg.get_by_role("button", name="Copiar CNPJ").first.click()
                assert pg.evaluate("navigator.clipboard.readText()") == "33.000.167/0001-01", "copiar CNPJ não copiou"
            for n, aba in enumerate(["Resumo", "Mês a mês", "Renda variável", "Configurar"], 1):
                pg.get_by_role("tab", name=aba).click()
                pg.wait_for_timeout(300)
                assert not pg.locator(".erro").count(), f"IR {aba}: erro na tela"
                assert pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), f"IR {aba}: rolagem horizontal em {nome_tam}"
                pg.screenshot(path=str(SAIDA / f"{nome_tam}-6{n}-ir-{n}.png"), full_page=True)
            # mês do IR com dois vínculos (SEST e SENAT) e total
            pg.get_by_role("tab", name="Mês a mês").click()
            assert pg.locator(".razao-linha").first.get_by_text("recebida em jan").is_visible(), "dezembro do ano anterior entra no IR"
            pg.locator(".razao-linha").nth(1).click()
            dlg = pg.get_by_role("dialog")
            assert dlg.get_by_role("columnheader", name="SENAT").is_visible(), "coluna do segundo vínculo"
            dlg.get_by_label("Salário líquido — SENAT").fill("5.000,00")
            assert dlg.get_by_text("R$ 17.000,00").first.is_visible(), "total soma os vínculos"
            pg.screenshot(path=str(SAIDA / f"{nome_tam}-66-ir-vinculos.png"))
            pg.keyboard.press("Escape")
            pg.get_by_role("button", name="Fechar sem salvar").click()
            # link público
            pg2 = nav.new_context(viewport={"width": w, "height": h}, reduced_motion="reduce").new_page()
            pg2.context.route("https://demo.supabase.co/**", responder)
            pg2.goto(BASE + "/c/token-demo")
            pg2.wait_for_load_state("networkidle")
            assert pg2.get_by_text("Olá, Diego!").is_visible()
            pg2.screenshot(path=str(SAIDA / f"{nome_tam}-30-link-diego.png"), full_page=True)
            pg2.get_by_role("button", name=re.compile("Conferido, pagar")).click()
            codigo = pg2.get_by_label("Código Pix copia e cola")
            codigo.wait_for()
            assert codigo.input_value().startswith("000201") and "br.gov.bcb.pix" in codigo.input_value(), "código Pix inválido"
            pg2.get_by_text("O Mario foi avisado").wait_for(timeout=5000)  # a resposta do aviso chega depois do código Pix
            pg2.wait_for_selector(".pub-qr img")
            pg2.screenshot(path=str(SAIDA / f"{nome_tam}-31-link-pagar.png"), full_page=True)
            ctx.close()
        nav.close()
    erros = [e for e in erros if "favicon" not in e and "manifest" not in e.lower()]
    if erros:
        print("ERROS DE CONSOLE:\n" + "\n".join(erros))
        sys.exit(1)
    print(f"OK — {len(list(SAIDA.glob('*.png')))} prints em {SAIDA}")


if __name__ == "__main__":
    main()
