"""Cadastro privado e prévias por equipe. A publicação permanece a fonte de turnos de porteiros."""
import argparse
import datetime as dt
import hashlib
import json
import os
import re
import sys

try:
    from scripts.vps import avisos_whatsapp as aw
except ModuleNotFoundError:  # Execução operacional via "python escalas.py" na VPS.
    import avisos_whatsapp as aw

try:
    from scripts.vps import mensagens as msg
except ModuleNotFoundError:
    import mensagens as msg


def _falhar():
    raise ValueError("dados de escala inválidos ou incompletos")


def _objeto(valor):
    return isinstance(valor, dict)


def _telefone_bloqueado(pessoa, bloqueios):
    if pessoa["id"] in bloqueios["ids"]:
        return True
    tel = aw.normalizar_telefone(pessoa.get("telefone"))
    if not tel:
        return False
    return bool(aw.equivalentes_telefone(tel) & bloqueios["telefones"])


def validar(banco, bloqueios):
    """Valida o arquivo inteiro e falha sem interpolar conteúdo privado na mensagem de erro."""
    try:
        if not _objeto(banco) or banco.get("versao") != 2 or type(banco.get("revisao")) is not int:
            _falhar()
        escalas = banco.get("escalas")
        if not isinstance(escalas, list) or not escalas:
            _falhar()
        if not _objeto(bloqueios) or not isinstance(bloqueios.get("ids"), (set, list, tuple)) or not isinstance(bloqueios.get("telefones"), (set, list, tuple)):
            _falhar()
        ids_bloqueados = bloqueios["ids"]
        telefones_bloqueados = bloqueios["telefones"]
        if any(not isinstance(x, str) or not x.strip() for x in ids_bloqueados):
            _falhar()
        if any(not isinstance(x, str) or not aw.normalizar_telefone(x) for x in telefones_bloqueados):
            _falhar()
        vistos = set()
        for escala in escalas:
            if not _objeto(escala):
                _falhar()
            eid = escala.get("id")
            if not isinstance(eid, str) or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,79}", eid) or eid in vistos:
                _falhar()
            vistos.add(eid)
            if not all(isinstance(escala.get(k), str) and escala[k].strip() for k in ("nome", "tipo")):
                _falhar()
            if escala.get("origem") not in ("publicada", "manual") or type(escala.get("teste")) is not bool:
                _falhar()
            if not isinstance(escala.get("turnos"), list) or not escala["turnos"] or not all(isinstance(x, str) and x.strip() for x in escala["turnos"]):
                _falhar()
            if not isinstance(escala.get("funcoes"), list) or not escala["funcoes"] or not all(isinstance(x, str) and x.strip() for x in escala["funcoes"]):
                _falhar()
            msg.validar_lembretes(escala.get("lembretes"))
            msg.validar_horarios(escala.get("horarios"))
            pessoas = escala.get("pessoas")
            alocacoes = escala.get("alocacoes")
            if not isinstance(pessoas, list) or not isinstance(alocacoes, list):
                _falhar()
            ids_pessoas = set()
            telefones_pessoas = set()
            for p in pessoas:
                if not _objeto(p):
                    _falhar()
                pid = p.get("id")
                if not isinstance(pid, str) or not pid.strip() or pid != pid.strip() or pid in ids_pessoas:
                    _falhar()
                ids_pessoas.add(pid)
                if not all(isinstance(p.get(k), str) for k in ("nomeCompleto", "comoChamar", "telefone")):
                    _falhar()
                if type(p.get("ativo")) is not bool or type(p.get("bloqueado")) is not bool:
                    _falhar()
                if p["ativo"] and (not p["nomeCompleto"].strip() or not p["comoChamar"].strip()):
                    _falhar()
                if p["ativo"] and not (escala["teste"] and not p["telefone"]):
                    if not aw.normalizar_telefone(p["telefone"]):
                        _falhar()
                    telefone = aw.normalizar_telefone(p["telefone"])
                    formas = aw.equivalentes_telefone(telefone)
                    if formas & telefones_pessoas:
                        _falhar()
                    telefones_pessoas.update(formas)
            unicas = set()
            for aloc in alocacoes:
                if not _objeto(aloc) or aloc.get("pessoaId") not in ids_pessoas:
                    _falhar()
                if not isinstance(aloc.get("data"), str):
                    _falhar()
                data = dt.date.fromisoformat(aloc["data"])
                if data.isoformat() != aloc["data"]:
                    _falhar()
                if not isinstance(aloc.get("turno"), str) or not aloc["turno"].strip():
                    _falhar()
                if not isinstance(aloc.get("funcao"), str) or not aloc["funcao"].strip():
                    _falhar()
                if escala["turnos"] and aloc["turno"] not in escala["turnos"]:
                    _falhar()
                if escala["funcoes"] and aloc["funcao"] not in escala["funcoes"]:
                    _falhar()
                chave = (aloc["pessoaId"], aloc["data"], aloc["turno"], aloc["funcao"])
                if chave in unicas:
                    _falhar()
                unicas.add(chave)
        return banco
    except msg.ModeloInvalido:
        raise  # mensagens sem dado pessoal: dizem ao dono o que corrigir no modelo
    except (KeyError, TypeError, ValueError, OverflowError):
        raise ValueError("dados de escala inválidos ou incompletos") from None


def carregar_bloqueios_verificados(caminho, esperado_sha256):
    """Exige uma impressão SHA-256 instalada em configuração privada antes da leitura produtiva."""
    try:
        if not isinstance(esperado_sha256, str) or not re.fullmatch(r"[a-fA-F0-9]{64}", esperado_sha256):
            raise ValueError
        with open(caminho, "rb") as arquivo:
            conteudo = arquivo.read()
        if hashlib.sha256(conteudo).hexdigest().casefold() != esperado_sha256.casefold():
            raise ValueError
        # O leitor R2 também recusa arquivo faltante, truncado, JSON inválido e schema errado.
        return aw.carregar_bloqueios(caminho)
    except (OSError, ValueError, aw.Recusado):
        raise ValueError("integridade do arquivo privado de bloqueios não confirmada") from None


def migrar(pasta):
    """Cria a instância inicial com cadastro privado R2 e alocações consultadas ao vivo."""
    caminho_contatos = os.path.join(pasta, "contatos.json")
    try:
        pessoas_publicadas, _, _ = aw.carregar_publicado(aw.SITE_PADRAO, pasta_local=pasta if os.path.isfile(os.path.join(pasta, "pessoas.json")) else None)
        with open(caminho_contatos, encoding="utf-8") as arquivo:
            privado = json.load(arquivo)
        contatos = privado["contatos"]
        if privado.get("versao") != 1 or not isinstance(contatos, list):
            _falhar()
        por_id = {}
        for c in contatos:
            if not _objeto(c) or not isinstance(c.get("id"), str) or c["id"] in por_id:
                _falhar()
            por_id[c["id"]] = c
        publicados = {p.get("id"): p for p in pessoas_publicadas.get("pessoas", []) if isinstance(p, dict)}
        pessoas = []
        # Migra somente contatos efetivamente privados e participantes ativos publicados.
        # Há um ativo público sem contato privado por ser uma exclusão global.
        for pid, contato in por_id.items():
            if contato.get("ativo", True) is not True:
                continue
            publicada = publicados.get(pid)
            if not publicada or publicada.get("ativo") is not True:
                _falhar()
            pessoas.append({
                "id": pid,
                "nomeCompleto": contato.get("nomeCompleto") or publicada.get("nome") or "",
                "comoChamar": contato.get("comoChamar") or publicada.get("nome") or "",
                "telefone": contato.get("telefone") or "",
                "ativo": True,
                "bloqueado": False,
            })
        if not pessoas:
            _falhar()
        banco = {"versao": 2, "revisao": 0, "escalas": [{
            "id": "porteiros", "nome": "Porteiros", "tipo": "portaria",
            "origem": "publicada", "teste": False,
            "turnos": ["MANHA", "TARDE", "NOITE"], "funcoes": ["Porteiro"],
            "lembretes": msg.lembretes_padrao("igreja"), "horarios": {},
            "pessoas": pessoas, "alocacoes": [],
        }]}
        return validar(banco, {"ids": set(), "telefones": set()})
    except (OSError, UnicodeError, json.JSONDecodeError, KeyError, TypeError, ValueError, aw.Recusado):
        raise ValueError("migração da escala publicada ou dos contatos privados não validada") from None


def _domingo(data):
    return data + dt.timedelta(days=6 - data.weekday())


def lembrete_da_escala(escala, lembrete_id):
    lem = next((x for x in escala.get("lembretes", []) if x.get("id") == lembrete_id), None)
    if lem is None:
        raise ValueError("lembrete não encontrado")
    return lem


def turnos_da_escala(escala, inicio, fim, publicado=None):
    """{pessoaId: [turno, …]} entre `inicio` e `fim` (inclusive). Escala publicada: lê o que está
    no site AGORA (nunca turno salvo em migração); manual: as alocações do cadastro privado."""
    por_pessoa = {}
    ids = {p["id"] for p in escala["pessoas"]}
    if escala["origem"] == "publicada":
        atuais, blocos, _ = publicado if publicado is not None else aw.carregar_publicado(aw.SITE_PADRAO)
        ativos = {p["id"] for p in atuais.get("pessoas", []) if p.get("ativo") is True}
        for b in (blocos or {}).get("blocos", []):
            for t in b.get("turnos", []):
                if not (inicio <= t.get("data", "") <= fim) or t.get("santaCeia"):
                    continue
                for pid in t.get("pessoas") or []:
                    if pid in ids and pid in ativos:
                        por_pessoa.setdefault(pid, []).append(
                            {"data": t["data"], "tipo": t.get("tipo"), "rotulo": t.get("rotulo"),
                             "funcao": escala["funcoes"][0]})
    else:
        for a in escala["alocacoes"]:
            if inicio <= a["data"] <= fim and a["pessoaId"] in ids:
                por_pessoa.setdefault(a["pessoaId"], []).append(
                    {"data": a["data"], "tipo": a["turno"], "rotulo": a["turno"], "funcao": a["funcao"]})
    ordem = {nome: i for i, nome in enumerate(["MANHA", "TARDE", "NOITE"] + list(escala["turnos"]))}
    for lista in por_pessoa.values():
        lista.sort(key=lambda t: (t["data"], ordem.get(t["tipo"], 99), t.get("funcao") or ""))
    return por_pessoa


def titulo_da_escala(escala, publicado=None):
    if escala["origem"] == "publicada":
        config = (publicado or (None, None, None))[2]
        if config is None:
            config = aw.baixar_json(aw.SITE_PADRAO, "dados/config.json")
        return ((config or {}).get("identidade") or {}).get("titulo") or escala["nome"]
    return escala["nome"]


def montar(escala, lembrete, inicio, fim, bloqueios, publicado=None, link=None, texto=None, mudancas=""):
    """Mensagens de um lembrete: [{pessoaId, mensagem}] para quem está ativo, sem bloqueio e
    escalado no período. Só preenche variáveis — não chama motor."""
    if escala["origem"] == "publicada" and publicado is None:
        publicado = aw.carregar_publicado(aw.SITE_PADRAO)
    titulo = titulo_da_escala(escala, publicado)
    por_pessoa = turnos_da_escala(escala, inicio, fim, publicado)
    com_funcao = len(escala["funcoes"]) > 1
    modelo = texto if texto is not None else lembrete["modelo"]["texto"]
    saida = []
    for pessoa in escala["pessoas"]:
        if not pessoa["ativo"] or pessoa["bloqueado"] or _telefone_bloqueado(pessoa, bloqueios):
            continue
        turnos = por_pessoa.get(pessoa["id"])
        if not turnos:
            continue
        valores = msg.contexto(pessoa["comoChamar"], titulo, turnos, inicio, fim,
                               link or aw.SITE_PADRAO, escala.get("horarios"), com_funcao, mudancas)
        saida.append({"pessoaId": pessoa["id"], "mensagem": msg.preencher(modelo, valores)})
    return saida


def previa(escala, data_iso, bloqueios, lembrete_id="semanal", publicado=None):
    """Prévia pessoal do lembrete como se disparasse em `data_iso`, com a publicação consultada novamente."""
    try:
        escala = msg.normalizar_escala(escala)
        validar({"versao": 2, "revisao": 0, "escalas": [escala]}, bloqueios)
        if dt.date.fromisoformat(data_iso).isoformat() != data_iso:
            _falhar()
        lembrete = lembrete_da_escala(escala, lembrete_id)
        _, inicio, fim = msg.periodo_de(lembrete, data_iso)
        return montar(escala, lembrete, inicio, fim, bloqueios, publicado)
    except msg.ModeloInvalido:
        raise
    except (KeyError, TypeError, ValueError, OSError, aw.Recusado):
        raise ValueError("prévia da escala não pôde ser validada") from None


def previa_de_modelo(escala, lembrete, texto, data_iso, bloqueios, publicado=None):
    """Prévia de um texto AINDA NÃO SALVO (editor da tela): erros + até 3 exemplos reais."""
    erros = msg.erros_do_texto(texto, lembrete.get("cobertura"))
    if erros:
        return {"erros": erros, "exemplos": [], "periodo": None}
    _, inicio, fim = msg.periodo_de(lembrete, data_iso)
    mudancas_exemplo = "[As mudanças específicas serão preenchidas após a publicação.]" if lembrete.get("cobertura") == "alteracao" else ""
    exemplos = montar(escala, lembrete, inicio, fim, bloqueios, publicado, texto=texto, mudancas=mudancas_exemplo)
    return {"erros": [], "exemplos": exemplos[:3], "total": len(exemplos), "periodo": [inicio, fim]}


class _RegistroSemDadosPessoais:
    """Mantém estados idempotentes R2 sem persistir nome, telefone ou mensagem."""
    def __init__(self, caminho):
        self.caminho = caminho
        self.registro = aw.Registro(caminho)

    def situacao(self, chave):
        return self.registro.situacao(chave)

    def anotar(self, chave, estado, **extra):
        permitidos = {k: extra[k] for k in ("hash", "http", "tentativas", "id") if k in extra}
        self.registro.anotar(chave, estado, **permitidos)


def principal(argv=None, ambiente=None):
    parser = argparse.ArgumentParser(description="Prévia individual por escala e lembrete (nunca envia; o envio é do disparo.py)")
    parser.add_argument("--escala", required=True)
    parser.add_argument("--lembrete", default="semanal")
    parser.add_argument("--data", help="AAAA-MM-DD: o dia em que o lembrete dispararia")
    parser.add_argument("--banco", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "escalas.json"))
    parser.add_argument("--bloqueios", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "bloqueios.json"))
    parser.add_argument("--env-arquivo", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
    parser.add_argument("--enviar", action="store_true", help="recusado: o envio passou para o disparo.py")
    args = parser.parse_args(argv)
    env = dict(os.environ if ambiente is None else ambiente)
    aw.carregar_env_arquivo(args.env_arquivo, env)
    try:
        if args.enviar:
            raise ValueError("envio pelo escalas.py desativado; use disparo.py")
        bloqueios = carregar_bloqueios_verificados(args.bloqueios, env.get("ESCALAS_BLOQUEIOS_SHA256"))
        with open(args.banco, encoding="utf-8") as arquivo:
            banco = validar(msg.normalizar_banco(json.load(arquivo)), bloqueios)
        escala = next((e for e in banco["escalas"] if e["id"] == args.escala), None)
        if escala is None:
            _falhar()
        alvo = args.data or aw.hoje_sao_paulo().date().isoformat()
        itens = previa(escala, alvo, bloqueios, args.lembrete)
        print(json.dumps({"escala": escala["id"], "lembrete": args.lembrete, "data": alvo,
                          "enviar": False, "destinatarios": len(itens)}, ensure_ascii=False))
        return 0
    except (ValueError, OSError, UnicodeError, json.JSONDecodeError, aw.Recusado):
        print(json.dumps({"erro": "escala não validada ou bloqueios indisponíveis; nenhuma mensagem enviada"}, ensure_ascii=False))
        return 2


if __name__ == "__main__":
    sys.exit(principal())
