#!/usr/bin/env bash
# Publica a pasta frontend/ no bucket S3 do site.
# O provisionar.sh chama este script; rode-o sozinho depois de editar o frontend.
#   Uso: ./scripts/publicar_frontend.sh [api_id]
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/config.sh
exigir_localstack

# Descobre o ID da API (muda a cada provisionamento) se não foi informado.
API_ID="${1:-$(aws_local apigateway get-rest-apis --query "items[?name=='$API_NOME'].id | [0]" --output text)}"
if [ -z "$API_ID" ] || [ "$API_ID" = "None" ]; then
  echo "API '$API_NOME' não encontrada. Rode ./scripts/provisionar.sh primeiro." >&2
  exit 1
fi

if ! aws_local s3api head-bucket --bucket "$BUCKET_SITE" >/dev/null 2>&1; then
  aws_local s3 mb "s3://$BUCKET_SITE"
fi

# config.js diz ao frontend onde está a API. O caminho é relativo, porque o
# site e a API respondem na mesma origem (localhost:4566).
mkdir -p build
cat > build/config.js <<EOF
window.PORTARIA_CONFIG = {
  api: "/restapis/$API_ID/$ESTAGIO/_user_request_",
  bucketProtocolos: "$BUCKET"
};
EOF

# no-cache: o navegador sempre busca a versão mais nova depois de republicar.
aws_local s3 sync frontend/ "s3://$BUCKET_SITE/" --delete --exclude config.js --exclude demo.js \
  --cache-control no-cache >/dev/null
aws_local s3 cp build/config.js "s3://$BUCKET_SITE/config.js" \
  --content-type application/javascript --cache-control no-cache >/dev/null

echo "Frontend publicado em $SITE_URL"
