"""
Lambda 1 - RegistrarPacote
Gatilho: API Gateway -> POST /encomendas

Faz só o mínimo para liberar o porteiro rápido:
  1. valida o JSON recebido (rastreio, bloco, apartamento);
  2. grava a encomenda no DynamoDB com status RECEBIDO_PORTARIA;
  3. coloca apenas o encomenda_id na fila SQS;
  4. responde 202 Accepted (o resto acontece em segundo plano).
"""
import json
import os
import uuid
from datetime import datetime, timezone

import boto3

# Nomes dos recursos chegam por variável de ambiente (definidas no provisionamento).
tabela = boto3.resource("dynamodb").Table(os.environ["TABELA_ENCOMENDAS"])
sqs = boto3.client("sqs")
FILA_URL = os.environ["FILA_ENCOMENDAS_URL"]

CAMPOS_OBRIGATORIOS = ("rastreio", "bloco", "apartamento")


def handler(event, context):
    # 1. Validação da entrada
    try:
        dados = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return resposta(400, {"erro": "O corpo deve ser JSON (envie o header Content-Type: application/json)."})

    if not isinstance(dados, dict):
        return resposta(400, {"erro": "O corpo da requisição deve ser um objeto JSON."})

    faltando = [campo for campo in CAMPOS_OBRIGATORIOS if not str(dados.get(campo, "")).strip()]
    if faltando:
        return resposta(400, {"erro": "Campos obrigatórios ausentes.", "campos": faltando})

    # 2. Registro inicial no DynamoDB
    encomenda = {
        "encomenda_id": str(uuid.uuid4()),
        "rastreio": str(dados["rastreio"]).strip(),
        "bloco": str(dados["bloco"]).strip().upper(),
        "apartamento": str(dados["apartamento"]).strip(),
        "status": "RECEBIDO_PORTARIA",
        "recebido_em": agora(),
    }
    tabela.put_item(Item=encomenda)

    # 3. Só o ID vai para a fila; a Lambda 2 lê o resto direto do DynamoDB.
    sqs.send_message(
        QueueUrl=FILA_URL,
        MessageBody=json.dumps({"encomenda_id": encomenda["encomenda_id"]}),
    )

    print(f"Encomenda {encomenda['encomenda_id']} registrada para {encomenda['bloco']}-{encomenda['apartamento']}")

    # 4. Resposta imediata para o terminal da portaria
    return resposta(202, {
        "mensagem": "Encomenda registrada. Comprovante e aviso serão gerados em segundo plano.",
        "encomenda_id": encomenda["encomenda_id"],
        "status": encomenda["status"],
    })


def agora():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def resposta(status_code, corpo):
    """Formato que o API Gateway (integração proxy) espera de uma Lambda."""
    return {
        "statusCode": status_code,
        "headers": {"Content-Type": "application/json; charset=utf-8"},
        "body": json.dumps(corpo, ensure_ascii=False),
    }
