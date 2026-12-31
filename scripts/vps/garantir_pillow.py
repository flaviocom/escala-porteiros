"""Garante o Pillow (a mesma versão da VPS) antes dos testes do WhatsApp — SOL-20261231-02.

A imagem mensal da escala é desenhada com Pillow na VPS (10.2.0, medido em 31/12/2026). O CI não
tinha Pillow, e o token de automação não pode editar o workflow; por isso a instalação mora aqui,
no próprio `npm run whatsapp:teste`. Onde o Pillow já existe, não faz nada.
"""
import subprocess
import sys

try:
    import PIL  # noqa: F401
except ImportError:
    subprocess.check_call([sys.executable, "-m", "pip", "install", "--quiet", "pillow==10.2.0"])
