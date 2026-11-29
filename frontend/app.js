/*
 * PortariaExpress: frontend
 *
 * Organização do arquivo:
 *   1. Configuração e chamadas à API (API Gateway -> Lambdas)
 *   2. Utilitários (formatação, ícones, avisos, armazenamento local)
 *   3. Navegação entre telas
 *   4. Tela Portaria       (POST /encomendas + acompanhamento do status)
 *   5. Tela Encomendas     (GET /encomendas) + painel de detalhes (GET /encomendas/{id} e S3)
 *   6. Tela Morador        (GET /encomendas?bloco=&apartamento=)
 *   7. Tela Simular pico   (muitos POST seguidos)
 *   8. Situação do LocalStack
 */
"use strict";

/* ------------------------------------------------------------------ */
/* 1. Configuração e chamadas à API                                    */
/* ------------------------------------------------------------------ */

// config.js é gerado pelo scripts/publicar_frontend.sh com o caminho da API.
const CONFIG = window.PORTARIA_CONFIG || { api: "", bucketProtocolos: "protocolos-portaria-express" };

class ErroApi extends Error {
  constructor(mensagem, status) {
    super(mensagem);
    this.status = status;
  }
}

/** Chama a API e devolve { status, dados, ms }. ms = tempo de resposta medido no navegador. */
async function api(caminho, opcoes = {}) {
  const inicio = performance.now();
  let resposta;
  try {
    resposta = await fetch(CONFIG.api + caminho, {
      ...opcoes,
      headers: { "Content-Type": "application/json", ...(opcoes.headers || {}) },
    });
  } catch {
    throw new ErroApi("Não foi possível falar com a API. Confira se o LocalStack está rodando (docker compose up -d).", 0);
  }
  const ms = performance.now() - inicio;
  let dados = null;
  try { dados = await resposta.json(); } catch { /* resposta sem JSON */ }
  if (!resposta.ok) {
    throw new ErroApi((dados && dados.erro) || `A API respondeu com o código ${resposta.status}.`, resposta.status);
  }
  return { status: resposta.status, dados, ms };
}

const registrarEncomenda = (bloco, apartamento, rastreio) =>
  api("/encomendas", { method: "POST", body: JSON.stringify({ bloco, apartamento, rastreio }) });

const buscarEncomenda = (id) => api(`/encomendas/${encodeURIComponent(id)}`);

const listarMoradores = () => api("/moradores");

const listarEncomendas = (filtros = {}) => {
  const query = new URLSearchParams(Object.entries(filtros).filter(([, valor]) => valor));
  return api(`/encomendas${query.toString() ? `?${query}` : ""}`);
};

/* ------------------------------------------------------------------ */
/* 2. Utilitários                                                      */
/* ------------------------------------------------------------------ */

const $ = (seletor, raiz = document) => raiz.querySelector(seletor);
const $$ = (seletor, raiz = document) => [...raiz.querySelectorAll(seletor)];

/** Escapa texto antes de colocar em HTML. */
const esc = (texto) =>
  String(texto ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const icone = (nome) => `<svg aria-hidden="true"><use href="#i-${nome}"/></svg>`;

// Status da encomenda, na ordem em que acontecem. Os três primeiros são o
// processamento na nuvem; RETIRADO é o morador confirmando pelo celular.
const STATUS = {
  RECEBIDO_PORTARIA: { rotulo: "Recebido", icone: "clock", passo: 1 },
  PROTOCOLO_GERADO: { rotulo: "Protocolo gerado", icone: "file", passo: 2 },
  NOTIFICADO: { rotulo: "Notificado", icone: "check", passo: 3 },
  RETIRADO: { rotulo: "Retirado", icone: "hand", passo: 4 },
};
const passosFeitos = (status) => Math.min(STATUS[status]?.passo || 0, 3);

// Código de rastreio fictício (2 letras + 9 dígitos + BR) para as simulações.
const rastreioFicticio = (prefixo = "SM") => `${prefixo}${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}BR`;

const selo = (status) => {
  const s = STATUS[status] || { rotulo: status, icone: "alert" };
  return `<span class="selo selo-${esc(status)}">${icone(s.icone)}${esc(s.rotulo)}</span>`;
};

/** Barra de três passos: Recebido -> Protocolo -> Notificado. */
const htmlPassos = (status) => {
  const feito = passosFeitos(status);
  const rotulo = STATUS[status]?.rotulo || "desconhecido";
  return `<div class="passos" role="img" aria-label="Andamento: ${esc(rotulo)}">${
    ["Recebido", "Protocolo", "Notificado"]
      .map((nome, i) => `<span class="passo${i < feito ? " feito" : ""}${i === feito ? " atual" : ""}"><i></i>${nome}</span>`)
      .join("")
  }</div>`;
};

/** Atualiza uma barra de passos já desenhada (assim a transição de preenchimento aparece). */
const atualizarPassos = (elemento, status) => {
  const feito = passosFeitos(status);
  $$(".passo", elemento).forEach((passo, i) => {
    passo.classList.toggle("feito", i < feito);
    passo.classList.toggle("atual", i === feito);
  });
  elemento.setAttribute("aria-label", `Andamento: ${STATUS[status]?.rotulo || status}`);
};

const fmtHora = (iso) => (iso ? new Date(iso).toLocaleTimeString("pt-BR") : "–");
const fmtDataHora = (iso) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "–";
const fmtSegundos = (ms) => `${(ms / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
const fmtMs = (ms) => `${Math.round(ms)} ms`;
const unidade = (e) => `${e.bloco}-${e.apartamento}`;

/** Tempo entre a chegada na portaria e o aviso ao morador, segundo os horários gravados no DynamoDB. */
const processamento = (e) => {
  if (!e.notificado_em || !e.recebido_em) return null;
  const ms = new Date(e.notificado_em) - new Date(e.recebido_em);
  return ms < 1000 ? "< 1 s" : fmtSegundos(ms);
};

/** Converte s3://bucket/chave no endereço do objeto no LocalStack (mesma origem do site). */
const urlProtocolo = (s3) => (s3 ? "/" + s3.replace(/^s3:\/\//, "") : null);

/** Aviso flutuante no canto da tela. */
function avisar(mensagem, tipo = "erro") {
  const el = document.createElement("div");
  el.className = `toast toast-${tipo}`;
  el.innerHTML = `${icone(tipo === "ok" ? "check" : "alert")}<span>${esc(mensagem)}</span>`;
  $("#toasts").append(el);
  setTimeout(() => el.remove(), tipo === "ok" ? 2500 : 6000);
}

// localStorage pode estar bloqueado (aba anônima, por exemplo): falhas são ignoradas.
const guardar = {
  ler(chave, padrao) {
    try { const v = localStorage.getItem(chave); return v ? JSON.parse(v) : padrao; } catch { return padrao; }
  },
  salvar(chave, valor) {
    try { localStorage.setItem(chave, JSON.stringify(valor)); } catch { /* sem armazenamento */ }
  },
};

const debounce = (fn, espera) => {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), espera); };
};

/* ------------------------------------------------------------------ */
/* 3. Navegação entre telas (#/portaria, #/encomendas, ...)            */
/* ------------------------------------------------------------------ */

const telas = {};   // nome -> { titulo, entrar(), sair() }
let telaAtual = null;

function navegar() {
  const pedido = location.hash.replace(/^#\/?/, "") || "portaria";
  const destino = telas[pedido] ? pedido : "portaria";

  if (telaAtual && telaAtual !== destino) telas[telaAtual].sair?.();

  $$(".view").forEach((view) => { view.hidden = view.dataset.view !== destino; });
  $$(".nav a").forEach((link) => {
    if (link.dataset.rota === destino) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });

  const view = $(`#view-${destino}`);
  view.classList.remove("entrando");
  void view.offsetWidth; // reinicia a animação de entrada
  view.classList.add("entrando");

  document.title = `${telas[destino].titulo} · PortariaExpress`;
  telaAtual = destino;
  telas[destino].entrar?.();
}

/* ------------------------------------------------------------------ */
/* 4. Tela Portaria                                                    */
/* ------------------------------------------------------------------ */

const portaria = (() => {
  const form = $("#form-bipar");
  const campoBloco = $("#bipar-bloco");
  const campoApto = $("#bipar-apto");
  const campoRastreio = $("#bipar-rastreio");
  const retorno = $("#bipar-retorno");
  const corpo = $("#sessao-linhas");
  const destinatario = $("#bipar-destinatario");
  const botaoCaminhao = $("#caminhao");

  // Bipagens desta sessão: { id, bloco, apartamento, rastreio, nome, enviadoEm, ms, status, concluidoEm }
  // Itens com id "tmp-..." ainda estão sendo enviados e não são guardados.
  let itens = guardar.ler("portaria.sessao", []).filter((i) => !String(i.id).startsWith("tmp-"));
  let timer = null;
  let consultando = false;
  let contadorTemporario = 0;
  const salvarSessao = () => guardar.salvar("portaria.sessao", itens.filter((i) => !String(i.id).startsWith("tmp-")));

  // Moradores cadastrados pelo QR code (GET /moradores)
  let moradores = [];
  let assinaturaMoradores = "";
  let timerMoradores = null;
  let caminhaoRodando = false;
  const moradorDe = (bloco, apartamento) => moradores.find((m) => m.bloco === bloco && m.apartamento === apartamento);

  // Bloco e apartamento ficam lembrados entre os pacotes.
  const ultimaUnidade = guardar.ler("portaria.unidade", {});
  campoBloco.value = ultimaUnidade.bloco || "";
  campoApto.value = ultimaUnidade.apartamento || "";

  // Enter no bloco vai para o apartamento; no apartamento vai para o rastreio.
  campoBloco.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); campoApto.focus(); } });
  campoApto.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); campoRastreio.focus(); } });
  [campoBloco, campoApto, campoRastreio].forEach((campo) =>
    campo.addEventListener("input", () => campo.removeAttribute("aria-invalid")));
  [campoBloco, campoApto].forEach((campo) => campo.addEventListener("input", mostrarDestinatario));

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const bloco = campoBloco.value.trim().toUpperCase();
    const apartamento = campoApto.value.trim();
    const rastreio = campoRastreio.value.trim().toUpperCase();

    const vazios = [[campoBloco, bloco], [campoApto, apartamento], [campoRastreio, rastreio]].filter(([, v]) => !v);
    vazios.forEach(([campo]) => campo.setAttribute("aria-invalid", "true"));
    if (vazios.length) {
      vazios[0][0].focus();
      mostrarRetorno("erro", "Preencha bloco, apartamento e código de rastreio.");
      return;
    }
    registrar(bloco, apartamento, rastreio, { manual: true });
  });

  /**
   * Registra uma encomenda sem bloquear o porteiro: a linha aparece na hora
   * como "enviando" e a requisição segue em paralelo. Assim nenhum código
   * bipado se perde, mesmo se a API demorar.
   */
  async function registrar(bloco, apartamento, rastreio, { manual }) {
    const item = {
      id: `tmp-${++contadorTemporario}`, bloco, apartamento, rastreio,
      nome: moradorDe(bloco, apartamento)?.nome, enviadoEm: Date.now(), status: "ENVIANDO",
    };
    itens.unshift(item);
    itens = itens.slice(0, 100);
    if (manual) {
      guardar.salvar("portaria.unidade", { bloco, apartamento });
      campoRastreio.value = "";
      campoRastreio.focus();
    }
    renderizar(item.id);

    try {
      const { dados, ms } = await registrarEncomenda(bloco, apartamento, rastreio);
      const linha = corpo.querySelector(`tr[data-id="${item.id}"]`);
      if (linha) linha.dataset.id = dados.encomenda_id;
      Object.assign(item, { id: dados.encomenda_id, ms, status: dados.status });
      salvarSessao();
      if (manual) {
        mostrarRetorno("ok",
          `<strong>202 Accepted · ${fmtMs(ms)}</strong> · ${esc(bloco)}-${esc(apartamento)}${item.nome ? ` (${esc(item.nome)})` : ""} · <span class="mono">${esc(rastreio)}</span><br>` +
          "Pode bipar o próximo. A fila SQS cuida do protocolo e do aviso.");
      }
      renderizar();
      acompanhar();
      return true;
    } catch (erro) {
      itens = itens.filter((i) => i !== item);
      corpo.querySelector(`tr[data-id="${item.id}"]`)?.remove();
      renderizar();
      if (manual) {
        // Devolve o código ao campo (se estiver vazio) para tentar de novo com Enter.
        if (!campoRastreio.value) campoRastreio.value = rastreio;
        mostrarRetorno("erro",
          `<strong>Não registrada:</strong> <span class="mono">${esc(rastreio)}</span><br>${esc(erro.message)}`);
      }
      return false;
    }
  }

  $("#sessao-limpar").addEventListener("click", () => {
    itens = itens.filter((i) => i.status === "ENVIANDO");
    salvarSessao();
    corpo.replaceChildren();
    renderizar();
    campoRastreio.focus();
  });

  function mostrarRetorno(tipo, html) {
    retorno.className = `retorno ${tipo}`;
    retorno.innerHTML = `${icone(tipo === "ok" ? "check" : "alert")}<div>${html}</div>`;
  }

  /** Mostra para quem é a encomenda, a partir do bloco e apartamento digitados. */
  function mostrarDestinatario() {
    const bloco = campoBloco.value.trim().toUpperCase();
    const apartamento = campoApto.value.trim();
    const morador = bloco && apartamento ? moradorDe(bloco, apartamento) : null;
    if (morador) {
      destinatario.className = "destinatario";
      destinatario.innerHTML = `${icone("user")}<span>Para <strong>${esc(morador.nome)}</strong>, que recebe o aviso no celular</span>`;
    } else if (bloco && apartamento && moradores.length) {
      destinatario.className = "destinatario sem-morador";
      destinatario.innerHTML = `${icone("user")}<span>Unidade sem morador cadastrado</span>`;
    } else {
      destinatario.className = "destinatario";
      destinatario.textContent = "";
    }
    $$(".morador-item").forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.bloco === bloco && b.dataset.apto === apartamento)));
  }

  /* ----- Moradores ----- */

  async function carregarMoradores() {
    try {
      const { dados } = await listarMoradores();
      const assinatura = dados.moradores.map((m) => `${m.unidade}:${m.nome}`).join("|");
      if (assinatura === assinaturaMoradores) return; // nada mudou: não redesenha
      const conhecidos = new Set(moradores.map((m) => m.unidade));
      const primeiraCarga = !assinaturaMoradores && !moradores.length;
      moradores = dados.moradores;
      assinaturaMoradores = assinatura;
      renderizarMoradores(primeiraCarga ? null : conhecidos);
      mostrarDestinatario();
    } catch { /* tenta de novo na próxima rodada */ }
  }

  function renderizarMoradores(conhecidos) {
    $("#mor-total").textContent = moradores.length;
    $("#mor-vazio").hidden = moradores.length > 0;
    botaoCaminhao.disabled = moradores.length === 0 || caminhaoRodando;
    $("#mor-lista").innerHTML = moradores.map((m) => `
      <li><button type="button" class="morador-item${conhecidos && !conhecidos.has(m.unidade) ? " novo" : ""}"
          data-bloco="${esc(m.bloco)}" data-apto="${esc(m.apartamento)}" aria-pressed="false">
        <span class="unidade">${esc(m.unidade)}</span>
        <span class="nome">${esc(m.nome)}</span>
        <span class="sutil">${new Date(m.cadastrado_em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
      </button></li>`).join("");
  }

  // Tocar num morador preenche a unidade e deixa o rastreio pronto para bipar.
  $("#mor-lista").addEventListener("click", (e) => {
    const botao = e.target.closest(".morador-item");
    if (!botao) return;
    campoBloco.value = botao.dataset.bloco;
    campoApto.value = botao.dataset.apto;
    [campoBloco, campoApto].forEach((c) => c.removeAttribute("aria-invalid"));
    mostrarDestinatario();
    campoRastreio.focus();
  });

  // "Chegou o caminhão": uma encomenda para cada morador cadastrado, de uma vez.
  botaoCaminhao.addEventListener("click", async () => {
    if (!moradores.length || caminhaoRodando) return;
    caminhaoRodando = true;
    botaoCaminhao.disabled = true;
    botaoCaminhao.lastChild.textContent = "Descarregando…";
    const lista = [...moradores];
    const resultados = await Promise.all(lista.map((m, i) =>
      new Promise((pronto) => setTimeout(pronto, i * 60))
        .then(() => registrar(m.bloco, m.apartamento, rastreioFicticio("CX"), { manual: false }))));
    const ok = resultados.filter(Boolean).length;
    mostrarRetorno(ok === lista.length ? "ok" : "erro",
      `<strong>Caminhão descarregado:</strong> ${ok} de ${lista.length} encomendas registradas, uma para cada morador.<br>` +
      "Os avisos chegam nos celulares em poucos segundos.");
    caminhaoRodando = false;
    botaoCaminhao.lastChild.textContent = "Chegou o caminhão";
    botaoCaminhao.disabled = moradores.length === 0;
  });

  /* ----- Bipagens da sessão ----- */

  /** Desenha ou atualiza as linhas sem recriá-las, para a barra de passos animar. */
  function renderizar(idNovo) {
    $("#sessao-total").textContent = itens.length;
    $("#sessao-vazio").hidden = itens.length > 0;
    $("#sessao-limpar").hidden = itens.length === 0;

    itens.forEach((item, posicao) => {
      let linha = corpo.querySelector(`tr[data-id="${item.id}"]`);
      if (!linha) {
        linha = document.createElement("tr");
        linha.dataset.id = item.id;
        linha.innerHTML = `
          <td><span class="unidade">${esc(item.bloco)}-${esc(item.apartamento)}</span>${item.nome ? `<span class="nome-sessao">${esc(item.nome)}</span>` : ""}</td>
          <td class="mono">${esc(item.rastreio)}</td>
          <td class="sutil col-hora">${new Date(item.enviadoEm).toLocaleTimeString("pt-BR")}</td>
          <td class="col-progresso">${htmlPassos(item.status)}</td>
          <td class="num tempo"></td>`;
        if (item.id === idNovo) linha.classList.add("nova");
        corpo.insertBefore(linha, corpo.children[posicao] || null);
      }
      atualizarPassos($(".passos", linha), item.status);
      const tempo = $(".tempo", linha);
      if (item.concluidoEm) {
        tempo.innerHTML = fmtSegundos(item.concluidoEm - item.enviadoEm) +
          (item.status === "RETIRADO" ? `<span class="retirada">${icone("hand")}retirada</span>` : "");
        tempo.className = "num tempo";
        tempo.title = "Do registro na portaria até o aviso ao morador";
      } else if (item.status === "ENVIANDO") {
        tempo.textContent = "enviando…";
        tempo.className = "num tempo tempo-pendente";
      } else {
        tempo.textContent = estaRecente(item) ? "processando…" : "sem atualização";
        tempo.className = "num tempo tempo-pendente";
      }
    });
  }

  const estaRecente = (item) => Date.now() - item.enviadoEm < 10 * 60 * 1000;

  /**
   * Acompanha as encomendas da sessão com uma única consulta (GET /encomendas)
   * por segundo, até cada uma ser avisada e, depois, retirada pelo morador.
   */
  function acompanhar() {
    if (timer) return;
    timer = setInterval(async () => {
      if (consultando) return;
      const pendentes = itens.filter((i) => i.status !== "RETIRADO" && i.status !== "ENVIANDO" && estaRecente(i));
      if (!pendentes.length) { clearInterval(timer); timer = null; renderizar(); return; }
      consultando = true;
      try {
        const { dados } = await listarEncomendas();
        const porId = new Map(dados.encomendas.map((e) => [e.encomenda_id, e]));
        pendentes.forEach((item) => {
          const atual = porId.get(item.id);
          if (!atual || atual.status === item.status) return;
          item.status = atual.status;
          if (!item.concluidoEm && (atual.status === "NOTIFICADO" || atual.status === "RETIRADO")) item.concluidoEm = Date.now();
        });
        salvarSessao();
        renderizar();
      } catch { /* tenta de novo na próxima rodada */ }
      consultando = false;
    }, 1000);
  }

  return {
    titulo: "Portaria",
    entrar() {
      renderizar();
      acompanhar();
      carregarMoradores();
      timerMoradores = setInterval(carregarMoradores, 3000);
      (campoBloco.value && campoApto.value ? campoRastreio : campoBloco).focus();
    },
    sair() { clearInterval(timerMoradores); },
  };
})();
telas.portaria = portaria;

/* ------------------------------------------------------------------ */
/* 5. Tela Encomendas + painel de detalhes                             */
/* ------------------------------------------------------------------ */

const encomendas = (() => {
  const corpo = $("#enc-linhas");
  const vazio = $("#enc-vazio");
  const campoBloco = $("#enc-bloco");
  const campoApto = $("#enc-apto");
  const campoBusca = $("#enc-busca");
  const auto = $("#enc-auto");

  const estado = {
    itens: [],
    filtroStatus: "TODAS",
    ordem: { campo: "recebido_em", direcao: -1 },
    carregando: false,
    timer: null,
    carregouUmaVez: false,
  };

  const SEGMENTOS = [
    ["TODAS", "Todas"],
    ["RECEBIDO_PORTARIA", "Recebido"],
    ["PROTOCOLO_GERADO", 'Protocolo<span class="so-largo">&nbsp;gerado</span>'],
    ["NOTIFICADO", "Notificado"],
    ["RETIRADO", "Retirado"],
  ];

  async function carregar() {
    if (estado.carregando) return;
    estado.carregando = true;
    try {
      const { dados } = await listarEncomendas({ bloco: campoBloco.value.trim(), apartamento: campoApto.value.trim() });
      estado.itens = dados.encomendas;
      estado.carregouUmaVez = true;
      $("#enc-rodape").textContent = `Atualizado às ${new Date().toLocaleTimeString("pt-BR")}`;
      renderizar();
    } catch (erro) {
      avisar(erro.message);
      auto.checked = false;
      pararAuto();
    } finally {
      estado.carregando = false;
    }
  }

  /** Aplica busca e status, e ordena. */
  function visiveis() {
    const busca = campoBusca.value.trim().toUpperCase();
    const porBusca = estado.itens.filter((e) =>
      !busca || e.rastreio.toUpperCase().includes(busca) || (e.protocolo || "").toUpperCase().includes(busca));
    const lista = estado.filtroStatus === "TODAS" ? porBusca : porBusca.filter((e) => e.status === estado.filtroStatus);
    const { campo, direcao } = estado.ordem;
    const chave = {
      unidade: (e) => `${e.bloco}-${e.apartamento.padStart(6, "0")}`,
      status: (e) => STATUS[e.status]?.passo || 0,
      recebido_em: (e) => e.recebido_em || "",
    }[campo];
    return { porBusca, lista: [...lista].sort((a, b) => (chave(a) > chave(b) ? 1 : chave(a) < chave(b) ? -1 : 0) * direcao) };
  }

  function renderizar() {
    const { porBusca, lista } = visiveis();

    // Segmentos com contagem por status
    $("#enc-segmentos").innerHTML = SEGMENTOS.map(([valor, rotulo]) => {
      const n = valor === "TODAS" ? porBusca.length : porBusca.filter((e) => e.status === valor).length;
      return `<button type="button" role="tab" data-status="${valor}" aria-selected="${estado.filtroStatus === valor}"><span>${rotulo}</span><span class="n">${n}</span></button>`;
    }).join("");

    $$(".ordenar").forEach((b) => {
      if (b.dataset.ordem === estado.ordem.campo) b.setAttribute("aria-sort", estado.ordem.direcao > 0 ? "ascending" : "descending");
      else b.removeAttribute("aria-sort");
    });

    corpo.innerHTML = lista.map((e) => `
      <tr tabindex="0" data-id="${esc(e.encomenda_id)}">
        <td><span class="unidade">${esc(unidade(e))}</span>${e.destinatario ? `<span class="nome-sessao">${esc(e.destinatario)}</span>` : ""}</td>
        <td class="mono">${esc(e.rastreio)}</td>
        <td>${selo(e.status)}</td>
        <td class="sutil">${fmtDataHora(e.recebido_em)}</td>
        <td class="mono col-opcional">${esc(e.protocolo || "–")}</td>
        <td class="num col-opcional">${processamento(e) || '<span class="sutil">–</span>'}</td>
      </tr>`).join("");

    vazio.hidden = lista.length > 0 || !estado.carregouUmaVez;
    if (!lista.length && estado.carregouUmaVez) {
      const temFiltro = campoBloco.value || campoApto.value || campoBusca.value || estado.filtroStatus !== "TODAS";
      vazio.innerHTML = temFiltro
        ? `${icone("search")}<p><strong>Nenhuma encomenda com esses filtros.</strong></p>
           <button class="btn btn-secondary btn-sm" type="button" id="enc-limpar">Limpar filtros</button>`
        : `${icone("package")}<p><strong>Nenhuma encomenda registrada ainda.</strong>
           Registre uma na tela Portaria ou rode <code>./scripts/simular_pico.sh</code>.</p>`;
    }
  }

  // Eventos
  $("#enc-segmentos").addEventListener("click", (e) => {
    const botao = e.target.closest("button[data-status]");
    if (!botao) return;
    estado.filtroStatus = botao.dataset.status;
    renderizar();
  });
  $$(".ordenar").forEach((b) => b.addEventListener("click", () => {
    const campo = b.dataset.ordem;
    estado.ordem = { campo, direcao: estado.ordem.campo === campo ? -estado.ordem.direcao : (campo === "recebido_em" ? -1 : 1) };
    renderizar();
  }));
  const recarregarComFiltro = debounce(carregar, 300);
  campoBloco.addEventListener("input", recarregarComFiltro);
  campoApto.addEventListener("input", recarregarComFiltro);
  campoBusca.addEventListener("input", renderizar);
  vazio.addEventListener("click", (e) => {
    if (e.target.id !== "enc-limpar") return;
    campoBloco.value = campoApto.value = campoBusca.value = "";
    estado.filtroStatus = "TODAS";
    carregar();
  });
  const abrirLinha = (linha) => {
    const item = estado.itens.find((x) => x.encomenda_id === linha.dataset.id);
    if (item) detalhe.abrir(item);
  };
  corpo.addEventListener("click", (e) => { const linha = e.target.closest("tr[data-id]"); if (linha) abrirLinha(linha); });
  corpo.addEventListener("keydown", (e) => {
    const linha = e.target.closest("tr[data-id]");
    if (linha && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); abrirLinha(linha); }
  });
  $("#enc-atualizar").addEventListener("click", carregar);
  auto.addEventListener("change", () => (auto.checked ? iniciarAuto() : pararAuto()));

  function iniciarAuto() { pararAuto(); estado.timer = setInterval(carregar, 3000); }
  function pararAuto() { clearInterval(estado.timer); estado.timer = null; }

  return {
    titulo: "Encomendas",
    entrar() { carregar(); if (auto.checked) iniciarAuto(); },
    sair() { pararAuto(); },
  };
})();
telas.encomendas = encomendas;

/** Painel lateral com o andamento, os dados e o protocolo salvo no S3. */
const detalhe = (() => {
  const painel = $("#drawer");
  const fundo = $("#drawer-fundo");
  const corpo = $("#drawer-corpo");
  let focoAnterior = null;

  function desenhar(e) {
    const marcos = [
      ["m1", "clock", "Recebida na portaria", e.recebido_em, "Lambda RegistrarPacote gravou no DynamoDB"],
      ["m2", "file", "Protocolo emitido", e.protocolo_emitido_em, "Aguardando a Lambda ProcessarProtocolo"],
      ["m3", "check", "Morador notificado", e.notificado_em, "Aguardando o aviso pelo SNS"],
      ["m4", "hand", "Retirada pelo morador", e.retirado_em, "Aguardando o morador confirmar a retirada"],
    ];
    $("#drawer-titulo").textContent = e.protocolo ? `Encomenda ${e.protocolo}` : "Encomenda";
    corpo.innerHTML = `
      <div class="detalhe-topo">
        <span class="detalhe-unidade">${esc(unidade(e))}</span>
        ${selo(e.status)}
      </div>
      <section>
        <h3 class="secao-titulo">Andamento</h3>
        <ol class="linha-tempo">
          ${marcos.map(([classe, ic, titulo, quando, pendente]) => `
            <li>
              <span class="marco ${classe}${quando ? " feito" : ""}">${icone(ic)}</span>
              <div><strong>${titulo}</strong><span>${quando ? fmtDataHora(quando) : pendente}</span></div>
            </li>`).join("")}
        </ol>
      </section>
      <section>
        <h3 class="secao-titulo">Dados</h3>
        <dl class="dados">
          ${e.destinatario ? `<dt>Destinatário</dt><dd>${esc(e.destinatario)}</dd>` : ""}
          <dt>Rastreio</dt><dd><span class="mono">${esc(e.rastreio)}</span>${botaoCopiar(e.rastreio)}</dd>
          <dt>Encomenda</dt><dd><span class="mono">${esc(e.encomenda_id)}</span>${botaoCopiar(e.encomenda_id)}</dd>
          <dt>Protocolo</dt><dd class="mono">${esc(e.protocolo || "–")}</dd>
          <dt>Processamento</dt><dd>${processamento(e) || "–"}</dd>
        </dl>
      </section>
      <section id="detalhe-protocolo">
        <h3 class="secao-titulo">Protocolo no S3</h3>
        ${e.protocolo_s3
          ? `<pre class="codigo">Carregando…</pre>
             <p class="link-protocolo"><a class="link" href="${esc(urlProtocolo(e.protocolo_s3))}" target="_blank" rel="noopener">${icone("external")}Abrir arquivo</a></p>`
          : `<p class="sutil">O protocolo aparece aqui assim que a Lambda ProcessarProtocolo salvar o arquivo.</p>`}
      </section>`;
    if (e.protocolo_s3) carregarProtocolo(e.protocolo_s3);
  }

  async function carregarProtocolo(s3) {
    const pre = $("#detalhe-protocolo .codigo", corpo);
    try {
      const resposta = await fetch(urlProtocolo(s3));
      if (!resposta.ok) throw new Error();
      pre.textContent = JSON.stringify(await resposta.json(), null, 2);
    } catch {
      pre.textContent = "Não foi possível ler o arquivo no S3.";
    }
  }

  const botaoCopiar = (texto) =>
    `<button class="copiar" type="button" data-copiar="${esc(texto)}" aria-label="Copiar">${icone("copy")}</button>`;

  corpo.addEventListener("click", async (e) => {
    const botao = e.target.closest("[data-copiar]");
    if (!botao) return;
    try { await navigator.clipboard.writeText(botao.dataset.copiar); avisar("Copiado.", "ok"); }
    catch { avisar("Não foi possível copiar."); }
  });

  async function abrir(encomenda) {
    focoAnterior = document.activeElement;
    desenhar(encomenda);
    painel.hidden = fundo.hidden = false;
    $("#drawer-fechar").focus();
    try { desenhar((await buscarEncomenda(encomenda.encomenda_id)).dados); } catch { /* mantém o que já temos */ }
  }

  function fechar() {
    if (painel.hidden) return;
    painel.hidden = fundo.hidden = true;
    focoAnterior?.focus?.();
  }

  $("#drawer-fechar").addEventListener("click", fechar);
  fundo.addEventListener("click", fechar);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") fechar(); });

  return { abrir, fechar };
})();

/* ------------------------------------------------------------------ */
/* 6. Tela Morador                                                     */
/* ------------------------------------------------------------------ */

const morador = (() => {
  const form = $("#form-morador");
  const campoBloco = $("#mor-bloco");
  const campoApto = $("#mor-apto");
  const resultado = $("#mor-resultado");
  let consulta = guardar.ler("morador.unidade", null);
  let timer = null;
  let itens = [];

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const bloco = campoBloco.value.trim().toUpperCase();
    const apartamento = campoApto.value.trim();
    campoBloco.setAttribute("aria-invalid", String(!bloco));
    campoApto.setAttribute("aria-invalid", String(!apartamento));
    if (!bloco || !apartamento) { (!bloco ? campoBloco : campoApto).focus(); return; }
    consulta = { bloco, apartamento };
    guardar.salvar("morador.unidade", consulta);
    carregar();
    iniciarAuto();
  });

  async function carregar() {
    if (!consulta) return;
    try {
      const { dados } = await listarEncomendas(consulta);
      itens = dados.encomendas;
      renderizar();
    } catch (erro) {
      avisar(erro.message);
      pararAuto();
    }
  }

  function cartao(e) {
    const pronta = e.status === "NOTIFICADO";
    return `
      <button type="button" class="card encomenda-item" data-id="${esc(e.encomenda_id)}">
        <span class="topo">${selo(e.status)}<span class="sutil">${fmtDataHora(e.recebido_em)}</span></span>
        ${pronta ? `<span class="protocolo-grande">${esc(e.protocolo)}</span>` : ""}
        <span class="meta"><span>Rastreio</span><span class="mono">${esc(e.rastreio)}</span></span>
      </button>`;
  }

  function renderizar() {
    const nome = `${consulta.bloco}-${consulta.apartamento}`;
    if (!itens.length) {
      resultado.innerHTML = `<div class="card vazio">${icone("home")}<p><strong>Nenhuma encomenda para o ${esc(nome)}.</strong>
        Assim que a portaria registrar um pacote para sua unidade, ele aparece aqui.</p></div>`;
      return;
    }
    const prontas = itens.filter((e) => e.status === "NOTIFICADO");
    const andamento = itens.filter((e) => e.status !== "NOTIFICADO");
    const grupo = (titulo, dica, lista) => lista.length
      ? `<section class="grupo"><div class="grupo-cabeca">
           <h2 class="grupo-titulo">${titulo} <span class="contador">${lista.length}</span></h2>
           <p class="grupo-dica">${dica}</p></div>
         <div class="lista-encomendas">${lista.map(cartao).join("")}</div></section>` : "";
    resultado.innerHTML =
      grupo(`Prontas para retirada no ${esc(nome)}`, "Informe o protocolo na portaria para retirar.", prontas) +
      grupo("Chegaram e estão sendo processadas", "O protocolo sai em instantes; esta lista se atualiza sozinha.", andamento);
  }

  resultado.addEventListener("click", (e) => {
    const cartaoEl = e.target.closest("[data-id]");
    const item = cartaoEl && itens.find((x) => x.encomenda_id === cartaoEl.dataset.id);
    if (item) detalhe.abrir(item);
  });

  function iniciarAuto() { pararAuto(); timer = setInterval(carregar, 4000); }
  function pararAuto() { clearInterval(timer); timer = null; }

  return {
    titulo: "Morador",
    entrar() {
      if (consulta) {
        campoBloco.value = consulta.bloco;
        campoApto.value = consulta.apartamento;
        carregar();
        iniciarAuto();
      } else {
        campoBloco.focus();
      }
    },
    sair() { pararAuto(); },
  };
})();
telas.morador = morador;

/* ------------------------------------------------------------------ */
/* 7. Tela Simular pico                                                */
/* ------------------------------------------------------------------ */

const pico = (() => {
  const form = $("#form-pico");
  const botao = $("#pico-botao");
  const grafico = $("#pico-grafico");
  let rodando = false;

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (rodando) return;
    const quantidade = Math.min(200, Math.max(1, parseInt($("#pico-qtd").value, 10) || 0));
    const bloco = $("#pico-bloco").value.trim().toUpperCase() || "C";
    $("#pico-qtd").value = quantidade;
    simular(quantidade, bloco);
  });

  const aptoAleatorio = () => `${1 + Math.floor(Math.random() * 4)}0${1 + Math.floor(Math.random() * 8)}`;

  async function simular(quantidade, bloco) {
    rodando = true;
    botao.disabled = true;
    botao.lastChild.textContent = "Simulando…";
    $("#pico-painel").hidden = false;

    const lote = {
      quantidade, ids: new Set(), enviados: 0, erros: 0, latencias: [],
      status: { RECEBIDO_PORTARIA: 0, PROTOCOLO_GERADO: 0, NOTIFICADO: 0 },
      inicio: performance.now(), fim: null, pontos: [],
    };
    const agora = () => performance.now() - lote.inicio;
    const registrarPonto = () => lote.pontos.push({ t: agora(), enviados: lote.enviados, notificados: lote.status.NOTIFICADO });

    atualizar(lote);
    const amostragem = setInterval(() => { registrarPonto(); desenharGrafico(lote); }, 250);

    // Consulta o andamento do lote a cada segundo (GET /encomendas?bloco=...).
    const consulta = setInterval(async () => {
      try {
        const { dados } = await listarEncomendas({ bloco });
        const contagem = { RECEBIDO_PORTARIA: 0, PROTOCOLO_GERADO: 0, NOTIFICADO: 0 };
        dados.encomendas.forEach((e) => { if (lote.ids.has(e.encomenda_id)) contagem[e.status]++; });
        lote.status = contagem;
        if (contagem.NOTIFICADO + lote.erros >= quantidade && lote.enviados + lote.erros >= quantidade && !lote.fim) {
          lote.fim = agora();
        }
        atualizar(lote);
      } catch { /* tenta de novo */ }
    }, 1000);

    // O "porteiro" bipa um pacote atrás do outro.
    for (let i = 0; i < quantidade; i++) {
      try {
        const { dados, ms } = await registrarEncomenda(bloco, aptoAleatorio(), rastreioFicticio());
        lote.ids.add(dados.encomenda_id);
        lote.enviados++;
        lote.latencias.push(ms);
      } catch (erro) {
        lote.erros++;
        if (lote.erros === 1) avisar(erro.message);
      }
      atualizar(lote);
    }

    // Espera o processamento terminar (até 3 minutos).
    const limite = performance.now() + 180000;
    while (!lote.fim && performance.now() < limite) await new Promise((r) => setTimeout(r, 300));

    clearInterval(consulta);
    clearInterval(amostragem);
    registrarPonto();
    desenharGrafico(lote);
    atualizar(lote);
    if (!lote.fim) avisar("Algumas encomendas não chegaram a NOTIFICADO em 3 minutos. Confira a DLQ.");

    rodando = false;
    botao.disabled = false;
    botao.lastChild.textContent = "Iniciar outra simulação";
  }

  function atualizar(lote) {
    const { quantidade, status } = lote;
    const naoEnviados = quantidade - lote.enviados - lote.erros;
    $("#pico-enviados").textContent = `${lote.enviados}/${quantidade}`;
    $("#pico-fila").textContent = Math.max(0, lote.enviados - status.NOTIFICADO);
    $("#pico-notificados").textContent = status.NOTIFICADO;
    $("#pico-latencia").textContent = lote.latencias.length
      ? fmtMs(lote.latencias.reduce((a, b) => a + b, 0) / lote.latencias.length) : "–";
    $("#pico-tempo").textContent = lote.fim ? fmtSegundos(lote.fim) : "em andamento";

    const [segR, segP, segN] = $$("#pico-barra .seg");
    segR.style.width = `${(status.RECEBIDO_PORTARIA / quantidade) * 100}%`;
    segP.style.width = `${(status.PROTOCOLO_GERADO / quantidade) * 100}%`;
    segN.style.width = `${(status.NOTIFICADO / quantidade) * 100}%`;

    const itensLegenda = [
      ["var(--recebido-cheio)", "Recebido", status.RECEBIDO_PORTARIA],
      ["var(--protocolo-cheio)", "Protocolo gerado", status.PROTOCOLO_GERADO],
      ["var(--notificado-cheio)", "Notificado", status.NOTIFICADO],
      ["#eef0f3", "Ainda não bipados", Math.max(0, naoEnviados)],
    ];
    if (lote.erros) itensLegenda.push(["var(--erro)", "Erro no envio", lote.erros]);
    $("#pico-legenda").innerHTML = itensLegenda
      .map(([cor, rotulo, n]) => `<li><i style="background:${cor}"></i>${rotulo}: <strong>${n}</strong></li>`).join("");
  }

  /** Linhas de enviados e notificados; a área entre elas é o que está na fila. */
  function desenharGrafico(lote) {
    const L = 640, A = 220, margem = 10;
    const tMax = Math.max(1000, lote.pontos.at(-1)?.t || 0);
    const x = (t) => (t / tMax) * L;
    const y = (n) => A - margem - (n / lote.quantidade) * (A - 2 * margem);
    const linha = (campo) => lote.pontos.map((p) => `${x(p.t).toFixed(1)},${y(p[campo]).toFixed(1)}`).join(" ");
    const area = lote.pontos.length
      ? `${linha("enviados")} ${[...lote.pontos].reverse().map((p) => `${x(p.t).toFixed(1)},${y(p.notificados).toFixed(1)}`).join(" ")}`
      : "";
    const grade = [0.25, 0.5, 0.75, 1].map((f) => `<line class="linha-grade" x1="0" x2="${L}" y1="${y(f * lote.quantidade)}" y2="${y(f * lote.quantidade)}"/>`).join("");
    grafico.innerHTML = `${grade}
      <polygon class="area-fila" points="${area}"/>
      <polyline class="linha-enviados" points="${linha("enviados")}"/>
      <polyline class="linha-notificados" points="${linha("notificados")}"/>`;
    $("#pico-eixo-fim").textContent = fmtSegundos(tMax);
    $("#pico-tick-max").textContent = lote.quantidade;

    // Rótulos no fim de cada linha (posição em % da altura do gráfico)
    const ultimo = lote.pontos.at(-1);
    [["#pico-rl-enviados", "enviados"], ["#pico-rl-notificados", "notificados"]].forEach(([sel, campo]) => {
      const rotulo = $(sel);
      rotulo.hidden = !ultimo;
      if (ultimo) rotulo.style.top = `${(y(ultimo[campo]) / A) * 100}%`;
    });
  }

  return { titulo: "Simular pico", entrar() { if (!rodando) $("#pico-qtd").focus(); } };
})();
telas.pico = pico;

/* ------------------------------------------------------------------ */
/* 8. Situação do LocalStack (canto inferior do menu)                  */
/* ------------------------------------------------------------------ */

async function verificarAmbiente() {
  const caixa = $("#ambiente");
  const texto = $(".ambiente-texto", caixa);
  try {
    const resposta = await fetch("/_localstack/health", { cache: "no-store" });
    const saude = await resposta.json();
    caixa.className = "ambiente ok";
    texto.innerHTML = `LocalStack conectado<small>v${esc(saude.version || "?")} · ${esc(location.host)}</small>`;
  } catch {
    caixa.className = "ambiente falha";
    texto.innerHTML = "LocalStack fora do ar<small>docker compose up -d</small>";
  }
}

/* ------------------------------------------------------------------ */
/* Início                                                              */
/* ------------------------------------------------------------------ */

window.addEventListener("hashchange", navegar);

// Atalho "/" foca a busca na tela Encomendas (como no Linear e no Stripe).
document.addEventListener("keydown", (e) => {
  const digitando = e.target.closest("input, textarea, select");
  if (e.key === "/" && !digitando && telaAtual === "encomendas") {
    e.preventDefault();
    $("#enc-busca").focus();
  }
});
if (!CONFIG.api) avisar("config.js não encontrado. Publique o frontend com ./scripts/publicar_frontend.sh.");
navegar();
verificarAmbiente();
setInterval(verificarAmbiente, 15000);
