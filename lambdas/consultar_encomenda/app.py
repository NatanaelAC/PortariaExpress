"""
Lambda 3 - ConsultarEncomenda
Gatilhos: API Gateway
  GET /encomendas/{id}  -> uma encomenda e seu status atual
  GET /encomendas       -> lista de encomendas (filtros opcionais ?bloco=A&apartamento=101)

Lê direto do DynamoDB. Status possíveis: RECEBIDO_PORTARIA, PROTOCOLO_GERADO, NOTIFICADO.
"""
import json
import os

import boto3
from boto3.dynamodb.conditions import Attr

tabela = boto3.resource("dynamodb").Table(os.environ["TABELA_ENCOMENDAS"])


def handler(event, context):
    encomenda_id = (event.get("pathParameters") or {}).get("id")
    if encomenda_id:
        return buscar(encomenda_id)
    return listar(event.get("queryStringParameters") or {})


def buscar(encomenda_id):
    encomenda = tabela.get_item(Key={"encomenda_id": encomenda_id}).get("Item")
    if encomenda is None:
        return resposta(404, {"erro": "Encomenda não encontrada.", "encomenda_id": encomenda_id})
    return resposta(200, encomenda)


def listar(filtros):
    # Filtros opcionais por unidade. Para o volume de um condomínio um Scan é
    # suficiente; com muitos dados usaríamos um índice (GSI) por bloco/apartamento.
    condicao = None
    for campo in ("bloco", "apartamento"):
        valor = (filtros.get(campo) or "").strip()
        if valor:
            valor = valor.upper() if campo == "bloco" else valor
            condicao = Attr(campo).eq(valor) if condicao is None else condicao & Attr(campo).eq(valor)

    parametros = {"FilterExpression": condicao} if condicao is not None else {}
    itens = []
    while True:  # o Scan devolve no máximo 1 MB por vez; seguimos as páginas
        pagina = tabela.scan(**parametros)
        itens.extend(pagina["Items"])
        if "LastEvaluatedKey" not in pagina:
            break
        parametros["ExclusiveStartKey"] = pagina["LastEvaluatedKey"]

    itens.sort(key=lambda item: item.get("recebido_em", ""), reverse=True)  # mais recentes primeiro
    return resposta(200, {"total": len(itens), "encomendas": itens})


def resposta(status_code, corpo):
    """Formato que o API Gateway (integração proxy) espera de uma Lambda."""
    return {
        "statusCode": status_code,
        "headers": {"Content-Type": "application/json; charset=utf-8"},
        "body": json.dumps(corpo, ensure_ascii=False),
    }
