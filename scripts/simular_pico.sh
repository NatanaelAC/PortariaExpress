#!/usr/bin/env bash
# Simula o caminhão chegando: o porteiro bipa N pacotes seguidos.
# Mostra que cada bipagem responde rápido e que a fila SQS absorve o pico
# enquanto a Lambda ProcessarProtocolo trabalha em segundo plano.
#   Uso: ./scripts/simular_pico.sh [quantidade]   (padrão: 50)
set -uo pipefail
cd "$(dirname "$0")/.."
source scripts/config.sh
exigir_localstack

QUANTIDADE="${1:-50}"
API_URL=$(url_da_api) || exit 1
FILA_URL=$(url_da_fila "$FILA")
LOTE="PICO$(date +%s)"          # prefixo do rastreio, para contar só este lote

titulo "1. Bipando $QUANTIDADE pacotes (bloco C)"
INICIO=$(python3 -c 'import time; print(time.time())')
for i in $(seq 1 "$QUANTIDADE"); do
  CODIGO=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API_URL/encomendas" \
    -H 'Content-Type: application/json' \
    -d "{\"rastreio\":\"$LOTE-$i\",\"bloco\":\"C\",\"apartamento\":\"$((300 + i % 20))\"}")
  [ "$CODIGO" = "202" ] || echo "  pacote $i: HTTP $CODIGO"
done
python3 -c "
import time
total = time.time() - $INICIO
print(f'  {$QUANTIDADE} pacotes bipados em {total:.1f}s (média {total / $QUANTIDADE * 1000:.0f} ms por pacote)')"

titulo "2. Acompanhando o processamento em segundo plano"
contar_notificadas() {
  aws_local dynamodb scan --table-name "$TABELA" --select COUNT \
    --filter-expression "begins_with(rastreio, :lote) AND #s = :notificado" \
    --expression-attribute-names '{"#s":"status"}' \
    --expression-attribute-values "{\":lote\":{\"S\":\"$LOTE\"},\":notificado\":{\"S\":\"NOTIFICADO\"}}" \
    --query Count --output text
}
for _ in $(seq 1 60); do
  NA_FILA=$(aws_local sqs get-queue-attributes --queue-url "$FILA_URL" \
    --attribute-names ApproximateNumberOfMessages ApproximateNumberOfMessagesNotVisible \
    --query 'Attributes.[ApproximateNumberOfMessages,ApproximateNumberOfMessagesNotVisible]' --output text | awk '{print $1 + $2}')
  PRONTAS=$(contar_notificadas)
  echo "  na fila: $NA_FILA | notificadas: $PRONTAS/$QUANTIDADE"
  [ "$PRONTAS" = "$QUANTIDADE" ] && break
  sleep 2
done

NA_DLQ=$(aws_local sqs get-queue-attributes --queue-url "$(url_da_fila "$FILA_DLQ")" \
  --attribute-names ApproximateNumberOfMessages --query Attributes.ApproximateNumberOfMessages --output text)
PROTOCOLOS=$(aws_local s3 ls "s3://$BUCKET/protocolos/C/" --recursive | grep -c . || true)

titulo "Resultado"
echo "  Encomendas notificadas: $PRONTAS/$QUANTIDADE"
echo "  Protocolos no S3 (bloco C, todas as execuções): $PROTOCOLOS"
echo "  Mensagens na DLQ: $NA_DLQ"
