#!/usr/bin/env bash
# Zera os dados da demonstração (antes da aula ou depois de um ensaio):
#   - moradores cadastrados, com a inscrição no SNS e a fila de avisos de cada um;
#   - encomendas da tabela e protocolos do S3.
# A infraestrutura (tabelas, filas principais, Lambdas, API, site) continua.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/config.sh
exigir_localstack

titulo "Moradores"
aws_local dynamodb scan --table-name "$TABELA_MORADORES" \
  --query 'Items[].[unidade.S, assinatura_arn.S, fila_url.S]' --output text |
while IFS=$'\t' read -r unidade assinatura fila; do
  [ -z "$unidade" ] && continue
  [ -n "$assinatura" ] && [ "$assinatura" != "None" ] && aws_local sns unsubscribe --subscription-arn "$assinatura" || true
  [ -n "$fila" ] && [ "$fila" != "None" ] && aws_local sqs delete-queue --queue-url "$fila" || true
  aws_local dynamodb delete-item --table-name "$TABELA_MORADORES" --key "{\"unidade\":{\"S\":\"$unidade\"}}"
  echo "Removido $unidade"
done

titulo "Encomendas"
TOTAL=0
for id in $(aws_local dynamodb scan --table-name "$TABELA" --query 'Items[].encomenda_id.S' --output text); do
  [ "$id" = "None" ] && continue
  aws_local dynamodb delete-item --table-name "$TABELA" --key "{\"encomenda_id\":{\"S\":\"$id\"}}"
  TOTAL=$((TOTAL + 1))
done
echo "$TOTAL encomenda(s) removida(s)"
aws_local s3 rm "s3://$BUCKET/protocolos/" --recursive --quiet
echo "Protocolos do S3 removidos"

titulo "Pronto: demonstração zerada"
