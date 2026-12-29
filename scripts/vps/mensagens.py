"""Modelos de mensagem e tipos de lembrete — genérico, configurável, sem motor no envio.

SOL-20261229-29/30 (29/12/2026). Três decisões que valem para qualquer escala:

1. O MODELO é texto com variáveis entre chaves. No envio o sistema APENAS preenche as variáveis
   com os dados da escala; o motor (LiteLLM) só é chamado na EDIÇÃO, para sugerir um modelo que o
   dono revisa e salva. Uma mensagem enviada nunca depende de uma resposta do motor.
2. Variável desconhecida é ERRO, nunca texto literal: `{nme}` com erro de digitação não chega a
   ninguém. A lista fechada está em VARIAVEIS.
3. Horário só aparece quando existe no cadastro (`escala.horarios`). A linha que usa `{horario}`
   some quando o turno não tem horário — o sistema não inventa horário.

Só biblioteca padrão (a VPS roda Python 3.12 sem dependências).
"""
import copy
import datetime as dt
import json
import os
import re

AQUI = os.path.dirname(os.path.abspath(__file__))

VARIAVEIS = {
    "nome": "como a pessoa gosta de ser chamada",
    "escala": "título da escala",
    "dia": "dia da semana do turno (ex.: sábado)",
    "data": "data do turno (DD/MM/AAAA)",
    "turno": "nome do turno (ex.: Noite, Ensaio)",
    "horario": "horário do turno, quando cadastrado — a linha some se não houver",
    "periodo": "período coberto (ex.: de 04/01/2027 a 10/01/2027)",
    "turnos": "lista dos turnos da pessoa no período, um por linha",
    "funcao": "função ou responsabilidade da pessoa",
    "link": "endereço do site da escala",
    "mudancas": "lista das alterações nos turnos futuros comunicados",
}
OPCIONAIS = {"horario", "funcao"}  # linha com variável opcional vazia é omitida
COBERTURAS = {"semana", "turno", "alteracao"}
TAMANHOS = {"curto": 350, "medio": 700, "longo": 1200}
LIMITE_TEXTO = 2000
LIMITE_HISTORICO = 20
DIAS = ["segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado", "domingo"]
DIAS_CURTO = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"]
ROTULO_TIPO = {"MANHA": "Manhã", "TARDE": "Tarde", "NOITE": "Noite"}
_TOKEN = re.compile(r"\{([^{}]*)\}")


def _carregar_aprovados():
    with open(os.path.join(AQUI, "modelos-aprovados.json"), encoding="utf-8") as arquivo:
        return json.load(arquivo)["modelos"]


MODELOS_APROVADOS = _carregar_aprovados()


class ModeloInvalido(ValueError):
    """Modelo com variável desconhecida, chave solta ou tamanho fora do limite."""

    def __init__(self, erros):
        super().__init__("; ".join(erros))
        self.erros = list(erros)


# ── Validação do texto ────────────────────────────────────────────────────────────────────────────

def variaveis_do_texto(texto):
    return [m.group(1) for m in _TOKEN.finditer(texto or "")]


def erros_do_texto(texto, cobertura=None):
    """Lista de problemas em linguagem simples (vazia = modelo válido)."""
    erros = []
    if not isinstance(texto, str) or not texto.strip():
        return ["o modelo está vazio"]
    if len(texto) > LIMITE_TEXTO:
        erros.append(f"o modelo passa de {LIMITE_TEXTO} caracteres")
    desconhecidas = sorted({v for v in variaveis_do_texto(texto) if v not in VARIAVEIS})
    if desconhecidas:
        erros.append("variável desconhecida: " + ", ".join("{" + v + "}" for v in desconhecidas))
    if re.search(r"[{}]", _TOKEN.sub("", texto)):
        erros.append("há chave { ou } sem par")
    usadas = set(variaveis_do_texto(texto))
    if cobertura == "semana" and "turnos" not in usadas:
        erros.append("o resumo semanal precisa de {turnos}")
    if cobertura == "turno" and not usadas & {"data", "turnos"}:
        erros.append("o lembrete precisa de {data} ou {turnos}")
    if cobertura == "alteracao" and "mudancas" not in usadas:
        erros.append("o aviso de alteração precisa de {mudancas}")
    return erros


def validar_texto(texto, cobertura=None):
    erros = erros_do_texto(texto, cobertura)
    if erros:
        raise ModeloInvalido(erros)
    return texto


# ── Preenchimento ─────────────────────────────────────────────────────────────────────────────────

def rotulo_humano(turno):
    """"ENSAIO" → "Ensaio"; "MANHA" → "Manhã"; rótulo já escrito pelo dono fica como está,
    só com a inicial maiúscula. Tipo de culto não vai em caixa alta (ajuste aceito em 29/12)."""
    bruto = (turno or {}).get("rotulo") or ROTULO_TIPO.get((turno or {}).get("tipo")) or (turno or {}).get("tipo") or ""
    bruto = str(bruto).strip()
    if bruto.isupper():
        bruto = bruto.lower()
    return bruto[:1].upper() + bruto[1:]


def horario_do_turno(turno, horarios):
    horarios = horarios or {}
    for chave in ((turno or {}).get("rotulo"), (turno or {}).get("tipo"), (turno or {}).get("turno")):
        if chave and isinstance(horarios.get(chave), str) and horarios[chave].strip():
            return horarios[chave].strip()
    return ""


def data_br(data_iso):
    return dt.date.fromisoformat(data_iso).strftime("%d/%m/%Y")


def linha_do_turno(turno, horarios, com_funcao=False):
    d = dt.date.fromisoformat(turno["data"])
    linha = f"• {DIAS_CURTO[d.weekday()]}, {data_br(turno['data'])} — {rotulo_humano(turno)}"
    hora = horario_do_turno(turno, horarios)
    if hora:
        linha += f" às {hora}"
    if com_funcao and turno.get("funcao"):
        linha += f" — {turno['funcao']}"
    return linha


def contexto(pessoa_nome, escala_titulo, turnos, inicio, fim, link, horarios=None, com_funcao=False, mudancas=""):
    """Variáveis de UMA pessoa. `turnos` = lista de {data, tipo, rotulo?, funcao?} ordenada."""
    if not turnos:
        raise ValueError("pessoa sem turno no período")
    primeiro = turnos[0]
    d = dt.date.fromisoformat(primeiro["data"])
    mesmo_dia = [t for t in turnos if t["data"] == primeiro["data"]]
    horas = [h for h in (horario_do_turno(t, horarios) for t in mesmo_dia) if h]
    funcoes = list(dict.fromkeys(t.get("funcao") for t in turnos if t.get("funcao")))
    periodo = (f"de {data_br(inicio)} a {data_br(fim)}" if inicio != fim else data_br(inicio))
    return {
        "nome": pessoa_nome or "",
        "escala": escala_titulo or "",
        "dia": DIAS[d.weekday()],
        "data": data_br(primeiro["data"]),
        "turno": ", ".join(dict.fromkeys(rotulo_humano(t) for t in mesmo_dia)),
        "horario": " e ".join(dict.fromkeys(horas)),
        "periodo": periodo,
        "turnos": "\n".join(linha_do_turno(t, horarios, com_funcao) for t in turnos),
        "funcao": ", ".join(funcoes),
        "link": link or "",
        "mudancas": mudancas or "",
    }


def preencher(texto, valores):
    """Só substitui variáveis. Linha com variável OPCIONAL vazia é omitida inteira."""
    validar_texto(texto)
    saida = []
    for linha in texto.split("\n"):
        usadas = variaveis_do_texto(linha)
        if any(v in OPCIONAIS and not str(valores.get(v) or "").strip() for v in usadas):
            continue
        saida.append(_TOKEN.sub(lambda m: str(valores.get(m.group(1), "")), linha))
    return "\n".join(saida)


# ── Tipos de lembrete ─────────────────────────────────────────────────────────────────────────────

def _modelo_de(id_aprovado, objetivo):
    return {"texto": MODELOS_APROVADOS[id_aprovado]["texto"], "objetivo": objetivo, "tamanho": "medio",
            "padrao": id_aprovado, "versao": 1, "historico": []}


def lembretes_padrao(pacote="neutro"):
    """Os dois lembretes iniciais. `pacote` = "igreja" (porteiros) ou "neutro" (qualquer equipe)."""
    return [
        {"id": "semanal", "nome": "Resumo semanal", "ativo": True, "cobertura": "semana",
         "dias": [1], "antecedencia": 0, "hora": "08:00",
         "modelo": _modelo_de(f"{pacote}-semanal-v1", "Resumo da semana com os dias de cada pessoa")},
        {"id": "vespera", "nome": "Lembrete de véspera", "ativo": True, "cobertura": "turno",
         "dias": [], "antecedencia": 1, "hora": "18:00",
         "modelo": _modelo_de(f"{pacote}-vespera-v1", "Lembrete no dia anterior ao turno")},
        {"id": "alteracao", "nome": "Aviso de alteração", "ativo": False, "cobertura": "alteracao",
         "dias": [1], "antecedencia": 0, "hora": "09:00",
         "modelo": _modelo_de(f"{pacote}-alteracao-v1", "Avisar somente mudanças nos turnos futuros de cada pessoa")},
    ]


def lembrete_alteracao_padrao(pacote="neutro", lembretes_existentes=()):
    """Cria um aviso de alteração desligado, sem repetir identificadores existentes."""
    existentes = {item.get("id") for item in lembretes_existentes if isinstance(item, dict)}
    n = 1
    identificador = "alteracao"
    while identificador in existentes:
        n += 1
        identificador = f"alteracao-{n}"
    base = lembretes_padrao(pacote)[2]
    return {**base, "id": identificador}


def _hora_valida(hora):
    return isinstance(hora, str) and re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", hora)


def erros_do_lembrete(lembrete):
    erros = []
    if not isinstance(lembrete, dict):
        return ["lembrete inválido"]
    if not isinstance(lembrete.get("id"), str) or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,39}", lembrete["id"]):
        erros.append("identificador do lembrete inválido")
    if not isinstance(lembrete.get("nome"), str) or not lembrete["nome"].strip() or len(lembrete["nome"]) > 80:
        erros.append("nome do lembrete inválido")
    if type(lembrete.get("ativo")) is not bool:
        erros.append("ligado/desligado inválido")
    cobertura = lembrete.get("cobertura")
    if cobertura not in COBERTURAS:
        erros.append("tipo do lembrete inválido")
    dias = lembrete.get("dias")
    if not isinstance(dias, list) or any(type(d) is not int or not 1 <= d <= 7 for d in dias) or len(set(dias)) != len(dias):
        erros.append("dias da semana inválidos")
    elif cobertura == "semana" and not dias:
        erros.append("escolha ao menos um dia para o resumo")
    if type(lembrete.get("antecedencia")) is not int or not 0 <= lembrete["antecedencia"] <= 14:
        erros.append("antecedência deve ficar entre 0 e 14 dias")
    if not _hora_valida(lembrete.get("hora")):
        erros.append("horário inválido (use HH:MM)")
    modelo = lembrete.get("modelo")
    if not isinstance(modelo, dict):
        erros.append("modelo ausente")
    else:
        erros += erros_do_texto(modelo.get("texto"), cobertura)
        if not isinstance(modelo.get("objetivo"), str) or len(modelo["objetivo"]) > 1000:
            erros.append("objetivo inválido")
        if modelo.get("tamanho") not in TAMANHOS:
            erros.append("tamanho inválido")
        if modelo.get("padrao") is not None and modelo["padrao"] not in MODELOS_APROVADOS:
            erros.append("modelo aprovado desconhecido")
        if type(modelo.get("versao")) is not int or modelo["versao"] < 1:
            erros.append("versão do modelo inválida")
        hist = modelo.get("historico")
        if not isinstance(hist, list) or len(hist) > LIMITE_HISTORICO or not all(
                isinstance(h, dict) and isinstance(h.get("texto"), str) and type(h.get("versao")) is int for h in hist):
            erros.append("histórico do modelo inválido")
    return erros


def validar_lembretes(lembretes):
    if not isinstance(lembretes, list) or len(lembretes) > 12:
        raise ModeloInvalido(["lista de lembretes inválida"])
    erros, vistos = [], set()
    for lem in lembretes:
        erros += erros_do_lembrete(lem)
        lid = lem.get("id") if isinstance(lem, dict) else None
        if lid in vistos:
            erros.append("dois lembretes com o mesmo identificador")
        vistos.add(lid)
    if erros:
        raise ModeloInvalido(erros)
    return lembretes


def validar_horarios(horarios):
    if not isinstance(horarios, dict) or len(horarios) > 30:
        raise ModeloInvalido(["horários dos turnos inválidos"])
    for chave, valor in horarios.items():
        if not isinstance(chave, str) or not chave.strip() or not (valor == "" or _hora_valida(valor)):
            raise ModeloInvalido(["horário de turno inválido (use HH:MM)"])
    return horarios


def conferir_alteracao_de_modelo(antigo, novo):
    """Troca de texto só vale com versão +1 e o texto anterior guardado no histórico (para voltar).
    É o rastro da AÇÃO do dono: o motor nunca salva, e sem histórico não há como desfazer."""
    if not isinstance(antigo, dict) or not isinstance(novo, dict):
        return
    if antigo.get("texto") == novo.get("texto"):
        if novo.get("versao") != antigo.get("versao"):
            raise ModeloInvalido(["versão do modelo mudou sem mudança de texto"])
        if (novo.get("historico") or []) != (antigo.get("historico") or []):
            raise ModeloInvalido(["histórico do modelo foi reescrito"])  # achado A3 da auditoria R5
        return
    if novo.get("versao") != antigo.get("versao", 0) + 1:
        raise ModeloInvalido(["alteração de modelo sem nova versão"])
    hist = novo.get("historico") or []
    if not hist or hist[-1].get("texto") != antigo.get("texto") or hist[-1].get("versao") != antigo.get("versao"):
        raise ModeloInvalido(["alteração de modelo sem guardar o texto anterior no histórico"])
    esperado = (antigo.get("historico") or []) + [hist[-1]]
    if hist != esperado[-LIMITE_HISTORICO:]:
        raise ModeloInvalido(["histórico do modelo foi reescrito"])


def normalizar_escala(escala):
    """Escala gravada no formato R3 (`modelo` + `agenda`) ganha `lembretes` e `horarios`.
    A escala publicada (porteiros) recebe o formato aprovado da igreja; as demais, o neutro com o
    texto antigo preservado no histórico."""
    e = copy.deepcopy(escala)
    if "lembretes" not in e:
        pacote = "igreja" if e.get("origem") == "publicada" else "neutro"
        lembretes = lembretes_padrao(pacote)
        antigo = e.get("modelo")
        if pacote == "neutro" and isinstance(antigo, str) and antigo.strip():
            # Texto antigo inválido segue inválido: a validação recusa em voz alta, em vez de o
            # modelo do dono ser trocado em silêncio pelo padrão.
            convertido = antigo.replace("{tratamento}", "{nome}").replace("{funcoes}", "{funcao}")
            lembretes[0]["modelo"].update({"texto": convertido, "padrao": None})
        agenda = e.get("agenda") or {}
        if isinstance(agenda.get("dia"), int) and 1 <= agenda["dia"] <= 7:
            lembretes[0]["dias"] = [agenda["dia"]]
        if _hora_valida(agenda.get("hora")):
            lembretes[0]["hora"] = agenda["hora"]
        e["lembretes"] = lembretes
    elif isinstance(e.get("lembretes"), list) and not any(
            isinstance(item, dict) and item.get("cobertura") == "alteracao" for item in e["lembretes"]):
        # R5 já tinha lembretes personalizados. Acrescenta o novo tipo desligado uma única vez,
        # preservando o estado e o histórico dos modelos que já estavam salvos.
        pacote = "igreja" if e.get("origem") == "publicada" else "neutro"
        e["lembretes"] = [*e["lembretes"], lembrete_alteracao_padrao(pacote, e["lembretes"])]
    e.setdefault("horarios", {})
    e.pop("modelo", None)
    e.pop("agenda", None)
    return e


def normalizar_banco(banco):
    if not isinstance(banco, dict) or banco.get("versao") not in (1, 2):
        return banco
    novo = copy.deepcopy(banco)
    novo["versao"] = 2
    novo["escalas"] = [normalizar_escala(e) if isinstance(e, dict) else e for e in banco.get("escalas", [])]
    return novo


# ── Agenda ────────────────────────────────────────────────────────────────────────────────────────

JANELA_MINUTOS = 180  # passou disso sem enviar (VPS fora do ar), não manda mais: aviso tardio confunde


def vencimento(lembrete, agora):
    """Se o lembrete vence em `agora` (datetime no fuso de São Paulo), devolve (referência, início,
    fim) do período coberto; senão None. Resumo: do dia do envio ao domingo. Turno: o dia que fica
    `antecedencia` dias à frente."""
    if not lembrete.get("ativo"):
        return None
    if lembrete.get("cobertura") == "alteracao":
        return None  # processado pelo detector de publicação, nunca pelo relógio de lembretes
    h, m = map(int, lembrete["hora"].split(":"))
    marcado = agora.replace(hour=h, minute=m, second=0, microsecond=0)
    if not (marcado <= agora < marcado + dt.timedelta(minutes=JANELA_MINUTOS)):
        return None
    hoje = agora.date()
    if lembrete["cobertura"] == "semana":
        if hoje.isoweekday() not in lembrete["dias"]:
            return None
        fim = hoje + dt.timedelta(days=7 - hoje.isoweekday())
        return hoje.isoformat(), hoje.isoformat(), fim.isoformat()
    alvo = hoje + dt.timedelta(days=lembrete["antecedencia"])
    if lembrete["dias"] and alvo.isoweekday() not in lembrete["dias"]:
        return None
    return alvo.isoformat(), alvo.isoformat(), alvo.isoformat()


def periodo_de(lembrete, data_iso):
    """Período que o lembrete cobriria se disparasse em `data_iso` (para prévia e teste)."""
    d = dt.date.fromisoformat(data_iso)
    if lembrete["cobertura"] == "semana":
        return d.isoformat(), d.isoformat(), (d + dt.timedelta(days=7 - d.isoweekday())).isoformat()
    alvo = d + dt.timedelta(days=lembrete["antecedencia"])
    return alvo.isoformat(), alvo.isoformat(), alvo.isoformat()
