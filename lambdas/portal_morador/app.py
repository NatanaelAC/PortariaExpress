"""
Lambda 5 - PortalMorador
Gatilhos: API Gateway (rotas usadas pelo celular do morador)
  GET  /moradores/{unidade}/avisos  -> avisos novos que o SNS entregou na fila do morador
                                       + as encomendas da unidade
  POST /encomendas/{id}/retirada    -> morador confirma que retirou (NOTIFICADO -> RETIRADO)

As duas rotas exigem o token recebido no cadastro, no header X-Morador-Token.
"""
import hmac
import json
import os
from datetime import datetime, timezone

import boto3
from boto3.dynamodb.conditions import Attr
from botocore.exceptions import ClientError

dynamodb = boto3.resource("dynamodb")
moradores = dynamodb.Table(os.environ["TABELA_MORADORES"])
encomendas = dynamodb.Table(os.environ["TABELA_ENCOMENDAS"])
sqs = boto3.client("sqs")


def handler(event, context):
    caminho = event.get("resource", "")
    parametros = event.get("pathParameters") or {}
    headers = {k.lower(): v for k, v in (event.get("headers") or {}).items()}
    token = headers.get("x-morador-token", "")

    if caminho.endswith("/avisos"):
        return avisos(parametros.get("unidade", ""), token)
    if caminho.endswith("/retirada"):
        return retirada(parametros.get("id", ""), token)
    return resposta(404, {"erro": "Rota não encontrada."})


def autenticar(unidade, token):
    """Devolve o morador se o token conferir com o da unidade."""
    morador = moradores.get_item(Key={"unidade": unidade}).get("Item")
    if not morador or not token or not hmac.compare_digest(morador.get("token", ""), token):
        return None
    return morador


def avisos(unidade, token):
    morador = autenticar(unidade.upper(), token)
    if morador is None:
        return resposta(403, {"erro": "Cadastro não encontrado. Cadastre-se de novo."})

    # Lê o que o SNS entregou na fila do morador e apaga o que foi lido.
    lidos = []
    retorno = sqs.receive_message(
        QueueUrl=morador["fila_url"], MaxNumberOfMessages=10, WaitTimeSeconds=0, MessageAttributeNames=["All"],
    )
    for mensagem in retorno.get("Messages", []):
        atributos = {k: v.get("StringValue") for k, v in mensagem.get("MessageAttributes", {}).items()}
        lidos.append({
            "texto": mensagem["Body"],
            "encomenda_id": atributos.get("encomenda_id"),
            "protocolo": atributos.get("protocolo"),
        })
        sqs.delete_message(QueueUrl=morador["fila_url"], ReceiptHandle=mensagem["ReceiptHandle"])

    da_unidade = encomendas.scan(
        FilterExpression=Attr("bloco").eq(morador["bloco"]) & Attr("apartamento").eq(morador["apartamento"]),
    )["Items"]
    da_unidade.sort(key=lambda e: e.get("recebido_em", ""), reverse=True)

    return resposta(200, {
        "morador": {"nome": morador["nome"], "unidade": morador["unidade"]},
        "avisos": lidos,
        "encomendas": da_unidade,
    })


def retirada(encomenda_id, token):
    encomenda = encomendas.get_item(Key={"encomenda_id": encomenda_id}).get("Item")
    if encomenda is None:
        return resposta(404, {"erro": "Encomenda não encontrada."})
    if autenticar(f"{encomenda['bloco']}-{encomenda['apartamento']}", token) is None:
        return resposta(403, {"erro": "Esta encomenda não é da sua unidade."})

    try:
        atualizada = encomendas.update_item(
            Key={"encomenda_id": encomenda_id},
            UpdateExpression="SET #s = :retirado, retirado_em = :agora",
            ConditionExpression="#s = :notificado",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={
                ":retirado": "RETIRADO", ":notificado": "NOTIFICADO",
                ":agora": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            },
            ReturnValues="ALL_NEW",
        )["Attributes"]
    except ClientError as erro:
        if erro.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return resposta(409, {"erro": "Essa encomenda ainda não foi avisada ou já foi retirada."})
        raise

    print(f"Encomenda {encomenda_id} retirada")
    return resposta(200, atualizada)


def resposta(status_code, corpo):
    return {
        "statusCode": status_code,
        "headers": {"Content-Type": "application/json; charset=utf-8"},
        "body": json.dumps(corpo, ensure_ascii=False),
    }
