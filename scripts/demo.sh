#!/usr/bin/env bash
# Prepara a demonstração com a turma:
#   1. sobe o proxy público (porta 8080), que só libera a página do morador;
#   2. abre um túnel do ngrok para essa porta;
#   3. grava a URL pública em demo.js, que os slides usam para gerar o QR code;
#   4. abre os slides e a portaria no navegador.
# Deixe o terminal aberto durante a apresentação. Ctrl+C encerra o túnel.
#
# Domínio fixo do ngrok (opcional): NGROK_DOMAIN=seu-dominio.ngrok-free.app ./scripts/demo.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/config.sh
exigir_localstack

if ! command -v ngrok >/dev/null; then
  echo "ngrok não encontrado. Instale (brew install ngrok) e rode: ngrok config add-authtoken <seu token>" >&2
  exit 1
fi

titulo "1. Proxy público (só a página do morador)"
docker compose up -d publico >/dev/null
for _ in $(seq 1 20); do curl -s -o /dev/null localhost:8080 && break; sleep 0.5; done
echo "Proxy no ar em http://localhost:8080"

titulo "2. Túnel do ngrok"
if curl -s localhost:4040/api/tunnels >/dev/null 2>&1; then
  echo "Já existe um ngrok rodando nesta máquina (painel em localhost:4040). Encerre-o antes." >&2
  exit 1
fi
mkdir -p build
ARGS=(http 8080 --log=stdout --log-level=warn)
[ -n "${NGROK_DOMAIN:-}" ] && ARGS+=(--url "https://$NGROK_DOMAIN")
ngrok "${ARGS[@]}" > build/ngrok.log 2>&1 &
NGROK_PID=$!
trap 'kill $NGROK_PID 2>/dev/null || true; echo; echo "Túnel encerrado."' EXIT

URL_PUBLICA=""
for _ in $(seq 1 30); do
  URL_PUBLICA=$(curl -s localhost:4040/api/tunnels 2>/dev/null | python3 -c '
import json, sys
try:
    tuneis = json.load(sys.stdin)["tunnels"]
    print(next((t["public_url"] for t in tuneis if t["public_url"].startswith("https")), ""))
except Exception:
    print("")' || true)
  [ -n "$URL_PUBLICA" ] && break
  sleep 1
done
if [ -z "$URL_PUBLICA" ]; then
  echo "O ngrok não abriu o túnel. Veja build/ngrok.log" >&2
  exit 1
fi
echo "URL pública: $URL_PUBLICA"

titulo "3. QR code dos slides"
cat > build/demo.js <<EOF
window.PORTARIA_DEMO = { urlPublica: "$URL_PUBLICA" };
EOF
aws_local s3 cp build/demo.js "s3://$BUCKET_SITE/demo.js" \
  --content-type application/javascript --cache-control no-cache >/dev/null
echo "demo.js publicado"

titulo "4. Abrindo slides e portaria"
SLIDES="$ENDPOINT/$BUCKET_SITE/apresentacao.html"
PORTARIA="$ENDPOINT/$BUCKET_SITE/index.html#/portaria"
abrir() { command -v open >/dev/null && open "$1" || xdg-open "$1" >/dev/null 2>&1 || true; }
abrir "$SLIDES"
abrir "$PORTARIA"
cat <<EOF

  Slides:            $SLIDES
  Portaria (só aqui): $PORTARIA
  Link da turma:     $URL_PUBLICA

  No primeiro acesso, o ngrok gratuito mostra uma página de aviso:
  os alunos tocam em "Visit Site" e seguem para o cadastro.

  Deixe este terminal aberto. Ctrl+C encerra o túnel.
EOF
wait "$NGROK_PID"
