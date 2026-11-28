# PortariaExpress

Sistema de registro de encomendas em condomínios, desenvolvido para a disciplina de Computação em Nuvem (2026/2). O objetivo é eliminar o gargalo na portaria: o porteiro apenas bipa o pacote e recebe uma resposta imediata, enquanto o comprovante e a notificação ao morador são processados em segundo plano.

Todo o ambiente é validado localmente com **LocalStack** (Docker + AWS CLI), sem custo de nuvem.

## Integrantes

- Natanael
- Pedro Augusto

## Problema

Em condomínios grandes ou prédios comerciais, vários caminhões de entrega chegam no fim da tarde. Se cada pacote exigir registro, geração de comprovante e envio de aviso de forma síncrona, a tela trava e se forma fila na entrada.

## Solução

Separar o **ato de registrar** do **trabalho de notificar**:

1. O porteiro envia o código de rastreio e a unidade via API e recebe `202 Accepted` na hora.
2. O processamento do protocolo e do aviso acontece de forma assíncrona, sem bloquear o balcão.

## Serviços AWS utilizados

| Serviço | Função no projeto |
| --- | --- |
| **Amazon API Gateway** | Porta de entrada. Expõe `POST /encomendas` (registro) e `GET /encomendas/{id}` (consulta de status). |
| **AWS Lambda** | Duas funções: `RegistrarPacote` (recepção rápida) e `ProcessarProtocolo` (processamento em segundo plano). |
| **Amazon SQS** | Fila `fila-encomendas-portaria` que absorve picos de bipagem e garante que nenhum registro se perca. |
| **Amazon DynamoDB** | Tabela `Encomendas`, com rastreio, bloco, apartamento, horário e status da entrega. |
| **Amazon S3** | Bucket `protocolos-portaria-express`, onde ficam os protocolos digitais (.txt ou .json) para histórico e auditoria. |
| **Amazon SNS** | Tópico `aviso-encomenda-morador`, que dispara e-mail, SMS ou webhook para o morador. |

## Fluxo de comunicação

1. **Bipagem (síncrono):** o porteiro envia um JSON com `rastreio`, `bloco` e `apartamento` para `POST /encomendas`. O API Gateway aciona a Lambda `RegistrarPacote`.
2. **Gravação rápida e fila:** a Lambda 1 gera o `encomenda_id`, salva o item no DynamoDB com status `RECEBIDO_PORTARIA`, envia apenas o ID para a fila SQS e retorna HTTP `202 Accepted`.
3. **Consumo assíncrono:** a mensagem na fila dispara a Lambda `ProcessarProtocolo`.
4. **Protocolo:** a Lambda 2 busca os detalhes no DynamoDB, monta o comprovante com carimbo de data/hora, salva no S3 e atualiza o item para `NOTIFICADO` com a referência do arquivo.
5. **Aviso:** a Lambda 2 publica no tópico SNS para avisar o morador.
6. **Consulta (opcional):** `GET /encomendas/{id}` no API Gateway consulta o status diretamente no DynamoDB.

> A fila transporta somente o `encomenda_id`, evitando duplicação de dados e garantindo que a Lambda 2 sempre leia a versão mais recente do registro.

## Ambiente local (LocalStack)

Subir o container na porta `4566` com as variáveis em `.env`:

```env
SERVICES=s3,lambda,dynamodb,sqs,sns,apigateway
DEFAULT_REGION=us-east-1
DEBUG=1
DATA_DIR=./localstack_data
```

Provisionamento via AWS CLI apontando para o endpoint local:

```bash
# Bucket S3 dos protocolos
aws --endpoint-url=http://localhost:4566 s3 mb s3://protocolos-portaria-express

# Fila SQS e tópico SNS
aws --endpoint-url=http://localhost:4566 sqs create-queue --queue-name fila-encomendas-portaria
aws --endpoint-url=http://localhost:4566 sns create-topic --name aviso-encomenda-morador

# Tabela DynamoDB
aws --endpoint-url=http://localhost:4566 dynamodb create-table \
    --table-name Encomendas \
    --attribute-definitions AttributeName=encomenda_id,AttributeType=S \
    --key-schema AttributeName=encomenda_id,KeyType=HASH \
    --billing-mode PAY_PER_REQUEST
```

## Convenções

- **Chave da tabela:** `encomenda_id` (String, chave de partição).
- **Status:** `RECEBIDO_PORTARIA` → `NOTIFICADO`.
- **Endpoint local:** `http://localhost:4566`.
- **Região:** `us-east-1`.

## Próximos passos

- [ ] Criar o `docker-compose.yml` do LocalStack e o `.env`.
- [ ] Implementar a Lambda `RegistrarPacote` (DynamoDB + SQS).
- [ ] Implementar a Lambda `ProcessarProtocolo` (DynamoDB + S3 + SNS).
- [ ] Configurar o gatilho SQS → Lambda 2.
- [ ] Criar as rotas `POST /encomendas` e `GET /encomendas/{id}` no API Gateway.
- [ ] Escrever script de provisionamento único e teste ponta a ponta (bipar → protocolo → notificação).
