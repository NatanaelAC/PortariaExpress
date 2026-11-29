#!/usr/bin/env bash
# Cria toda a infraestrutura do PortariaExpress no LocalStack.
# Pode ser executado de novo depois de alterar o código: recursos que já
# existem são reaproveitados, as Lambdas são atualizadas e a API é recriada.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/config.sh
exigir_localstack

# ---------------------------------------------------------------------------
titulo "1. S3: bucket dos protocolos"
if aws_local s3api head-bucket --bucket "$BUCKET" >/dev/null 2>&1; then
  echo "Bucket $BUCKET já existe"
else
  aws_local s3 mb "s3://$BUCKET"
fi

# ---------------------------------------------------------------------------
titulo "2. DynamoDB: tabelas $TABELA e $TABELA_MORADORES"
# criar_tabela <nome> <chave de partição>
criar_tabela() {
  local nome="$1" chave="$2"
  if aws_local dynamodb describe-table --table-name "$nome" >/dev/null 2>&1; then
    echo "Tabela $nome já existe"
  else
    aws_local dynamodb create-table \
      --table-name "$nome" \
      --attribute-definitions "AttributeName=$chave,AttributeType=S" \
      --key-schema "AttributeName=$chave,KeyType=HASH" \
      --billing-mode PAY_PER_REQUEST \
      --query "TableDescription.TableStatus" --output text
    aws_local dynamodb wait table-exists --table-name "$nome"
  fi
}
criar_tabela "$TABELA" encomenda_id           # encomendas e seus status
criar_tabela "$TABELA_MORADORES" unidade      # um morador por unidade (ex.: A-101)

# ---------------------------------------------------------------------------
titulo "3. SQS: fila de encomendas + fila de mensagens com erro (DLQ)"
# DLQ: recebe as mensagens que falharam 3 vezes, para não se perderem.
aws_local sqs create-queue --queue-name "$FILA_DLQ" --query QueueUrl --output text

# Fila principal. VisibilityTimeout (60s) = 6x o timeout da Lambda 2 (10s),
# como a AWS recomenda, para a mensagem não reaparecer enquanto é processada.
REDRIVE="{\\\"deadLetterTargetArn\\\":\\\"$FILA_DLQ_ARN\\\",\\\"maxReceiveCount\\\":\\\"3\\\"}"
aws_local sqs create-queue --queue-name "$FILA" \
  --attributes "{\"VisibilityTimeout\":\"60\",\"RedrivePolicy\":\"$REDRIVE\"}" \
  --query QueueUrl --output text
FILA_URL=$(url_da_fila "$FILA")

# ---------------------------------------------------------------------------
titulo "4. SNS: tópico de aviso aos moradores"
aws_local sns create-topic --name "$TOPICO" --query TopicArn --output text

# ---------------------------------------------------------------------------
titulo "5. Moradores de exemplo (inscrições no SNS com filtro por unidade)"
# Cada morador assina o tópico com uma filter policy: só recebe avisos do seu
# bloco/apartamento. Aqui o "celular" de cada morador é simulado por uma fila
# SQS, para podermos ler as notificações no teste (o LocalStack não envia
# e-mail/SMS de verdade). Na AWS real seria protocolo email, sms ou https.
inscrever_morador() {
  local bloco="$1" apto="$2"
  local caixa="caixa-morador-$bloco-$apto"
  aws_local sqs create-queue --queue-name "$caixa" >/dev/null
  local filtro="{\\\"bloco\\\":[\\\"$bloco\\\"],\\\"apartamento\\\":[\\\"$apto\\\"]}"
  aws_local sns subscribe \
    --topic-arn "$TOPICO_ARN" \
    --protocol sqs \
    --notification-endpoint "arn:aws:sqs:$REGIAO:$CONTA:$caixa" \
    --attributes "{\"FilterPolicy\":\"$filtro\",\"RawMessageDelivery\":\"true\"}" \
    --query SubscriptionArn --output text >/dev/null
  echo "Morador do $bloco-$apto inscrito (recebe em $caixa)"
}
inscrever_morador A 101
inscrever_morador B 202

# ---------------------------------------------------------------------------
titulo "6. IAM: role usada pelas Lambdas"
if aws_local iam get-role --role-name "$ROLE" >/dev/null 2>&1; then
  echo "Role $ROLE já existe"
else
  aws_local iam create-role --role-name "$ROLE" \
    --assume-role-policy-document file://infra/confianca-lambda.json \
    --query Role.Arn --output text
fi
aws_local iam put-role-policy --role-name "$ROLE" \
  --policy-name portaria-express-permissoes \
  --policy-document file://infra/permissoes-lambda.json

# ---------------------------------------------------------------------------
titulo "7. Lambda: empacotar e publicar as funções"
mkdir -p build

# publicar_lambda <NomeDaFuncao> <pasta em lambdas/> <variáveis de ambiente>
publicar_lambda() {
  local nome="$1" pasta="$2" variaveis="$3"
  local zip="build/$pasta.zip"
  rm -f "$zip"
  (cd "lambdas/$pasta" && zip -q -r "../../$zip" app.py)

  if aws_local lambda get-function --function-name "$nome" >/dev/null 2>&1; then
    aws_local lambda update-function-code --function-name "$nome" --zip-file "fileb://$zip" >/dev/null
    aws_local lambda wait function-updated-v2 --function-name "$nome"
    aws_local lambda update-function-configuration --function-name "$nome" \
      --environment "Variables={$variaveis}" >/dev/null
    aws_local lambda wait function-updated-v2 --function-name "$nome"
    echo "$nome atualizada"
  else
    aws_local lambda create-function \
      --function-name "$nome" \
      --runtime python3.12 \
      --handler app.handler \
      --role "$ROLE_ARN" \
      --timeout 10 \
      --zip-file "fileb://$zip" \
      --environment "Variables={$variaveis}" >/dev/null
    aws_local lambda wait function-active-v2 --function-name "$nome"
    echo "$nome criada"
  fi
}

publicar_lambda RegistrarPacote     registrar_pacote    "TABELA_ENCOMENDAS=$TABELA,FILA_ENCOMENDAS_URL=$FILA_URL"
publicar_lambda ProcessarProtocolo  processar_protocolo "TABELA_ENCOMENDAS=$TABELA,TABELA_MORADORES=$TABELA_MORADORES,BUCKET_PROTOCOLOS=$BUCKET,TOPICO_AVISO_ARN=$TOPICO_ARN"
publicar_lambda ConsultarEncomenda  consultar_encomenda "TABELA_ENCOMENDAS=$TABELA"
publicar_lambda Moradores           moradores           "TABELA_MORADORES=$TABELA_MORADORES,TOPICO_AVISO_ARN=$TOPICO_ARN"
publicar_lambda PortalMorador       portal_morador      "TABELA_MORADORES=$TABELA_MORADORES,TABELA_ENCOMENDAS=$TABELA"

# ---------------------------------------------------------------------------
titulo "8. Gatilho: SQS aciona a Lambda ProcessarProtocolo"
GATILHOS=$(aws_local lambda list-event-source-mappings --function-name ProcessarProtocolo \
  --event-source-arn "$FILA_ARN" --query "length(EventSourceMappings)" --output text)
if [ "$GATILHOS" != "0" ]; then
  echo "Gatilho já existe"
else
  # ReportBatchItemFailures: se 1 mensagem do lote falhar, só ela volta para a fila.
  aws_local lambda create-event-source-mapping \
    --function-name ProcessarProtocolo \
    --event-source-arn "$FILA_ARN" \
    --batch-size 5 \
    --function-response-types ReportBatchItemFailures \
    --query State --output text
fi

# ---------------------------------------------------------------------------
titulo "9. API Gateway: rotas de encomendas e de moradores"
# A API é recriada do zero a cada execução (é rápido e evita rotas duplicadas).
for antiga in $(aws_local apigateway get-rest-apis --query "items[?name=='$API_NOME'].id" --output text); do
  aws_local apigateway delete-rest-api --rest-api-id "$antiga"
done

API_ID=$(aws_local apigateway create-rest-api --name "$API_NOME" --query id --output text)
RAIZ_ID=$(aws_local apigateway get-resources --rest-api-id "$API_ID" --query "items[?path=='/'].id" --output text)
ENCOMENDAS_ID=$(aws_local apigateway create-resource --rest-api-id "$API_ID" \
  --parent-id "$RAIZ_ID" --path-part encomendas --query id --output text)
ENCOMENDA_ID=$(aws_local apigateway create-resource --rest-api-id "$API_ID" \
  --parent-id "$ENCOMENDAS_ID" --path-part "{id}" --query id --output text)
RETIRADA_ID=$(aws_local apigateway create-resource --rest-api-id "$API_ID" \
  --parent-id "$ENCOMENDA_ID" --path-part retirada --query id --output text)
MORADORES_ID=$(aws_local apigateway create-resource --rest-api-id "$API_ID" \
  --parent-id "$RAIZ_ID" --path-part moradores --query id --output text)
MORADOR_ID=$(aws_local apigateway create-resource --rest-api-id "$API_ID" \
  --parent-id "$MORADORES_ID" --path-part "{unidade}" --query id --output text)
AVISOS_ID=$(aws_local apigateway create-resource --rest-api-id "$API_ID" \
  --parent-id "$MORADOR_ID" --path-part avisos --query id --output text)

# ligar_rota <id do recurso> <caminho> <método HTTP> <Lambda>
ligar_rota() {
  local recurso="$1" caminho="$2" metodo="$3" funcao="$4"
  local lambda_arn="arn:aws:lambda:$REGIAO:$CONTA:function:$funcao"

  aws_local apigateway put-method --rest-api-id "$API_ID" --resource-id "$recurso" \
    --http-method "$metodo" --authorization-type NONE >/dev/null

  # AWS_PROXY: o API Gateway repassa a requisição inteira para a Lambda
  # e devolve ao cliente exatamente o que ela responder.
  aws_local apigateway put-integration --rest-api-id "$API_ID" --resource-id "$recurso" \
    --http-method "$metodo" --type AWS_PROXY --integration-http-method POST \
    --uri "arn:aws:apigateway:$REGIAO:lambda:path/2015-03-31/functions/$lambda_arn/invocations" >/dev/null

  # Autoriza o API Gateway a invocar a Lambda.
  aws_local lambda add-permission --function-name "$funcao" \
    --statement-id "apigateway-$API_ID-$metodo$(echo "$caminho" | tr -c 'a-zA-Z0-9' '-')" \
    --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
    --source-arn "arn:aws:execute-api:$REGIAO:$CONTA:$API_ID/*/$metodo$caminho" >/dev/null

  echo "$metodo $caminho -> $funcao"
}
ligar_rota "$ENCOMENDAS_ID" "/encomendas"      POST RegistrarPacote
ligar_rota "$ENCOMENDAS_ID" "/encomendas"      GET  ConsultarEncomenda
ligar_rota "$ENCOMENDA_ID"  "/encomendas/{id}" GET  ConsultarEncomenda
ligar_rota "$RETIRADA_ID"   "/encomendas/{id}/retirada"    POST PortalMorador
ligar_rota "$MORADORES_ID"  "/moradores"                   POST Moradores
ligar_rota "$MORADORES_ID"  "/moradores"                   GET  Moradores
ligar_rota "$AVISOS_ID"     "/moradores/{unidade}/avisos"  GET  PortalMorador

aws_local apigateway create-deployment --rest-api-id "$API_ID" --stage-name "$ESTAGIO" >/dev/null
API_URL="$ENDPOINT/restapis/$API_ID/$ESTAGIO/_user_request_"

# ---------------------------------------------------------------------------
titulo "10. Frontend: site estático no S3"
./scripts/publicar_frontend.sh "$API_ID"

# ---------------------------------------------------------------------------
titulo "Pronto!"
cat <<EOF
Frontend:   $SITE_URL
URL da API: $API_URL

Registrar uma encomenda:
  curl -X POST $API_URL/encomendas \\
       -H 'Content-Type: application/json' \\
       -d '{"rastreio":"BR123456789BR","bloco":"A","apartamento":"101"}'

Consultar:
  curl $API_URL/encomendas/<encomenda_id>

Teste ponta a ponta:  ./scripts/testar.sh
EOF
