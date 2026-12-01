#!/usr/bin/env python3
"""
Monta os slides em um único arquivo HTML.

Fonte (editável):  doc/apresentacao/slides.html  + icones/ + imagens/ + vendor/
Saída:             frontend/apresentacao.html    (CSS, JS, ícones e imagens embutidos)

Marcadores no slides.html:
  <!--icone:aws-lambda-->        -> o SVG de doc/apresentacao/icones/aws-lambda.svg
  {{imagem:portaria}}            -> data URI de doc/apresentacao/imagens/portaria.webp
  /*vendor:qrcode*/              -> o conteúdo de doc/apresentacao/vendor/qrcode.min.js

Uso:  python3 scripts/montar_apresentacao.py   (depois: ./scripts/publicar_frontend.sh)
"""
import base64
import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
FONTE = RAIZ / "doc" / "apresentacao"
SAIDA = RAIZ / "frontend" / "apresentacao.html"


def icone(nome, uso):
    """SVG do ícone, com ids prefixados (os ícones da AWS repetem o mesmo id de gradiente)."""
    svg = (FONTE / "icones" / f"{nome}.svg").read_text(encoding="utf-8")
    prefixo = f"{nome}-{uso}-"
    svg = re.sub(r'id="([^"]+)"', lambda m: f'id="{prefixo}{m.group(1)}"', svg)
    svg = re.sub(r"url\(#([^)]+)\)", lambda m: f"url(#{prefixo}{m.group(1)})", svg)
    svg = re.sub(r'href="#([^"]+)"', lambda m: f'href="#{prefixo}{m.group(1)}"', svg)
    abertura, resto = svg.split(">", 1)
    abertura = re.sub(r'\s(width|height|class|role|aria-label)="[^"]*"', "", abertura)  # o tamanho vem do CSS
    return abertura.replace("<svg", '<svg class="ic" aria-hidden="true"', 1) + ">" + resto


def imagem(nome):
    dados = (FONTE / "imagens" / f"{nome}.webp").read_bytes()
    return "data:image/webp;base64," + base64.b64encode(dados).decode("ascii")


def main():
    html = (FONTE / "slides.html").read_text(encoding="utf-8")

    usos = {}
    def trocar_icone(m):
        nome = m.group(1)
        usos[nome] = usos.get(nome, 0) + 1
        return icone(nome, usos[nome])

    html = re.sub(r"<!--icone:([a-z0-9-]+)-->", trocar_icone, html)
    html = re.sub(r"\{\{imagem:([a-z0-9-]+)\}\}", lambda m: imagem(m.group(1)), html)
    html = re.sub(r"/\*vendor:([a-z0-9-]+)\*/",
                  lambda m: (FONTE / "vendor" / f"{m.group(1)}.min.js").read_text(encoding="utf-8"), html)

    sobras = re.findall(r"<!--icone:|\{\{imagem:|/\*vendor:", html)
    if sobras:
        raise SystemExit(f"Marcadores não resolvidos: {sobras}")

    aviso = "<!-- Gerado por scripts/montar_apresentacao.py a partir de doc/apresentacao/. Edite lá. -->\n"
    SAIDA.write_text(html.replace("<!doctype html>", "<!doctype html>\n" + aviso, 1), encoding="utf-8")
    print(f"{SAIDA.relative_to(RAIZ)}: {SAIDA.stat().st_size / 1024:.0f} KB, {sum(usos.values())} ícones embutidos")


if __name__ == "__main__":
    main()
