"""
Lambda 2 - ProcessarProtocolo
Gatilho: mensagens na fila SQS fila-encomendas-portaria

Para cada encomenda_id recebido, avança a encomenda pelos status:

  RECEBIDO_PORTARIA --(gera protocolo no S3)--> PROTOCOLO_GERADO --(avisa via SNS)--> NOTIFICADO

(Depois, o próprio morador confirma a retirada pela Lambda PortalMorador: NOTIFICADO -> RETIRADO.)

Cada passo só acontece se a encomenda estiver no status anterior. Assim:
  - se a mesma mensagem chegar duas vezes (o SQS entrega "pelo menos uma vez"),
    o trabalho já feito não é repetido;
  - se o aviso falhar depois do protocolo pronto, a nova tentativa só refaz o aviso;
  - o status NOTIFICADO só é gravado depois que o SNS aceitou a mensagem.

Se uma mensagem falhar 3 vezes, o SQS a move para a DLQ (fila-encomendas-portaria-dlq).
"""
import json
import os
from datetime import datetime, timezone

import boto3
from botocore.exceptions import ClientError

dynamodb = boto3.resource("dynamodb")
tabela = dynamodb.Table(os.environ["TABELA_ENCOMENDAS"])
moradores = dynamodb.Table(os.environ["TABELA_MORADORES"])
s3 = boto3.client("s3")
sns = boto3.client("sns")
BUCKET = os.environ["BUCKET_PROTOCOLOS"]
TOPICO_ARN = os.environ["TOPICO_AVISO_ARN"]

RECEBIDO = "RECEBIDO_PORTARIA"
PROTOCOLO_GERADO = "PROTOCOLO_GERADO"
NOTIFICADO = "NOTIFICADO"


def handler(event, context):
    # O SQS pode entregar várias mensagens de uma vez. Devolvemos só as que
    # falharam (batchItemFailures) para que apenas elas voltem para a fila.
    falhas = []
    for mensagem in event["Records"]:
        try:
            encomenda_id = json.loads(mensagem["body"])["encomenda_id"]
            processar(encomenda_id)
        except Exception as erro:
            print(f"ERRO ao processar mensagem {mensagem['messageId']}: {erro!r}")
            falhas.append({"itemIdentifier": mensagem["messageId"]})
    return {"batchItemFailures": falhas}


def processar(encomenda_id):
    encomenda = buscar(encomenda_id)
    if encomenda is None:
        # Não deveria acontecer: a Lambda 1 grava no DynamoDB antes de enfileirar.
        # Lançar erro faz a mensagem ser tentada de novo e, depois, ir para a DLQ.
        raise ValueError(f"Encomenda {encomenda_id} não encontrada no DynamoDB")

    if encomenda["status"] == RECEBIDO:
        encomenda = gerar_protocolo(encomenda)

    if encomenda["status"] == PROTOCOLO_GERADO:
        encomenda = avisar_morador(encomenda)

    print(f"Encomenda {encomenda_id} está com status {encomenda['status']}")


def gerar_protocolo(encomenda):
    """Monta o comprovante, salva no S3 e muda o status para PROTOCOLO_GERADO."""
    emitido_em = agora()
    destinatario = nome_do_morador(encomenda)
    protocolo = {
        "protocolo": "PE-" + encomenda["encomenda_id"][:8].upper(),
        "encomenda_id": encomenda["encomenda_id"],
        "rastreio": encomenda["rastreio"],
        "bloco": encomenda["bloco"],
        "apartamento": encomenda["apartamento"],
        "destinatario": destinatario,
        "recebido_na_portaria_em": encomenda["recebido_em"],
        "protocolo_emitido_em": emitido_em,
    }
    chave = f"protocolos/{encomenda['bloco']}/{encomenda['apartamento']}/{encomenda['encomenda_id']}.json"

    s3.put_object(
        Bucket=BUCKET,
        Key=chave,
        Body=json.dumps(protocolo, indent=2, ensure_ascii=False).encode("utf-8"),
        ContentType="application/json",
    )
    print(f"Protocolo salvo em s3://{BUCKET}/{chave}")

    extras = {"destinatario": destinatario} if destinatario else {}
    return avancar_status(
        encomenda["encomenda_id"], de=RECEBIDO, para=PROTOCOLO_GERADO,
        protocolo=protocolo["protocolo"], protocolo_s3=f"s3://{BUCKET}/{chave}", protocolo_emitido_em=emitido_em,
        **extras,
    )


def nome_do_morador(encomenda):
    """Nome de quem se cadastrou na unidade (tabela Moradores), se houver."""
    unidade = f"{encomenda['bloco']}-{encomenda['apartamento']}"
    return moradores.get_item(Key={"unidade": unidade}).get("Item", {}).get("nome")


def avisar_morador(encomenda):
    """Publica o aviso no SNS e só então muda o status para NOTIFICADO."""
    saudacao = f"Olá, {encomenda['destinatario']}!" if encomenda.get("destinatario") else "Olá!"
    sns.publish(
        TopicArn=TOPICO_ARN,
        Subject="Chegou uma encomenda para você",
        Message=(
            f"{saudacao} Uma encomenda (rastreio {encomenda['rastreio']}) chegou para o "
            f"apartamento {encomenda['apartamento']} do bloco {encomenda['bloco']}. "
            f"Retire na portaria informando o protocolo {encomenda['protocolo']}."
        ),
        # bloco e apartamento: a filter policy de cada inscrição usa esses atributos
        # para entregar o aviso só à unidade certa. encomenda_id e protocolo seguem
        # junto para a página do morador mostrar a encomenda.
        MessageAttributes={
            "bloco": {"DataType": "String", "StringValue": encomenda["bloco"]},
            "apartamento": {"DataType": "String", "StringValue": encomenda["apartamento"]},
            "encomenda_id": {"DataType": "String", "StringValue": encomenda["encomenda_id"]},
            "protocolo": {"DataType": "String", "StringValue": encomenda["protocolo"]},
        },
    )
    print(f"Aviso publicado para {encomenda['bloco']}-{encomenda['apartamento']}")

    return avancar_status(encomenda["encomenda_id"], de=PROTOCOLO_GERADO, para=NOTIFICADO, notificado_em=agora())


def avancar_status(encomenda_id, de, para, **campos_extras):
    """
    Troca o status de `de` para `para` (e grava campos extras) numa única operação.
    O ConditionExpression garante que a troca só acontece se o status atual for `de`.
    Se outra execução já avançou a encomenda, apenas devolvemos o estado atual.
    """
    campos = {"status": para, **campos_extras}
    nomes = {f"#{nome}": nome for nome in campos}          # "status" é palavra reservada no DynamoDB
    valores = {f":{nome}": valor for nome, valor in campos.items()}
    valores[":de"] = de

    try:
        resultado = tabela.update_item(
            Key={"encomenda_id": encomenda_id},
            UpdateExpression="SET " + ", ".join(f"#{nome} = :{nome}" for nome in campos),
            ConditionExpression="#status = :de",
            ExpressionAttributeNames=nomes,
            ExpressionAttributeValues=valores,
            ReturnValues="ALL_NEW",
        )
        return resultado["Attributes"]
    except ClientError as erro:
        if erro.response["Error"]["Code"] == "ConditionalCheckFailedException":
            print(f"Encomenda {encomenda_id} já não estava em {de}; nada a fazer neste passo")
            return buscar(encomenda_id)
        raise


def buscar(encomenda_id):
    return tabela.get_item(Key={"encomenda_id": encomenda_id}, ConsistentRead=True).get("Item")


def agora():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")
