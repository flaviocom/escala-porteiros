#!/usr/bin/env python3
"""DIVULGAÇÃO MENSAL DA ESCALA NO GRUPO — SOL-20261231-02 (mãe SOL-20261231-01), 31/12/2026.

Decisões do dono (31/12/2026, 00:57, vigentes):
  1. IMAGEM da escala do mês com a legenda "Escala geral de Porteiros - *Mês*", no grupo da
     portaria. O JID do grupo vive SÓ no `.env` privado da VPS (`ESCALA_GRUPO_JID`), nunca aqui.
  2. Envio no último dia do mês anterior, às 18h (São Paulo).
  3. Prévia (imagem + legenda) ao final 2614 na véspera; o envio é automático salvo se o dono
     cancelar ("Não enviar este mês" no administrador ou resposta CANCELAR/STOP pelo 2614).
  4. Alteração em mês JÁ divulgado → só aviso individual aos afetados (o `disparo.py` faz isso
     filtrando por `divulgado_ate`). Mês ainda não divulgado → silêncio total.
  5. Mudança grande em mês já divulgado (Santa Ceia ou mais de 5 datas) → reenvia o mês inteiro como
     "(ATUALIZADA)". As datas passadas ficam como foram divulgadas: o passado nunca muda.
  6. Marcador `divulgadoAte` (mês "AAAA-MM") + histórico no arquivo privado `divulgacao.json`. O envio
     mensal marca sozinho; o administrador ajusta.

Fixar a mensagem: MEDIDO em 31/12/2026 — a Evolution 2.3.7 da VPS não tem rota para fixar mensagem
(nenhuma rota "pin" no build). O dono fixa à mão; o sistema avisa no 2614 logo depois do envio.

Este módulo não envia nada sozinho: quem envia é o `Canal` que o `disparo.py` monta (ou o falso dos
testes). Tudo o que vai ao grupo passa por `Canal.enviar_grupo_imagem`, que só conhece um destino.
"""
import base64
import datetime as dt
import hashlib
import io
import json
import os
import re
import tempfile
import unicodedata
from contextlib import contextmanager

MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro",
         "Outubro", "Novembro", "Dezembro"]
MES_CURTO = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"]
DIA_CURTO = ["SEG", "TER", "QUA", "QUI", "SEX", "SÁB", "DOM"]  # isoweekday 1..7
ROTULO_TURNO = {"MANHA": "MANHÃ", "MANHÃ": "MANHÃ", "TARDE": "TARDE", "NOITE": "NOITE"}
ORDEM_TURNO = {"MANHA": 0, "MANHÃ": 0, "TARDE": 1, "NOITE": 2}

LEGENDA = "Escala geral de Porteiros - *{mes}*"
SUFIXO_ATUALIZADA = " (ATUALIZADA)"
HORA_ENVIO = dt.time(18, 0)
MINUTOS_MARGEM_PREVIA = 30       # entre a prévia ao dono e o envio ao grupo, para dar tempo de cancelar
MINUTOS_ESTABILIDADE = 5         # mesma espera da R6 antes de considerar uma mudança grande
LIMITE_DATAS_GRANDE = 5          # "mais de 5 datas" (decisão 5)
HORA_INICIO, HORA_FIM = dt.time(6, 0), dt.time(22, 0)
CONFIRMA_LIBERAR = "LIBERAR"
TRAVA_MOTOR = "aguardando-motor-final"
PALAVRAS_CANCELAR = {"CANCELAR", "STOP", "NAO ENVIAR", "NAO ENVIAR ESTE MES", "PARAR"}
RE_MES = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
RE_GRUPO = re.compile(r"^\d{10,30}@g\.us$")
AVISO_TESTE = "*TESTE — esta é uma mensagem de teste. Você pode desconsiderar.*\n\n"


class Recusado(Exception):
    pass


# ── Meses e agenda ────────────────────────────────────────────────────────────────────────────────

def validar_mes(mes):
    if not isinstance(mes, str) or not RE_MES.match(mes):
        raise Recusado("mês inválido (use AAAA-MM)")
    return mes


def mes_de(data):
    if isinstance(data, (dt.date, dt.datetime)):
        return f"{data.year:04d}-{data.month:02d}"
    return validar_mes(str(data)[:7])


def mes_seguinte(mes):
    a, m = map(int, validar_mes(mes).split("-"))
    return f"{a + (m == 12):04d}-{(m % 12) + 1:02d}"


def primeiro_dia(mes):
    a, m = map(int, validar_mes(mes).split("-"))
    return dt.date(a, m, 1)


def ultimo_dia(mes):
    return primeiro_dia(mes_seguinte(mes)) - dt.timedelta(days=1)


def nome_mes(mes):
    return MESES[primeiro_dia(mes).month - 1]


def mes_br(mes):
    d = primeiro_dia(mes)
    return f"{MESES[d.month - 1].lower()}/{d.year}"


def legenda(mes, atualizada=False):
    return LEGENDA.format(mes=nome_mes(mes)) + (SUFIXO_ATUALIZADA if atualizada else "")


def agenda_do_mes(mes, tz):
    """Prévia: penúltimo dia do mês anterior, 18h · Envio: último dia do mês anterior, 18h · Limite:
    dia 2 do próprio mês, 22h (servidor que volta tarde ainda divulga, mas não divulga mês velho)."""
    envio_dia = primeiro_dia(mes) - dt.timedelta(days=1)
    envio = dt.datetime.combine(envio_dia, HORA_ENVIO, tzinfo=tz)
    previa = envio - dt.timedelta(days=1)
    limite = dt.datetime.combine(primeiro_dia(mes) + dt.timedelta(days=1), HORA_FIM, tzinfo=tz)
    return {"previa": previa, "envio": envio, "limite": limite}


def hora_permitida(agora):
    return HORA_INICIO <= agora.time() < HORA_FIM


def data_hora_br(momento):
    return momento.strftime("%d/%m/%Y às %H:%M")


# ── Estado privado (divulgacao.json) ──────────────────────────────────────────────────────────────

def caminho_estado(raiz):
    return os.path.join(raiz, "divulgacao.json")


def estado_vazio():
    return {"versao": 1, "divulgadoAte": None, "naoEnviar": [], "travas": {}, "previas": {},
            "candidatos": {}, "historico": []}


def _validar_estado(e):
    if not isinstance(e, dict) or e.get("versao") != 1:
        raise Recusado("divulgacao.json inválido")
    base = estado_vazio()
    for k, v in base.items():
        e.setdefault(k, v)
    if e["divulgadoAte"] is not None:
        validar_mes(e["divulgadoAte"])
    if not isinstance(e["naoEnviar"], list) or not all(RE_MES.match(str(m)) for m in e["naoEnviar"]):
        raise Recusado("divulgacao.json inválido (naoEnviar)")
    for k in ("travas", "previas", "candidatos"):
        if not isinstance(e[k], dict):
            raise Recusado(f"divulgacao.json inválido ({k})")
    if not isinstance(e["historico"], list):
        raise Recusado("divulgacao.json inválido (historico)")
    return e


def existe_estado(raiz):
    return os.path.exists(caminho_estado(raiz))


def ler_estado(raiz):
    c = caminho_estado(raiz)
    if not os.path.exists(c):
        return estado_vazio()
    try:
        with open(c, encoding="utf-8") as f:
            return _validar_estado(json.load(f))
    except (OSError, ValueError):
        raise Recusado("divulgacao.json ilegível; divulgação suspensa") from None


def gravar_estado(raiz, estado):
    _validar_estado(estado)
    fd, tmp = tempfile.mkstemp(prefix=".divulgacao-", suffix=".tmp", dir=raiz)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(estado, f, ensure_ascii=False, indent=1)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, caminho_estado(raiz))
        try:
            os.chmod(caminho_estado(raiz), 0o600)
        except OSError:
            pass
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


@contextmanager
def trava_estado(raiz):
    """Serializa cron e API sobre o mesmo arquivo (flock no Linux, msvcrt nos testes do Windows)."""
    caminho = caminho_estado(raiz) + ".lock"
    with open(caminho, "a+b") as arquivo:
        if os.name == "nt":
            import msvcrt
            arquivo.seek(0, os.SEEK_END)
            if arquivo.tell() == 0:
                arquivo.write(b"\0")
                arquivo.flush()
            arquivo.seek(0)
            msvcrt.locking(arquivo.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl
            fcntl.flock(arquivo.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            if os.name == "nt":
                arquivo.seek(0)
                msvcrt.locking(arquivo.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl
                fcntl.flock(arquivo.fileno(), fcntl.LOCK_UN)


def divulgado_ate(raiz):
    """None = sem arquivo (comportamento anterior à SOL, sem filtro de mês)."""
    if not existe_estado(raiz):
        return None
    return ler_estado(raiz)["divulgadoAte"] or "0000-00"


def mes_divulgado(data_iso, ate):
    """O turno desta data está num mês já divulgado ao grupo? `ate=None` = sem filtro (legado)."""
    return ate is None or data_iso[:7] <= ate


def _registrar_historico(estado, mes, tipo, origem, agora, versao=None, conteudo=None, **extra):
    item = {"mes": mes, "tipo": tipo, "origem": origem, "em": agora.isoformat(timespec="seconds")}
    if versao:
        item["versao"] = versao
    if conteudo is not None:
        item["conteudo"] = conteudo
    item.update(extra)
    estado["historico"].append(item)
    return item


def ultima_foto(estado, mes):
    """Última versão divulgada do mês (mensal, atualizada ou foto inicial de marcação manual)."""
    for item in reversed(estado["historico"]):
        if item.get("mes") == mes and isinstance(item.get("conteudo"), dict):
            return item
    return None


def marcar(raiz, ate, origem="admin", agora=None):
    """Ajuste manual do `divulgadoAte` (admin ou linha de comando). None desmarca tudo."""
    agora = agora or dt.datetime.now(dt.timezone.utc)
    if ate is not None:
        validar_mes(ate)
    with trava_estado(raiz):
        e = ler_estado(raiz)
        anterior = e["divulgadoAte"]
        e["divulgadoAte"] = ate
        _registrar_historico(e, ate or "-", "marcado", origem, agora, anterior=anterior)
        gravar_estado(raiz, e)
    return e


def alternar_nao_enviar(raiz, mes, nao_enviar, origem="admin", agora=None):
    agora = agora or dt.datetime.now(dt.timezone.utc)
    validar_mes(mes)
    with trava_estado(raiz):
        e = ler_estado(raiz)
        lista = set(e["naoEnviar"])
        (lista.add if nao_enviar else lista.discard)(mes)
        e["naoEnviar"] = sorted(lista)
        _registrar_historico(e, mes, "nao-enviar" if nao_enviar else "reativado", origem, agora)
        gravar_estado(raiz, e)
    return e


def travar(raiz, mes, motivo=TRAVA_MOTOR, agora=None):
    agora = agora or dt.datetime.now(dt.timezone.utc)
    validar_mes(mes)
    with trava_estado(raiz):
        e = ler_estado(raiz)
        e["travas"][mes] = {"motivo": motivo, "desde": agora.isoformat(timespec="seconds")}
        _registrar_historico(e, mes, "travado", "linha-de-comando", agora, motivo=motivo)
        gravar_estado(raiz, e)
    return e


def liberar(raiz, mes, confirmo=None, agora=None):
    """O Comandante libera o mês depois de publicar a escala final (comando no ESTADO.md)."""
    agora = agora or dt.datetime.now(dt.timezone.utc)
    validar_mes(mes)
    if confirmo != CONFIRMA_LIBERAR:
        raise Recusado(f"para liberar a divulgação repita com --confirmo {CONFIRMA_LIBERAR}")
    with trava_estado(raiz):
        e = ler_estado(raiz)
        if mes not in e["travas"]:
            raise Recusado("este mês não está travado")
        motivo = e["travas"].pop(mes)
        _registrar_historico(e, mes, "liberado", "linha-de-comando", agora, motivo=motivo.get("motivo"))
        gravar_estado(raiz, e)
    return e


def resumo_publico(estado, agora):
    """O que o administrador mostra: sem conteúdo de turnos, sem telefone, sem JID."""
    proximo = mes_seguinte(mes_de(agora)) if (estado["divulgadoAte"] or "0000-00") >= mes_de(agora) \
        else mes_de(agora)
    ag = agenda_do_mes(proximo, agora.tzinfo)
    return {
        "divulgadoAte": estado["divulgadoAte"],
        "proximo": {"mes": proximo, "previaEm": ag["previa"].isoformat(timespec="minutes"),
                    "envioEm": ag["envio"].isoformat(timespec="minutes"),
                    "limite": ag["limite"].isoformat(timespec="minutes"),
                    "trava": (estado["travas"].get(proximo) or {}).get("motivo"),
                    "naoEnviar": proximo in estado["naoEnviar"],
                    "previaEnviadaEm": (estado["previas"].get(proximo) or {}).get("em")},
        "naoEnviar": list(estado["naoEnviar"]),
        "travas": {m: v.get("motivo") for m, v in estado["travas"].items()},
        "historico": [{k: v for k, v in h.items() if k != "conteudo"} for h in estado["historico"][-30:]],
    }


# ── Conteúdo do mês ───────────────────────────────────────────────────────────────────────────────

def conteudo_do_mes(publicado, mes):
    """Dias do mês na publicação: {data, santaCeia, turnos:[{tipo, rotulo, pessoas, capacidade}]}."""
    validar_mes(mes)
    _, blocos, config = publicado
    ceia = {d for d in ((config or {}).get("santaCeia") or []) if isinstance(d, str)}
    dias = {}
    for bloco in blocos["blocos"]:
        for t in bloco.get("turnos") or []:
            data = t.get("data")
            if not isinstance(data, str) or not data.startswith(mes + "-"):
                continue
            dia = dias.setdefault(data, {"data": data, "santaCeia": False, "turnos": {}})
            if t.get("santaCeia"):
                dia["santaCeia"] = True
                continue
            chave = (t["tipo"], t.get("rotulo") or "")
            dia["turnos"][chave] = {"tipo": t["tipo"], "rotulo": t.get("rotulo") or "",
                                    "pessoas": [p for p in t.get("pessoas") or [] if isinstance(p, str)],
                                    "capacidade": t.get("capacidade")}
    for d in ceia:
        if d.startswith(mes + "-"):
            dias.setdefault(d, {"data": d, "santaCeia": True, "turnos": {}})["santaCeia"] = True
    saida = []
    for data in sorted(dias):
        d = dias[data]
        turnos = sorted(d["turnos"].values(), key=lambda t: (ORDEM_TURNO.get(t["tipo"].upper(), 9), t["rotulo"]))
        saida.append({"data": data, "santaCeia": d["santaCeia"], "turnos": turnos})
    return {"mes": mes, "dias": saida}


def versao(conteudo):
    serial = json.dumps(conteudo, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(serial.encode("utf-8")).hexdigest()[:12]


def cobertura_completa(conteudo):
    """Todo turno do mês tem gente e a quantidade pedida. Sem isto o grupo não recebe nada."""
    turnos = [t for d in conteudo["dias"] for t in d["turnos"]]
    if not turnos:
        return False
    for t in turnos:
        cap = t.get("capacidade")
        if not t["pessoas"] or (type(cap) is int and len(t["pessoas"]) != cap):
            return False
    return True


def mesclar_passado(atual, foto, hoje):
    """Imagem ATUALIZADA: datas anteriores a hoje vêm da foto divulgada (o passado nunca muda)."""
    if not foto:
        return atual
    passado = [d for d in foto["dias"] if d["data"] < hoje.isoformat()]
    futuro = [d for d in atual["dias"] if d["data"] >= hoje.isoformat()]
    return {"mes": atual["mes"], "dias": passado + futuro}


def _assinatura_dia(d):
    return (bool(d.get("santaCeia")),
            tuple((t["tipo"], t.get("rotulo") or "", tuple(sorted(t["pessoas"]))) for t in d["turnos"]))


def diferenca(foto, atual, hoje):
    """Datas futuras (>= hoje) que mudam entre a foto divulgada e a publicação atual."""
    a = {d["data"]: _assinatura_dia(d) for d in foto["dias"]}
    b = {d["data"]: _assinatura_dia(d) for d in atual["dias"]}
    desde = hoje.isoformat()
    datas = sorted(d for d in set(a) | set(b) if d >= desde and a.get(d) != b.get(d))
    ceia_a = {d for d, s in a.items() if s[0] and d >= desde}
    ceia_b = {d for d, s in b.items() if s[0] and d >= desde}
    return {"datas": datas, "santaCeiaMudou": ceia_a != ceia_b}


def eh_grande(dif):
    return dif["santaCeiaMudou"] or len(dif["datas"]) > LIMITE_DATAS_GRANDE


def nomes_da_escala(escala, publicado):
    """Nome como cada um gosta de ser chamado: `comoChamar` do cadastro privado; sem ele, o público."""
    nomes = {}
    pessoas = ((publicado or ({},))[0] or {}).get("pessoas") or []
    for p in pessoas:
        if isinstance(p, dict) and isinstance(p.get("id"), str):
            nomes[p["id"]] = p.get("nome") or p["id"]
    for p in (escala or {}).get("pessoas") or []:
        if p.get("comoChamar"):
            nomes[p["id"]] = p["comoChamar"]
    return nomes


# ── Imagem (Pillow) ───────────────────────────────────────────────────────────────────────────────

FONTES = {
    True: ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "C:/Windows/Fonts/segoeuib.ttf",
           "C:/Windows/Fonts/arialbd.ttf"],
    False: ["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "C:/Windows/Fonts/segoeui.ttf",
            "C:/Windows/Fonts/arial.ttf"],
}
CORES_TURNO = {
    "MANHÃ": ("#fffbeb", "#fcd34d", "#b45309", ("#fbbf24", "#f59e0b")),
    "TARDE": ("#fff7ed", "#fdba74", "#c2410c", ("#fb923c", "#ea580c")),
    "NOITE": ("#eef2ff", "#c7d2fe", "#4338ca", ("#6366f1", "#4f46e5")),
    "CEIA": ("#fef2f2", "#fca5a5", "#b91c1c", ("#ef4444", "#b91c1c")),
}


def _fonte(tamanho, negrito=False):
    from PIL import ImageFont
    for caminho in FONTES[negrito]:
        if os.path.exists(caminho):
            return ImageFont.truetype(caminho, tamanho)
    return ImageFont.load_default(size=tamanho)


def _rgb(hexa):
    hexa = hexa.lstrip("#")
    return tuple(int(hexa[i:i + 2], 16) for i in (0, 2, 4))


def _gradiente(img, caixa, cor_a, cor_b, raio):
    from PIL import Image, ImageDraw
    x0, y0, x1, y1 = caixa
    w, h = x1 - x0, y1 - y0
    faixa = Image.new("RGB", (w, h), cor_a)
    a, b = _rgb(cor_a), _rgb(cor_b)
    d = ImageDraw.Draw(faixa)
    for i in range(w):
        f = i / max(w - 1, 1)
        d.line([(i, 0), (i, h)], fill=tuple(int(a[k] + (b[k] - a[k]) * f) for k in range(3)))
    mascara = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mascara).rounded_rectangle([0, 0, w - 1, h - 1], radius=raio, fill=255)
    img.paste(faixa, (x0, y0), mascara)


def _largura(draw, texto, fonte):
    return draw.textlength(texto, font=fonte)


def desenhar(conteudo, nomes, identidade=None, horarios=None, gerado_em=None, atualizada=False,
             teste=False, previa=False):
    """PNG da escala do mês, 1080 px de largura (lê bem no celular). Um cartão por dia."""
    from PIL import Image, ImageDraw
    identidade = identidade or {}
    horarios = horarios or {}
    titulo = identidade.get("titulo") or "Escala Porteiros"
    subtitulo = identidade.get("subtitulo") or ""
    mes = conteudo["mes"]
    W, M = 1080, 36
    f_tit, f_sub = _fonte(50, True), _fonte(26)
    f_mes, f_ano = _fonte(28, True), _fonte(58, True)
    f_bloco_mes, f_bloco_dia, f_bloco_sem = _fonte(22, True), _fonte(56, True), _fonte(22, True)
    f_pilula, f_nome, f_ini = _fonte(22, True), _fonte(30, True), _fonte(22, True)
    f_rodape, f_faixa = _fonte(22), _fonte(26, True)

    medidor = ImageDraw.Draw(Image.new("RGB", (10, 10)))
    x_conteudo = M + 150 + 28            # depois do bloco da data
    largura_util = W - M - 24 - x_conteudo

    def linhas_de_nomes(pessoas):
        linhas, atual, x = [], [], 0
        for pid in pessoas:
            nome = nomes.get(pid, pid)
            w = int(_largura(medidor, nome, f_nome)) + 44 + 34
            if atual and x + w > largura_util:
                linhas.append(atual)
                atual, x = [], 0
            atual.append((nome, w))
            x += w + 14
        if atual:
            linhas.append(atual)
        return linhas

    cartoes = []
    for d in conteudo["dias"]:
        blocos = []
        if d.get("santaCeia"):
            blocos.append(("ceia", None, []))
        for t in d["turnos"]:
            blocos.append(("turno", t, linhas_de_nomes(t["pessoas"])))
        altura = 28
        for tipo, _, linhas in blocos:
            altura += 44 + (len(linhas) * 66 if linhas else 10) + 22
        cartoes.append((d, blocos, max(altura, 176)))

    faixa_topo = 64 if (teste or previa or atualizada) else 0
    altura_total = M + faixa_topo + 200 + 30 + sum(h + 18 for _, _, h in cartoes) + 110
    img = Image.new("RGB", (W, altura_total), "#eceff5")
    dr = ImageDraw.Draw(img)
    y = M

    if faixa_topo:
        if teste:
            cor, texto = "#b91c1c", "TESTE (ATUALIZADA) — desconsiderar" if atualizada else "TESTE — desconsiderar esta imagem"
        elif previa:
            cor, texto = "#b45309", "PRÉVIA — ainda não foi enviada ao grupo"
        else:
            cor, texto = "#15803d", f"ATUALIZADA em {(gerado_em or dt.datetime.now()).strftime('%d/%m/%Y')}"
        dr.rounded_rectangle([M, y, W - M, y + 50], radius=16, fill=cor)
        dr.text((W / 2, y + 25), texto, font=f_faixa, fill="#ffffff", anchor="mm")
        y += faixa_topo

    _gradiente(img, (M, y, W - M, y + 200), "#2947d6", "#4a72e8", 28)
    dr.text((M + 40, y + 62), titulo, font=f_tit, fill="#ffffff", anchor="lm")
    if subtitulo:
        dr.text((M + 42, y + 122), subtitulo, font=f_sub, fill="#e0e7ff", anchor="lm")
    dr.text((W - M - 40, y + 60), nome_mes(mes).upper(), font=f_mes, fill="#e0e7ff", anchor="rm")
    dr.text((W - M - 40, y + 125), str(primeiro_dia(mes).year), font=f_ano, fill="#ffffff", anchor="rm")
    y += 200 + 30

    for d, blocos, altura in cartoes:
        data = dt.date.fromisoformat(d["data"])
        dr.rounded_rectangle([M, y, W - M, y + altura], radius=24, fill="#ffffff", outline="#dbe3f0", width=2)
        tipo_bloco = "CEIA" if d.get("santaCeia") and not d["turnos"] else \
            ROTULO_TURNO.get((d["turnos"][0]["tipo"] if d["turnos"] else "NOITE").upper(), "NOITE")
        _gradiente(img, (M + 12, y + 12, M + 150, y + altura - 12), *CORES_TURNO[tipo_bloco][3], 18)
        meio = y + altura / 2
        dr.text((M + 81, meio - 52), MES_CURTO[data.month - 1], font=f_bloco_mes, fill="#ffffff", anchor="mm")
        dr.text((M + 81, meio), f"{data.day:02d}", font=f_bloco_dia, fill="#ffffff", anchor="mm")
        dr.text((M + 81, meio + 50), DIA_CURTO[data.isoweekday() - 1], font=f_bloco_sem, fill="#ffffff", anchor="mm")
        yy = y + 28
        for i, (tipo, t, linhas) in enumerate(blocos):
            if i:
                for xx in range(x_conteudo, W - M - 24, 18):
                    dr.line([(xx, yy - 12), (xx + 9, yy - 12)], fill="#cbd5e1", width=2)
            if tipo == "ceia":
                pil, borda, cor_txt, _ = CORES_TURNO["CEIA"]
                texto = "SANTA CEIA — sem escala de porteiros"
            else:
                rot = ROTULO_TURNO.get(t["tipo"].upper(), t["tipo"].upper())
                pil, borda, cor_txt, _ = CORES_TURNO.get(rot, CORES_TURNO["NOITE"])
                partes = [rot] + ([t["rotulo"].upper()] if t.get("rotulo") else [])
                if horarios.get(t["tipo"]):
                    partes.append(horarios[t["tipo"]])
                texto = " · ".join(partes)
            w = int(_largura(dr, texto, f_pilula)) + 36
            dr.rounded_rectangle([x_conteudo, yy, x_conteudo + w, yy + 40], radius=20, fill=pil, outline=borda, width=2)
            dr.text((x_conteudo + 18, yy + 20), texto, font=f_pilula, fill=cor_txt, anchor="lm")
            yy += 54
            for linha in linhas:
                xx = x_conteudo
                for nome, wn in linha:
                    dr.rounded_rectangle([xx, yy, xx + wn, yy + 54], radius=27, fill="#ffffff", outline="#dbeafe", width=2)
                    dr.ellipse([xx + 8, yy + 8, xx + 46, yy + 46], fill="#dbeafe")
                    inicial = unicodedata.normalize("NFC", nome.strip()[:1].upper() or "?")
                    dr.text((xx + 27, yy + 27), inicial, font=f_ini, fill="#2563eb", anchor="mm")
                    dr.text((xx + 58, yy + 27), nome, font=f_nome, fill="#1e293b", anchor="lm")
                    xx += wn + 14
                yy += 66
            if not linhas:
                yy += 10
            yy += 22
        y += altura + 18

    momento = gerado_em or dt.datetime.now()
    dr.text((W / 2, y + 22), f"Gerada em {momento.strftime('%d/%m/%Y às %H:%M')}", font=f_rodape,
            fill="#64748b", anchor="mm")
    dr.text((W / 2, y + 58), "Vale somente a escala mais recente.", font=f_rodape, fill="#64748b", anchor="mm")
    saida = io.BytesIO()
    img.save(saida, format="PNG", optimize=True)
    return saida.getvalue()


# ── Textos ao dono (2614) ─────────────────────────────────────────────────────────────────────────

def texto_previa(mes, tipo, envio_em, teste=False, dif=None):
    cab = AVISO_TESTE if teste else ""
    leg = legenda(mes, atualizada=(tipo == "atualizada"))
    motivo = ""
    if tipo == "atualizada" and dif:
        partes = []
        if dif.get("santaCeiaMudou"):
            partes.append("a Santa Ceia mudou")
        if dif.get("datas"):
            partes.append(f"{len(dif['datas'])} data(s) mudaram")
        motivo = "\nMotivo: " + " e ".join(partes) + "."
    return (f"{cab}*PRÉVIA da divulgação no grupo da portaria*{motivo}\n\n"
            f"Sai em {data_hora_br(envio_em)} com a legenda:\n{leg}\n\n"
            "Para NÃO enviar, responda *CANCELAR* aqui ou use «Não enviar este mês» no administrador.")


def texto_pos_envio(mes, tipo):
    return (f"✅ Enviei no grupo da portaria: {legenda(mes, atualizada=(tipo == 'atualizada'))}\n\n"
            "📌 Falta fixar a mensagem no grupo (a API do WhatsApp usada aqui não fixa): "
            "abra o grupo, toque e segure a imagem e escolha *Fixar*.")


def texto_cancelado(mes):
    return f"🛑 Entendido: a escala de {mes_br(mes)} NÃO será enviada ao grupo. Para reativar, use o administrador."


def eh_pedido_de_cancelar(texto):
    base = unicodedata.normalize("NFKD", texto or "")
    base = "".join(c for c in base if not unicodedata.combining(c)).upper()
    base = re.sub(r"[^A-Z ]", " ", base)
    base = " ".join(base.split())
    return base in PALAVRAS_CANCELAR


# ── Passada do agendador ──────────────────────────────────────────────────────────────────────────

def _png_b64(png):
    return base64.b64encode(png).decode("ascii")


def passada(raiz, agora, publicado, escala, canal, registro, conferir_cobertura,
            registrar_conhecimento_mes, real=True):
    """Uma passada (chamada pelo `disparo.py --agendado`, a cada 2 min). Devolve itens SEM dado pessoal.

    canal: enviar_dono_imagem(png, legenda) · enviar_dono_texto(texto) · enviar_grupo_imagem(png, legenda)
           · respostas_do_dono(desde) -> [texto] — todos devolvem {'resultado': 'enviado'|'falhou'|'incerto'}.
    registro: `avisos_whatsapp.Registro` do arquivo `registro-divulgacao.jsonl` (idempotência).
    conferir_cobertura(): levanta exceção se a publicação estiver incompleta (reaproveita a R6).
    registrar_conhecimento_mes(mes, conteudo, versao): grava a foto do mês como já conhecida por todos.
    """
    itens = []
    if not existe_estado(raiz):
        return [{"divulgacao": "sem divulgacao.json; nada a fazer"}]
    with trava_estado(raiz):
        estado = ler_estado(raiz)
        hoje = agora.date()
        ate = estado["divulgadoAte"] or "0000-00"
        mes_atual = mes_de(agora)

        # 1) Cancelamento por resposta do dono a uma prévia pendente.
        for mes, previa in list(estado["previas"].items()):
            if mes in estado["naoEnviar"] or not real:
                continue
            try:
                respostas = canal.respostas_do_dono(dt.datetime.fromisoformat(previa["em"]))
            except Exception:
                itens.append({"mes": mes, "resultado": "não consegui ler as respostas do dono"})
                continue
            if any(eh_pedido_de_cancelar(t) for t in respostas):
                estado["naoEnviar"] = sorted(set(estado["naoEnviar"]) | {mes})
                _registrar_historico(estado, mes, "nao-enviar", "resposta", agora)
                chave = f"cancelado:{mes}:v{previa['versao']}"
                if registro.situacao(chave) == "livre":
                    registro.anotar(chave, "reservado")
                    r = canal.enviar_dono_texto(texto_cancelado(mes))
                    registro.anotar(chave, r["resultado"], id=r.get("id"))
                itens.append({"mes": mes, "resultado": "cancelado pelo dono (resposta)"})

        # 2) Divulgação mensal do mês que ainda não foi divulgado.
        for mes in (mes_atual, mes_seguinte(mes_atual)):
            if mes <= ate:
                continue
            ag = agenda_do_mes(mes, agora.tzinfo)
            if not ag["previa"] <= agora <= ag["limite"]:
                continue
            item = {"mes": mes, "tipo": "mensal"}
            itens.append(item)
            if mes in estado["naoEnviar"]:
                item["resultado"] = "não enviar (decisão do dono)"
                continue
            if mes in estado["travas"]:
                item["resultado"] = f"travado: {estado['travas'][mes].get('motivo')}"
                continue
            if not hora_permitida(agora):
                item["resultado"] = "fora do horário (06h–22h)"
                continue
            conteudo = conteudo_do_mes(publicado, mes)
            try:
                conferir_cobertura()
                completo = cobertura_completa(conteudo)
            except Exception:
                completo = False
            if not completo:
                item["resultado"] = "publicação incompleta; nada enviado"
                continue
            v = versao(conteudo)
            item["versao"] = v
            _ciclo(raiz, estado, item, mes, "mensal", conteudo, v, ag["envio"], agora, publicado, escala,
                   canal, registro, registrar_conhecimento_mes, real, None)

        # 3) Meses já divulgados com datas futuras: foto inicial ou ATUALIZADA.
        for mes in (mes_atual, mes_seguinte(mes_atual)):
            if mes > ate or ultimo_dia(mes) < hoje:
                continue
            foto = ultima_foto(estado, mes)
            atual = conteudo_do_mes(publicado, mes)
            if foto is None:
                # Mês marcado à mão (ou o valor inicial): a publicação de agora vira a versão conhecida.
                v = versao(atual)
                _registrar_historico(estado, mes, "foto-inicial", "sistema", agora, versao=v, conteudo=atual)
                if real:
                    registrar_conhecimento_mes(mes, atual, v)
                itens.append({"mes": mes, "tipo": "foto-inicial", "versao": v})
                continue
            dif = diferenca(foto["conteudo"], atual, hoje)
            if not eh_grande(dif):
                estado["candidatos"].pop(mes, None)
                continue
            item = {"mes": mes, "tipo": "atualizada", "datas": len(dif["datas"]),
                    "santaCeiaMudou": dif["santaCeiaMudou"]}
            itens.append(item)
            if mes in estado["naoEnviar"]:
                item["resultado"] = "não enviar (decisão do dono)"
                continue
            if mes in estado["travas"]:
                item["resultado"] = f"travado: {estado['travas'][mes].get('motivo')}"
                continue
            imagem = mesclar_passado(atual, foto["conteudo"], hoje)
            v = versao(imagem)
            item["versao"] = v
            cand = estado["candidatos"].get(mes)
            if not isinstance(cand, dict) or cand.get("versao") != v:
                estado["candidatos"][mes] = {"versao": v, "desde": agora.isoformat(timespec="seconds")}
                item["resultado"] = f"aguarda {MINUTOS_ESTABILIDADE} min de estabilidade"
                continue
            if agora - dt.datetime.fromisoformat(cand["desde"]) < dt.timedelta(minutes=MINUTOS_ESTABILIDADE):
                item["resultado"] = f"aguarda {MINUTOS_ESTABILIDADE} min de estabilidade"
                continue
            if not hora_permitida(agora):
                item["resultado"] = "fora do horário (06h–22h)"
                continue
            try:
                conferir_cobertura()
                completo = cobertura_completa(atual)
            except Exception:
                completo = False
            if not completo:
                item["resultado"] = "publicação incompleta; nada enviado"
                continue
            _ciclo(raiz, estado, item, mes, "atualizada", imagem, v, agora, agora, publicado, escala,
                   canal, registro, registrar_conhecimento_mes, real, dif)
        if real:  # ensaio e envio geral desligado não gravam nada
            gravar_estado(raiz, estado)
    return itens


def _ciclo(raiz, estado, item, mes, tipo, conteudo, v, envio_previsto, agora, publicado, escala, canal,
           registro, registrar_conhecimento_mes, real, dif):
    """Prévia ao dono → espera a margem → envio ao grupo → marca e avisa para fixar."""
    nomes = nomes_da_escala(escala, publicado)
    identidade = ((publicado[2] or {}).get("identidade")) if publicado else None
    horarios = (escala or {}).get("horarios")
    chave_previa = f"previa:{mes}:v{v}"
    previa = estado["previas"].get(mes)
    if not previa or previa.get("versao") != v or registro.situacao(chave_previa) != "enviado":
        if registro.situacao(chave_previa) == "incerto":
            item["resultado"] = "prévia incerta; confira o 2614 antes de qualquer nova tentativa"
            return
        envio_em = max(envio_previsto, agora + dt.timedelta(minutes=MINUTOS_MARGEM_PREVIA))
        if not real:
            item["resultado"] = f"ensaio: mandaria a prévia (envio em {envio_em.isoformat(timespec='minutes')})"
            return
        png = desenhar(conteudo, nomes, identidade, horarios, agora, atualizada=(tipo == "atualizada"), previa=True)
        registro.anotar(chave_previa, "reservado")
        r = canal.enviar_dono_imagem(png, texto_previa(mes, tipo, envio_em, dif=dif))
        registro.anotar(chave_previa, r["resultado"], id=r.get("id"), http=r.get("http"))
        if r["resultado"] == "enviado":
            estado["previas"][mes] = {"versao": v, "tipo": tipo, "em": agora.isoformat(timespec="seconds"),
                                      "envioEm": envio_em.isoformat(timespec="seconds")}
        item["resultado"] = f"prévia ao dono: {r['resultado']}"
        return
    envio_em = dt.datetime.fromisoformat(previa["envioEm"])
    if agora < envio_em:
        item["resultado"] = f"prévia enviada; grupo em {envio_em.isoformat(timespec='minutes')}"
        return
    chave_grupo = f"mensal:{mes}" if tipo == "mensal" else f"mensal:{mes}:v{v}"
    situacao = registro.situacao(chave_grupo)
    if situacao == "enviado":
        item["resultado"] = "já enviado (não duplica)"
        return
    if situacao == "incerto":
        item["resultado"] = "envio ao grupo incerto; confira o grupo antes de qualquer nova tentativa"
        return
    if not real:
        item["resultado"] = "ensaio: enviaria ao grupo"
        return
    png = desenhar(conteudo, nomes, identidade, horarios, agora, atualizada=(tipo == "atualizada"))
    registro.anotar(chave_grupo, "reservado", versao=v)
    r = canal.enviar_grupo_imagem(png, legenda(mes, atualizada=(tipo == "atualizada")))
    registro.anotar(chave_grupo, r["resultado"], versao=v, id=r.get("id"), http=r.get("http"))
    item["resultado"] = f"grupo: {r['resultado']}"
    if r["resultado"] != "enviado":
        return
    if (estado["divulgadoAte"] or "0000-00") < mes:
        estado["divulgadoAte"] = mes
    _registrar_historico(estado, mes, tipo, "sistema", agora, versao=v, conteudo=conteudo, mensagemId=r.get("id"))
    estado["previas"].pop(mes, None)
    estado["candidatos"].pop(mes, None)
    registrar_conhecimento_mes(mes, conteudo, v)
    chave_fixar = f"fixar:{chave_grupo}"
    if registro.situacao(chave_fixar) == "livre":
        registro.anotar(chave_fixar, "reservado")
        r2 = canal.enviar_dono_texto(texto_pos_envio(mes, tipo))
        registro.anotar(chave_fixar, r2["resultado"], id=r2.get("id"))
