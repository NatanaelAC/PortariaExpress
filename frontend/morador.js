/*
 * PortariaExpress: portal do morador (página aberta no celular pelo QR code)
 *
 *   1. Cadastro:  POST /moradores                 -> cria a inscrição SNS da unidade
 *   2. Avisos:    GET  /moradores/{unidade}/avisos -> a cada 2 s lê o que o SNS entregou
 *   3. Retirada:  POST /encomendas/{id}/retirada   -> NOTIFICADO -> RETIRADO
 */
"use strict";

const CONFIG = window.PORTARIA_CONFIG || { api: "" };
const CHAVE_CADASTRO = "morador.cadastro";   // { unidade, nome, token }
const INTERVALO_MS = 2000;

const $ = (seletor) => document.querySelector(seletor);
const esc = (texto) =>
  String(texto ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icone = (nome) => `<svg aria-hidden="true"><use href="#i-${nome}"/></svg>`;
const hora = (iso) => (iso ? new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "");

const STATUS = {
  RECEBIDO_PORTARIA: { rotulo: "Recebida na portaria", icone: "clock" },
  PROTOCOLO_GERADO: { rotulo: "Protocolo gerado", icone: "file" },
  NOTIFICADO: { rotulo: "Pronta para retirar", icone: "bell" },
  RETIRADO: { rotulo: "Retirada", icone: "check" },
};
const selo = (status) => {
  const s = STATUS[status] || { rotulo: status, icone: "alert" };
  return `<span class="selo selo-${esc(status)}">${icone(s.icone)}${esc(s.rotulo)}</span>`;
};

const guardar = {
  ler() { try { return JSON.parse(localStorage.getItem(CHAVE_CADASTRO)); } catch { return null; } },
  salvar(v) { try { localStorage.setItem(CHAVE_CADASTRO, JSON.stringify(v)); } catch { /* sem armazenamento */ } },
  apagar() { try { localStorage.removeItem(CHAVE_CADASTRO); } catch { /* sem armazenamento */ } },
};

class ErroApi extends Error {
  constructor(mensagem, status) { super(mensagem); this.status = status; }
}

async function api(caminho, { metodo = "GET", corpo, token } = {}) {
  const headers = {
    "Content-Type": "application/json",
    // Evita a página de aviso do ngrok nas chamadas da API.
    "ngrok-skip-browser-warning": "1",
  };
  if (token) headers["X-Morador-Token"] = token;
  let resposta;
  try {
    resposta = await fetch(CONFIG.api + caminho, { method: metodo, headers, body: corpo && JSON.stringify(corpo) });
  } catch {
    throw new ErroApi("Sem conexão com o servidor.", 0);
  }
  let dados = null;
  try { dados = await resposta.json(); } catch { /* sem JSON */ }
  if (!resposta.ok) throw new ErroApi((dados && dados.erro) || `Erro ${resposta.status}.`, resposta.status);
  return dados;
}

function avisar(mensagem, tipo = "erro") {
  const el = document.createElement("div");
  el.className = `toast toast-${tipo}`;
  el.innerHTML = `${icone(tipo === "ok" ? "check" : "alert")}<span>${esc(mensagem)}</span>`;
  $("#toasts").append(el);
  setTimeout(() => el.remove(), 4000);
}

/* ---------------- Som e vibração ---------------- */

// Navegadores só liberam áudio depois de um toque do usuário.
let audio = null;
function ativarSom() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
    const botao = $("#m-som");
    botao.setAttribute("aria-pressed", "true");
    botao.lastChild.textContent = "Som ativado";
  } catch { /* sem Web Audio */ }
}

function tocarAviso() {
  if (navigator.vibrate) navigator.vibrate([180, 90, 180, 90, 320]);
  if (!audio) return;
  const inicio = audio.currentTime;
  [[880, 0], [1175, 0.16], [1568, 0.32]].forEach(([freq, atraso]) => {
    const osc = audio.createOscillator();
    const ganho = audio.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    ganho.gain.setValueAtTime(0.0001, inicio + atraso);
    ganho.gain.exponentialRampToValueAtTime(0.3, inicio + atraso + 0.02);
    ganho.gain.exponentialRampToValueAtTime(0.0001, inicio + atraso + 0.28);
    osc.connect(ganho).connect(audio.destination);
    osc.start(inicio + atraso);
    osc.stop(inicio + atraso + 0.3);
  });
}

/* ---------------- Cadastro ---------------- */

const form = $("#form-cadastro");
const campoNome = $("#cad-nome");
const campoBloco = $("#cad-bloco");
const campoApto = $("#cad-apto");
const retornoCadastro = $("#cad-retorno");

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  ativarSom(); // aproveita o toque para liberar o áudio
  const nome = campoNome.value.trim();
  const bloco = campoBloco.value.trim().toUpperCase();
  const apartamento = campoApto.value.trim();
  const vazios = [[campoNome, nome], [campoBloco, bloco], [campoApto, apartamento]].filter(([, v]) => !v);
  [campoNome, campoBloco, campoApto].forEach((c) => c.setAttribute("aria-invalid", String(vazios.some(([x]) => x === c))));
  if (vazios.length) {
    vazios[0][0].focus();
    mostrarRetorno("Preencha nome, bloco e apartamento.");
    return;
  }

  const botao = $("#cad-botao");
  botao.disabled = true;
  botao.textContent = "Cadastrando…";
  try {
    const dados = await api("/moradores", { metodo: "POST", corpo: { nome, bloco, apartamento } });
    guardar.salvar({ unidade: dados.unidade, nome: dados.nome, token: dados.token });
    abrirPainel();
  } catch (erro) {
    mostrarRetorno(erro.message);
    if (erro.status === 409) campoApto.focus();
  } finally {
    botao.disabled = false;
    botao.textContent = "Cadastrar e esperar encomendas";
  }
});

function mostrarRetorno(mensagem) {
  retornoCadastro.className = "retorno erro";
  retornoCadastro.innerHTML = `${icone("alert")}<div>${esc(mensagem)}</div>`;
}

/* ---------------- Painel: avisos e encomendas ---------------- */

let timer = null;
let encomendas = [];

function abrirCadastro(mensagem) {
  clearTimeout(timer);
  $("#m-painel").hidden = true;
  $("#m-cadastro").hidden = false;
  retornoCadastro.className = "retorno";
  retornoCadastro.textContent = "";
  if (mensagem) mostrarRetorno(mensagem);
  campoNome.focus();
}

function abrirPainel() {
  const cadastro = guardar.ler();
  $("#m-cadastro").hidden = true;
  $("#m-painel").hidden = false;
  $("#m-nome").textContent = `Olá, ${cadastro.nome}`;
  const [bloco, apto] = cadastro.unidade.split("-");
  $("#m-unidade").textContent = `Bloco ${bloco} · Apartamento ${apto}`;
  renderizarLista();
  consultar();
}

async function consultar() {
  const cadastro = guardar.ler();
  if (!cadastro) return abrirCadastro();
  clearTimeout(timer);
  try {
    const dados = await api(`/moradores/${encodeURIComponent(cadastro.unidade)}/avisos`, { token: cadastro.token });
    conexao(true);
    encomendas = dados.encomendas;
    // O último aviso que o SNS entregou vira o destaque da tela.
    if (dados.avisos.length) mostrarAviso(dados.avisos[dados.avisos.length - 1], dados.avisos.length);
    renderizarLista();
  } catch (erro) {
    if (erro.status === 403) {
      guardar.apagar();
      return abrirCadastro("Seu cadastro não existe mais (a demonstração foi reiniciada). Cadastre-se de novo.");
    }
    conexao(false);
  }
  timer = setTimeout(consultar, document.hidden ? INTERVALO_MS * 3 : INTERVALO_MS);
}

function conexao(ok) {
  const caixa = $("#m-conexao");
  caixa.className = `m-conexao ${ok ? "ok" : "falha"}`;
  caixa.lastChild.textContent = ok ? "Conectado: o aviso aparece aqui assim que a portaria registrar" : "Sem conexão, tentando de novo…";
}

function mostrarAviso(aviso, quantidade) {
  const caixa = $("#m-aviso");
  caixa.hidden = false;
  caixa.innerHTML = `
    <div class="m-aviso-topo">${icone("bell")}<strong>${quantidade > 1 ? `${quantidade} encomendas chegaram!` : "Chegou uma encomenda!"}</strong></div>
    <p>${esc(aviso.texto)}</p>
    ${aviso.protocolo ? `<div class="m-protocolo"><span>Protocolo</span><strong>${esc(aviso.protocolo)}</strong></div>` : ""}
    <p class="m-origem">Mensagem entregue pelo Amazon SNS às ${new Date().toLocaleTimeString("pt-BR")}</p>`;
  caixa.classList.remove("pulsar");
  void caixa.offsetWidth;
  caixa.classList.add("pulsar");
  tocarAviso();
  piscarTitulo();
}

let tituloOriginal = document.title;
let tituloTimer = null;
function piscarTitulo() {
  clearInterval(tituloTimer);
  let ligado = false;
  tituloTimer = setInterval(() => {
    document.title = (ligado = !ligado) ? "(1) Chegou encomenda!" : tituloOriginal;
  }, 900);
  setTimeout(() => { clearInterval(tituloTimer); document.title = tituloOriginal; }, 10000);
}

function renderizarLista() {
  const lista = $("#m-lista");
  if (!encomendas.length) {
    lista.innerHTML = `<div class="card vazio">${icone("package")}<p><strong>Nenhuma encomenda ainda.</strong>
      Deixe esta página aberta: quando a portaria registrar um pacote para você, o aviso aparece aqui.</p></div>`;
    return;
  }
  lista.innerHTML = encomendas.map((e) => `
    <article class="card m-item">
      <div class="m-item-topo">${selo(e.status)}<span class="sutil">${hora(e.recebido_em)}</span></div>
      ${e.protocolo ? `<div class="m-protocolo"><span>Protocolo</span><strong>${esc(e.protocolo)}</strong></div>` : ""}
      <div class="m-item-meta"><span>Rastreio</span><span class="mono">${esc(e.rastreio)}</span></div>
      ${e.status === "NOTIFICADO"
        ? `<button class="btn btn-primary btn-block" type="button" data-retirar="${esc(e.encomenda_id)}">${icone("hand")}Já retirei na portaria</button>`
        : e.status === "RETIRADO"
          ? `<p class="m-item-nota">Retirada às ${hora(e.retirado_em)}.</p>`
          : `<p class="m-item-nota">A portaria registrou. O aviso sai em instantes.</p>`}
    </article>`).join("");
}

$("#m-lista").addEventListener("click", async (e) => {
  const botao = e.target.closest("[data-retirar]");
  if (!botao) return;
  const cadastro = guardar.ler();
  botao.disabled = true;
  try {
    await api(`/encomendas/${encodeURIComponent(botao.dataset.retirar)}/retirada`, { metodo: "POST", token: cadastro.token });
    avisar("Retirada confirmada. Obrigado!", "ok");
    $("#m-aviso").hidden = true;
    consultar();
  } catch (erro) {
    avisar(erro.message);
    botao.disabled = false;
  }
});

$("#m-som").addEventListener("click", () => { ativarSom(); tocarAviso(); });
$("#m-sair").addEventListener("click", () => { guardar.apagar(); abrirCadastro(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && guardar.ler()) consultar(); });

/* ---------------- Início ---------------- */
if (!CONFIG.api) avisar("Configuração da API não encontrada.");
if (guardar.ler()) abrirPainel(); else abrirCadastro();
