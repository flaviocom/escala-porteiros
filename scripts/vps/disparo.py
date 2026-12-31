#!/usr/bin/env python3
"""DISPARO AGENDADO DOS LEMBRETES — um único caminho de envio para todas as escalas privadas.

SOL-20261229-29/30 (29/12/2026). O agendador (cron, a cada 2 min) chama `--agendado`; este
script decide sozinho quais lembretes vencem agora (dia, hora e antecedência vêm do cadastro, que
o dono edita na tela) e só envia se o ENVIO GERAL estiver LIGADO. Desligado, ele apenas registra
QUANTOS avisos sairiam — sem nome, sem telefone, sem mensagem no log.

Travas, todas obrigatórias para um envio aos irmãos:
  · ENVIO GERAL LIGADO = arquivo `ENVIO_GERAL_LIGADO` presente E `STOP` ausente. O único comando
    que mexe nos dois é `--envio-geral ligar|desligar` (ligar exige `--confirmo LIGAR`);
  · escala de teste nunca envia; pessoa inativa, bloqueada ou com telefone nos bloqueios fica fora;
  · remetente conferido (instância aberta e número dono terminando no sufixo do `.env`, e esse
    número precisa constar nos bloqueios: ninguém recebe aviso do próprio remetente);
  · registro idempotente por escala + lembrete + data de referência + pessoa (nunca duas vezes);
  · trava de execução (dois crons sobrepostos não enviam em dobro);
  · janela de 3 h depois do horário marcado: VPS que volta tarde não manda aviso atrasado.

MODO DE TESTE (`--teste`): manda UMA mensagem marcada [TESTE] exclusivamente para o número dono da
instância definida em `TESTE_INSTANCIA_DESTINO` (final 2614, o do dono), saindo do remetente de
sempre. Funciona com o envio geral desligado. Cada teste tem uma chave própria no registro de
testes: se a execução for retomada, NÃO reenvia (reservado sem desfecho conta como já tentado).

Sem motor aqui: o texto é o modelo salvo com as variáveis preenchidas.
"""
import argparse
import datetime as dt
import hashlib
import json
import os
import tempfile
import sys
import time
import urllib.request

try:
    from scripts.vps import avisos_whatsapp as aw
    from scripts.vps import divulgacao
    from scripts.vps import escalas
    from scripts.vps import mensagens as msg
except ModuleNotFoundError:
    import avisos_whatsapp as aw
    import divulgacao
    import escalas
    import mensagens as msg

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

AQUI = os.path.dirname(os.path.abspath(__file__))
FINAL_TESTE = "2614"  # o dono confirmou às 09:11 de 29/12/2026: testes vão para o final 2614
# SOL-20261230-35 (30/12/2026, adendo das 15:19): TODA mensagem de teste começa com este aviso explícito.
AVISO_TESTE = "*TESTE — esta é uma mensagem de teste. Você pode desconsiderar.*\n\n"
CONFIRMACAO_LIGAR = "LIGAR"
MINUTOS_ESTABILIDADE_ALTERACAO = 5
HORA_INICIO_ENVIO = "06:00"
HORA_FIM_ENVIO = "22:00"


class Recusado(Exception):
    pass


# ── Interruptor do envio geral ────────────────────────────────────────────────────────────────────

def caminhos(raiz):
    return {"stop": os.path.join(raiz, "STOP"), "ligado": os.path.join(raiz, "ENVIO_GERAL_LIGADO"),
            "banco": os.path.join(raiz, "escalas.json"), "bloqueios": os.path.join(raiz, "bloqueios.json"),
            "env": os.path.join(raiz, ".env"), "registro": os.path.join(raiz, "registro-escalas.jsonl"),
            "testes": os.path.join(raiz, "registro-testes.jsonl"), "agenda": os.path.join(raiz, "agenda.jsonl"),
            "divulgacao": os.path.join(raiz, "registro-divulgacao.jsonl")}


def envio_geral(raiz):
    c = caminhos(raiz)
    ligado = os.path.exists(c["ligado"]) and not os.path.exists(c["stop"])
    return {"ligado": ligado, "stop": os.path.exists(c["stop"]), "marcador": os.path.exists(c["ligado"])}


def alternar(raiz, acao, confirmo=None, agora=None):
    c = caminhos(raiz)
    if acao == "desligar":
        with open(c["stop"], "a", encoding="utf-8"):
            pass
        if os.path.exists(c["ligado"]):
            os.remove(c["ligado"])
    elif acao == "ligar":
        if confirmo != CONFIRMACAO_LIGAR:
            raise Recusado(f"para ligar o envio aos irmãos repita com --confirmo {CONFIRMACAO_LIGAR} (decisão do dono, SOL-20261228-15)")
        momento = aw.hoje_sao_paulo(agora).isoformat(timespec="seconds")
        with open(c["ligado"], "w", encoding="utf-8") as f:
            f.write(json.dumps({"ligadoEm": momento}) + "\n")
        if os.path.exists(c["stop"]):
            os.remove(c["stop"])
    return envio_geral(raiz)


# ── Carga ─────────────────────────────────────────────────────────────────────────────────────────

def carregar(raiz, ambiente):
    c = caminhos(raiz)
    bloqueios = escalas.carregar_bloqueios_verificados(c["bloqueios"], ambiente.get("ESCALAS_BLOQUEIOS_SHA256"))
    with open(c["banco"], encoding="utf-8") as f:
        banco = escalas.validar(msg.normalizar_banco(json.load(f)), bloqueios)
    return banco, bloqueios


def vencidos(banco, agora):
    """[(escala, lembrete, referencia, inicio, fim)] de todos os lembretes ligados que vencem agora."""
    saida = []
    for escala in banco["escalas"]:
        if escala["teste"]:
            continue
        for lem in escala["lembretes"]:
            if lem.get("cobertura") == "alteracao":
                continue
            v = msg.vencimento(lem, agora)
            if v:
                saida.append((escala, lem, *v))
    return saida


def chave(escala, lembrete, referencia, pessoa_id):
    return f"lembrete:{escala['id']}:{lembrete['id']}:{referencia}:{pessoa_id}"


def _anotar_agenda(raiz, evento):
    with open(caminhos(raiz)["agenda"], "a", encoding="utf-8") as f:
        f.write(json.dumps(evento, ensure_ascii=False) + "\n")


def _turno_normalizado(turno):
    if not isinstance(turno, dict):
        raise Recusado("turno inválido no registro privado")
    data, tipo = turno.get("data"), turno.get("tipo")
    funcao = turno.get("funcao") or ""
    if not isinstance(data, str) or not isinstance(tipo, str) or not tipo.strip() or not isinstance(funcao, str):
        raise Recusado("turno inválido no registro privado")
    try:
        if dt.date.fromisoformat(data).isoformat() != data:
            raise ValueError
    except ValueError:
        raise Recusado("turno inválido no registro privado") from None
    return {"data": data, "tipo": tipo, "funcao": funcao}


def _chave_turno(turno):
    t = _turno_normalizado(turno)
    return t["data"], t["tipo"], t["funcao"]


def registrar_conhecimento(caminho, chave_envio, escala_id, pessoa_id, janela_inicio, janela_fim,
                           turnos, origem="backfill", tipo_aviso="semana", base_key=None,
                           base_por_pessoa=None):
    """Grava uma janela que foi comunicada com sucesso no JSONL privado.

    Serve ao backfill de recibos já conferidos e aos testes operacionais. O evento conserva a chave
    original, usa origem=backfill para auditoria e não conta como um novo envio. Parâmetros privados
    são somente escalaId/pessoaId e turnos {data,tipo,funcao}, sem telefone, nome ou texto.
    """
    try:
        inicio, fim = dt.date.fromisoformat(janela_inicio), dt.date.fromisoformat(janela_fim)
        if inicio.isoformat() != janela_inicio or fim.isoformat() != janela_fim or inicio > fim:
            raise ValueError
        itens = [_turno_normalizado(t) for t in turnos]
        if any(not janela_inicio <= t["data"] <= janela_fim for t in itens):
            raise ValueError
    except (TypeError, ValueError):
        raise Recusado("janela de turnos inválida para registrar") from None
    registro = aw.Registro(caminho)
    # Migração pode anexar a evidência a uma chave legada. Uma segunda importação da mesma chave
    # já enriquecida é idempotente.
    if os.path.exists(caminho):
        with open(caminho, encoding="utf-8") as arquivo:
            for linha in arquivo:
                try:
                    evento = json.loads(linha)
                except json.JSONDecodeError:
                    raise Recusado("registro privado inválido; alteração suspensa") from None
                if evento.get("chave") == chave_envio and evento.get("estado") == "enviado" and "janela" in evento:
                    return False
    registro.anotar(chave_envio, "enviado", escalaId=escala_id, pessoaId=pessoa_id,
                    janela=[janela_inicio, janela_fim], turnos=itens, modo="janela", origem=origem,
                    tipoAviso=tipo_aviso, baseKey=base_key or f"base:{escala_id}:{tipo_aviso}:{janela_inicio}:{janela_fim}",
                    basePorPessoa=base_por_pessoa or {pessoa_id: itens})
    return True


def conhecimento_por_pessoa(caminho, escala_id):
    """Reconstrói a última escala que cada pessoa recebeu, aplicando janelas sobrepostas em ordem."""
    conhecidos = {}
    if not os.path.exists(caminho):
        return conhecidos
    try:
        with open(caminho, encoding="utf-8") as arquivo:
            for linha in arquivo:
                if not linha.strip():
                    continue
                try:
                    evento = json.loads(linha)
                except json.JSONDecodeError:
                    raise Recusado("registro privado inválido; alteração suspensa") from None
                # `absorvido` (SOL-20261230-35) conta como conhecimento, mas NÃO como janela comunicada.
                if (evento.get("estado") not in ("enviado", "absorvido") or evento.get("escalaId") != escala_id
                        or not evento.get("pessoaId") or not isinstance(evento.get("janela"), list)
                        or len(evento["janela"]) != 2 or not isinstance(evento.get("turnos"), list)):
                    continue  # registros antigos por chave não provam o conteúdo comunicado
                inicio, fim = evento["janela"]
                for d in (inicio, fim):
                    if not isinstance(d, str) or dt.date.fromisoformat(d).isoformat() != d:
                        raise Recusado("janela inválida no registro privado; alteração suspensa")
                turnos = [_turno_normalizado(t) for t in evento["turnos"]]
                removidos = [_turno_normalizado(t) for t in evento.get("removidos", [])]
                if any(not inicio <= t["data"] <= fim for t in turnos + removidos):
                    raise Recusado("turno fora da janela no registro privado; alteração suspensa")
                pessoa = evento["pessoaId"]
                atuais = conhecidos.setdefault(pessoa, {})
                if evento.get("modo", "janela") == "janela":
                    for chave_turno in list(atuais):
                        if inicio <= chave_turno[0] <= fim:
                            del atuais[chave_turno]
                elif evento.get("modo") != "delta":
                    raise Recusado("modo inválido no registro privado; alteração suspensa")
                for t in removidos:
                    atuais.pop(_chave_turno(t), None)
                atuais.update({_chave_turno(t): t for t in turnos})
    except OSError:
        raise Recusado("registro privado indisponível; alteração suspensa") from None
    return {p: sorted(turnos.values(), key=_chave_turno) for p, turnos in conhecidos.items()}


def janelas_comunicadas(caminho, escala_id):
    """Janelas semanais/véspera com ao menos um envio confirmado, mais a base da escala à época."""
    if not os.path.exists(caminho):
        return []
    saida, vistos, confirmados, confirmacoes = [], set(), {}, {}
    try:
        with open(caminho, encoding="utf-8") as arquivo:
            for linha in arquivo:
                if not linha.strip():
                    continue
                evento = json.loads(linha)
                if (evento.get("estado") != "enviado" or evento.get("escalaId") != escala_id
                        or evento.get("tipoAviso") not in ("semana", "turno", "mensal")):
                    continue
                janela = evento.get("janela")
                if not isinstance(janela, list) or len(janela) != 2:
                    continue
                for dia in janela:
                    if not isinstance(dia, str) or dt.date.fromisoformat(dia).isoformat() != dia:
                        raise Recusado("janela inválida no registro privado; alteração suspensa")
                identificador = evento.get("baseKey") or f"{evento.get('tipoAviso')}:{janela[0]}:{janela[1]}"
                if identificador in vistos:
                    if evento.get("pessoaId"):
                        confirmados.setdefault(evento["pessoaId"], set()).add(identificador)
                        confirmacoes.setdefault(evento["pessoaId"], []).append(janela)
                    continue
                vistos.add(identificador)
                if evento.get("pessoaId"):
                    confirmados.setdefault(evento["pessoaId"], set()).add(identificador)
                    confirmacoes.setdefault(evento["pessoaId"], []).append(janela)
                base = evento.get("basePorPessoa")
                if not isinstance(base, dict):
                    base = {evento.get("pessoaId"): evento.get("turnos", [])}
                saida.append({"chave": identificador, "janela": janela, "porPessoa": base,
                              "tipoAviso": evento.get("tipoAviso"), "confirmados": confirmados,
                              "confirmacoes": confirmacoes})
    except (OSError, json.JSONDecodeError, TypeError, ValueError):
        raise Recusado("registro privado inválido; alteração suspensa") from None
    return saida


def calcular_mudancas(conhecidos, atuais):
    """Classifica inclusões, trocas de data/turno e saídas por identidade de turno."""
    antes = {_chave_turno(t): _turno_normalizado(t) for t in conhecidos}
    depois = {_chave_turno(t): _turno_normalizado(t) for t in atuais}
    removidos = [antes[k] for k in sorted(antes.keys() - depois.keys())]
    adicionados = [depois[k] for k in sorted(depois.keys() - antes.keys())]
    alterados = []
    # Pareia alterações exatas de data e tipo quando só a função mudou primeiro, depois turno no
    # mesmo dia e, por fim, o mesmo tipo/função em outra data. Ambiguidades permanecem entrada/saída.
    for predicado in (
        lambda a, b: a["data"] == b["data"] and a["tipo"] == b["tipo"],
        lambda a, b: a["data"] == b["data"],
        lambda a, b: a["tipo"] == b["tipo"] and a["funcao"] == b["funcao"],
    ):
        usados_a, usados_d = set(), set()
        for ia, a in enumerate(removidos):
            for idp, d in enumerate(adicionados):
                if ia not in usados_a and idp not in usados_d and predicado(a, d):
                    alterados.append({"antes": a, "depois": d})
                    usados_a.add(ia)
                    usados_d.add(idp)
                    break
        removidos = [t for i, t in enumerate(removidos) if i not in usados_a]
        adicionados = [t for i, t in enumerate(adicionados) if i not in usados_d]
    return {"adicionados": adicionados, "alterados": alterados, "removidos": removidos}


def turnos_futuros(turnos, agora, horarios):
    """Mantém datas futuras e turnos de hoje ainda não iniciados no horário de São Paulo.

    Se não houver hora configurada, MANHA/TARDE/NOITE começam às 09:00/12:00/18:00. Turnos de
    hoje com tipo desconhecido e sem hora explícita ficam fora, pois não há prova de que sejam futuros.
    """
    cortes = {"MANHA": "09:00", "MANHÃ": "09:00", "TARDE": "12:00", "NOITE": "18:00"}
    saida = []
    for turno in turnos:
        t = _turno_normalizado(turno)
        data = dt.date.fromisoformat(t["data"])
        if data > agora.date():
            saida.append(t)
            continue
        if data < agora.date():
            continue
        hora = (horarios or {}).get(t["tipo"]) or cortes.get(t["tipo"].upper())
        if hora:
            h, m = map(int, hora.split(":"))
            inicio = agora.replace(hour=h, minute=m, second=0, microsecond=0)
            if agora < inicio:
                saida.append(t)
    return saida


class _RegistroComConhecimento:
    """Mantém a idempotência e grava a fotografia no mesmo append do resultado enviado."""
    def __init__(self, caminho, avisos):
        self.legado = escalas._RegistroSemDadosPessoais(caminho)
        self.registro = aw.Registro(caminho)
        self.avisos = {a["chave"]: a for a in avisos}
        self.bases_escritas = set()

    def situacao(self, chave_envio):
        return self.legado.situacao(chave_envio)

    def anotar(self, chave_envio, estado, **extra):
        permitidos = {k: extra[k] for k in ("hash", "http", "tentativas", "id") if k in extra}
        aviso = self.avisos.get(chave_envio)
        if estado == "enviado" and aviso:
            permitidos.update({"escalaId": aviso["escalaId"], "pessoaId": aviso["pessoaId"],
                               "janela": aviso["janela"], "turnos": aviso["turnos"],
                               "modo": aviso.get("modo", "janela"),
                               "origem": aviso.get("origem", "lembrete"),
                               "tipoAviso": aviso.get("tipoAviso", "semana")})
            if aviso.get("baseKey"):
                permitidos["baseKey"] = aviso["baseKey"]
                if aviso.get("basePorPessoa") is not None and aviso["baseKey"] not in self.bases_escritas:
                    permitidos["basePorPessoa"] = aviso["basePorPessoa"]
                    self.bases_escritas.add(aviso["baseKey"])
            if aviso.get("removidos"):
                permitidos["removidos"] = aviso["removidos"]
            if aviso.get("comunicadoEm"):
                permitidos["comunicadoEm"] = aviso["comunicadoEm"]
        self.registro.anotar(chave_envio, estado, **permitidos)


def _salvar_pendentes(caminho, dados):
    pasta = os.path.dirname(caminho)
    fd, temporario = tempfile.mkstemp(prefix=".alteracoes-", suffix=".tmp", dir=pasta)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as arquivo:
            json.dump(dados, arquivo, ensure_ascii=False)
            arquivo.flush()
            os.fsync(arquivo.fileno())
        os.replace(temporario, caminho)
    finally:
        if os.path.exists(temporario):
            os.remove(temporario)


def _candidato_estavel(raiz, escala_id, foto, agora):
    """Consolida publicações dentro de 5 min, gravando o primeiro avistamento no estado privado."""
    caminho = os.path.join(raiz, "alteracoes-pendentes.json")
    try:
        if os.path.exists(caminho):
            with open(caminho, encoding="utf-8") as arquivo:
                pendentes = json.load(arquivo)
            if not isinstance(pendentes, dict):
                raise ValueError
        else:
            pendentes = {}
        serial = json.dumps(foto, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        digest = hashlib.sha256(serial.encode("utf-8")).hexdigest()
        atual = pendentes.get(escala_id)
        if not isinstance(atual, dict) or atual.get("hash") != digest:
            pendentes[escala_id] = {"hash": digest, "desde": agora.isoformat(timespec="seconds")}
            _salvar_pendentes(caminho, pendentes)
            return None
        desde = dt.datetime.fromisoformat(atual["desde"])
        if desde.tzinfo is None:
            raise ValueError
        return atual["desde"] if agora - desde >= dt.timedelta(minutes=MINUTOS_ESTABILIDADE_ALTERACAO) else None
    except (OSError, ValueError, TypeError, json.JSONDecodeError):
        raise Recusado("estado de estabilidade inválido; alteração suspensa") from None


def _tirado_por_excecao(excecoes, dia_iso, tipo, rotulo):
    """O turno da recorrência foi cancelado ou movido nesta data? (SOL-20261230-35)

    Espelha `excecaoCasa` de `src/dominio/malha.ts`: a exceção vale para a data e, quando indica,
    só para aquele turno e rótulo. Sem isto, a conferência de cobertura acusaria de "publicação
    incompleta" o Ensaio movido de 02/01/2027 e suspenderia os avisos."""
    for e in excecoes:
        if not isinstance(e, dict) or e.get("tipo") not in ("cancelar", "mover") or e.get("data") != dia_iso:
            continue
        if e.get("turno") and e["turno"] != tipo:
            continue
        if e.get("rotulo") and e["rotulo"] != (rotulo or ""):
            continue
        return True
    return False


def _foto_publicada(escala, publicado, agora=None):
    """Lê todos os turnos atuais por pessoa e aborta perante publicação vazia ou estruturalmente inválida."""
    try:
        pessoas, blocos, config = publicado
        rows = blocos["blocos"]
        if not isinstance(rows, list) or not rows:
            raise ValueError
        pessoas_publicadas = pessoas.get("pessoas")
        if not isinstance(pessoas_publicadas, list) or not pessoas_publicadas:
            raise ValueError
        ids_publicos = {p["id"] for p in pessoas_publicadas if isinstance(p, dict) and isinstance(p.get("id"), str)}
        ids_ativos = {p["id"] for p in pessoas_publicadas if p.get("ativo") is True}
        saida = {}
        todas = []
        turnos_publicados = []
        dias_sem_escala = set((config or {}).get("santaCeia", []))
        if agora is not None:
            for b in rows:
                bi, bf = b.get("inicio"), b.get("fim")
                if not bi or not bf:
                    continue
                inicio_b, fim_b = dt.date.fromisoformat(bi), dt.date.fromisoformat(bf)
                malha = (b.get("malha") or {}).get("regras") or []
                excecoes = (b.get("malha") or {}).get("excecoes") or []
                if not isinstance(malha, list) or not isinstance(excecoes, list):
                    raise ValueError
                presentes = {(t["data"], t["tipo"]) for t in b["turnos"]
                             if isinstance(t, dict) and isinstance(t.get("data"), str)
                             and isinstance(t.get("tipo"), str)}
                dia = max(inicio_b, agora.date())
                while dia <= fim_b:
                    dia_iso = dia.isoformat()
                    if dia_iso not in dias_sem_escala:
                        ocorrencia = (dia.day - 1) // 7 + 1
                        for regra in malha:
                            if regra.get("diaSemana") == dia.isoweekday() % 7 and (
                                    regra.get("somenteOcorrencia") is None
                                    or regra.get("somenteOcorrencia") == ocorrencia):
                                if any((dia_iso, tipo_esperado) not in presentes
                                       and not _tirado_por_excecao(excecoes, dia_iso, tipo_esperado, regra.get("rotulo"))
                                       for tipo_esperado in (regra.get("turnos") or [])):
                                    raise ValueError
                    dia += dt.timedelta(days=1)
        for bloco in rows:
            turnos = bloco["turnos"]
            if not isinstance(turnos, list):
                raise ValueError
            for turno in turnos:
                data, tipo, atribuidos = turno.get("data"), turno.get("tipo"), turno.get("pessoas")
                data_local = dt.date.fromisoformat(data)
                if data_local.isoformat() != data or not isinstance(tipo, str) or not tipo.strip() or not isinstance(atribuidos, list):
                    raise ValueError
                if data >= (agora.date().isoformat() if agora is not None else "0001-01-01") and any(pid not in ids_publicos for pid in atribuidos):
                    raise ValueError
                capacidade = turno.get("capacidade")
                if capacidade is not None and (type(capacidade) is not int or capacidade < 0 or
                        (agora is not None and data >= agora.date().isoformat() and len(atribuidos) != capacidade)):
                    raise ValueError
                if turno.get("santaCeia"):
                    continue
                todas.append(data)
                turnos_publicados.append({"data": data, "tipo": tipo})
                for pessoa_id in atribuidos:
                    if pessoa_id in ids_ativos:
                        saida.setdefault(pessoa_id, []).append({"data": data, "tipo": tipo,
                                                               "funcao": escala["funcoes"][0]})
        if not todas:
            raise ValueError
        inicio, fim = min(todas), max(todas)
        return {"inicio": inicio, "fim": fim,
                "coberturas": [[b["inicio"], b["fim"]] for b in rows if isinstance(b.get("inicio"), str)
                               and isinstance(b.get("fim"), str)],
                "turnosPublicados": turnos_publicados,
                "porPessoa": {pid: sorted(ts, key=_chave_turno) for pid, ts in saida.items()}}
    except (KeyError, TypeError, ValueError):
        raise Recusado("publicação vazia ou incompleta; nenhuma alteração foi inferida") from None


def _validar_cobertura_das_janelas(foto, janelas, hoje):
    coberturas = foto.get("coberturas") or []
    if not coberturas:
        raise Recusado("publicação sem limites de cobertura; alteração suspensa")
    intervalos = []
    try:
        for inicio, fim in coberturas:
            a, b = dt.date.fromisoformat(inicio), dt.date.fromisoformat(fim)
            if a.isoformat() != inicio or b.isoformat() != fim or a > b:
                raise ValueError
            intervalos.append((a, b))
        for janela in janelas:
            a, b = (dt.date.fromisoformat(x) for x in janela["janela"])
            anteriormente_ocupada = any(a.isoformat() <= t.get("data", "") <= b.isoformat()
                                         for ts in janela["porPessoa"].values() if isinstance(ts, list) for t in ts)
            ainda_tem_turno = any(a.isoformat() <= t["data"] <= b.isoformat()
                                  for t in foto.get("turnosPublicados", []))
            if anteriormente_ocupada and not ainda_tem_turno:
                raise ValueError
            dia = max(a, hoje)
            while dia <= b:
                if not any(inicio <= dia <= fim for inicio, fim in intervalos):
                    raise ValueError
                dia += dt.timedelta(days=1)
    except (TypeError, ValueError):
        raise Recusado("janela comunicada fora da cobertura publicada; alteração suspensa") from None


def _alteracoes_recentes(caminho, escala_id, lembrete, referencia, agora):
    """Turnos de véspera descritos por alteração entre 30 min antes e o fim da janela do cron."""
    resultado = {}
    if lembrete.get("cobertura") != "turno":
        return resultado
    dia_disparo = dt.date.fromisoformat(referencia) - dt.timedelta(days=lembrete["antecedencia"])
    hora, minuto = map(int, lembrete["hora"].split(":"))
    agendado = dt.datetime.combine(dia_disparo, dt.time(hora, minuto), tzinfo=agora.tzinfo)
    limite = agendado + dt.timedelta(minutes=msg.JANELA_MINUTOS)
    if not agendado <= agora < limite:
        return resultado
    if not os.path.exists(caminho):
        return resultado
    try:
        with open(caminho, encoding="utf-8") as arquivo:
            for linha in arquivo:
                if not linha.strip():
                    continue
                evento = json.loads(linha)
                if (evento.get("estado") != "enviado" or evento.get("escalaId") != escala_id
                        or evento.get("tipoAviso") != "alteracao" or not evento.get("comunicadoEm")):
                    continue
                quando = dt.datetime.fromisoformat(evento["comunicadoEm"])
                if quando.tzinfo is None:
                    continue
                quando = quando.astimezone(agora.tzinfo)
                if not agendado - dt.timedelta(minutes=30) <= quando < limite:
                    continue
                pid = evento.get("pessoaId")
                if pid:
                    resultado.setdefault(pid, set()).update(_chave_turno(t) for t in evento.get("turnos", []))
    except (OSError, ValueError, TypeError, json.JSONDecodeError):
        raise Recusado("registro privado inválido; lembrete suspenso") from None
    return resultado


def _hora_permitida(agora):
    inicio_h, inicio_m = map(int, HORA_INICIO_ENVIO.split(":"))
    fim_h, fim_m = map(int, HORA_FIM_ENVIO.split(":"))
    return agora.time() >= dt.time(inicio_h, inicio_m) and agora.time() < dt.time(fim_h, fim_m)


def _texto_mudancas(mudancas, horarios, existentes=None):
    """Texto do aviso. `existentes` = {(data, tipo)} ainda publicados: turno removido que NÃO existe
    mais na escala foi CANCELADO (data cancelada ou movida), e a mensagem diz isso em vez de
    "dispensado" (SOL-20261230-35). Sem `existentes`, tudo o que saiu é dispensa, como antes."""
    linhas = []
    cancelados = []
    if existentes is not None:
        cancelados = [t for t in mudancas["removidos"] if (t["data"], t["tipo"]) not in existentes]
        mudancas = dict(mudancas, removidos=[t for t in mudancas["removidos"] if t not in cancelados])
    for turno in mudancas["adicionados"]:
        linhas.append("Você foi incluído em um turno:\n" + msg.linha_do_turno(turno, horarios))
    for par in mudancas["alterados"]:
        linhas.append("Seu turno mudou.\nAntes: " + msg.linha_do_turno(par["antes"], horarios)
                      + "\nAgora: " + msg.linha_do_turno(par["depois"], horarios))
    for turno in mudancas["removidos"]:
        linhas.append("Você foi dispensado deste turno:\n" + msg.linha_do_turno(turno, horarios))
    for turno in cancelados:
        linhas.append("Este turno foi cancelado:\n" + msg.linha_do_turno(turno, horarios))
    return "\n\n".join(linhas)


def _turnos_existentes(foto):
    return {(t["data"], t["tipo"]) for t in foto.get("turnosPublicados", [])}


def _chave_alteracao(escala_id, pessoa_id, conhecidos, atuais, desde):
    base = {"antes": sorted(_chave_turno(t) for t in conhecidos),
            "depois": sorted(_chave_turno(t) for t in atuais), "estavelDesde": desde}
    digest = hashlib.sha256(json.dumps(base, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:20]
    return f"alteracao:{escala_id}:{pessoa_id}:{digest}"


def _na_janela(data, janelas):
    return any(j["janela"][0] <= data <= j["janela"][1] for j in janelas)


def _remover_nao_confirmados(delta, pessoa_id, janelas):
    """Não chama de entrada quem já estava escalado no resumo-base que falhou para essa pessoa."""
    def elegivel(turno):
        for janela in janelas:
            a, b = janela["janela"]
            if not a <= turno["data"] <= b or not (janela["porPessoa"].get(pessoa_id) or []):
                continue
            confirmado = any(x <= turno["data"] <= y for x, y in janela.get("confirmacoes", {}).get(pessoa_id, []))
            if not confirmado:
                return False
        return True
    return {"adicionados": [t for t in delta["adicionados"] if elegivel(t)],
            "alterados": [p for p in delta["alterados"] if elegivel(p["antes"]) and elegivel(p["depois"])],
            "removidos": [t for t in delta["removidos"] if elegivel(t)]}


class _Interruptor:
    """Confere o envio geral ANTES DE CADA mensagem: desligar no meio de uma execução para as
    seguintes na hora (achado A2 da auditoria R5). "falhou" = certeza de que não saiu."""

    def __init__(self, cliente, raiz):
        self.cliente, self.raiz = cliente, raiz

    def enviar_texto(self, telefone, texto):
        if not envio_geral(self.raiz)["ligado"]:
            return {"resultado": "falhou", "erro": "envio geral desligado durante a execução"}
        return self.cliente.enviar_texto(telefone, texto)


def _cliente(ambiente, abrir, dormir):
    cfg = aw.configuracao(ambiente)
    return cfg, aw.Evolution(cfg["url"], aw.exigir_envio(cfg), cfg["instancia"], abrir=abrir, dormir=dormir)


# ── Agendado ──────────────────────────────────────────────────────────────────────────────────────

def agendado(raiz, ambiente, agora=None, abrir=urllib.request.urlopen, dormir=time.sleep,
             ensaio=False, publicado=None, exemplo=False):
    """Uma passada do agendador. Devolve um resumo SEM dado pessoal (vai para o log)."""
    agora = aw.hoje_sao_paulo(agora)
    banco, bloqueios = carregar(raiz, ambiente)
    estado = envio_geral(raiz)
    lista = vencidos(banco, agora)
    escalas_alteracao = [e for e in banco["escalas"] if not e["teste"] and e["origem"] == "publicada"
                         and any(l.get("ativo") and l.get("cobertura") == "alteracao" for l in e["lembretes"])]
    resumo = {"em": agora.isoformat(timespec="seconds"), "envioGeral": "ligado" if estado["ligado"] else "desligado",
              "ensaio": ensaio, "lembretes": [], "alteracoes": []}
    escala_divulgada = next((e for e in banco["escalas"] if not e["teste"] and e["origem"] == "publicada"), None)
    com_divulgacao = divulgacao.existe_estado(raiz) and escala_divulgada is not None
    # SOL-20261231-02: alteração só avisa em mês JÁ divulgado ao grupo. Sem divulgacao.json = legado.
    ate_divulgado = divulgacao.divulgado_ate(raiz)
    if not lista and not escalas_alteracao and not com_divulgacao:
        return resumo
    if publicado is None and (any(e["origem"] == "publicada" for e, *_ in lista) or escalas_alteracao
                              or com_divulgacao):
        publicado = aw.carregar_publicado(ambiente.get("ESCALA_SITE_URL") or aw.SITE_PADRAO, abrir=abrir)
    registro = escalas._RegistroSemDadosPessoais(caminhos(raiz)["registro"])
    real = estado["ligado"] and not ensaio
    cliente = cfg = None
    if real:
        cfg, cliente = _cliente(ambiente, abrir, dormir)
        if not cfg["sufixo"]:
            raise Recusado("remetente não configurado (EVOLUTION_NUMERO_SUFIXO)")
        identidade = cliente.conferir_remetente(cfg["sufixo"])
        if not (aw.equivalentes_telefone(identidade.get("dono")) & bloqueios["telefones"]):
            raise Recusado("remetente fora dos bloqueios; envio recusado")
    for escala, lem, referencia, inicio, fim in lista:
        itens = escalas.montar(escala, lem, inicio, fim, bloqueios, publicado)
        base_key = f"base:{escala['id']}:{lem['id']}:{referencia}"
        base_anterior = next((j for j in janelas_comunicadas(caminhos(raiz)["registro"], escala["id"])
                              if j["chave"] == base_key), None)
        if base_anterior:
            # O lembrete que ainda está na janela de 3 h não é refeito para quem entrou depois da
            # primeira confirmação. Essa pessoa recebe a alteração; os integrantes da base podem
            # ter a tentativa de lembrete retomada em caso de falha/incerteza.
            incluidos_na_base = set(base_anterior["porPessoa"])
            itens = [x for x in itens if x["pessoaId"] in incluidos_na_base]
        contatos = {p["id"]: p for p in escala["pessoas"]}
        por_pessoa = escalas.turnos_da_escala(escala, inicio, fim, publicado)
        recentes = _alteracoes_recentes(caminhos(raiz)["registro"], escala["id"], lem, referencia, agora)
        avisos = []
        base_por_pessoa = {pid: [{"data": t["data"], "tipo": t["tipo"], "funcao": t.get("funcao") or escala["funcoes"][0]}
                                 for t in turnos] for pid, turnos in por_pessoa.items()}
        for item in itens:
            pessoa_turnos = por_pessoa.get(item["pessoaId"], [])
            ja_informados = recentes.get(item["pessoaId"], set())
            if pessoa_turnos and all(_chave_turno(t) in ja_informados for t in pessoa_turnos):
                continue
            tel = aw.normalizar_telefone(contatos[item["pessoaId"]]["telefone"])
            if not tel or aw.equivalentes_telefone(tel) & bloqueios["telefones"]:
                continue
            aviso = {"chave": chave(escala, lem, referencia, item["pessoaId"]), "pessoaId": item["pessoaId"],
                     "nome": "Pessoa", "telefone": tel, "turnos": pessoa_turnos,
                     "janela": [inicio, fim], "escalaId": escala["id"], "tipoAviso": lem["cobertura"],
                     "baseKey": base_key, "mensagem": item["mensagem"]}
            if not base_anterior:
                aviso["basePorPessoa"] = base_por_pessoa
            avisos.append(aviso)
        pendentes = sum(1 for a in avisos if registro.situacao(a["chave"]) == "livre")
        bloco = {"escala": escala["id"], "lembrete": lem["id"], "referencia": referencia,
                 "avisos": len(avisos), "pendentes": pendentes}
        if ensaio and exemplo and avisos:
            bloco["exemplo"] = avisos[0]["mensagem"]
        if real and avisos:
            with aw.Trava(caminhos(raiz)["registro"] + ".trava"):
                # Relido DENTRO da trava: outro cron pode ter enviado entre a leitura de cima e
                # agora (achado A1 da auditoria R5).
                fresco = _RegistroComConhecimento(caminhos(raiz)["registro"], avisos)
                feitos = aw.processar(avisos, fresco, enviar=True, cliente=_Interruptor(cliente, raiz), dormir=dormir)
            bloco["resultado"] = aw.resumir(feitos)
        else:
            bloco["resultado"] = {"enviados": 0, "motivo": "ensaio" if ensaio else "envio geral desligado"}
        resumo["lembretes"].append(bloco)

    # Alterações são calculadas depois dos lembretes. Se a véspera/semanal acabou de sair, seu
    # próprio evento de sucesso atualizou o conhecimento e evita uma segunda mensagem.
    for escala in escalas_alteracao:
        lem = next(l for l in escala["lembretes"] if l.get("ativo") and l.get("cobertura") == "alteracao")
        foto = _foto_publicada(escala, publicado, agora)
        janelas = janelas_comunicadas(caminhos(raiz)["registro"], escala["id"])
        if not janelas:
            resumo["alteracoes"].append({"escala": escala["id"], "avisos": 0,
                                         "resultado": "aguarda resumo ou véspera confirmados"})
            continue
        _validar_cobertura_das_janelas(foto, janelas, agora.date())
        candidatos = {pid: turnos_futuros(turnos, agora, escala.get("horarios"))
                      for pid, turnos in foto["porPessoa"].items()}
        def _relevante(t, js):
            return _na_janela(t["data"], js) and divulgacao.mes_divulgado(t["data"], ate_divulgado)
        relevante = {pid: [t for t in turnos if _relevante(t, janelas)]
                     for pid, turnos in candidatos.items()}
        foto_relevante = {"inicio": min(j["janela"][0] for j in janelas),
                          "fim": max(j["janela"][1] for j in janelas), "porPessoa": relevante}
        estabilidade_desde = "ensaio" if ensaio else _candidato_estavel(raiz, escala["id"], foto_relevante, agora)
        if not _hora_permitida(agora):
            resumo["alteracoes"].append({"escala": escala["id"], "avisos": 0,
                                         "resultado": "adiado até 06:00"})
            continue
        if estabilidade_desde is None:
            resumo["alteracoes"].append({"escala": escala["id"], "avisos": 0,
                                         "resultado": "aguarda 5 min de estabilidade"})
            continue
        janela = [foto_relevante["inicio"], foto_relevante["fim"]]
        conhecidos = conhecimento_por_pessoa(caminhos(raiz)["registro"], escala["id"])
        contatos = {p["id"]: p for p in escala["pessoas"]}
        avisos = []
        total_afetados = 0
        for pessoa_id in sorted(set(conhecidos) | set(candidatos)):
            pessoa = contatos.get(pessoa_id)
            if not pessoa:
                continue
            antigos = turnos_futuros(conhecidos.get(pessoa_id, []), agora, escala.get("horarios"))
            novos = candidatos.get(pessoa_id, [])
            antigos_relevantes = [t for t in antigos if _relevante(t, janelas)]
            novos_relevantes = [t for t in novos if _relevante(t, janelas)]
            delta = _remover_nao_confirmados(
                calcular_mudancas(antigos_relevantes, novos_relevantes), pessoa_id, janelas)
            if not any(delta.values()):
                continue
            total_afetados += 1
            telefone = aw.normalizar_telefone(pessoa.get("telefone"))
            if (not pessoa["ativo"] or not telefone or pessoa_id in bloqueios["ids"]
                    or aw.equivalentes_telefone(telefone) & bloqueios["telefones"] or pessoa["bloqueado"]):
                continue
            adicoes = list(delta["adicionados"]) + [p["depois"] for p in delta["alterados"]]
            retirados = list(delta["removidos"]) + [p["antes"] for p in delta["alterados"]]
            # Janela delta inclui somente datas efetivamente alteradas. Eventos comuns preservam
            # o restante do conhecimento, o que mantém os ciclos A→B→A→B corretos.
            datas = [t["data"] for t in adicoes + retirados]
            janela_delta = [min(datas), max(datas)]
            id_chave = _chave_alteracao(escala["id"], pessoa_id, antigos_relevantes,
                                        novos_relevantes, estabilidade_desde)
            if registro.situacao(id_chave) != "livre":
                continue
            mudancas = _texto_mudancas(delta, escala.get("horarios"), _turnos_existentes(foto))
            valores = {"nome": pessoa["comoChamar"], "escala": escalas.titulo_da_escala(escala, publicado),
                       "mudancas": mudancas, "link": aw.SITE_PADRAO, "dia": "", "data": "",
                       "turno": "", "horario": "", "periodo": "", "turnos": "", "funcao": ""}
            mensagem = msg.preencher(lem["modelo"]["texto"], valores)
            avisos.append({"chave": id_chave, "pessoaId": pessoa_id, "nome": "Pessoa", "telefone": telefone,
                           "turnos": adicoes, "removidos": retirados, "modo": "delta", "origem": "alteracao",
                           "tipoAviso": "alteracao",
                           "janela": janela_delta, "escalaId": escala["id"], "mensagem": mensagem})
        item = {"escala": escala["id"], "avisos": total_afetados, "comContato": len(avisos)}
        if ensaio:
            item["resultado"] = "ensaio; nada enviado"
        elif not estado["ligado"]:
            item["resultado"] = "envio geral desligado"
        elif avisos:
            with aw.Trava(caminhos(raiz)["registro"] + ".trava"):
                # Releitura dentro da trava impede duplicação quando dois crons observam a mesma
                # mudança e reconstrói o último snapshot antes de montar o diff final.
                frescos = conhecimento_por_pessoa(caminhos(raiz)["registro"], escala["id"])
                janelas_frescas = janelas_comunicadas(caminhos(raiz)["registro"], escala["id"])
                _validar_cobertura_das_janelas(foto, janelas_frescas, agora.date())
                remanescentes = []
                for aviso in avisos:
                    antigo = turnos_futuros(frescos.get(aviso["pessoaId"], []), agora, escala.get("horarios"))
                    novo = candidatos.get(aviso["pessoaId"], [])
                    antigo = [t for t in antigo if _relevante(t, janelas_frescas)]
                    novo = [t for t in novo if _relevante(t, janelas_frescas)]
                    delta = _remover_nao_confirmados(
                        calcular_mudancas(antigo, novo), aviso["pessoaId"], janelas_frescas)
                    if not any(delta.values()):
                        continue
                    adicoes = list(delta["adicionados"]) + [p["depois"] for p in delta["alterados"]]
                    retirados = list(delta["removidos"]) + [p["antes"] for p in delta["alterados"]]
                    datas = [t["data"] for t in adicoes + retirados]
                    aviso.update({"turnos": adicoes, "removidos": retirados,
                                  "comunicadoEm": agora.isoformat(timespec="seconds"),
                                  "janela": [min(datas), max(datas)], "tipoAviso": "alteracao"})
                    aviso["mensagem"] = msg.preencher(lem["modelo"]["texto"], {
                        "nome": contatos[aviso["pessoaId"]]["comoChamar"],
                        "escala": escalas.titulo_da_escala(escala, publicado),
                        "mudancas": _texto_mudancas(delta, escala.get("horarios"), _turnos_existentes(foto)),
                        "link": aw.SITE_PADRAO, "dia": "", "data": "", "turno": "", "horario": "",
                        "periodo": "", "turnos": "", "funcao": ""})
                    remanescentes.append(aviso)
                if remanescentes:
                    fresco = _RegistroComConhecimento(caminhos(raiz)["registro"], remanescentes)
                    feitos = aw.processar(remanescentes, fresco, enviar=True,
                                          cliente=_Interruptor(cliente, raiz), dormir=dormir)
                    item["resultado"] = aw.resumir(feitos)
                else:
                    item["resultado"] = {"enviados": 0, "motivo": "já atualizado por outro cron"}
        else:
            item["resultado"] = "sem contato elegível"
        resumo["alteracoes"].append(item)

    # Divulgação mensal no grupo (SOL-20261231-02), depois das alterações individuais: numa mudança
    # grande, quem foi afetado recebe o aviso individual antes do mês ATUALIZADO no grupo.
    if com_divulgacao:
        try:
            canal = _CanalDivulgacao(cliente, cfg, ambiente, raiz, banco, bloqueios, abrir, dormir) if real else None
            resumo["divulgacao"] = divulgacao.passada(
                raiz, agora, publicado, escala_divulgada, canal,
                aw.Registro(caminhos(raiz)["divulgacao"]),
                lambda: _foto_publicada(escala_divulgada, publicado, agora),
                lambda mes, conteudo, v: conhecer_mes(raiz, escala_divulgada, mes, conteudo, v),
                real=real)
        except (Recusado, aw.Recusado, divulgacao.Recusado) as e:
            resumo["divulgacao"] = [{"recusado": str(e)}]
    if not ensaio:
        _anotar_agenda(raiz, resumo)
    return resumo


# ── Divulgação mensal no grupo (SOL-20261231-02) ──────────────────────────────────────────────────

def conhecer_mes(raiz, escala, mes, conteudo, versao_mes):
    """Grava o mês divulgado no grupo como já conhecido por TODOS (janela do mês inteiro).

    Depois disso, a R6 compara as próximas publicações com o que o grupo viu, e só avisa quem mudou.
    Sem telefone, nome ou texto: só ids e turnos {data, tipo, funcao}."""
    inicio, fim = divulgacao.primeiro_dia(mes).isoformat(), divulgacao.ultimo_dia(mes).isoformat()
    funcao = escala["funcoes"][0]
    por_pessoa = {}
    for dia in conteudo["dias"]:
        for t in dia["turnos"]:
            for pid in t["pessoas"]:
                turno = {"data": dia["data"], "tipo": t["tipo"], "funcao": funcao}
                if turno not in por_pessoa.setdefault(pid, []):
                    por_pessoa[pid].append(turno)
    base_key = f"base:{escala['id']}:mensal:{mes}:{versao_mes}"
    for pid in sorted(set(por_pessoa) | {p["id"] for p in escala["pessoas"]}):
        registrar_conhecimento(caminhos(raiz)["registro"], f"conhecido:{escala['id']}:mensal:{mes}:{versao_mes}:{pid}",
                               escala["id"], pid, inicio, fim, por_pessoa.get(pid, []), origem="mensal",
                               tipo_aviso="mensal", base_key=base_key, base_por_pessoa=por_pessoa)


def destino_do_grupo(ambiente):
    """O ÚNICO destino de grupo possível: `ESCALA_GRUPO_JID` do `.env` privado (nunca no repositório)."""
    jid = (ambiente.get("ESCALA_GRUPO_JID") or "").strip()
    if not divulgacao.RE_GRUPO.match(jid):
        raise Recusado("ESCALA_GRUPO_JID ausente ou inválido; nada vai ao grupo")
    nome = (ambiente.get("ESCALA_GRUPO_NOME") or "").strip()
    if not nome:
        raise Recusado("ESCALA_GRUPO_NOME ausente; o nome do grupo é conferido antes de cada envio")
    return jid, nome


class _CanalDivulgacao:
    """Canal real: prévias e avisos só ao dono (final 2614, conferido); imagem do mês só ao grupo do
    `.env`, com o nome do grupo conferido na hora e o envio geral conferido antes de CADA mensagem."""

    def __init__(self, cliente, cfg, ambiente, raiz, banco, bloqueios, abrir, dormir):
        self.cliente, self.cfg, self.ambiente, self.raiz = cliente, cfg, ambiente, raiz
        self.banco, self.abrir, self.dormir = banco, abrir, dormir
        self._dono = None

    def _destino_dono(self):
        if self._dono is None:
            self._dono = destino_dono_validado(self.banco, self.ambiente, self.cfg, self.cliente, self.abrir, self.dormir)
        return self._dono

    def _ligado(self):
        return envio_geral(self.raiz)["ligado"]

    def enviar_dono_imagem(self, png, legenda):
        if not self._ligado():
            return {"resultado": "falhou", "erro": "envio geral desligado"}
        return self.cliente.enviar_imagem(self._destino_dono(), divulgacao._png_b64(png), legenda)

    def enviar_dono_texto(self, texto):
        if not self._ligado():
            return {"resultado": "falhou", "erro": "envio geral desligado"}
        return self.cliente.enviar_texto(self._destino_dono(), texto)

    def enviar_grupo_imagem(self, png, legenda):
        jid, nome = destino_do_grupo(self.ambiente)
        _, info = self.cliente._pedir("GET", f"/group/findGroupInfos/{self.cliente.instancia}?groupJid={jid}")
        if not isinstance(info, dict) or (info.get("subject") or "").strip() != nome:
            return {"resultado": "falhou", "erro": "nome do grupo não confere; nada enviado"}
        if not self._ligado():
            return {"resultado": "falhou", "erro": "envio geral desligado"}
        return self.cliente.enviar_imagem(jid, divulgacao._png_b64(png), legenda)

    def respostas_do_dono(self, desde):
        return self.cliente.mensagens_recebidas(self._destino_dono() + "@s.whatsapp.net", int(desde.timestamp()))


# ── Teste no número do dono ───────────────────────────────────────────────────────────────────────

def destino_de_teste(cliente_teste, ambiente):
    """Número dono da instância de teste, conferido contra o sufixo privado e o final 2614."""
    sufixo = (ambiente.get("TESTE_DESTINO_SUFIXO") or "").strip()
    if len(sufixo) < 8 or not sufixo.isdigit() or not sufixo.endswith(FINAL_TESTE):
        raise Recusado("TESTE_DESTINO_SUFIXO ausente ou fora do final autorizado")
    e = cliente_teste.estado()
    dono = e.get("dono") or ""
    if e.get("estado") != "open" or not dono.endswith(sufixo):
        raise Recusado("instância de teste desconectada ou de outro número")
    return aw.normalizar_telefone(dono)


def destino_dono_validado(banco, ambiente, cfg, remetente, abrir=urllib.request.urlopen, dormir=time.sleep):
    """Telefone do dono (final 2614) com todas as travas do modo de teste. Usado pelos testes e pelas
    prévias/avisos da divulgação mensal (SOL-20261231-02)."""
    instancia_teste = (ambiente.get("TESTE_INSTANCIA_DESTINO") or "").strip()
    if not instancia_teste or instancia_teste == cfg["instancia"]:
        raise Recusado("TESTE_INSTANCIA_DESTINO ausente ou igual ao remetente")
    destino = destino_de_teste(aw.Evolution(cfg["url"], remetente.chave, instancia_teste, abrir=abrir, dormir=dormir), ambiente)
    # O dono agora também é porteiro (SOL-20261230-35): o telefone dele está no cadastro. A trava
    # continua para TODOS os outros — se o destino coincidir com o telefone de qualquer pessoa que não
    # seja a ficha declarada em TESTE_DESTINO_PESSOA_ID, o teste é recusado.
    pessoa_dono = (ambiente.get("TESTE_DESTINO_PESSOA_ID") or "").strip() or None
    contatos = {tel for e in banco["escalas"] for p in e["pessoas"] if not (pessoa_dono and p["id"] == pessoa_dono)
                for tel in aw.equivalentes_telefone(aw.normalizar_telefone(p.get("telefone")))}
    if not destino or aw.equivalentes_telefone(destino) & contatos:
        raise Recusado("destino de teste coincide com o telefone de alguém da escala")
    ficha_dono = next((p for e in banco["escalas"] for p in e["pessoas"] if pessoa_dono and p["id"] == pessoa_dono), None)
    if ficha_dono and ficha_dono.get("telefone") and not (
            aw.equivalentes_telefone(aw.normalizar_telefone(ficha_dono["telefone"])) & aw.equivalentes_telefone(destino)):
        raise Recusado("a ficha TESTE_DESTINO_PESSOA_ID não tem o telefone do destino de teste")
    if destino.endswith(cfg["sufixo"]):
        raise Recusado("destino de teste é o próprio remetente")
    return destino


def proxima_ocorrencia(escala, lem, bloqueios, publicado, hoje, limite_dias=21, pessoa_id=None):
    """Primeiro dia (a partir de amanhã) em que o lembrete teria alguém para avisar.

    Com `pessoa_id` (SOL-20261230-35), procura a mensagem DESSA pessoa — o teste ao dono usa a escala
    dele, e não a de outro irmão — e alarga a busca para 90 dias."""
    if pessoa_id:
        limite_dias = max(limite_dias, 90)
    for n in range(1, limite_dias + 1):
        dia = hoje + dt.timedelta(days=n)
        if lem["cobertura"] == "semana" and dia.isoweekday() not in lem["dias"]:
            continue
        alvo_turno = dia + dt.timedelta(days=lem["antecedencia"])
        if lem["cobertura"] == "turno" and lem["dias"] and alvo_turno.isoweekday() not in lem["dias"]:
            continue  # mesmo filtro do vencimento (achado A8)
        _, inicio, fim = msg.periodo_de(lem, dia.isoformat())
        itens = escalas.montar(escala, lem, inicio, fim, bloqueios, publicado)
        if pessoa_id:
            itens = [x for x in itens if x["pessoaId"] == pessoa_id]
        if itens:
            return dia.isoformat(), itens[0]
    raise Recusado("nenhuma ocorrência com pessoa escalada nos próximos dias")


CENARIOS_TESTE = ("entrada", "troca", "dispensa", "cancelamento")


def _mudancas_de_teste(cenario, agora, escala):
    """Delta SIMULADO para o teste de alteração — nunca lê nem muda a escala publicada.
    `cancelamento` (SOL-20261230-35) é uma data cancelada: o turno sai e não existe mais."""
    if cenario not in CENARIOS_TESTE:
        raise Recusado("informe --cenario-alteracao entrada, troca, dispensa ou cancelamento")
    tipo = "NOITE" if "NOITE" in escala["turnos"] else escala["turnos"][0]
    inicio = agora.date() + dt.timedelta(days=3)
    novo = {"data": inicio.isoformat(), "tipo": tipo, "funcao": escala["funcoes"][0]}
    if cenario == "entrada":
        return {"adicionados": [novo], "alterados": [], "removidos": []}
    if cenario in ("dispensa", "cancelamento"):
        return {"adicionados": [], "alterados": [], "removidos": [novo]}
    antigo = dict(novo)
    antigo["data"] = (inicio + dt.timedelta(days=1)).isoformat()
    return {"adicionados": [], "alterados": [{"antes": antigo, "depois": novo}], "removidos": []}


def teste(raiz, ambiente, escala_id, lembrete_id, rotulo, enviar=False, agora=None,
          abrir=urllib.request.urlopen, dormir=time.sleep, publicado=None, cenario_alteracao=None):
    agora = aw.hoje_sao_paulo(agora)
    banco, bloqueios = carregar(raiz, ambiente)
    escala = next((e for e in banco["escalas"] if e["id"] == escala_id), None)
    if escala is None:
        raise Recusado("escala não encontrada")
    lem = escalas.lembrete_da_escala(escala, lembrete_id)
    if publicado is None and escala["origem"] == "publicada":
        publicado = aw.carregar_publicado(ambiente.get("ESCALA_SITE_URL") or aw.SITE_PADRAO, abrir=abrir)
    # A ficha do dono como porteiro (SOL-20261230-35): o teste usa a escala e o nome DELE.
    pessoa_dono = (ambiente.get("TESTE_DESTINO_PESSOA_ID") or "").strip() or None
    ficha_dono = next((p for p in escala["pessoas"] if p["id"] == pessoa_dono), None) if pessoa_dono else None
    if lem.get("cobertura") == "alteracao":
        if cenario_alteracao is None:
            raise Recusado("com lembrete alteracao informe --cenario-alteracao")
        delta = _mudancas_de_teste(cenario_alteracao, agora, escala)
        # Cancelamento: o turno simulado não existe mais na escala → o texto diz "cancelado".
        mudancas = _texto_mudancas(delta, escala.get("horarios"),
                                   set() if cenario_alteracao == "cancelamento" else None)
        modelo = lem["modelo"]["texto"]
        valores = {"nome": (ficha_dono or {}).get("comoChamar") or "Flavio",
                   "escala": escalas.titulo_da_escala(escala, publicado),
                   "mudancas": mudancas, "link": aw.SITE_PADRAO, "dia": "", "data": "",
                   "turno": "", "horario": "", "periodo": "", "turnos": "", "funcao": ""}
        mensagem = msg.preencher(modelo, valores)
        dia, texto = (agora.date() + dt.timedelta(days=3)).isoformat(), AVISO_TESTE + mensagem
    else:
        if cenario_alteracao:
            raise Recusado("--cenario-alteracao só vale com o lembrete alteracao")
        dia, item = proxima_ocorrencia(escala, lem, bloqueios, publicado, agora.date(),
                                       pessoa_id=pessoa_dono if ficha_dono else None)
        texto = AVISO_TESTE + item["mensagem"]
    if not texto.startswith(AVISO_TESTE):
        raise Recusado("mensagem de teste sem o aviso explícito de teste")
    chave_teste = f"teste:{rotulo}:{escala_id}:{lembrete_id}" + (f":{cenario_alteracao}" if cenario_alteracao else "")
    registro = aw.Registro(caminhos(raiz)["testes"])
    saida = {"chave": chave_teste, "dia": dia, "mensagem": texto, "enviar": enviar}
    situacao = registro.situacao(chave_teste)
    if situacao != "livre" or registro.estado.get(chave_teste) == "falhou":
        saida["resultado"] = f"já tentado antes ({registro.estado.get(chave_teste)}) — não reenvia"
        return saida
    if not enviar:
        saida["resultado"] = "prévia (nada enviado)"
        return saida
    cfg, remetente = _cliente(ambiente, abrir, dormir)
    if not cfg["sufixo"]:
        raise Recusado("remetente não configurado")
    remetente.conferir_remetente(cfg["sufixo"])
    destino = destino_dono_validado(banco, ambiente, cfg, remetente, abrir, dormir)
    hash_msg = hashlib.sha256(texto.encode("utf-8")).hexdigest()[:16]
    with aw.Trava(caminhos(raiz)["testes"] + ".trava"):  # achado A6: dois testes simultâneos
        registro = aw.Registro(caminhos(raiz)["testes"])
        if chave_teste in registro.estado:
            saida["resultado"] = f"já tentado antes ({registro.estado[chave_teste]}) — não reenvia"
            return saida
        registro.anotar(chave_teste, "reservado", hash=hash_msg, destino=aw.mascarar_telefone(destino))
        r = remetente.enviar_texto(destino, texto)
        registro.anotar(chave_teste, r["resultado"], hash=hash_msg, http=r.get("http"), id=r.get("id"), erro=r.get("erro"))
    saida.update({"resultado": r["resultado"], "id": r.get("id"), "http": r.get("http"),
                  "destino": aw.mascarar_telefone(destino),
                  "em": aw.hoje_sao_paulo().isoformat(timespec="seconds")})
    return saida


TESTES_DIVULGACAO = ("previa", "atualizada")


def teste_divulgacao(raiz, ambiente, tipo, mes, rotulo, enviar=False, agora=None,
                     abrir=urllib.request.urlopen, dormir=time.sleep, publicado=None):
    """UMA imagem marcada TESTE ao dono (final 2614): a prévia mensal ou um ATUALIZADA simulado.
    Nunca vai ao grupo, não muda o `divulgacao.json` e não grava conhecimento."""
    if tipo not in TESTES_DIVULGACAO:
        raise Recusado("informe --teste-divulgacao previa ou atualizada")
    divulgacao.validar_mes(mes)
    agora = aw.hoje_sao_paulo(agora)
    banco, _ = carregar(raiz, ambiente)
    escala = next((e for e in banco["escalas"] if not e["teste"] and e["origem"] == "publicada"), None)
    if escala is None:
        raise Recusado("nenhuma escala publicada no cadastro")
    if publicado is None:
        publicado = aw.carregar_publicado(ambiente.get("ESCALA_SITE_URL") or aw.SITE_PADRAO, abrir=abrir)
    conteudo = divulgacao.conteudo_do_mes(publicado, mes)
    if not conteudo["dias"]:
        raise Recusado("o mês não tem turnos publicados")
    atualizada = tipo == "atualizada"
    png = divulgacao.desenhar(conteudo, divulgacao.nomes_da_escala(escala, publicado),
                              (publicado[2] or {}).get("identidade"), escala.get("horarios"), agora,
                              atualizada=atualizada, teste=True)
    if atualizada:
        legenda = AVISO_TESTE + divulgacao.legenda(mes, atualizada=True)
    else:
        envio = divulgacao.agenda_do_mes(mes, agora.tzinfo)["envio"]
        legenda = divulgacao.texto_previa(mes, "mensal", max(envio, agora), teste=True)
    if not legenda.startswith(AVISO_TESTE):
        raise Recusado("mensagem de teste sem o aviso explícito de teste")
    chave_teste = f"teste:{rotulo}:divulgacao:{tipo}:{mes}"
    saida = {"chave": chave_teste, "mes": mes, "legenda": legenda, "bytes": len(png),
             "versao": divulgacao.versao(conteudo), "enviar": enviar}
    registro = aw.Registro(caminhos(raiz)["testes"])
    if registro.situacao(chave_teste) != "livre" or registro.estado.get(chave_teste) == "falhou":
        saida["resultado"] = f"já tentado antes ({registro.estado.get(chave_teste)}) — não reenvia"
        return saida
    if not enviar:
        saida["resultado"] = "prévia (nada enviado)"
        return saida
    cfg, remetente = _cliente(ambiente, abrir, dormir)
    if not cfg["sufixo"]:
        raise Recusado("remetente não configurado")
    remetente.conferir_remetente(cfg["sufixo"])
    destino = destino_dono_validado(banco, ambiente, cfg, remetente, abrir, dormir)
    with aw.Trava(caminhos(raiz)["testes"] + ".trava"):
        registro = aw.Registro(caminhos(raiz)["testes"])
        if chave_teste in registro.estado:
            saida["resultado"] = f"já tentado antes ({registro.estado[chave_teste]}) — não reenvia"
            return saida
        registro.anotar(chave_teste, "reservado", destino=aw.mascarar_telefone(destino))
        r = remetente.enviar_imagem(destino, divulgacao._png_b64(png), legenda, f"escala-{mes}-teste.png")
        registro.anotar(chave_teste, r["resultado"], http=r.get("http"), id=r.get("id"), erro=r.get("erro"))
    saida.update({"resultado": r["resultado"], "id": r.get("id"), "destino": aw.mascarar_telefone(destino),
                  "em": aw.hoje_sao_paulo().isoformat(timespec="seconds")})
    return saida


def comando_divulgacao(raiz, acao, mes=None, ate=None, motivo=None, confirmo=None, agora=None):
    """--divulgacao estado|liberar|travar|marcar|nao-enviar|reativar (SOL-20261231-02)."""
    agora = aw.hoje_sao_paulo(agora)
    if acao == "estado":
        return divulgacao.resumo_publico(divulgacao.ler_estado(raiz), agora)
    if acao == "liberar":
        divulgacao.liberar(raiz, mes, confirmo, agora)
    elif acao == "travar":
        divulgacao.travar(raiz, mes, motivo or divulgacao.TRAVA_MOTOR, agora)
    elif acao == "marcar":
        divulgacao.marcar(raiz, None if ate in (None, "", "nenhum") else ate, "linha-de-comando", agora)
    elif acao in ("nao-enviar", "reativar"):
        divulgacao.alternar_nao_enviar(raiz, mes, acao == "nao-enviar", "linha-de-comando", agora)
    else:
        raise Recusado("ação de divulgação desconhecida")
    return divulgacao.resumo_publico(divulgacao.ler_estado(raiz), agora)


# ── Absorver uma publicação sem avisar ────────────────────────────────────────────────────────────

CONFIRMACAO_ABSORVER = "ABSORVER"


def absorver_publicacao(raiz, ambiente, rotulo, confirmo=None, agora=None, abrir=urllib.request.urlopen,
                        publicado=None):
    """Registra a escala publicada AGORA como já conhecida por todos, SEM ENVIAR NADA.

    SOL-20261230-35 (30/12/2026): a regeneração de 2027 muda turnos de 01 a 03/01/2027, semana já
    informada no resumo de segunda. Sem isto, o aviso de alteração mandaria mensagem aos outros
    porteiros — e a ordem do dono é que nesta entrega o único destinatário seja o 2614.

    Para cada pessoa cuja escala conhecida difere da publicada nas janelas já comunicadas, grava um
    evento `absorvido` (modo delta, sem telefone, nome ou texto). `conhecimento_por_pessoa` o lê
    como conhecimento, então a próxima passada do agendador não encontra mudança a avisar. Os
    lembretes normais (véspera e resumo semanal) continuam saindo nos horários de sempre.

    Sem `--confirmo ABSORVER` é só uma prévia com a contagem."""
    agora = aw.hoje_sao_paulo(agora)
    banco, _ = carregar(raiz, ambiente)
    escalas_alvo = [e for e in banco["escalas"] if not e["teste"] and e["origem"] == "publicada"]
    if publicado is None and escalas_alvo:
        publicado = aw.carregar_publicado(ambiente.get("ESCALA_SITE_URL") or aw.SITE_PADRAO, abrir=abrir)
    aplicar = confirmo == CONFIRMACAO_ABSORVER
    caminho = caminhos(raiz)["registro"]
    resumo = {"em": agora.isoformat(timespec="seconds"), "aplicado": aplicar, "rotulo": rotulo, "escalas": []}
    with aw.Trava(caminho + ".trava"):
        for escala in escalas_alvo:
            foto = _foto_publicada(escala, publicado, agora)
            janelas = janelas_comunicadas(caminho, escala["id"])
            if not janelas:
                resumo["escalas"].append({"escala": escala["id"], "pessoas": 0, "motivo": "nenhuma janela comunicada"})
                continue
            _validar_cobertura_das_janelas(foto, janelas, agora.date())
            conhecidos = conhecimento_por_pessoa(caminho, escala["id"])
            candidatos = {pid: turnos_futuros(t, agora, escala.get("horarios")) for pid, t in foto["porPessoa"].items()}
            registro = aw.Registro(caminho)
            n = 0
            for pessoa_id in sorted(set(conhecidos) | set(candidatos)):
                antigos = [t for t in turnos_futuros(conhecidos.get(pessoa_id, []), agora, escala.get("horarios"))
                           if _na_janela(t["data"], janelas)]
                novos = [t for t in candidatos.get(pessoa_id, []) if _na_janela(t["data"], janelas)]
                delta = calcular_mudancas(antigos, novos)
                if not any(delta.values()):
                    continue
                n += 1
                if not aplicar:
                    continue
                adicoes = list(delta["adicionados"]) + [p["depois"] for p in delta["alterados"]]
                retirados = list(delta["removidos"]) + [p["antes"] for p in delta["alterados"]]
                datas = [t["data"] for t in adicoes + retirados]
                digest = hashlib.sha256(json.dumps([rotulo, sorted(_chave_turno(t) for t in novos)],
                                                   ensure_ascii=False).encode()).hexdigest()[:16]
                registro.anotar(f"absorvido:{escala['id']}:{pessoa_id}:{digest}", "absorvido",
                                escalaId=escala["id"], pessoaId=pessoa_id, janela=[min(datas), max(datas)],
                                turnos=adicoes, removidos=retirados, modo="delta", origem="absorvido",
                                tipoAviso="alteracao", rotulo=rotulo)
            resumo["escalas"].append({"escala": escala["id"], "pessoas": n})
    if aplicar:
        _anotar_agenda(raiz, {"em": resumo["em"], "absorvido": rotulo,
                              "pessoas": sum(e["pessoas"] for e in resumo["escalas"])})
    return resumo


# ── Linha de comando ──────────────────────────────────────────────────────────────────────────────

def principal(argv=None, ambiente=None, abrir=urllib.request.urlopen, dormir=time.sleep, agora=None, raiz=AQUI):
    ap = argparse.ArgumentParser(description="Disparo agendado dos lembretes (envio geral desligado por padrão).")
    ap.add_argument("--agendado", action="store_true", help="passada do agendador (cron a cada 15 min)")
    ap.add_argument("--ensaio", action="store_true", help="com --agendado: simula sem enviar nem registrar")
    ap.add_argument("--exemplo", action="store_true", help="com --ensaio: inclui uma mensagem de exemplo")
    ap.add_argument("--agora", help="AAAA-MM-DDTHH:MM no fuso de São Paulo (só com --ensaio)")
    ap.add_argument("--envio-geral", choices=["estado", "ligar", "desligar"])
    ap.add_argument("--confirmo")
    ap.add_argument("--teste", action="store_true", help="UMA mensagem [TESTE] para o número do dono (final 2614)")
    ap.add_argument("--escala", default="porteiros")
    ap.add_argument("--lembrete", default="semanal")
    ap.add_argument("--rotulo", default="manual", help="identifica o teste no registro (ex.: o SOL-ID)")
    ap.add_argument("--cenario-alteracao", choices=list(CENARIOS_TESTE),
                    help="com --teste --lembrete alteracao: caso sintético enviado só ao dono")
    ap.add_argument("--absorver-publicacao", action="store_true",
                    help="registra a escala publicada como já conhecida, SEM enviar (use --confirmo ABSORVER)")
    ap.add_argument("--enviar", action="store_true", help="com --teste: envia de fato ao número do dono")
    ap.add_argument("--divulgacao", choices=["estado", "liberar", "travar", "marcar", "nao-enviar", "reativar"],
                    help="divulgação mensal no grupo (SOL-20261231-02)")
    ap.add_argument("--mes", help="AAAA-MM (divulgação)")
    ap.add_argument("--ate", help="com --divulgacao marcar: AAAA-MM ou 'nenhum'")
    ap.add_argument("--motivo", help="com --divulgacao travar")
    ap.add_argument("--teste-divulgacao", choices=list(TESTES_DIVULGACAO),
                    help="UMA imagem [TESTE] da divulgação ao número do dono (use --mes e --enviar)")
    a = ap.parse_args(argv)
    amb = dict(os.environ if ambiente is None else ambiente)
    aw.carregar_env_arquivo(caminhos(raiz)["env"], amb)
    try:
        if a.envio_geral:
            if a.envio_geral == "estado":
                r = envio_geral(raiz)
            else:
                r = alternar(raiz, a.envio_geral, a.confirmo)
            print(json.dumps({"envioGeral": "ligado" if r["ligado"] else "desligado", **r}, ensure_ascii=False))
            return 0
        if a.agendado:
            momento = agora
            if a.agora:
                if not a.ensaio:
                    raise Recusado("--agora só vale com --ensaio")
                momento = dt.datetime.fromisoformat(a.agora).replace(tzinfo=aw.hoje_sao_paulo().tzinfo)
            r = agendado(raiz, amb, momento, abrir=abrir, dormir=dormir, ensaio=a.ensaio, exemplo=a.exemplo)
            print(json.dumps(r, ensure_ascii=False))
            resultados = r["lembretes"] + r.get("alteracoes", [])
            falhou = any(isinstance(b.get("resultado"), dict)
                         and any(k.startswith(("falhou", "incerto")) for k in b["resultado"])
                         for b in resultados)
            return 1 if falhou else 0
        if a.divulgacao:
            r = comando_divulgacao(raiz, a.divulgacao, a.mes, a.ate, a.motivo, a.confirmo, agora=agora)
            print(json.dumps(r, ensure_ascii=False, indent=2))
            return 0
        if a.teste_divulgacao:
            r = teste_divulgacao(raiz, amb, a.teste_divulgacao, a.mes, a.rotulo, enviar=a.enviar, agora=agora,
                                 abrir=abrir, dormir=dormir)
            print(json.dumps({k: v for k, v in r.items()}, ensure_ascii=False, indent=2))
            return 0 if r["resultado"] in ("enviado", "prévia (nada enviado)") or r["resultado"].startswith("já tentado") else 1
        if a.absorver_publicacao:
            r = absorver_publicacao(raiz, amb, a.rotulo, a.confirmo, agora=agora, abrir=abrir)
            print(json.dumps(r, ensure_ascii=False))
            return 0
        if a.teste:
            r = teste(raiz, amb, a.escala, a.lembrete, a.rotulo, enviar=a.enviar, agora=agora,
                      abrir=abrir, dormir=dormir, cenario_alteracao=a.cenario_alteracao)
            print(json.dumps(r, ensure_ascii=False, indent=2))
            return 0 if r["resultado"] in ("enviado", "prévia (nada enviado)") or r["resultado"].startswith("já tentado") else 1
        raise Recusado("informe --agendado, --teste ou --envio-geral")
    except (Recusado, aw.Recusado, divulgacao.Recusado, ValueError, OSError, json.JSONDecodeError) as e:
        # Mensagens de recusa não carregam dado pessoal (nenhuma interpola nome ou telefone).
        print(json.dumps({"recusado": str(e)}, ensure_ascii=False), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(principal())
