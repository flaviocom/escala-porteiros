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


MODELO_PADRAO = "Olá, {tratamento}! {escala}\n{turnos}"
_CAMPOS_MODELO = {"tratamento", "nome", "escala", "turnos", "funcoes"}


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
        if not _objeto(banco) or banco.get("versao") != 1 or type(banco.get("revisao")) is not int:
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
            modelo = escala.get("modelo")
            if not isinstance(modelo, str) or not modelo.strip():
                _falhar()
            campos = set(re.findall(r"\{([^{}]+)\}", modelo))
            if not campos or "turnos" not in campos or campos - _CAMPOS_MODELO or re.search(r"[{}]", re.sub(r"\{[a-z]+\}", "", modelo)):
                _falhar()
            agenda = escala.get("agenda")
            if (not _objeto(agenda) or type(agenda.get("dia")) is not int or not 1 <= agenda["dia"] <= 7
                    or not isinstance(agenda.get("hora"), str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", agenda["hora"])):
                _falhar()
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
        banco = {"versao": 1, "revisao": 0, "escalas": [{
            "id": "porteiros", "nome": "Porteiros", "tipo": "portaria",
            "origem": "publicada", "teste": False,
            "turnos": ["MANHA", "TARDE", "NOITE"], "funcoes": ["Porteiro"],
            "modelo": MODELO_PADRAO, "agenda": {"dia": 1, "hora": "08:00"},
            "pessoas": pessoas, "alocacoes": [],
        }]}
        return validar(banco, {"ids": set(), "telefones": set()})
    except (OSError, UnicodeError, json.JSONDecodeError, KeyError, TypeError, ValueError, aw.Recusado):
        raise ValueError("migração da escala publicada ou dos contatos privados não validada") from None


def _domingo(data):
    return data + dt.timedelta(days=6 - data.weekday())


def _mensagem(escala, pessoa, alocacoes):
    turnos = "\n".join(f"• {dt.date.fromisoformat(a['data']).strftime('%d/%m/%Y')} — {a['turno']} — {a['funcao']}" for a in alocacoes)
    funcoes = ", ".join(dict.fromkeys(a["funcao"] for a in alocacoes))
    try:
        return escala["modelo"].format(tratamento=pessoa["comoChamar"], nome=pessoa["nomeCompleto"],
                                       escala=escala["nome"], turnos=turnos, funcoes=funcoes)
    except (KeyError, ValueError, IndexError):
        raise ValueError("modelo de mensagem inválido") from None


def previa(escala, data_iso, bloqueios):
    """Prévia pessoal do dia indicado até domingo ISO, com a publicação consultada novamente."""
    try:
        validar({"versao": 1, "revisao": 0, "escalas": [escala]}, bloqueios)
        inicio = dt.date.fromisoformat(data_iso)
        if inicio.isoformat() != data_iso:
            _falhar()
        fim = _domingo(inicio)
        pessoas = {p["id"]: p for p in escala["pessoas"]}
        alocacoes = []
        if escala["origem"] == "publicada":
            # Não confia em turnos salvos durante migração: lê o que está publicado em cada prévia.
            atuais, blocos, _ = aw.carregar_publicado(aw.SITE_PADRAO)
            atuais_por_id = {p["id"]: p for p in atuais.get("pessoas", [])}
            alocacoes = [
                {"pessoaId": pid, "data": t["data"], "turno": aw._rotulo(t),
                 "funcao": escala["funcoes"][0]}
                for b in (blocos or {}).get("blocos", []) for t in b.get("turnos", [])
                if inicio.isoformat() <= t.get("data", "") <= fim.isoformat() and not t.get("santaCeia")
                for pid in (t.get("pessoas") or []) if pid in pessoas and pid in atuais_por_id
                and atuais_por_id[pid].get("ativo") is True
            ]
        else:
            alocacoes = [a for a in escala["alocacoes"] if inicio.isoformat() <= a["data"] <= fim.isoformat()]
        saida = []
        for pid, pessoa in pessoas.items():
            if not pessoa["ativo"] or pessoa["bloqueado"] or _telefone_bloqueado(pessoa, bloqueios):
                continue
            suas = sorted((a for a in alocacoes if a["pessoaId"] == pid), key=lambda a: (a["data"], a["turno"], a["funcao"]))
            if suas:
                saida.append({"pessoaId": pid, "mensagem": _mensagem(escala, pessoa, suas)})
        return saida
    except (KeyError, TypeError, ValueError, OSError, aw.Recusado):
        raise ValueError("prévia da escala não pôde ser validada") from None


class _RegistroSemDadosPessoais:
    """Mantém estados idempotentes R2 sem persistir nome, telefone ou mensagem."""
    def __init__(self, caminho):
        self.caminho = caminho
        self.registro = aw.Registro(caminho)

    def situacao(self, chave):
        return self.registro.situacao(chave)

    def anotar(self, chave, estado, **extra):
        permitidos = {k: extra[k] for k in ("hash", "http", "tentativas") if k in extra}
        self.registro.anotar(chave, estado, **permitidos)


def principal(argv=None, ambiente=None, abrir=None, dormir=None):
    parser = argparse.ArgumentParser(description="Prévia semanal individual por escala")
    parser.add_argument("--escala", required=True)
    parser.add_argument("--data", help="AAAA-MM-DD; período termina no domingo da mesma semana ISO")
    parser.add_argument("--banco", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "escalas.json"))
    parser.add_argument("--bloqueios", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "bloqueios.json"))
    parser.add_argument("--env-arquivo", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
    parser.add_argument("--enviar", action="store_true")
    args = parser.parse_args(argv)
    env = dict(os.environ if ambiente is None else ambiente)
    aw.carregar_env_arquivo(args.env_arquivo, env)
    try:
        bloqueios = carregar_bloqueios_verificados(args.bloqueios, env.get("ESCALAS_BLOQUEIOS_SHA256"))
        with open(args.banco, encoding="utf-8") as arquivo:
            banco = validar(json.load(arquivo), bloqueios)
        escala = next((e for e in banco["escalas"] if e["id"] == args.escala), None)
        if escala is None:
            _falhar()
        alvo = args.data or aw.hoje_sao_paulo().date().isoformat()
        previa_publica = previa(escala, alvo, bloqueios)
        contatos = {p["id"]: p for p in escala["pessoas"]}
        if args.enviar:
            raiz_privada = os.path.dirname(os.path.abspath(__file__))
            stop = os.path.join(raiz_privada, "STOP")
            if any(os.path.abspath(caminho) != os.path.join(raiz_privada, nome) for caminho, nome in (
                    (args.banco, "escalas.json"), (args.bloqueios, "bloqueios.json"), (args.env_arquivo, ".env"))):
                raise ValueError("o envio requer os arquivos privados instalados")
            if os.path.exists(stop):
                raise ValueError("STOP ativo; envio real recusado")
            if escala["teste"]:
                raise ValueError("escala de teste não pode acionar envio real")
            data_envio = dt.date.fromisoformat(alvo)
            agora = aw.hoje_sao_paulo()
            if data_envio != agora.date() or data_envio.isoweekday() != escala["agenda"]["dia"]:
                raise ValueError("data fora da agenda de envio")
            if agora.time().replace(tzinfo=None) < dt.time.fromisoformat(escala["agenda"]["hora"]):
                raise ValueError("horário anterior à agenda de envio")
            cfg = aw.configuracao(env)
            chave = aw.exigir_envio(cfg)
            if abrir is None:
                import urllib.request
                abrir = urllib.request.urlopen
            if dormir is None:
                import time
                dormir = time.sleep
            cliente = aw.Evolution(cfg["url"], chave, cfg["instancia"], abrir=abrir, dormir=dormir)
            if not cfg["sufixo"]:
                raise ValueError("remetente não configurado")
            identidade = cliente.conferir_remetente(cfg["sufixo"])
            if not (aw.equivalentes_telefone(identidade.get("dono")) & bloqueios["telefones"]):
                raise ValueError("remetente fora dos bloqueios")
            dados = []
            for item in previa_publica:
                pessoa = contatos[item["pessoaId"]]
                tel = aw.normalizar_telefone(pessoa["telefone"])
                if not tel or set(aw.equivalentes_telefone(tel)) & bloqueios["telefones"]:
                    raise ValueError("contato bloqueado ou inválido; envio recusado")
                semana = data_envio.isocalendar()
                chave_aviso = f"semanal:{escala['id']}:{semana.year}-W{semana.week:02d}:{item['pessoaId']}"
                dados.append({"chave": chave_aviso, "pessoaId": item["pessoaId"],
                              "nome": "Pessoa", "nomeCompleto": "", "comoChamar": "",
                              "telefone": tel, "turnos": [], "mensagem": item["mensagem"]})
            registro = os.path.join(raiz_privada, "registro-escalas.jsonl")
            with aw.Trava(registro + ".trava"):
                itens = aw.processar(dados, _RegistroSemDadosPessoais(registro),
                                     enviar=True, cliente=cliente, dormir=dormir)
            resultados = [x.get("resultado") for x in itens]
            if any(x != "enviado" and not (isinstance(x, str) and x.startswith("duplicado")) for x in resultados):
                print(json.dumps({"erro": "um ou mais avisos falharam ou ficaram incertos; confira o registro privado"}, ensure_ascii=False))
                return 1
            saida = {"escala": escala["id"], "data": alvo, "enviar": True,
                     "destinatarios": len(itens), "resultados": resultados}
        else:
            saida = {"escala": escala["id"], "data": alvo, "ate": _domingo(dt.date.fromisoformat(alvo)).isoformat(),
                     "enviar": False, "destinatarios": len(previa_publica)}
        print(json.dumps(saida, ensure_ascii=False))
        return 0
    except (ValueError, OSError, UnicodeError, json.JSONDecodeError, aw.Recusado):
        print(json.dumps({"erro": "escala não validada ou bloqueios indisponíveis; nenhuma mensagem enviada"}, ensure_ascii=False))
        return 2


if __name__ == "__main__":
    sys.exit(principal())
