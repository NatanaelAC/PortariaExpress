"""
Lambda 4 - Moradores
Gatilhos: API Gateway
  POST /moradores  -> cadastra o morador de uma unidade
  GET  /moradores  -> lista os moradores cadastrados (tela da portaria e placar)

No cadastro:
  1. grava {unidade, nome} na tabela Moradores (só se a unidade estiver livre);
  2. cria a fila SQS avisos-morador-<unidade>, que faz o papel do celular do morador;
  3. inscreve essa fila no tópico SNS com filtro pelo bloco e apartamento:
     daqui em diante o SNS entrega nela os avisos dessa unidade;
  4. devolve um token, que a página do morador usa para ler os próprios avisos.
"""
import json
import os
import re
import secrets
from datetime import datetime, timezone

import boto3
from botocore.exceptions import ClientError

tabela = boto3.resource("dynamodb").Table(os.environ["TABELA_MORADORES"])
sqs = boto3.client("sqs")
sns = boto3.client("sns")
TOPICO_ARN = os.environ["TOPICO_AVISO_ARN"]


def handler(event, context):
    if event.get("httpMethod") == "GET":
        return listar()
    return cadastrar(event)


def cadastrar(event):
    try:
        dados = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return resposta(400, {"erro": "O corpo deve ser JSON (envie o header Content-Type: application/json)."})
    if not isinstance(dados, dict):
        return resposta(400, {"erro": "O corpo da requisição deve ser um objeto JSON."})

    nome = " ".join(str(dados.get("nome", "")).split())[:40]
    bloco = str(dados.get("bloco", "")).strip().upper()
    apartamento = str(dados.get("apartamento", "")).strip()

    invalidos = []
    if not nome:
        invalidos.append("nome")
    if not re.fullmatch(r"[A-Z0-9]{1,4}", bloco):
        invalidos.append("bloco")
    if not re.fullmatch(r"[0-9]{1,6}", apartamento):
        invalidos.append("apartamento")
    if invalidos:
        return resposta(400, {"erro": "Confira nome, bloco (letras ou números) e apartamento (só números).", "campos": invalidos})

    unidade = f"{bloco}-{apartamento}"
    token = secrets.token_urlsafe(16)

    # 1. Uma unidade, um morador: o ConditionExpression recusa unidade já ocupada.
    try:
        tabela.put_item(
            Item={
                "unidade": unidade, "nome": nome, "bloco": bloco, "apartamento": apartamento,
                "token": token, "cadastrado_em": agora(),
            },
            ConditionExpression="attribute_not_exists(unidade)",
        )
    except ClientError as erro:
        if erro.response["Error"]["Code"] == "ConditionalCheckFailedException":
            atual = tabela.get_item(Key={"unidade": unidade}).get("Item", {})
            return resposta(409, {
                "erro": f"A unidade {unidade} já é de {atual.get('nome', 'outro morador')}. Escolha outro apartamento.",
            })
        raise

    # 2. Fila do morador
    fila_url = sqs.create_queue(QueueName=f"avisos-morador-{unidade}")["QueueUrl"]
    fila_arn = sqs.get_queue_attributes(QueueUrl=fila_url, AttributeNames=["QueueArn"])["Attributes"]["QueueArn"]
    # Na AWS real a fila precisa autorizar o tópico a publicar nela.
    sqs.set_queue_attributes(QueueUrl=fila_url, Attributes={"Policy": json.dumps({
        "Version": "2012-10-17",
        "Statement": [{
            "Effect": "Allow", "Principal": {"Service": "sns.amazonaws.com"}, "Action": "sqs:SendMessage",
            "Resource": fila_arn, "Condition": {"ArnEquals": {"aws:SourceArn": TOPICO_ARN}},
        }],
    })})

    # 3. Inscrição no SNS, filtrada pela unidade
    assinatura_arn = sns.subscribe(
        TopicArn=TOPICO_ARN,
        Protocol="sqs",
        Endpoint=fila_arn,
        Attributes={
            "FilterPolicy": json.dumps({"bloco": [bloco], "apartamento": [apartamento]}),
            "RawMessageDelivery": "true",
        },
        ReturnSubscriptionArn=True,
    )["SubscriptionArn"]

    tabela.update_item(
        Key={"unidade": unidade},
        UpdateExpression="SET fila_url = :f, assinatura_arn = :a",
        ExpressionAttributeValues={":f": fila_url, ":a": assinatura_arn},
    )
    print(f"Morador {nome} cadastrado em {unidade}")

    # 4. O token só é devolvido aqui, para o celular de quem se cadastrou.
    return resposta(201, {"unidade": unidade, "nome": nome, "bloco": bloco, "apartamento": apartamento, "token": token})


def listar():
    itens = []
    parametros = {"ProjectionExpression": "unidade, nome, bloco, apartamento, cadastrado_em"}
    while True:
        pagina = tabela.scan(**parametros)
        itens.extend(pagina["Items"])
        if "LastEvaluatedKey" not in pagina:
            break
        parametros["ExclusiveStartKey"] = pagina["LastEvaluatedKey"]
    itens.sort(key=lambda m: m.get("cadastrado_em", ""), reverse=True)
    return resposta(200, {"total": len(itens), "moradores": itens})


def agora():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def resposta(status_code, corpo):
    return {
        "statusCode": status_code,
        "headers": {"Content-Type": "application/json; charset=utf-8"},
        "body": json.dumps(corpo, ensure_ascii=False),
    }
