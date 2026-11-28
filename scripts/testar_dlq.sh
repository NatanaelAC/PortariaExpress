#!/usr/bin/env bash
# Mostra o que acontece quando uma mensagem não pode ser processada.
# Colocamos na fila o ID de uma encomenda que não existe no DynamoDB:
# a Lambda ProcessarProtocolo falha, o SQS tenta de novo (a cada 60s, que é o
# VisibilityTimeout) e, depois de 3 tentativas, move a mensagem para a DLQ.
# Leva cerca de 3 a 4 minutos.
set -uo pipefail
cd "$(dirname "$0")/.."
source scripts/config.sh
exigir_localstack

FILA_URL=$(url_da_fila "$FILA")
DLQ_URL=$(url_da_fila "$FILA_DLQ")
ID_FALSO="nao-existe-$(date +%s)"

titulo "1. Enviando para a fila uma mensagem com encomenda_id inválido"
aws_local sqs send-message --queue-url "$FILA_URL" \
  --message-body "{\"encomenda_id\":\"$ID_FALSO\"}" --query MessageId --output text

titulo "2. Aguardando as 3 tentativas e o envio para a DLQ (até 5 minutos)"
for i in $(seq 1 60); do
  ENCONTRADA=$(aws_local sqs receive-message --queue-url "$DLQ_URL" --max-number-of-messages 10 \
    --visibility-timeout 0 --query 'Messages[].Body' --output text | grep -c "$ID_FALSO" || true)
  if [ "$ENCONTRADA" != "0" ]; then
    printf "  \033[32m✔ Após %ss a mensagem está na DLQ (%s), pronta para análise.\033[0m\n" "$((i * 5))" "$FILA_DLQ"
    echo
    echo "Últimos erros registrados pela Lambda:"
    aws_local logs filter-log-events --log-group-name /aws/lambda/ProcessarProtocolo \
      --filter-pattern "$ID_FALSO" --query 'events[].message' --output text | tr '\t' '\n' | grep ERRO | tail -3 | sed 's/^/  /'
    exit 0
  fi
  echo "  ${i}x5s: ainda não chegou na DLQ..."
  sleep 5
done
printf "  \033[31m✘ A mensagem não chegou na DLQ no tempo esperado.\033[0m\n"
exit 1
