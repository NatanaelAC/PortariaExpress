#!/usr/bin/env bash
# Teste ponta a ponta: bipar -> protocolo no S3 -> status no DynamoDB -> aviso ao morador.
set -uo pipefail
cd "$(dirname "$0")/.."
source scripts/config.sh
exigir_localstack

API_URL=$(url_da_api) || exit 1
FALHAS=0

ok()    { printf "  \033[32m✔ %s\033[0m\n" "$*"; }
falha() { printf "  \033[31m✘ %s\033[0m\n" "$*"; FALHAS=$((FALHAS + 1)); }

# Lê um campo de um JSON (usa Python para não depender do jq).
campo() { python3 -c 'import json,sys; print(json.loads(sys.argv[1]).get(sys.argv[2], ""))' "$1" "$2"; }

# Faz uma requisição e separa o corpo (CORPO) do código HTTP (CODIGO).
requisicao() {
  local saida
  saida=$(curl -s -w '\n%{http_code}' -H 'Content-Type: application/json' "$@")
  CODIGO="${saida##*$'\n'}"
  CORPO="${saida%$'\n'*}"
}

# Lê (e remove) as mensagens da caixa de um morador.
ler_caixa() {
  local url
  url=$(url_da_fila "$1")
  aws_local sqs receive-message --queue-url "$url" --max-number-of-messages 10 --wait-time-seconds 2 \
    --query 'Messages[].[ReceiptHandle,Body]' --output text | while IFS=$'\t' read -r recibo corpo; do
      [ "$recibo" = "None" ] || [ -z "$recibo" ] && continue
      aws_local sqs delete-message --queue-url "$url" --receipt-handle "$recibo"
      echo "$corpo"
    done
}

echo "API: $API_URL"

# ---------------------------------------------------------------------------
titulo "1. Entrada inválida é recusada (400)"
requisicao -X POST "$API_URL/encomendas" -d '{"rastreio":"BR000","bloco":"A"}'
[ "$CODIGO" = "400" ] && ok "HTTP 400: $CORPO" || falha "esperado 400, veio $CODIGO: $CORPO"

# ---------------------------------------------------------------------------
titulo "2. Porteiro bipa uma encomenda para o A-101 (POST /encomendas)"
RASTREIO="BR$(date +%s)BR"
INICIO=$(python3 -c 'import time; print(time.time())')
requisicao -X POST "$API_URL/encomendas" -d "{\"rastreio\":\"$RASTREIO\",\"bloco\":\"A\",\"apartamento\":\"101\"}"
TEMPO=$(python3 -c "import time; print(f'{time.time() - $INICIO:.2f}')")
if [ "$CODIGO" = "202" ]; then
  ENCOMENDA_ID=$(campo "$CORPO" encomenda_id)
  ok "HTTP 202 em ${TEMPO}s, encomenda_id=$ENCOMENDA_ID"
else
  falha "esperado 202, veio $CODIGO: $CORPO"
  exit 1
fi

# ---------------------------------------------------------------------------
titulo "3. Processamento em segundo plano (GET /encomendas/{id})"
STATUS=""
for _ in $(seq 1 30); do
  requisicao "$API_URL/encomendas/$ENCOMENDA_ID"
  NOVO=$(campo "$CORPO" status)
  [ "$NOVO" != "$STATUS" ] && echo "  status: $NOVO"
  STATUS="$NOVO"
  [ "$STATUS" = "NOTIFICADO" ] && break
  sleep 1
done
[ "$STATUS" = "NOTIFICADO" ] && ok "encomenda chegou a NOTIFICADO" || falha "status final: $STATUS"
echo "$CORPO" | python3 -m json.tool --no-ensure-ascii | sed 's/^/    /'

# ---------------------------------------------------------------------------
titulo "4. Protocolo digital salvo no S3"
PROTOCOLO=$(campo "$CORPO" protocolo)
CHAVE_S3=$(campo "$CORPO" protocolo_s3)
if [ -n "$CHAVE_S3" ] && aws_local s3 cp "$CHAVE_S3" - 2>/dev/null | sed 's/^/    /' && echo; then
  ok "protocolo $PROTOCOLO em $CHAVE_S3"
else
  falha "protocolo não encontrado no S3"
fi

# ---------------------------------------------------------------------------
titulo "5. Aviso do SNS chega só ao morador certo"
AVISOS_A101=$(ler_caixa caixa-morador-A-101)
AVISOS_B202=$(ler_caixa caixa-morador-B-202)
if echo "$AVISOS_A101" | grep -q "$PROTOCOLO"; then
  ok "A-101 recebeu: $(echo "$AVISOS_A101" | grep "$PROTOCOLO")"
else
  falha "A-101 não recebeu o aviso"
fi
if echo "$AVISOS_B202" | grep -q "$PROTOCOLO"; then
  falha "B-202 recebeu um aviso que não era dele"
else
  ok "B-202 não recebeu nada (filtro por unidade funcionando)"
fi

# ---------------------------------------------------------------------------
titulo "6. Mensagem duplicada na fila não gera segundo aviso (idempotência)"
# O SQS garante entrega "pelo menos uma vez": simulamos uma entrega repetida.
NOTIFICADO_EM=$(campo "$CORPO" notificado_em)
aws_local sqs send-message --queue-url "$(url_da_fila "$FILA")" \
  --message-body "{\"encomenda_id\":\"$ENCOMENDA_ID\"}" >/dev/null
sleep 5
requisicao "$API_URL/encomendas/$ENCOMENDA_ID"
REPETIDOS=$(ler_caixa caixa-morador-A-101 | grep -c "$PROTOCOLO")
if [ "$REPETIDOS" = "0" ] && [ "$(campo "$CORPO" notificado_em)" = "$NOTIFICADO_EM" ]; then
  ok "mensagem reprocessada sem novo protocolo nem novo aviso"
else
  falha "a mensagem duplicada gerou efeito ($REPETIDOS aviso(s) a mais)"
fi

# ---------------------------------------------------------------------------
titulo "7. Consulta de encomenda inexistente (404)"
requisicao "$API_URL/encomendas/nao-existe"
[ "$CODIGO" = "404" ] && ok "HTTP 404: $CORPO" || falha "esperado 404, veio $CODIGO"

# ---------------------------------------------------------------------------
titulo "8. Listagem por unidade (GET /encomendas?bloco=A&apartamento=101)"
requisicao "$API_URL/encomendas?bloco=A&apartamento=101"
if [ "$CODIGO" = "200" ] && echo "$CORPO" | grep -q "$ENCOMENDA_ID"; then
  ok "HTTP 200, $(campo "$CORPO" total) encomenda(s) do A-101, incluindo a deste teste"
else
  falha "listagem não trouxe a encomenda $ENCOMENDA_ID (HTTP $CODIGO)"
fi

# ---------------------------------------------------------------------------
titulo "9. Cadastro de morador (POST /moradores) e unidade repetida (409)"
APTO_TESTE="9$(date +%s | tail -c 5)"
UNIDADE_TESTE="T-$APTO_TESTE"
requisicao -X POST "$API_URL/moradores" -d "{\"nome\":\"Teste\",\"bloco\":\"T\",\"apartamento\":\"$APTO_TESTE\"}"
TOKEN=""
if [ "$CODIGO" = "201" ]; then
  TOKEN=$(campo "$CORPO" token)
  ok "HTTP 201, morador cadastrado em $UNIDADE_TESTE (fila própria + inscrição no SNS)"
else
  falha "esperado 201, veio $CODIGO: $CORPO"
fi
requisicao -X POST "$API_URL/moradores" -d "{\"nome\":\"Outro\",\"bloco\":\"T\",\"apartamento\":\"$APTO_TESTE\"}"
[ "$CODIGO" = "409" ] && ok "HTTP 409: $(campo "$CORPO" erro)" || falha "esperado 409, veio $CODIGO"

# ---------------------------------------------------------------------------
titulo "10. Aviso chega ao morador pelo SNS (GET /moradores/{unidade}/avisos)"
requisicao -X POST "$API_URL/encomendas" -d "{\"rastreio\":\"TS${APTO_TESTE}BR\",\"bloco\":\"T\",\"apartamento\":\"$APTO_TESTE\"}"
ENCOMENDA_MORADOR=$(campo "$CORPO" encomenda_id)
AVISO=""
for _ in $(seq 1 30); do
  requisicao -H "X-Morador-Token: $TOKEN" "$API_URL/moradores/$UNIDADE_TESTE/avisos"
  AVISO=$(echo "$CORPO" | python3 -c 'import json,sys; a=json.load(sys.stdin).get("avisos",[]); print(a[0]["texto"] if a else "")' 2>/dev/null)
  [ -n "$AVISO" ] && break
  sleep 1
done
[ -n "$AVISO" ] && ok "aviso recebido: $AVISO" || falha "o aviso não chegou à fila do morador"

# ---------------------------------------------------------------------------
titulo "11. Token errado é recusado (403)"
requisicao -H "X-Morador-Token: token-errado" "$API_URL/moradores/$UNIDADE_TESTE/avisos"
[ "$CODIGO" = "403" ] && ok "HTTP 403: $(campo "$CORPO" erro)" || falha "esperado 403, veio $CODIGO"

# ---------------------------------------------------------------------------
titulo "12. Morador confirma a retirada (RETIRADO) uma vez só"
requisicao -X POST -H "X-Morador-Token: $TOKEN" "$API_URL/encomendas/$ENCOMENDA_MORADOR/retirada"
[ "$CODIGO" = "200" ] && [ "$(campo "$CORPO" status)" = "RETIRADO" ] \
  && ok "HTTP 200, status RETIRADO" || falha "esperado 200 e RETIRADO, veio $CODIGO: $CORPO"
requisicao -X POST -H "X-Morador-Token: $TOKEN" "$API_URL/encomendas/$ENCOMENDA_MORADOR/retirada"
[ "$CODIGO" = "409" ] && ok "segunda retirada recusada (409)" || falha "esperado 409, veio $CODIGO"

# Remove o morador de teste (inscrição, fila e cadastro) para não aparecer no placar.
DADOS_TESTE=$(aws_local dynamodb get-item --table-name "$TABELA_MORADORES" \
  --key "{\"unidade\":{\"S\":\"$UNIDADE_TESTE\"}}" --query 'Item.[assinatura_arn.S, fila_url.S]' --output text 2>/dev/null || true)
read -r ASSINATURA_TESTE FILA_TESTE <<< "$DADOS_TESTE"
[ -n "${ASSINATURA_TESTE:-}" ] && [ "$ASSINATURA_TESTE" != "None" ] && aws_local sns unsubscribe --subscription-arn "$ASSINATURA_TESTE" || true
[ -n "${FILA_TESTE:-}" ] && [ "$FILA_TESTE" != "None" ] && aws_local sqs delete-queue --queue-url "$FILA_TESTE" || true
aws_local dynamodb delete-item --table-name "$TABELA_MORADORES" --key "{\"unidade\":{\"S\":\"$UNIDADE_TESTE\"}}" || true

# ---------------------------------------------------------------------------
echo
if [ "$FALHAS" -eq 0 ]; then
  printf "\033[1;32mTodos os testes passaram.\033[0m\n"
else
  printf "\033[1;31m%s teste(s) falharam.\033[0m\n" "$FALHAS"
  exit 1
fi
