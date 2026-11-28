"""
Lambda 3 - ConsultarEncomenda
Gatilho: API Gateway -> GET /encomendas/{id}

Busca a encomenda direto no DynamoDB e devolve o status atual
(RECEBIDO_PORTARIA, PROTOCOLO_GERADO ou NOTIFICADO).
"""
import json
import os

import boto3

tabela = boto3.resource("dynamodb").Table(os.environ["TABELA_ENCOMENDAS"])


def handler(event, context):
    encomenda_id = (event.get("pathParameters") or {}).get("id")
    if not encomenda_id:
        return resposta(400, {"erro": "Informe o id da encomenda na URL."})

    encomenda = tabela.get_item(Key={"encomenda_id": encomenda_id}).get("Item")
    if encomenda is None:
        return resposta(404, {"erro": "Encomenda não encontrada.", "encomenda_id": encomenda_id})

    return resposta(200, encomenda)


def resposta(status_code, corpo):
    """Formato que o API Gateway (integração proxy) espera de uma Lambda."""
    return {
        "statusCode": status_code,
        "headers": {"Content-Type": "application/json; charset=utf-8"},
        "body": json.dumps(corpo, ensure_ascii=False),
    }
