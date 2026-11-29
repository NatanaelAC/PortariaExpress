# Documento de Definição e Arquitetura: PortariaExpress

**Disciplina:** Computação em Nuvem (2026/2)
**Ambiente de validação:** LocalStack 4.14 (Docker) + AWS CLI
**Integrantes:** Natanael e Pedro Augusto

## 1. O problema e a ideia do sistema

Em condomínios grandes ou prédios comerciais, os caminhões de entrega chegam quase todos no fim da tarde. O porteiro precisa bipar dezenas de pacotes seguidos, anotar o apartamento, gerar um comprovante e avisar cada morador. Se o sistema fizer tudo isso de forma síncrona a cada pacote, a tela trava e forma fila na entrada do prédio.

O **PortariaExpress** separa o **registro** do pacote do **trabalho pesado** (emitir o comprovante e avisar o morador). O porteiro envia só o código de rastreio, o bloco e o apartamento, recebe um "OK" imediato (`202 Accepted`) e já pode bipar a próxima caixa. O resto acontece em segundo plano.

## 2. Serviços AWS utilizados

| Serviço | Recurso | Papel no sistema |
| --- | --- | --- |
| **API Gateway** | `portaria-express-api` (REST, estágio `dev`) | Porta de entrada. `POST /encomendas` registra um pacote, `GET /encomendas` lista (com filtro opcional por bloco e apartamento), `GET /encomendas/{id}` consulta uma encomenda. Para o celular do morador: `POST /moradores`, `GET /moradores`, `GET /moradores/{unidade}/avisos` e `POST /encomendas/{id}/retirada`. |
| **Lambda** | `RegistrarPacote` | Recepção rápida: valida, grava no DynamoDB, enfileira o ID e responde 202. |
| **Lambda** | `ProcessarProtocolo` | Trabalho em segundo plano: gera o protocolo no S3 e avisa o morador pelo SNS. |
| **Lambda** | `ConsultarEncomenda` | Atende `GET /encomendas` e `GET /encomendas/{id}` lendo o DynamoDB. |
| **Lambda** | `Moradores` | Cadastra o morador de uma unidade: grava na tabela, cria a fila de avisos dele e a inscreve no SNS com filtro pela unidade. Também lista os cadastrados. |
| **Lambda** | `PortalMorador` | Lê para o celular os avisos que o SNS entregou na fila do morador e confirma a retirada (`RETIRADO`). Exige o token do cadastro. |
| **SQS** | `fila-encomendas-portaria` | Absorve os picos de bipagem. A Lambda 2 consome no ritmo dela, sem perder nenhum registro. |
| **SQS** | `fila-encomendas-portaria-dlq` | Dead-letter queue: recebe as mensagens que falharam 3 vezes, para análise. |
| **SQS** | `avisos-morador-<unidade>` | Uma fila por morador cadastrado: é o "celular" do morador, onde o SNS entrega os avisos dele. |
| **DynamoDB** | Tabela `Encomendas` (chave `encomenda_id`) | Dados da encomenda e controle de status. |
| **DynamoDB** | Tabela `Moradores` (chave `unidade`, ex.: `A-101`) | Um morador por unidade: nome, token, fila e inscrição no SNS. |
| **S3** | Bucket `protocolos-portaria-express` | Protocolo digital (JSON) de cada entrega, para histórico e auditoria. |
| **S3** | Bucket `portaria-express-web` | Hospeda o frontend (site estático), servido na mesma origem da API. |
| **SNS** | Tópico `aviso-encomenda-morador` | Notifica o morador. Cada inscrição tem um filtro por bloco/apartamento. |
| **IAM** | Role `portaria-express-lambda-role` | Permissões que as Lambdas usam para acessar os outros serviços. |

## 3. Como as partes se comunicam

### 3.1 Visão geral

```mermaid
flowchart TD
    WEB[S3<br/>portaria-express-web<br/>frontend] -.->|"carrega a página"| P
    P([Terminal da Portaria]) -->|"1. POST /encomendas"| API[API Gateway<br/>portaria-express-api]
    C([Síndico / Morador]) -->|"GET /encomendas e /encomendas/{id}"| API

    API -->|POST| L1[Lambda<br/>RegistrarPacote]
    API -->|GET| L3[Lambda<br/>ConsultarEncomenda]

    L1 -->|"2. grava RECEBIDO_PORTARIA"| DB[(DynamoDB<br/>Encomendas)]
    L1 -->|"3. envia só o encomenda_id"| Q[[SQS<br/>fila-encomendas-portaria]]

    Q -->|"4. gatilho"| L2[Lambda<br/>ProcessarProtocolo]
    Q -.->|"falhou 3 vezes"| DLQ[[SQS DLQ<br/>fila-encomendas-portaria-dlq]]

    L2 -->|"5. lê a encomenda<br/>7. PROTOCOLO_GERADO<br/>9. NOTIFICADO"| DB
    L2 -->|"6. salva protocolo .json"| S3[(S3<br/>protocolos-portaria-express)]
    L2 -->|"8. publica aviso<br/>com bloco e apartamento"| SNS{{SNS<br/>aviso-encomenda-morador}}

    SNS -->|"filtro: bloco A, apto 101"| M1([Morador A-101])
    SNS -->|"filtro: bloco B, apto 202"| M2([Morador B-202])

    L3 -->|lê| DB
```

### 3.2 Passo a passo

```mermaid
sequenceDiagram
    autonumber
    actor Porteiro
    participant API as API Gateway
    participant L1 as Lambda RegistrarPacote
    participant DB as DynamoDB
    participant Q as SQS
    participant L2 as Lambda ProcessarProtocolo
    participant S3
    participant SNS
    actor Morador

    Porteiro->>API: POST /encomendas {rastreio, bloco, apartamento}
    API->>L1: invoca (integração proxy)
    L1->>DB: PutItem (status RECEBIDO_PORTARIA)
    L1->>Q: SendMessage {encomenda_id}
    L1-->>Porteiro: 202 Accepted + encomenda_id
    Note over Porteiro: já pode bipar o próximo pacote

    Q->>L2: entrega a mensagem (gatilho)
    L2->>DB: GetItem
    L2->>S3: PutObject protocolos/{bloco}/{apto}/{id}.json
    L2->>DB: UpdateItem → PROTOCOLO_GERADO (se ainda RECEBIDO_PORTARIA)
    L2->>SNS: Publish (atributos bloco e apartamento)
    SNS-->>Morador: aviso, só para a unidade certa
    L2->>DB: UpdateItem → NOTIFICADO (se ainda PROTOCOLO_GERADO)
```

1. **Bipagem (síncrona).** O terminal da portaria envia `{"rastreio", "bloco", "apartamento"}` para `POST /encomendas`. O API Gateway repassa a requisição para a Lambda `RegistrarPacote` (integração `AWS_PROXY`).
2. **Gravação rápida.** A Lambda 1 valida os campos (sem eles responde `400`), gera um `encomenda_id` (UUID) e grava o item no DynamoDB com status `RECEBIDO_PORTARIA`.
3. **Enfileiramento.** A Lambda 1 coloca só o `encomenda_id` na fila SQS e responde `202 Accepted`. O porteiro é liberado em poucos milissegundos.
4. **Consumo assíncrono.** O *event source mapping* entrega as mensagens da fila à Lambda `ProcessarProtocolo`, em lotes de até 5.
5. **Leitura.** A Lambda 2 lê a encomenda no DynamoDB (leitura consistente), sempre na versão mais recente.
6. **Protocolo.** Monta o comprovante com carimbo de data/hora e salva em `s3://protocolos-portaria-express/protocolos/{bloco}/{apartamento}/{encomenda_id}.json`.
7. **Status `PROTOCOLO_GERADO`.** Atualiza o item com o número do protocolo e o caminho no S3.
8. **Aviso.** Publica no tópico SNS com os atributos `bloco` e `apartamento`. Cada morador inscrito tem uma *filter policy* e só recebe os avisos da própria unidade.
9. **Status `NOTIFICADO`.** Só depois de o SNS aceitar a mensagem o status vira `NOTIFICADO`.
10. **Consulta.** `GET /encomendas/{id}` aciona a Lambda `ConsultarEncomenda`, que devolve o item do DynamoDB (`404` se não existir). `GET /encomendas?bloco=A&apartamento=101` usa a mesma Lambda para listar as encomendas, da mais recente para a mais antiga.

### 3.5 O morador no celular

O morador se cadastra pelo celular (QR code da apresentação) e recebe o aviso da encomenda em segundos. O caminho do aviso passa pelo SNS de verdade:

```mermaid
sequenceDiagram
    autonumber
    actor Morador
    participant API as API Gateway
    participant LM as Lambda Moradores
    participant LP as Lambda PortalMorador
    participant DB as DynamoDB
    participant SQS as SQS (fila do morador)
    participant SNS

    Morador->>API: POST /moradores {nome, bloco, apartamento}
    API->>LM: invoca
    LM->>DB: grava em Moradores (só se a unidade estiver livre)
    LM->>SQS: cria avisos-morador-A-101
    LM->>SNS: inscreve a fila com filtro {bloco: A, apartamento: 101}
    LM-->>Morador: 201 + token
    Note over SNS: quando a Lambda ProcessarProtocolo publica o aviso da unidade A-101...
    SNS->>SQS: entrega só nesta fila (filter policy)
    loop a cada 2 s
        Morador->>API: GET /moradores/A-101/avisos (header X-Morador-Token)
        API->>LP: invoca
        LP->>SQS: lê e apaga os avisos novos
        LP-->>Morador: avisos + encomendas da unidade
    end
    Morador->>API: POST /encomendas/{id}/retirada
    API->>LP: NOTIFICADO -> RETIRADO (atualização condicional)
```

A Lambda `ProcessarProtocolo` busca o nome do morador na tabela `Moradores`, então o aviso já chega personalizado ("Olá, Ana!") e o protocolo no S3 registra o destinatário.

### 3.6 Interface web

O frontend (HTML, CSS e JavaScript puros, sem build) fica no bucket `portaria-express-web` e é aberto em `http://localhost:4566/portaria-express-web/index.html`. Como o site e a API respondem na mesma origem, o navegador não precisa de CORS. O arquivo `config.js`, gerado na publicação, diz ao site o caminho da API.

| Tela | Quem usa | Rotas |
| --- | --- | --- |
| Portaria | Porteiro: registra e vê cada pacote avançar de status ao vivo | `POST /encomendas`, `GET /encomendas/{id}` |
| Encomendas | Síndico: tabela com filtros e detalhes, incluindo o protocolo lido do S3 | `GET /encomendas`, `GET /encomendas/{id}` |
| Morador | Síndico: encomendas de uma unidade e protocolo para retirada | `GET /encomendas?bloco=&apartamento=` |
| Portal do morador (`morador.html`) | Morador, no celular: cadastro, aviso ao vivo com som e vibração, confirmação de retirada | `POST /moradores`, `GET /moradores/{unidade}/avisos`, `POST /encomendas/{id}/retirada` |
| Apresentação (`apresentacao.html`) | Slides da aula, com QR code para o portal e placar ao vivo | `GET /moradores`, `GET /encomendas` |
| Simular pico | Apresentação: bipa N pacotes e mostra a fila esvaziando | `POST /encomendas`, `GET /encomendas` |

O registro na tela Portaria não bloqueia: o campo de rastreio é liberado assim que o porteiro aperta Enter, e a requisição segue em paralelo. Assim nenhum código bipado se perde, mesmo quando a Lambda demora na primeira execução.

### 3.3 Ciclo de vida da encomenda

```mermaid
stateDiagram-v2
    [*] --> RECEBIDO_PORTARIA: Lambda 1 grava o registro
    RECEBIDO_PORTARIA --> PROTOCOLO_GERADO: Lambda 2 salva o protocolo no S3
    PROTOCOLO_GERADO --> NOTIFICADO: Lambda 2 publica o aviso no SNS
    NOTIFICADO --> RETIRADO: morador confirma pelo celular
    RETIRADO --> [*]
```

### 3.4 Modelo de dados (tabela `Encomendas`)

| Atributo | Exemplo | Quem grava |
| --- | --- | --- |
| `encomenda_id` (chave) | `2e432b29-46c3-4f82-b019-6007b1deb77a` | Lambda 1 |
| `rastreio` | `BR123456789BR` | Lambda 1 |
| `bloco` / `apartamento` | `A` / `101` | Lambda 1 |
| `status` | `RECEBIDO_PORTARIA` → `PROTOCOLO_GERADO` → `NOTIFICADO` | Lambdas 1 e 2 |
| `recebido_em` | `2026-11-28T21:31:45+00:00` | Lambda 1 |
| `protocolo` | `PE-2E432B29` | Lambda 2 |
| `protocolo_s3` | `s3://protocolos-portaria-express/protocolos/A/101/….json` | Lambda 2 |
| `protocolo_emitido_em` / `notificado_em` | `2026-11-28T21:31:49+00:00` | Lambda 2 |

## 4. Decisões de projeto

| Decisão | Motivo |
| --- | --- |
| **Responder `202 Accepted` e processar depois** | Resolve o problema central: o porteiro não espera o protocolo nem a notificação. |
| **Só o `encomenda_id` trafega na fila** | Evita duplicar dados em trânsito. A Lambda 2 sempre lê a versão mais recente no DynamoDB. |
| **Status intermediário `PROTOCOLO_GERADO`** | `NOTIFICADO` só é gravado depois que o aviso saiu. Se o SNS falhar, a nova tentativa refaz só o aviso, sem gerar outro protocolo. |
| **Atualização condicional no DynamoDB** | O SQS entrega cada mensagem *pelo menos uma vez*, então ela pode chegar repetida. Cada passo só avança se o status atual for o esperado (`ConditionExpression`), e a mensagem repetida não gera outro aviso. |
| **Dead-letter queue (DLQ)** | Uma mensagem que falha 3 vezes vai para `fila-encomendas-portaria-dlq` em vez de ficar em loop ou ser descartada. |
| **`VisibilityTimeout` de 60 s** | 6 vezes o timeout da Lambda 2 (10 s), como a AWS recomenda, para que a mensagem não reapareça na fila enquanto ainda está sendo processada. |
| **`ReportBatchItemFailures`** | Num lote de 5 mensagens, se uma falhar, só ela volta para a fila. As outras 4 não são reprocessadas. |
| **SNS com *filter policy* por unidade** | Um único tópico atende o condomínio inteiro, e cada morador recebe só os próprios avisos. |
| **Uma Lambda por responsabilidade** | Cada função é pequena e tem um único gatilho, o que facilita entender, testar e escalar separadamente. |

## 5. Validação no LocalStack

O LocalStack roda pelo `docker-compose.yml` na porta `4566`. O script `scripts/provisionar.sh` cria todos os recursos com o AWS CLI apontado para `http://localhost:4566`. A validação usa três scripts:

| Script | O que comprova |
| --- | --- |
| `scripts/testar.sh` | Fluxo completo: 400 para entrada inválida, 202 na bipagem, status até `NOTIFICADO`, protocolo no S3, aviso só para o morador certo, mensagem duplicada sem segundo aviso, 404 na consulta e listagem por unidade. |
| `scripts/simular_pico.sh` | 50 pacotes bipados em sequência (cerca de 60 ms cada). A fila acumula e esvazia enquanto a Lambda 2 processa, e todas as encomendas chegam a `NOTIFICADO`. |
| `scripts/testar_dlq.sh` | Uma mensagem com ID inexistente falha 3 vezes e termina na DLQ. |

### Simplificações do ambiente acadêmico

- **Notificação pelo navegador.** O LocalStack não envia e-mail nem SMS de verdade. Cada morador tem uma fila SQS inscrita no tópico, e a página do morador lê essa fila pela API a cada 2 segundos. Na AWS real a inscrição seria `email`, `sms`, `https` (webhook) ou push de um app.
- **Exposição na aula.** Para os alunos acessarem pelo celular, o ngrok expõe só a porta 8080 de um nginx (`infra/nginx-publico.conf`), que libera apenas a página do morador e as três rotas que ela usa. A portaria e o LocalStack ficam acessíveis só no computador do apresentador.
- **Uma única role IAM** é compartilhada pelas três Lambdas. Em produção, cada função teria a sua, só com as permissões que usa. O LocalStack Community não aplica as políticas IAM, mas elas estão escritas em `infra/permissoes-lambda.json`.
- **Versão fixada do LocalStack (4.14).** A partir da versão 2026.03, a imagem do LocalStack exige um token de conta. A 4.14 é a última que roda sem cadastro.
- **Sem persistência.** Nas versões atuais do LocalStack, `DATA_DIR` (citado na aula) não existe mais e a persistência é recurso pago. Ao reiniciar o container, basta rodar `scripts/provisionar.sh` de novo.
