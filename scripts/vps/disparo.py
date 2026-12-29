#!/usr/bin/env python3
"""DISPARO AGENDADO DOS LEMBRETES — um único caminho de envio para todas as escalas privadas.

SOL-20261229-29/30 (29/12/2026). O agendador (cron, a cada 15 min) chama `--agendado`; este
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
import sys
import time
import urllib.request

try:
    from scripts.vps import avisos_whatsapp as aw
    from scripts.vps import escalas
    from scripts.vps import mensagens as msg
except ModuleNotFoundError:
    import avisos_whatsapp as aw
    import escalas
    import mensagens as msg

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

AQUI = os.path.dirname(os.path.abspath(__file__))
FINAL_TESTE = "2614"  # o dono confirmou às 09:11 de 29/12/2026: testes vão para o final 2614
CONFIRMACAO_LIGAR = "LIGAR"


class Recusado(Exception):
    pass


# ── Interruptor do envio geral ────────────────────────────────────────────────────────────────────

def caminhos(raiz):
    return {"stop": os.path.join(raiz, "STOP"), "ligado": os.path.join(raiz, "ENVIO_GERAL_LIGADO"),
            "banco": os.path.join(raiz, "escalas.json"), "bloqueios": os.path.join(raiz, "bloqueios.json"),
            "env": os.path.join(raiz, ".env"), "registro": os.path.join(raiz, "registro-escalas.jsonl"),
            "testes": os.path.join(raiz, "registro-testes.jsonl"), "agenda": os.path.join(raiz, "agenda.jsonl")}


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
            v = msg.vencimento(lem, agora)
            if v:
                saida.append((escala, lem, *v))
    return saida


def chave(escala, lembrete, referencia, pessoa_id):
    return f"lembrete:{escala['id']}:{lembrete['id']}:{referencia}:{pessoa_id}"


def _anotar_agenda(raiz, evento):
    with open(caminhos(raiz)["agenda"], "a", encoding="utf-8") as f:
        f.write(json.dumps(evento, ensure_ascii=False) + "\n")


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
    resumo = {"em": agora.isoformat(timespec="seconds"), "envioGeral": "ligado" if estado["ligado"] else "desligado",
              "ensaio": ensaio, "lembretes": []}
    if not lista:
        return resumo
    if publicado is None and any(e["origem"] == "publicada" for e, *_ in lista):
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
        contatos = {p["id"]: p for p in escala["pessoas"]}
        avisos = []
        for item in itens:
            tel = aw.normalizar_telefone(contatos[item["pessoaId"]]["telefone"])
            if not tel or aw.equivalentes_telefone(tel) & bloqueios["telefones"]:
                continue
            avisos.append({"chave": chave(escala, lem, referencia, item["pessoaId"]), "pessoaId": item["pessoaId"],
                           "nome": "Pessoa", "telefone": tel, "turnos": [], "mensagem": item["mensagem"]})
        pendentes = sum(1 for a in avisos if registro.situacao(a["chave"]) == "livre")
        bloco = {"escala": escala["id"], "lembrete": lem["id"], "referencia": referencia,
                 "avisos": len(avisos), "pendentes": pendentes}
        if ensaio and exemplo and avisos:
            bloco["exemplo"] = avisos[0]["mensagem"]
        if real and avisos:
            with aw.Trava(caminhos(raiz)["registro"] + ".trava"):
                # Relido DENTRO da trava: outro cron pode ter enviado entre a leitura de cima e
                # agora (achado A1 da auditoria R5).
                fresco = escalas._RegistroSemDadosPessoais(caminhos(raiz)["registro"])
                feitos = aw.processar(avisos, fresco, enviar=True, cliente=_Interruptor(cliente, raiz), dormir=dormir)
            bloco["resultado"] = aw.resumir(feitos)
        else:
            bloco["resultado"] = {"enviados": 0, "motivo": "ensaio" if ensaio else "envio geral desligado"}
        resumo["lembretes"].append(bloco)
    if not ensaio:
        _anotar_agenda(raiz, resumo)
    return resumo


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


def proxima_ocorrencia(escala, lem, bloqueios, publicado, hoje, limite_dias=21):
    """Primeiro dia (a partir de amanhã) em que o lembrete teria alguém para avisar."""
    for n in range(1, limite_dias + 1):
        dia = hoje + dt.timedelta(days=n)
        if lem["cobertura"] == "semana" and dia.isoweekday() not in lem["dias"]:
            continue
        alvo_turno = dia + dt.timedelta(days=lem["antecedencia"])
        if lem["cobertura"] == "turno" and lem["dias"] and alvo_turno.isoweekday() not in lem["dias"]:
            continue  # mesmo filtro do vencimento (achado A8)
        _, inicio, fim = msg.periodo_de(lem, dia.isoformat())
        itens = escalas.montar(escala, lem, inicio, fim, bloqueios, publicado)
        if itens:
            return dia.isoformat(), itens[0]
    raise Recusado("nenhuma ocorrência com pessoa escalada nos próximos dias")


def teste(raiz, ambiente, escala_id, lembrete_id, rotulo, enviar=False, agora=None,
          abrir=urllib.request.urlopen, dormir=time.sleep, publicado=None):
    agora = aw.hoje_sao_paulo(agora)
    banco, bloqueios = carregar(raiz, ambiente)
    escala = next((e for e in banco["escalas"] if e["id"] == escala_id), None)
    if escala is None:
        raise Recusado("escala não encontrada")
    lem = escalas.lembrete_da_escala(escala, lembrete_id)
    if publicado is None and escala["origem"] == "publicada":
        publicado = aw.carregar_publicado(ambiente.get("ESCALA_SITE_URL") or aw.SITE_PADRAO, abrir=abrir)
    dia, item = proxima_ocorrencia(escala, lem, bloqueios, publicado, agora.date())
    texto = "[TESTE] " + item["mensagem"]
    chave_teste = f"teste:{rotulo}:{escala_id}:{lembrete_id}"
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
    instancia_teste = (ambiente.get("TESTE_INSTANCIA_DESTINO") or "").strip()
    if not instancia_teste or instancia_teste == cfg["instancia"]:
        raise Recusado("TESTE_INSTANCIA_DESTINO ausente ou igual ao remetente")
    destino = destino_de_teste(aw.Evolution(cfg["url"], remetente.chave, instancia_teste, abrir=abrir, dormir=dormir), ambiente)
    contatos = {tel for e in banco["escalas"] for p in e["pessoas"]
                for tel in aw.equivalentes_telefone(aw.normalizar_telefone(p.get("telefone")))}
    if not destino or aw.equivalentes_telefone(destino) & contatos:
        raise Recusado("destino de teste coincide com o telefone de alguém da escala")
    if destino.endswith(cfg["sufixo"]):
        raise Recusado("destino de teste é o próprio remetente")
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
    ap.add_argument("--enviar", action="store_true", help="com --teste: envia de fato ao número do dono")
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
            falhou = any(isinstance(b.get("resultado"), dict) and any(k.startswith(("falhou", "incerto")) for k in b["resultado"])
                         for b in r["lembretes"])
            return 1 if falhou else 0
        if a.teste:
            r = teste(raiz, amb, a.escala, a.lembrete, a.rotulo, enviar=a.enviar, agora=agora, abrir=abrir, dormir=dormir)
            print(json.dumps(r, ensure_ascii=False, indent=2))
            return 0 if r["resultado"] in ("enviado", "prévia (nada enviado)") or r["resultado"].startswith("já tentado") else 1
        raise Recusado("informe --agendado, --teste ou --envio-geral")
    except (Recusado, aw.Recusado, ValueError, OSError, json.JSONDecodeError) as e:
        # Mensagens de recusa não carregam dado pessoal (nenhuma interpola nome ou telefone).
        print(json.dumps({"recusado": str(e)}, ensure_ascii=False), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(principal())
