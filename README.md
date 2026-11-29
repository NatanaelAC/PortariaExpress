# PortariaExpress

Sistema de registro de encomendas para condomínios, desenvolvido para a disciplina de Computação em Nuvem (2026/2).

O porteiro bipa o pacote e recebe uma resposta imediata. O comprovante e o aviso ao morador são processados em segundo plano, então a portaria não trava quando o caminhão chega com dezenas de caixas.

Tudo roda localmente no **LocalStack** (Docker + AWS CLI), sem custo de nuvem.

**Integrantes:** Natanael e Pedro Augusto

> O documento de definição e arquitetura completo está em [doc/arquitetura.md](doc/arquitetura.md).

## Arquitetura

```mermaid
flowchart TD
    WEB[S3<br/>portaria-express-web<br/>frontend] -.->|"carrega a página"| P
    P([Terminal da Portaria]) -->|"1. POST /encomendas"| API[API Gateway]
    C([Síndico / Morador]) -->|"GET /encomendas e /encomendas/{id}"| API

    API -->|POST| L1[Lambda<br/>RegistrarPacote]
    API -->|GET| L3[Lambda<br/>ConsultarEncomenda]

    L1 -->|"2. grava RECEBIDO_PORTARIA"| DB[(DynamoDB<br/>Encomendas)]
    L1 -->|"3. envia só o encomenda_id"| Q[[SQS<br/>fila-encomendas-portaria]]

    Q -->|"4. gatilho"| L2[Lambda<br/>ProcessarProtocolo]
    Q -.->|"falhou 3 vezes"| DLQ[[SQS DLQ]]

    L2 -->|"5. lê / 7. PROTOCOLO_GERADO / 9. NOTIFICADO"| DB
    L2 -->|"6. salva protocolo .json"| S3[(S3<br/>protocolos-portaria-express)]
    L2 -->|"8. publica aviso"| SNS{{SNS<br/>aviso-encomenda-morador}}
    SNS -->|"filtro por bloco/apto"| M([Morador])

    L3 -->|lê| DB
```

| Serviço | Recurso | Função |
| --- | --- | --- |
| API Gateway | `portaria-express-api` | `POST /encomendas` (registrar), `GET /encomendas` (listar, filtro `?bloco=&apartamento=`) e `GET /encomendas/{id}` (consultar) |
| Lambda | `RegistrarPacote` | Valida, grava no DynamoDB, enfileira o ID e responde `202` |
| Lambda | `ProcessarProtocolo` | Gera o protocolo no S3 e avisa o morador pelo SNS |
| Lambda | `ConsultarEncomenda` | Lista encomendas ou devolve uma pelo ID |
| Lambda | `Moradores` | Cadastra o morador (cria a fila dele e a inscrição no SNS) e lista os cadastrados |
| Lambda | `PortalMorador` | Entrega ao celular os avisos que o SNS deixou na fila do morador e confirma a retirada |
| SQS | `fila-encomendas-portaria` + DLQ | Absorve picos; mensagens que falham 3 vezes vão para a DLQ |
| SQS | `avisos-morador-<unidade>` | Uma fila por morador cadastrado, onde o SNS entrega os avisos dele |
| DynamoDB | `Encomendas` | Dados e status (`RECEBIDO_PORTARIA` → `PROTOCOLO_GERADO` → `NOTIFICADO` → `RETIRADO`) |
| DynamoDB | `Moradores` | Um morador por unidade (nome, token, fila e inscrição no SNS) |
| S3 | `protocolos-portaria-express` | Protocolos digitais (JSON) para histórico e auditoria |
| S3 | `portaria-express-web` | Frontend (site estático), servido na mesma porta da API |
| SNS | `aviso-encomenda-morador` | Aviso ao morador, filtrado por bloco/apartamento |

## Estrutura do repositório

```text
.
├── docker-compose.yml            # LocalStack na porta 4566
├── .env.example                  # variáveis opcionais do LocalStack
├── lambdas/
│   ├── registrar_pacote/app.py   # Lambda 1: POST /encomendas
│   ├── processar_protocolo/app.py# Lambda 2: consome a fila SQS
│   ├── consultar_encomenda/app.py# Lambda 3: GET /encomendas e /encomendas/{id}
│   ├── moradores/app.py          # Lambda 4: POST e GET /moradores
│   └── portal_morador/app.py     # Lambda 5: avisos do morador e retirada
├── frontend/
│   ├── index.html                # telas: Portaria, Encomendas, Morador, Simular pico
│   ├── styles.css
│   ├── app.js                    # chamadas à API e lógica de cada tela
│   ├── morador.html / morador.js # portal do morador (celular, via QR code)
│   └── apresentacao.html         # slides (arquivo único, gerado a partir de doc/apresentacao/)
├── infra/
│   ├── confianca-lambda.json     # quem pode assumir a role (o serviço Lambda)
│   ├── permissoes-lambda.json    # o que as Lambdas podem acessar
│   └── nginx-publico.conf        # proxy público: só a página do morador
├── scripts/
│   ├── config.sh                 # nomes dos recursos e endpoint (compartilhado)
│   ├── provisionar.sh            # cria toda a infraestrutura (e publica o frontend)
│   ├── publicar_frontend.sh      # republica só o frontend no S3
│   ├── testar.sh                 # teste ponta a ponta
│   ├── simular_pico.sh           # bipa 50 pacotes seguidos
│   ├── testar_dlq.sh             # demonstra a dead-letter queue
│   ├── demo.sh                   # abre o ngrok, grava o QR code e abre slides e portaria
│   ├── limpar_demo.sh            # apaga moradores e encomendas (antes da aula)
│   └── montar_apresentacao.py    # gera frontend/apresentacao.html a partir de doc/apresentacao/
└── doc/
    ├── arquitetura.md            # documento de definição e arquitetura
    ├── apresentacao/             # fonte dos slides: slides.html, ícones, capturas de tela
    └── context/                  # material de referência da disciplina
```

## Como rodar

### Pré-requisitos

- **Docker** (com Docker Compose)
- **AWS CLI**, v1 ou v2 (`brew install awscli`, `sudo apt install awscli` ou, num ambiente virtual, `python3 -m venv .venv && source .venv/bin/activate && pip install awscli`)
- **Python 3**, usado pelos scripts de teste para ler JSON
- **Bash**: no Windows, use o WSL ou o Git Bash

Não é preciso rodar `aws configure`, porque os scripts já definem credenciais fictícias para o LocalStack.

### Passo a passo

```bash
# 1. Subir o LocalStack
docker compose up -d

# 2. Criar a infraestrutura (buckets, tabela, filas, tópico, role, Lambdas, gatilho, API e frontend)
./scripts/provisionar.sh

# 3. Abrir o frontend no navegador
open http://localhost:4566/portaria-express-web/index.html     # Linux: xdg-open

# 4. (opcional) Rodar o teste ponta a ponta
./scripts/testar.sh
```

O `provisionar.sh` imprime no final o endereço do frontend e a URL da API, no formato `http://localhost:4566/restapis/<api_id>/dev/_user_request_`.

## Frontend

O site fica no bucket S3 `portaria-express-web` e é servido pela mesma porta da API (`localhost:4566`), então o navegador não precisa de CORS. É HTML, CSS e JavaScript puros, sem build.

| Tela | Para quem | O que faz | Rota da API |
| --- | --- | --- | --- |
| **Portaria** | Porteiro | Bloco, apartamento e código de rastreio; Enter registra e o campo já fica pronto para o próximo pacote. Cada bipagem mostra o andamento ao vivo (Recebido → Protocolo → Notificado → retirada). O painel **Moradores** lista quem se cadastrou pelo QR code: tocar num morador preenche a unidade. **Chegou o caminhão** registra uma encomenda para cada morador. | `POST /encomendas`, `GET /encomendas`, `GET /moradores` |
| **Encomendas** | Síndico | Tabela com todas as encomendas, filtros por status, bloco, apartamento e rastreio. Clicar numa linha abre os detalhes e o protocolo salvo no S3. | `GET /encomendas` |
| **Morador** | Morador | Mostra as encomendas da unidade e o protocolo para retirar na portaria. | `GET /encomendas?bloco=&apartamento=` |
| **Simular pico** | Apresentação | Bipa N pacotes seguidos e mostra num gráfico os enviados contra os notificados; a distância entre as linhas é a fila SQS. | `POST /encomendas`, `GET /encomendas` |

Depois de editar algo em `frontend/`, rode `./scripts/publicar_frontend.sh` e recarregue a página.

### Usando a API na mão

```bash
API=http://localhost:4566/restapis/<api_id>/dev/_user_request_

# Bipar uma encomenda -> 202 Accepted
curl -X POST $API/encomendas \
     -H 'Content-Type: application/json' \
     -d '{"rastreio":"BR123456789BR","bloco":"A","apartamento":"101"}'

# Consultar o status
curl $API/encomendas/<encomenda_id>

# Listar as encomendas de uma unidade
curl "$API/encomendas?bloco=A&apartamento=101"
```

### Demonstrações

```bash
./scripts/simular_pico.sh 50   # 50 pacotes seguidos: a fila enche e esvazia
./scripts/testar_dlq.sh        # mensagem inválida vai para a DLQ (cerca de 3-4 min)
```

### Comandos úteis para inspecionar

```bash
source scripts/config.sh                   # carrega a função aws_local e os nomes

aws_local dynamodb scan --table-name Encomendas
aws_local s3 ls s3://protocolos-portaria-express --recursive
aws_local sqs receive-message --queue-url "$(url_da_fila caixa-morador-A-101)"
aws_local logs filter-log-events --log-group-name /aws/lambda/ProcessarProtocolo --query 'events[].message'
```

Depois de alterar o código de uma Lambda, rode `./scripts/provisionar.sh` de novo: ele atualiza as funções sem duplicar recursos. Para começar do zero, use `docker compose down && docker compose up -d`, porque o LocalStack não guarda nada entre reinícios.

## Apresentação e demonstração com a turma

Os slides ficam em `http://localhost:4566/portaria-express-web/apresentacao.html` (← → navegam, F deixa em tela cheia). O slide "Demonstração" mostra um QR code para a página do morador e um placar ao vivo.

Os slides são um único arquivo HTML (CSS, JavaScript, ícones e capturas embutidos). Para editar, mude `doc/apresentacao/slides.html` e gere de novo:

```bash
python3 scripts/montar_apresentacao.py && ./scripts/publicar_frontend.sh
```

Os ícones são os oficiais de cada serviço (CC0, lista em `doc/apresentacao/icones/creditos.json`). O gerador de QR code (qrcode-generator, licença MIT) vai embutido no arquivo.

Antes da aula:

```bash
docker compose up -d            # LocalStack + proxy público (porta 8080)
./scripts/provisionar.sh        # infraestrutura, Lambdas, API e site
./scripts/limpar_demo.sh        # apaga moradores e encomendas dos ensaios
./scripts/demo.sh               # abre o ngrok, gera o QR code, abre slides e portaria
```

Deixe o terminal do `demo.sh` aberto durante a apresentação (Ctrl+C encerra o túnel). Para um endereço fixo do ngrok: `NGROK_DOMAIN=seu-dominio.ngrok-free.app ./scripts/demo.sh`.

Durante a demonstração:

1. Os alunos leem o QR code, cadastram nome, bloco e apartamento (uma unidade por pessoa) e deixam a página aberta.
2. Na Portaria, os cadastrados aparecem no painel **Moradores**. Tocar num morador preenche a unidade; bipe ou digite um código e pressione Enter.
3. Em poucos segundos o celular do aluno toca, vibra (Android) e mostra o aviso entregue pelo SNS, com o protocolo. O aluno toca em **Já retirei na portaria** e a encomenda vira `RETIRADO`.
4. **Chegou o caminhão** registra uma encomenda para cada morador de uma vez: a sala inteira recebe o aviso quase junto.

Segurança: o ngrok expõe só a porta 8080, onde um nginx (`infra/nginx-publico.conf`) deixa passar apenas a página do morador e as três rotas que ela usa. A portaria, os slides e o LocalStack ficam acessíveis só no seu computador. Cada morador recebe um token no cadastro e só ele lê os próprios avisos.

Observações:

- No primeiro acesso, o ngrok gratuito mostra uma página de aviso; o aluno toca em "Visit Site".
- O som só toca depois de um toque na página (regra dos navegadores): o próprio botão de cadastro libera; se o aluno recarregar a página, ele toca em "Ativar som". O iPhone não vibra pelo navegador.
- O aviso aparece com a página aberta; com a aba em segundo plano, a consulta fica mais espaçada.

## Moradores de exemplo

O LocalStack não envia e-mail nem SMS de verdade. Por isso, o provisionamento inscreve dois "moradores" no tópico SNS, e cada um é uma fila SQS com filtro por unidade:

| Morador | Fila que simula o celular | Filtro |
| --- | --- | --- |
| A-101 | `caixa-morador-A-101` | `bloco = A`, `apartamento = 101` |
| B-202 | `caixa-morador-B-202` | `bloco = B`, `apartamento = 202` |

Uma encomenda para o A-101 aparece só na caixa do A-101. Na AWS real, a inscrição seria por e-mail, SMS ou webhook do app do condomínio.

## Observações sobre o LocalStack

- **Versão fixada em 4.14.** A partir da versão 2026.03, a imagem `localstack/localstack` exige `LOCALSTACK_AUTH_TOKEN` (conta gratuita em app.localstack.cloud). A 4.14 é a última que roda sem cadastro. Para usar uma versão mais nova, defina `LOCALSTACK_VERSION` e `LOCALSTACK_AUTH_TOKEN` no `.env` (veja o `.env.example`).
- **`DATA_DIR` e `LAMBDA_EXECUTOR`,** citados na aula, foram removidos das versões atuais do LocalStack. As Lambdas rodam em containers Docker, por isso o `docker-compose.yml` monta `/var/run/docker.sock`.
- **Content-Type.** Envie sempre `Content-Type: application/json` no `POST`. Sem ele, o corpo chega como formulário e a API responde `400`.
