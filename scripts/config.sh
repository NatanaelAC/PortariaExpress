# Configuração compartilhada por todos os scripts (carregada com "source").

# Credenciais e região fictícias: o LocalStack aceita qualquer valor.
export AWS_ACCESS_KEY_ID=test
export AWS_SECRET_ACCESS_KEY=test
export AWS_DEFAULT_REGION=us-east-1
export AWS_PAGER=""

ENDPOINT="http://localhost:4566"
REGIAO="$AWS_DEFAULT_REGION"
CONTA="000000000000"                      # conta padrão do LocalStack

# Nomes dos recursos
BUCKET="protocolos-portaria-express"
BUCKET_SITE="portaria-express-web"         # frontend (site estático)
TABELA="Encomendas"
TABELA_MORADORES="Moradores"
FILA="fila-encomendas-portaria"
FILA_DLQ="fila-encomendas-portaria-dlq"
TOPICO="aviso-encomenda-morador"
ROLE="portaria-express-lambda-role"
API_NOME="portaria-express-api"
ESTAGIO="dev"

# ARNs derivados dos nomes
FILA_ARN="arn:aws:sqs:$REGIAO:$CONTA:$FILA"
FILA_DLQ_ARN="arn:aws:sqs:$REGIAO:$CONTA:$FILA_DLQ"
TOPICO_ARN="arn:aws:sns:$REGIAO:$CONTA:$TOPICO"
ROLE_ARN="arn:aws:iam::$CONTA:role/$ROLE"

# O site é servido pela mesma porta da API, então o navegador não precisa de CORS.
SITE_URL="$ENDPOINT/$BUCKET_SITE/index.html"

# Todo comando "aws" é apontado para o LocalStack.
# Normalmente é o "aws" do PATH. Se ele não executa (ex.: AWS CLI instalado num
# .venv dentro de uma pasta com espaços no nome, o que quebra o shebang no
# macOS/Linux), usamos o mesmo CLI via "python3 -m awscli".
if aws --version >/dev/null 2>&1; then
  AWS_CLI=(aws)
elif python3 -c "import awscli" 2>/dev/null; then
  AWS_CLI=(python3 -m awscli)
else
  AWS_CLI=()
fi

aws_local() {
  "${AWS_CLI[@]}" --endpoint-url="$ENDPOINT" "$@"
}

# URL de uma fila SQS a partir do nome.
url_da_fila() {
  aws_local sqs get-queue-url --queue-name "$1" --query QueueUrl --output text
}

# URL base da API (descoberta pelo nome, porque o ID muda a cada provisionamento).
url_da_api() {
  local api_id
  api_id=$(aws_local apigateway get-rest-apis --query "items[?name=='$API_NOME'].id | [0]" --output text)
  if [ -z "$api_id" ] || [ "$api_id" = "None" ]; then
    echo "API '$API_NOME' não encontrada. Rode ./scripts/provisionar.sh primeiro." >&2
    return 1
  fi
  echo "$ENDPOINT/restapis/$api_id/$ESTAGIO/_user_request_"
}

# Interrompe o script se faltar o AWS CLI ou se o LocalStack não estiver no ar.
exigir_localstack() {
  if [ ${#AWS_CLI[@]} -eq 0 ]; then
    echo "AWS CLI não encontrado. Instale com 'brew install awscli' ou 'pip install awscli'." >&2
    exit 1
  fi
  if ! curl -s "$ENDPOINT/_localstack/health" >/dev/null; then
    echo "LocalStack não está respondendo em $ENDPOINT. Rode: docker compose up -d" >&2
    exit 1
  fi
}

titulo() { printf "\n\033[1;34m==> %s\033[0m\n" "$*"; }
