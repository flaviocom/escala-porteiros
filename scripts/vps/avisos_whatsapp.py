#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
AVISOS DA ESCALA NO WHATSAPP — mensagem PESSOAL para cada irmão escalado, enviada pelo número
dedicado (o "4950") através da Evolution API que roda na VPS do Charmway.

SOL-20261228-15 (28/12/2026), pedido do dono: "quero enviar mensagens via WhatsApp do meu número
4950 para os irmãos quando eles estão escalados (…) implementar no padrão ouro." Substitui o
`lembrete_individual.py` de 19/08/2026 (S-064/S-066), que nunca foi instalado, e mantém o que ele
tinha de certo: as duas cadências pesquisadas (S-065) e os dois consertos de janela da S-066.

── O QUE MUDOU EM RELAÇÃO AO SCRIPT DE AGOSTO, E POR QUÊ ─────────────────────────────────────────
1. 🔴 TELEFONE NUNCA MAIS NO DADO PÚBLICO. O desenho de agosto lia o telefone de `pessoas.json` —
   que é publicado no GitHub Pages de um repositório PÚBLICO. Bastaria o dono digitar o primeiro
   telefone no admin para o número de um irmão ficar na internet. Agora o telefone (e o nome
   completo) vivem SÓ num arquivo privado na VPS (`contatos.json`, permissão 600, fora de qualquer
   git). Do dado público este script usa apenas id, nome curto, `ativo` e os turnos — e IGNORA
   qualquer telefone que apareça lá, avisando no relatório.
2. 🔴 A CHAVE TINHA O NOME ERRADO. O script de agosto procurava `AUTHENTICATION_API_KEY` em
   `/opt/charmway-crm/.env`; medido ao vivo em 28/12/2026, a variável lá se chama `EVO_API_KEY`.
   Ele nunca teria autenticado (HTTP 401 na sonda). Agora a configuração vem de variáveis de
   ambiente com nome declarado (`EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `EVOLUTION_INSTANCE`) e a
   chave pode ser APONTADA para o arquivo onde já vive — uma cópia só do segredo.
3. DRY-RUN É O PADRÃO. Sem `--enviar`, nada sai: o script mostra quem receberia o quê, com o
   telefone mascarado. Com `--enviar` e configuração faltando, ele RECUSA (código 2) antes de
   tocar na rede.
4. NUNCA DUAS VEZES O MESMO AVISO. Registro idempotente (`registro-envios.jsonl`) por
   modo + data-alvo + irmão. O registro é RESERVADO antes do envio e CONFIRMADO depois; reserva
   sem confirmação (queda no meio, timeout) vira "incerto" e não é reenviada sozinha — melhor um
   aviso a menos do que dois iguais.
5. RETENTATIVA SÓ QUANDO É SEGURO. Repete apenas o que com certeza não foi aceito (HTTP 429 e
   503, conexão recusada), com espera crescente. Timeout, reset e 502/504 NÃO repetem: a mensagem
   pode ter saído.
6. RITMO HUMANO. Intervalo entre envios (padrão 8 s + até 4 s aleatórios) e teto por execução.
7. CONFERE O REMETENTE. Antes do primeiro envio real: a instância tem de estar `open` e, se
   `EVOLUTION_NUMERO_SUFIXO` estiver definido, o número dono da instância tem de terminar nele.
   Chip errado não dispara.

── ONDE VIVE ─────────────────────────────────────────────────────────────────────────────────────
VPS do Charmway · /root/escala_lembrete/avisos_whatsapp.py (cópia; a VPS não é repo — padrão da
casa). Ao lado dele: `.env` (configuração, permissão 600), `contatos.json` (privado, 600),
`registro-envios.jsonl` (o registro), `STOP` (kill-switch: presente = `--enviar` recusa).
Guia completo: docs/AVISOS_WHATSAPP.md.

── USO ───────────────────────────────────────────────────────────────────────────────────────────
  python3 avisos_whatsapp.py --modo diario            # prévia de amanhã (nada é enviado)
  python3 avisos_whatsapp.py --modo semanal           # prévia da semana
  python3 avisos_whatsapp.py --modo diario --data 2027-01-03 --json
  python3 avisos_whatsapp.py --verificar              # só confere a instância (leitura)
  python3 avisos_whatsapp.py --modo diario --enviar   # ENVIO REAL — só com aprovação do dono

Só biblioteca padrão do Python 3 (a VPS não tem Node, medido em 28/12/2026).
"""
import argparse
import hashlib
import json
import os
import random
import re
import socket
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

AQUI = os.path.dirname(os.path.abspath(__file__))
SITE_PADRAO = "https://flaviocom.github.io/escala-porteiros/"
ROTULO_TURNO = {"MANHA": "manhã", "TARDE": "tarde", "NOITE": "noite"}
DIAS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"]
DIAS_CURTO = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"]
RETENTAVEIS = {429, 503}   # recusados ANTES de processar — seguro repetir
AMBIGUOS = {500, 502, 504} # pode ter sido aceito antes do erro — nunca repetir (500 entrou na REVISA, B3)

# Códigos de saída — o cron e quem lê o log decidem por eles.
SAIDA_OK = 0
SAIDA_FALHA_ENVIO = 1
SAIDA_RECUSADO = 2


class Recusado(Exception):
    """Pré-condição de segurança não atendida — nada foi enviado."""


# ── Configuração ──────────────────────────────────────────────────────────────────────────────────

def carregar_env_arquivo(caminho, ambiente):
    """Lê `CHAVE=valor` de um arquivo `.env` SEM sobrescrever o que já está no ambiente."""
    if not caminho or not os.path.exists(caminho):
        return
    with open(caminho, encoding="utf-8") as f:
        for linha in f:
            linha = linha.strip()
            if not linha or linha.startswith("#") or "=" not in linha:
                continue
            nome, valor = linha.split("=", 1)
            nome = nome.strip()
            valor = valor.strip().strip('"').strip("'")
            if nome and nome not in ambiente:
                ambiente[nome] = valor


def ler_variavel_de_arquivo(apontador):
    """`/caminho/.env#NOME` → valor de NOME naquele arquivo. Permite que a chave da Evolution
    continue vivendo num lugar só (`/opt/charmway-crm/.env`, variável `EVO_API_KEY`)."""
    if "#" not in apontador:
        raise Recusado(f"EVOLUTION_API_KEY_ARQUIVO precisa do formato caminho#NOME (veio sem '#')")
    caminho, nome = apontador.rsplit("#", 1)
    if not os.path.exists(caminho):
        raise Recusado(f"arquivo da chave não encontrado: {caminho}")
    with open(caminho, encoding="utf-8") as f:
        for linha in f:
            m = re.match(r"^\s*" + re.escape(nome) + r"\s*=\s*(.*)$", linha)
            if m:
                valor = m.group(1).strip().strip('"').strip("'")
                if valor:
                    return valor
    raise Recusado(f"variável {nome} não encontrada em {caminho}")


def configuracao(ambiente):
    """Monta a configuração de envio a partir do ambiente. Não valida aqui — `exigir_envio` valida."""
    ambiente = ambiente or {}
    chave = ambiente.get("EVOLUTION_API_KEY") or ""
    apontador = ambiente.get("EVOLUTION_API_KEY_ARQUIVO") or ""
    return {
        "url": (ambiente.get("EVOLUTION_API_URL") or "").rstrip("/"),
        "chave": chave,
        "chave_arquivo": apontador,
        "instancia": ambiente.get("EVOLUTION_INSTANCE") or "",
        "sufixo": re.sub(r"\D", "", ambiente.get("EVOLUTION_NUMERO_SUFIXO") or ""),
        "site": ambiente.get("ESCALA_SITE_URL") or SITE_PADRAO,
    }


def exigir_envio(cfg):
    """Recusa o envio real quando falta configuração. Devolve a chave resolvida."""
    faltando = [n for n, v in (("EVOLUTION_API_URL", cfg["url"]), ("EVOLUTION_INSTANCE", cfg["instancia"])) if not v]
    if not cfg["chave"] and not cfg["chave_arquivo"]:
        faltando.append("EVOLUTION_API_KEY (ou EVOLUTION_API_KEY_ARQUIVO)")
    if faltando:
        raise Recusado("envio real recusado — falta configurar: " + ", ".join(faltando))
    return cfg["chave"] or ler_variavel_de_arquivo(cfg["chave_arquivo"])


# ── Datas (fuso de São Paulo) ─────────────────────────────────────────────────────────────────────

def hoje_sao_paulo(agora=None):
    try:
        from zoneinfo import ZoneInfo
        fuso = ZoneInfo("America/Sao_Paulo")
    except Exception:  # sem base de fusos: UTC-3 fixo (o Brasil não tem horário de verão desde 2019)
        fuso = timezone(timedelta(hours=-3))
    return (agora or datetime.now(timezone.utc)).astimezone(fuso)


def dia_da_semana(data_iso):
    # 0=domingo … 6=sábado — mesma convenção do domínio TypeScript (`diaDaSemana`).
    return (datetime.strptime(data_iso, "%Y-%m-%d").weekday() + 1) % 7


def somar_dias(data_iso, n):
    return (datetime.strptime(data_iso, "%Y-%m-%d") + timedelta(days=n)).strftime("%Y-%m-%d")


def domingo_da_semana(data_iso):
    return somar_dias(data_iso, -dia_da_semana(data_iso))


def data_br(data_iso):
    return "/".join(reversed(data_iso.split("-")))


def validar_data(data_iso):
    try:
        datetime.strptime(data_iso, "%Y-%m-%d")
    except (TypeError, ValueError):
        raise Recusado(f"data inválida: {data_iso!r} (use AAAA-MM-DD)")
    return data_iso


# ── Telefones ─────────────────────────────────────────────────────────────────────────────────────

def normalizar_telefone(texto):
    """Qualquer formatação → dígitos com DDI 55 (ex.: "5511999998888"), ou "" se não reconhecível.
    Mesma regra do antigo `src/utils/telefone.ts`: 10 ou 11 dígitos ganham o 55; 12 ou 13 já
    começando com 55 ficam como estão."""
    d = re.sub(r"\D", "", str(texto or ""))
    if len(d) in (10, 11):
        d = "55" + d
    if len(d) in (12, 13) and d.startswith("55"):
        return d
    return ""


def mascarar_telefone(tel):
    """A saída mostra somente os quatro dígitos finais, mesmo quando já veio mascarada."""
    d = re.sub(r"\D", "", str(tel or ""))
    return f"****-{d[-4:]}" if len(d) >= 4 else "****"


def equivalentes_telefone(tel):
    """Inclui a forma BR antiga/atual de celular para impedir reativação por mudança do nono dígito."""
    d = normalizar_telefone(tel)
    formas = {d} if d else set()
    if len(d) == 13 and d[:4] == "55" + d[2:4] and d[4] == "9" and d[5] in "6789":
        formas.add(d[:4] + d[5:])
    elif len(d) == 12 and d[4] in "6789":
        formas.add(d[:4] + "9" + d[4:])
    return formas


# ── Dados ─────────────────────────────────────────────────────────────────────────────────────────

def carregar_bloqueios(caminho):
    """Lê o arquivo privado e separado de exclusões, sem nomes: ids e telefones normalizados."""
    if not caminho or not os.path.exists(caminho):
        raise Recusado("arquivo privado de bloqueios não encontrado; geração de destinatários recusada")
    try:
        with open(caminho, encoding="utf-8") as f:
            dados = json.load(f)
    except (OSError, UnicodeError, json.JSONDecodeError):
        raise Recusado("arquivo privado de bloqueios inválido ou ilegível; geração de destinatários recusada")
    if (not isinstance(dados, dict) or type(dados.get("versao")) is not int or dados["versao"] != 1
            or not isinstance(dados.get("ids"), list) or not isinstance(dados.get("telefones"), list)):
        raise Recusado("formato do arquivo privado de bloqueios inválido; esperados versao, ids e telefones")
    ids = set()
    for pid in dados["ids"]:
        if not isinstance(pid, str) or not pid.strip():
            raise Recusado("id inválido no arquivo privado de bloqueios")
        ids.add(pid.strip())
    telefones = set()
    for valor in dados["telefones"]:
        telefone = normalizar_telefone(valor) if isinstance(valor, str) else ""
        if not telefone:
            raise Recusado("telefone inválido no arquivo privado de bloqueios")
        telefones.update(equivalentes_telefone(telefone))
    return {"ids": ids, "telefones": telefones}


def carregar_contatos(caminho, bloqueios=None):
    """Arquivo privado: id, telefone, nomeCompleto, comoChamar e ativo; aplica bloqueios por id e número."""
    if not caminho or not os.path.exists(caminho):
        return {}, [f"arquivo de contatos não encontrado: {caminho} — ninguém recebe aviso individual"]
    with open(caminho, encoding="utf-8") as f:
        dados = json.load(f)
    bloqueios = bloqueios or {"ids": set(), "telefones": set()}
    problemas, mapa = [], {}
    omitidos = 0
    for c in (dados or {}).get("contatos", []) or []:
        pid = (c or {}).get("id")
        if not pid:
            problemas.append("contato sem id ignorado")
            continue
        if c.get("ativo") is False:
            continue
        tel = normalizar_telefone(c.get("telefone"))
        if not tel:
            problemas.append(f"{pid}: telefone ausente ou inválido — ignorado")
            continue
        if pid in bloqueios["ids"] or equivalentes_telefone(tel).intersection(bloqueios["telefones"]):
            omitidos += 1
            continue
        if pid in mapa:
            problemas.append(f"{pid}: contato duplicado — vale o primeiro")
            continue
        nome_completo = c.get("nomeCompleto")
        como_chamar = c.get("comoChamar")
        mapa[pid] = {"id": pid, "telefone": tel,
                     "nomeCompleto": nome_completo.strip() if isinstance(nome_completo, str) else "",
                     "comoChamar": como_chamar.strip() if isinstance(como_chamar, str) else ""}
    if omitidos:
        problemas.append(f"{omitidos} contato(s) omitido(s) pelo arquivo privado de bloqueios")
    return mapa, problemas


def baixar_json(site, caminho, abrir=urllib.request.urlopen):
    url = f"{site.rstrip('/')}/{caminho}?cb={int(time.time())}"
    with abrir(url, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def carregar_publicado(site, abrir=urllib.request.urlopen, pasta_local=None):
    """Pessoas, blocos e título — do site publicado (o mesmo que os irmãos veem) ou de uma pasta local."""
    if pasta_local:
        def ler(n):
            with open(os.path.join(pasta_local, n), encoding="utf-8") as f:
                return json.load(f)
        return ler("pessoas.json"), ler("blocos.json"), ler("config.json")
    return (baixar_json(site, "dados/pessoas.json", abrir),
            baixar_json(site, "dados/blocos.json", abrir),
            baixar_json(site, "dados/config.json", abrir))


def telefones_no_publico(pessoas):
    """Quantas pessoas do dado PÚBLICO carregam telefone — deveria ser sempre zero."""
    return sum(1 for p in (pessoas or {}).get("pessoas", []) if p.get("telefone"))


# ── Seleção (pura) ────────────────────────────────────────────────────────────────────────────────

def _turnos_entre(blocos, inicio, fim):
    return [t for b in (blocos or {}).get("blocos", []) for t in b.get("turnos", [])
            if inicio <= t.get("data", "") <= fim and not t.get("santaCeia")]


def _cruzar(turnos, pessoas, contatos):
    resultado = []
    for p in (pessoas or {}).get("pessoas", []):
        if not p.get("ativo", True):
            continue
        contato = contatos.get(p.get("id"))
        if not contato:
            continue
        seus = sorted((t for t in turnos if p["id"] in (t.get("pessoas") or [])),
                      key=lambda t: (t["data"], ["MANHA", "TARDE", "NOITE"].index(t["tipo"]) if t.get("tipo") in ROTULO_TURNO else 9))
        if seus:
            resultado.append((p, contato, seus))
    return resultado


def selecionar_diario(alvo, pessoas, blocos, contatos):
    """Quem tem contato privado, está ativo E escalado em `alvo`."""
    return _cruzar(_turnos_entre(blocos, alvo, alvo), pessoas, contatos)


def selecionar_semanal(alvo, pessoas, blocos, contatos):
    """Semana de `alvo` (domingo a domingo seguinte, como o filtro "Esta Semana" da tela), DE HOJE
    PRA FRENTE. `fim` é devolvido daqui e nunca recalculado por quem monta a mensagem — os dois
    defeitos da S-066 (turno já passado listado; texto prometendo um dia que o filtro não buscou)."""
    fim = somar_dias(domingo_da_semana(alvo), 7)
    inicio = alvo
    return inicio, fim, _cruzar(_turnos_entre(blocos, inicio, fim), pessoas, contatos)


# ── Mensagens (modelo da casa — docs/COMUNICACOES.md, pesquisa S-065) ─────────────────────────────

def _rotulo(t):
    return t.get("rotulo") or ROTULO_TURNO.get(t.get("tipo"), t.get("tipo", ""))


def _saudacao(pessoa, contato):
    return (contato or {}).get("comoChamar") or pessoa.get("nome") or ""


def _modelos():
    try:
        from scripts.vps import mensagens
    except ModuleNotFoundError:
        import mensagens
    return mensagens


def montar_mensagem_diaria(pessoa, contato, data_iso, turnos, titulo, site, horarios=None):
    """Formato aprovado da igreja (SOL-20261229-29) — o MESMO texto do cadastro privado
    (`modelos-aprovados.json`, `igreja-vespera-v1`). A R3 tinha trocado por um modelo genérico."""
    m = _modelos()
    valores = m.contexto(_saudacao(pessoa, contato), titulo, list(turnos), data_iso, data_iso, site, horarios)
    return m.preencher(m.MODELOS_APROVADOS["igreja-vespera-v1"]["texto"], valores)


def montar_mensagem_semanal(pessoa, contato, inicio, fim, turnos, titulo, site, horarios=None):
    m = _modelos()
    valores = m.contexto(_saudacao(pessoa, contato), titulo, list(turnos), inicio, fim, site, horarios)
    return m.preencher(m.MODELOS_APROVADOS["igreja-semanal-v1"]["texto"], valores)


def montar_avisos(modo, alvo, pessoas, blocos, contatos, titulo, site):
    """Lista de avisos prontos: [{chave, pessoaId, nome, telefone, mensagem, turnos}]."""
    avisos = []
    if modo == "diario":
        for p, c, ts in selecionar_diario(alvo, pessoas, blocos, contatos):
            avisos.append(_aviso("diario", alvo, p, c, ts, montar_mensagem_diaria(p, c, alvo, ts, titulo, site)))
    else:
        inicio, fim, sel = selecionar_semanal(alvo, pessoas, blocos, contatos)
        for p, c, ts in sel:
            avisos.append(_aviso("semanal", inicio, p, c, ts, montar_mensagem_semanal(p, c, inicio, fim, ts, titulo, site)))
    return avisos


def chave_aviso(modo, referencia, pessoa_id):
    """A identidade do aviso: modo + data de referência + irmão. Mudar o texto não gera outro aviso."""
    return f"{modo}:{referencia}:{pessoa_id}"


def _aviso(modo, referencia, p, c, turnos, mensagem):
    return {
        "chave": chave_aviso(modo, referencia, p["id"]),
        "pessoaId": p["id"],
        "nome": p.get("nome", p["id"]),
        "nomeCompleto": c.get("nomeCompleto") or p.get("nome", p["id"]),
        "comoChamar": c.get("comoChamar") or p.get("nome", p["id"]),
        "telefone": c["telefone"],
        "turnos": [f"{t['data']} {_rotulo(t)}" for t in turnos],
        "mensagem": mensagem,
    }


# ── Registro idempotente ──────────────────────────────────────────────────────────────────────────

class Registro:
    """Arquivo JSONL só de acréscimo. Estado de cada chave = o último evento dela:
    `reservado` (envio começou) → `enviado` | `falhou` (com certeza não saiu) | `incerto`."""

    def __init__(self, caminho):
        self.caminho = caminho
        self.estado = {}
        if caminho and os.path.exists(caminho):
            with open(caminho, encoding="utf-8") as f:
                for linha in f:
                    linha = linha.strip()
                    if not linha:
                        continue
                    try:
                        ev = json.loads(linha)
                    except ValueError:
                        continue  # linha truncada por queda: ignora, não derruba o registro todo
                    if ev.get("chave"):
                        self.estado[ev["chave"]] = ev.get("estado")

    def situacao(self, chave):
        """'livre' | 'enviado' | 'incerto' (reservado sem desfecho, ou incerto declarado)."""
        e = self.estado.get(chave)
        if e is None or e == "falhou":
            return "livre"
        if e == "enviado":
            return "enviado"
        return "incerto"

    def anotar(self, chave, estado, **extra):
        ev = {"chave": chave, "estado": estado, "em": datetime.now(timezone.utc).isoformat(timespec="seconds")}
        ev.update(extra)
        with open(self.caminho, "a", encoding="utf-8") as f:
            f.write(json.dumps(ev, ensure_ascii=False) + "\n")
            f.flush()
            os.fsync(f.fileno())
        self.estado[chave] = estado


class Trava:
    """Impede duas execuções simultâneas (cron sobreposto) — arquivo criado de forma exclusiva."""

    def __init__(self, caminho, validade_s=3 * 3600):
        self.caminho, self.validade_s, self.fd = caminho, validade_s, None

    def __enter__(self):
        if os.path.exists(self.caminho) and time.time() - os.path.getmtime(self.caminho) > self.validade_s:
            os.remove(self.caminho)  # trava velha de uma execução que morreu
        try:
            self.fd = os.open(self.caminho, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            raise Recusado(f"outra execução em andamento (trava {self.caminho})")
        os.write(self.fd, str(os.getpid()).encode())
        return self

    def __exit__(self, *_):
        os.close(self.fd)
        os.remove(self.caminho)


# ── Evolution API ─────────────────────────────────────────────────────────────────────────────────

class Evolution:
    """Cliente mínimo. `abrir` e `dormir` são injetáveis para os testes (nenhum teste toca a rede)."""

    def __init__(self, url, chave, instancia, abrir=urllib.request.urlopen, dormir=time.sleep,
                 tentativas=3, espera_base=2.0, timeout=30):
        self.url, self.chave, self.instancia = url.rstrip("/"), chave, instancia
        self.abrir, self.dormir = abrir, dormir
        self.tentativas, self.espera_base, self.timeout = tentativas, espera_base, timeout

    def _pedir(self, metodo, caminho, corpo=None):
        dados = json.dumps(corpo).encode("utf-8") if corpo is not None else None
        req = urllib.request.Request(f"{self.url}{caminho}", data=dados, method=metodo,
                                     headers={"Content-Type": "application/json", "apikey": self.chave})
        with self.abrir(req, timeout=self.timeout) as r:
            texto = r.read().decode("utf-8", errors="replace")
            try:
                return r.status, (json.loads(texto) if texto.strip() else {})
            except ValueError:
                return r.status, {}  # 2xx com corpo que não é JSON: o aceite vale, o id fica vazio

    def estado(self):
        """Leitura: estado da conexão e número dono da instância."""
        _, conn = self._pedir("GET", f"/instance/connectionState/{self.instancia}")
        estado = ((conn or {}).get("instance") or {}).get("state") or (conn or {}).get("state")
        _, lista = self._pedir("GET", f"/instance/fetchInstances?instanceName={self.instancia}")
        dono = ""
        for i in (lista if isinstance(lista, list) else []):
            if i.get("name") == self.instancia:
                dono = re.sub(r"\D", "", str(i.get("ownerJid") or "").split("@")[0])
        return {"estado": estado, "dono": dono}

    def conferir_remetente(self, sufixo):
        e = self.estado()
        if e["estado"] != "open":
            raise Recusado(f"instância {self.instancia} não está conectada (estado: {e['estado']})")
        if sufixo and not e["dono"].endswith(sufixo):
            # Sem dígitos na mensagem: ela vai para o log do cron (achado A4 da auditoria R5).
            raise Recusado("a instância configurada pertence a outro número; envio recusado")
        return e

    def enviar_texto(self, telefone, texto):
        """Devolve {'resultado': 'enviado'|'falhou'|'incerto', 'http', 'id', 'erro', 'tentativas'}.

        Três classes, decididas pelo que se SABE sobre o destino da mensagem:
          · repete  — certeza de que NÃO foi aceita: HTTP 429/503 (o servidor recusou antes de
                      processar) ou conexão recusada / nome não resolvido (nada chegou a sair);
          · falhou  — certeza de que não foi aceita e repetir não ajuda: demais 4xx/5xx;
          · incerto — PODE ter saído: timeout, reset, resposta cortada, 502/504 de gateway, qualquer
                      erro inesperado. Não repete, e a próxima execução também não (achados A2–A4
                      da auditoria de 28/12/2026: liberar isso como "falhou" duplicava o aviso)."""
        return self._enviar(f"/message/sendText/{self.instancia}", {"number": telefone, "text": texto})

    def enviar_imagem(self, destino, png_base64, legenda, nome_arquivo="escala.png"):
        """Imagem PNG com legenda (SOL-20261231-02). Mesma classificação enviado/falhou/incerto."""
        return self._enviar(f"/message/sendMedia/{self.instancia}", {
            "number": destino, "mediatype": "image", "mimetype": "image/png",
            "caption": legenda, "media": png_base64, "fileName": nome_arquivo})

    def mensagens_recebidas(self, jid, desde_epoch):
        """Textos que ESTE número recebeu de `jid` depois de `desde_epoch` (leitura; SOL-20261231-02).

        MEDIDO em 31/12/2026: a resposta do 2614 ao 4950 chega com `remoteJid` em LID (`…@lid`) e o
        número em `remoteJidAlt`. Buscar só por `remoteJid` não a encontra; por isso as duas buscas."""
        vistos, textos = set(), []
        for campo in ("remoteJid", "remoteJidAlt"):
            _, resp = self._pedir("POST", f"/chat/findMessages/{self.instancia}",
                                  {"where": {"key": {campo: jid}}, "page": 1, "offset": 50})
            registros = ((resp or {}).get("messages") or {}).get("records") if isinstance(resp, dict) else resp
            for m in registros or []:
                chave = m.get("key") or {}
                ident = chave.get("id") or id(m)
                if ident in vistos or chave.get("fromMe") or int(m.get("messageTimestamp") or 0) < desde_epoch:
                    continue
                vistos.add(ident)
                corpo = m.get("message") or {}
                textos.append(corpo.get("conversation") or (corpo.get("extendedTextMessage") or {}).get("text") or "")
        return textos

    def _enviar(self, caminho, corpo):
        ultimo = None
        for n in range(1, self.tentativas + 1):
            try:
                status, resp = self._pedir("POST", caminho, corpo)
                ident = ((resp or {}).get("key") or {}).get("id") if isinstance(resp, dict) else None
                return {"resultado": "enviado", "http": status, "id": ident, "tentativas": n}
            except urllib.error.HTTPError as e:
                if e.code in AMBIGUOS:
                    return {"resultado": "incerto", "http": e.code, "erro": f"HTTP {e.code} (gateway)", "tentativas": n}
                ultimo = {"resultado": "falhou", "http": e.code, "erro": f"HTTP {e.code}", "tentativas": n}
                if e.code not in RETENTAVEIS:
                    return ultimo
            except urllib.error.URLError as e:
                motivo = getattr(e, "reason", e)
                if not isinstance(motivo, (ConnectionRefusedError, socket.gaierror)):
                    return {"resultado": "incerto", "erro": f"conexão: {motivo}", "tentativas": n}
                ultimo = {"resultado": "falhou", "erro": f"conexão: {motivo}", "tentativas": n}
            except Exception as e:  # timeout, reset, resposta cortada: pode ter saído
                return {"resultado": "incerto", "erro": f"{type(e).__name__}: {e}", "tentativas": n}
            if n < self.tentativas:
                self.dormir(self.espera_base * (2 ** (n - 1)))
        return ultimo


# ── Execução ──────────────────────────────────────────────────────────────────────────────────────

def processar(avisos, registro, enviar=False, cliente=None, intervalo=8.0, variacao=4.0,
              max_envios=50, dormir=time.sleep, reenviar_incertos=False, sorteio=random.random):
    """Aplica idempotência, ritmo e teto. Em dry-run não escreve no registro nem toca a rede."""
    itens, enviados = [], 0
    for aviso in avisos:
        item = {"chave": aviso["chave"], "nome": aviso["nome"],
                "nomeCompleto": aviso.get("nomeCompleto", aviso["nome"]),
                "comoChamar": aviso.get("comoChamar", aviso["nome"]),
                "telefone": mascarar_telefone(aviso["telefone"]),
                "turnos": aviso["turnos"], "mensagem": aviso["mensagem"]}
        sit = registro.situacao(aviso["chave"])
        if sit == "enviado":
            item["resultado"] = "duplicado (já enviado antes — pulado)"
        elif sit == "incerto" and not reenviar_incertos:
            item["resultado"] = "incerto (envio anterior sem confirmação — pulado; confira e use --reenviar-incertos)"
        elif not enviar:
            item["resultado"] = "prévia (dry-run — nada enviado)"
        elif enviados >= max_envios:
            item["resultado"] = f"adiado (teto de {max_envios} envios por execução)"
        else:
            if enviados > 0:
                dormir(intervalo + variacao * sorteio())
            hash_msg = hashlib.sha256(aviso["mensagem"].encode("utf-8")).hexdigest()[:16]
            registro.anotar(aviso["chave"], "reservado", telefone=item["telefone"], hash=hash_msg)
            r = cliente.enviar_texto(aviso["telefone"], aviso["mensagem"])
            registro.anotar(aviso["chave"], r["resultado"], telefone=item["telefone"], hash=hash_msg,
                            http=r.get("http"), id=r.get("id"), erro=r.get("erro"), tentativas=r.get("tentativas"))
            enviados += 1 if r["resultado"] == "enviado" else 0
            item["resultado"] = {"enviado": "enviado", "falhou": f"FALHOU ({r.get('erro')})",
                                 "incerto": f"INCERTO ({r.get('erro')}) — não será reenviado sozinho"}[r["resultado"]]
            item["http"] = r.get("http")
        itens.append(item)
    return itens


def resumir(itens):
    cont = {}
    for i in itens:
        k = i["resultado"].split(" ")[0].lower()
        cont[k] = cont.get(k, 0) + 1
    return cont


def imprimir(relatorio):
    print(f"=== Avisos da escala — modo {relatorio['modo']}, referência {relatorio['referencia']} "
          f"({'ENVIO REAL' if relatorio['enviar'] else 'DRY-RUN: nada será enviado'}) ===")
    for p in relatorio["problemas"]:
        print(f"⚠️  {p}")
    if not relatorio["itens"]:
        print("Ninguém com contato cadastrado está escalado neste período — nada a enviar.")
    for i in relatorio["itens"]:
        print(f"\n--- {i.get('nomeCompleto', i['nome'])} · chamado de {i.get('comoChamar', i['nome'])} · "
              f"{mascarar_telefone(i['telefone'])} · {i['chave']} → {i['resultado']}")
        print(i["mensagem"])
    print(f"\nResumo: {json.dumps(relatorio['resumo'], ensure_ascii=False)}")


def principal(argv=None, ambiente=None, abrir=urllib.request.urlopen, dormir=time.sleep, agora=None):
    ap = argparse.ArgumentParser(description="Avisos da escala de porteiros no WhatsApp (dry-run por padrão).")
    ap.add_argument("--modo", choices=["diario", "semanal"])
    ap.add_argument("--data", help="AAAA-MM-DD — diário: o dia do culto; semanal: o dia do disparo")
    ap.add_argument("--enviar", action="store_true", help="ENVIO REAL. Sem isto, só prévia.")
    ap.add_argument("--verificar", action="store_true", help="Só confere a instância (leitura) e sai.")
    ap.add_argument("--contatos", default=os.path.join(AQUI, "contatos.json"))
    ap.add_argument("--bloqueios", default=os.path.join(AQUI, "bloqueios.json"),
                    help="arquivo privado e separado de bloqueios por id e telefone")
    ap.add_argument("--registro", default=os.path.join(AQUI, "registro-envios.jsonl"))
    ap.add_argument("--env-arquivo", default=os.path.join(AQUI, ".env"))
    ap.add_argument("--dados-locais", help="pasta com pessoas.json/blocos.json/config.json (em vez do site)")
    ap.add_argument("--intervalo", type=float, default=8.0)
    ap.add_argument("--variacao", type=float, default=4.0)
    ap.add_argument("--max-envios", type=int, default=50)
    ap.add_argument("--reenviar-incertos", action="store_true", help="reenvia o que ficou INCERTO (pode ter saído!). Só depois de conferir no WhatsApp que não chegou.")
    ap.add_argument("--json", action="store_true", help="relatório em JSON")
    a = ap.parse_args(argv)

    amb = dict(os.environ if ambiente is None else ambiente)
    carregar_env_arquivo(a.env_arquivo, amb)
    cfg = configuracao(amb)
    stop = os.path.join(os.path.dirname(os.path.abspath(a.registro)), "STOP")

    try:
        if a.verificar:
            chave = exigir_envio(cfg)
            e = Evolution(cfg["url"], chave, cfg["instancia"], abrir=abrir).estado()
            ok = e["estado"] == "open" and (not cfg["sufixo"] or e["dono"].endswith(cfg["sufixo"]))
            print(json.dumps({"instancia": cfg["instancia"], "estado": e["estado"],
                              "dono": mascarar_telefone(e["dono"]), "sufixoConfere": ok}, ensure_ascii=False))
            return SAIDA_OK if ok else SAIDA_RECUSADO
        if not a.modo:
            raise Recusado("informe --modo diario|semanal (ou --verificar)")
        bloqueios = carregar_bloqueios(a.bloqueios)
        hoje = hoje_sao_paulo(agora).strftime("%Y-%m-%d")
        alvo = validar_data(a.data) if a.data else (somar_dias(hoje, 1) if a.modo == "diario" else hoje)

        cliente = None
        if a.enviar:
            if os.path.exists(os.path.join(AQUI, "escalas.json")):
                raise Recusado("cadastro migrado: envio pelo arquivo antigo desativado")
            if os.path.exists(stop):
                raise Recusado(f"STOP presente ({stop}) — kill-switch ligado, envio real recusado")
            chave = exigir_envio(cfg)
            cliente = Evolution(cfg["url"], chave, cfg["instancia"], abrir=abrir, dormir=dormir)

        pessoas, blocos, config = carregar_publicado(cfg["site"], abrir=abrir, pasta_local=a.dados_locais)
        titulo = ((config or {}).get("identidade") or {}).get("titulo") or "Escala"
        contatos, problemas = carregar_contatos(a.contatos, bloqueios)
        vazados = telefones_no_publico(pessoas)
        if vazados:
            problemas.append(f"🔴 {vazados} telefone(s) no dado PÚBLICO (pessoas.json) — ignorados; remova-os do site")
        avisos = montar_avisos(a.modo, alvo, pessoas, blocos, contatos, titulo, cfg["site"])

        def executar():
            if cliente and avisos:
                cliente.conferir_remetente(cfg["sufixo"])
            return processar(avisos, Registro(a.registro), enviar=a.enviar, cliente=cliente,
                             intervalo=a.intervalo, variacao=a.variacao, max_envios=a.max_envios,
                             dormir=dormir, reenviar_incertos=a.reenviar_incertos)

        if a.enviar:
            with Trava(a.registro + ".trava"):
                itens = executar()
        else:
            itens = executar()

        referencia = avisos[0]["chave"].split(":")[1] if avisos else alvo
        relatorio = {"modo": a.modo, "referencia": referencia, "enviar": a.enviar,
                     "problemas": problemas, "itens": itens, "resumo": resumir(itens)}
        if a.json:
            relatorio_saida = {**relatorio, "itens": [
                {**item, "telefone": mascarar_telefone(item["telefone"])} for item in itens
            ]}
            print(json.dumps(relatorio_saida, ensure_ascii=False, indent=2))
        else:
            imprimir(relatorio)
        # Incerto PENDENTE de execução anterior também é falha (achado B1 da REVISA): sem isto o
        # cron voltava a sair 0 na 2ª execução e ninguém via o aviso que pode não ter chegado.
        falhou = any(i["resultado"].lower().startswith(("falhou", "incerto")) for i in itens)
        return SAIDA_FALHA_ENVIO if falhou else SAIDA_OK
    except Recusado as e:
        print(f"🔴 RECUSADO: {e}", file=sys.stderr)
        return SAIDA_RECUSADO


if __name__ == "__main__":
    sys.exit(principal())
