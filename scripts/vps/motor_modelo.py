"""Sugestão de MODELO de mensagem pelo motor (LiteLLM que já roda na VPS).

Chamado só na EDIÇÃO, pela tela: devolve um rascunho que o dono revisa e salva. Nunca é chamado no
envio. A chave fica na VPS: `LITELLM_KEY_ARQUIVO=caminho#NOME` aponta para o arquivo onde ela já
vive, e vai ao contêiner pela entrada padrão (não aparece em argumento, ambiente nem log).

O LiteLLM escuta só na rede interna do Docker (`evonet`), sem porta no host — por isso a chamada
roda num contêiner descartável ligado a essa rede, sem abrir porta nenhuma.
"""
import json
import subprocess

try:
    from scripts.vps import avisos_whatsapp as aw
    from scripts.vps import mensagens as msg
except ModuleNotFoundError:
    import avisos_whatsapp as aw
    import mensagens as msg

ROTEIRO_CONTEINER = (
    "import json,sys,urllib.request\n"
    "p=json.load(sys.stdin)\n"
    "r=urllib.request.Request(p['url']+'/v1/chat/completions',data=json.dumps(p['corpo']).encode(),"
    "headers={'Content-Type':'application/json','Authorization':'Bearer '+p['chave']})\n"
    "print(json.load(urllib.request.urlopen(r,timeout=50))['choices'][0]['message']['content'])\n"
)

TAMANHO_TEXTO = {"curto": "curto (até 350 caracteres)", "medio": "médio (até 700 caracteres)",
                 "longo": "longo (até 1.200 caracteres)"}


class MotorIndisponivel(Exception):
    pass


def instrucoes(cobertura):
    nomes = "\n".join(f"- {{{k}}}: {v}" for k, v in msg.VARIAVEIS.items())
    obrigatoria = "{turnos}" if cobertura == "semana" else "{data} (ou {turnos})"
    return (
        "Você escreve MODELOS de mensagem de WhatsApp em português do Brasil para avisar pessoas "
        "de uma escala de turnos. O modelo é preenchido depois pelo sistema, pessoa por pessoa.\n"
        "Use SOMENTE estas variáveis, exatamente com as chaves:\n" + nomes + "\n"
        f"O modelo precisa conter {obrigatoria}. Não invente datas, nomes, horários nem endereços: "
        "use as variáveis. Não use outras chaves. Use *negrito* do WhatsApp com moderação. "
        "Responda APENAS com o texto do modelo, sem explicação e sem aspas."
    )


def pedido(objetivo, tamanho, cobertura, escala_nome, atual):
    tipo = "resumo da semana" if cobertura == "semana" else "lembrete de um turno próximo"
    usuario = (f"Escala: {escala_nome}\nTipo: {tipo}\nTamanho: {TAMANHO_TEXTO.get(tamanho, TAMANHO_TEXTO['medio'])}\n"
               f"Objetivo e tom pedidos pelo responsável:\n{objetivo.strip()}\n\n"
               f"Modelo atual, como referência de tom:\n{atual}")
    return [{"role": "system", "content": instrucoes(cobertura)}, {"role": "user", "content": usuario}]


def _docker(carga, rede, timeout=70):
    r = subprocess.run(["docker", "run", "--rm", "-i", "--network", rede, "--memory", "128m",
                        "python:3.11-slim", "python", "-c", ROTEIRO_CONTEINER],
                       input=json.dumps(carga).encode("utf-8"), capture_output=True, timeout=timeout)
    if r.returncode != 0:
        raise MotorIndisponivel("motor indisponível no momento")
    return r.stdout.decode("utf-8", errors="replace")


def limpar(texto):
    t = (texto or "").strip()
    if t.startswith("```"):
        t = t.strip("`").split("\n", 1)[-1] if "\n" in t else ""
        t = t.rsplit("```", 1)[0].strip()
    return t.strip().strip('"').strip()


def gerar(objetivo, tamanho, cobertura, escala_nome, atual, ambiente, executar=_docker):
    """{texto, erros}. Erros = variáveis desconhecidas ou ausentes no que o motor devolveu: a tela
    mostra e o dono corrige antes de salvar. Nada é salvo aqui."""
    if not isinstance(objetivo, str) or not objetivo.strip() or len(objetivo) > 1000:
        raise ValueError("descreva o objetivo da mensagem (até 1.000 caracteres)")
    if tamanho not in msg.TAMANHOS or cobertura not in msg.COBERTURAS:
        raise ValueError("tamanho ou tipo inválido")
    apontador = ambiente.get("LITELLM_KEY_ARQUIVO") or ""
    try:
        chave = aw.ler_variavel_de_arquivo(apontador) if apontador else ambiente.get("LITELLM_KEY", "")
    except aw.Recusado:
        raise MotorIndisponivel("motor não configurado na VPS") from None
    if not chave:
        raise MotorIndisponivel("motor não configurado na VPS")
    carga = {"url": ambiente.get("LITELLM_URL") or "http://litellm:4000", "chave": chave,
             "corpo": {"model": ambiente.get("LITELLM_MODELO") or "claude", "temperature": 0.4,
                       "max_tokens": 900, "messages": pedido(objetivo, tamanho, cobertura, escala_nome, atual)}}
    try:
        texto = limpar(executar(carga, ambiente.get("LITELLM_REDE") or "evonet"))
    except subprocess.TimeoutExpired:
        raise MotorIndisponivel("o motor demorou demais; tente de novo") from None
    except OSError:
        raise MotorIndisponivel("motor indisponível no momento") from None
    if not texto:
        raise MotorIndisponivel("o motor não devolveu texto")
    return {"texto": texto[:msg.LIMITE_TEXTO], "erros": msg.erros_do_texto(texto, cobertura)}
