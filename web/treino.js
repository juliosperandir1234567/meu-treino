// Treino em andamento, opções de equipamento, treino concluído e publicação.
import {
  sb, acoes, mudancas, limpeza, render, renderSemRolar, ir, h, toast, q, num, fmt, kg, hora, mmss, duracao,
  metaReps, ico, botaoVoltar, treinoAtivo, salvarTreinoAtivo, fotoUrl, fotoUrls, reduzir, enviarFoto, escolherFoto,
  carregarImagem, grupoDe, corpoSvg, normal, bip, destravarAudio, manterTelaLigada, comemorar, abrirFolha, fecharFolha, grafico,
} from "./util.js";
import { exImg, carregarMidia, preencherMidia, musculosDe, fotosDe } from "./midia.js";
import { idNovo, enfileirar, enviar, pendentes, aoMudarFila } from "./fila.js";
import { CATALOGO } from "./catalogo.js";

let D = null; // dados do treino carregados

// ---------- iniciar ----------
export async function iniciarTreino(fichaId) {
  const ativo = treinoAtivo();
  if (ativo && !confirm("Já existe um treino em andamento. Começar outro mesmo assim?")) return ir("#/treino");
  // o treino anterior foi aberto e nenhuma série foi marcada: apaga, para não contar como treino
  if (ativo && Array.isArray(ativo.feitas) && !ativo.feitas.length) enfileirar({ tipo: "del", tab: "sessoes", id: ativo.sessaoId });
  let f;
  try { f = q(await sb.from("fichas").select("*").eq("id", fichaId).single()); }
  catch (e) { f = guardado(fichaId)?.f; if (!f) throw new Error("Sem internet, e este treino ainda não foi aberto neste celular"); }
  const nome = `Treino ${f.letra}${f.nome ? " · " + f.nome : ""}`;
  const sid = idNovo(), inicio = new Date().toISOString();
  enfileirar({ tipo: "ins", tab: "sessoes", id: sid, dados: { ficha_id: f.id, ficha_nome: nome, inicio } });
  destravarAudio();
  salvarTreinoAtivo({ sessaoId: sid, fichaId: f.id, fichaNome: nome, inicio, feitas: [], idx: 0, opcoes: {}, ultimaSerie: null, descansoAte: null, descansoTotal: 0 });
  D = null;
  ir("#/treino");
}

// ---------- dados guardados no celular (para treinar sem internet) ----------
const chDados = (id) => "treino-dados-" + id;
function guardado(fichaId) { try { return JSON.parse(localStorage.getItem(chDados(fichaId))); } catch { return null; } }
// Histórico de cargas dos exercícios deste treino. O mesmo exercício pode estar em outra ficha
// (ex.: Treino A e Treino D) com outro id: junta pelo nome e trata como se fosse o daqui.
function histDoTreino(linhas, exs) {
  const ids = new Set(exs.map((e) => e.id));
  const porNome = new Map(exs.map((e) => [normal(e.nome), e.id]));
  const out = [];
  for (const x of linhas || []) {
    if (ids.has(x.exercicio_id)) out.push(x);
    else { const id = porNome.get(normal(x.exercicio_nome || "")); if (id) out.push({ ...x, exercicio_id: id }); }
  }
  return out;
}
function guardar(fichaId, v) { try { localStorage.setItem(chDados(fichaId), JSON.stringify({ ...v, em: Date.now() })); } catch { /* sem espaço */ } }
// Guarda todas as fichas de uma vez (no máximo a cada 6 h), para poder começar qualquer treino sem sinal.
export async function guardarParaSemInternet() {
  try {
    if (!navigator.onLine || Date.now() - Number(localStorage.getItem("treino-dados-em") || 0) < 6 * 36e5) return;
    const [rf, re, rq, rh] = await Promise.all([
      sb.from("fichas").select("*"),
      sb.from("exercicios").select("*").eq("ativo", true).order("ordem"),
      sb.from("equipamentos").select("*"),
      sb.from("series_feitas").select("*").order("feita_em", { ascending: false }).limit(800),
    ]);
    const fichas = q(rf), exs = q(re), eqs = q(rq), hist = q(rh);
    for (const f of fichas) {
      const meus = exs.filter((e) => e.ficha_id === f.id), ids = new Set(meus.map((e) => e.id));
      guardar(f.id, { f, exs: meus, eqs: eqs.filter((e) => ids.has(e.exercicio_id)), hist: histDoTreino(hist, meus).slice(0, 250) });
    }
    localStorage.setItem("treino-dados-em", String(Date.now()));
  } catch { /* tenta outro dia */ }
}

async function carregar(t) {
  let exs, eqs, hist, urls = {};
  try {
    const [rf, re] = await Promise.all([
      sb.from("fichas").select("*").eq("id", t.fichaId).single(),
      sb.from("exercicios").select("*").eq("ficha_id", t.fichaId).eq("ativo", true).order("ordem"),
    ]);
    const f = q(rf); exs = q(re);
    const ids = exs.map((e) => e.id);
    const [rq, rh] = await Promise.all([
      ids.length ? sb.from("equipamentos").select("*").in("exercicio_id", ids) : { data: [] },
      ids.length ? sb.from("series_feitas").select("*").neq("sessao_id", t.sessaoId).order("feita_em", { ascending: false }).limit(1500) : { data: [] },
    ]);
    eqs = q(rq); hist = q(rh);
    guardar(t.fichaId, { f, exs, eqs, hist: histDoTreino(hist, exs).slice(0, 250) });
    try { urls = await fotoUrls(eqs.map((e) => e.foto_path)); } catch { /* fotos ficam para depois */ }
  } catch (e) {
    // sem internet: usa o que ficou guardado da última vez
    const g = guardado(t.fichaId);
    if (!g) throw e;
    exs = g.exs; eqs = g.eqs; hist = (g.hist || []).filter((x) => x.sessao_id !== t.sessaoId);
  }
  if (!t.feitas) {   // treino começado numa versão antiga do app
    try { t.feitas = q(await sb.from("series_feitas").select("*").eq("sessao_id", t.sessaoId).order("feita_em")); } catch { t.feitas = []; }
    salvarTreinoAtivo(t);
  }
  if (!t.inicio) {
    try { t.inicio = q(await sb.from("sessoes").select("inicio").eq("id", t.sessaoId).single()).inicio; } catch { t.inicio = new Date().toISOString(); }
    salvarTreinoAtivo(t);
  }
  // exercícios adicionados durante este treino (os guardados na ficha já podem ter vindo do servidor)
  const extras = (t.extras || []).filter((x) => !exs.some((e) => e.id === x.id));
  exs = exs.map((e) => ((t.extras || []).some((x) => x.id === e.id) ? { ...e, extra: true } : e)).concat(extras);
  const histTodo = hist || [];   // guarda tudo, para achar a carga de um exercício adicionado depois
  hist = histDoTreino(histTodo, exs);   // inclui os exercícios adicionados hoje
  D = { sessaoId: t.sessaoId, s: { inicio: t.inicio }, exs, eqs, feitas: t.feitas, hist, histTodo, urls, avisos: [], avisouAcima: {} };
  // imagens do movimento: chegam em segundo plano e entram na tela sem atrapalhar
  carregarMidia(exs.map((e) => e.nome)).then(() => preencherMidia()).catch(() => {});
}

// séries da última vez (mesmo exercício e mesma opção de equipamento)
function ultimaVez(exId, opcao) {
  const h1 = D.hist.filter((x) => x.exercicio_id === exId && x.equipamento_opcao === opcao);
  if (!h1.length) return { porNum: {}, carga: null, max: null };
  const sid = h1[0].sessao_id;
  const daquela = h1.filter((x) => x.sessao_id === sid);
  const porNum = {}; daquela.forEach((x) => { porNum[x.numero] = x; });
  const max = Math.max(...h1.map((x) => Number(x.carga) || 0));
  return { porNum, carga: h1[0].carga, max: max || null };
}

// ---------- TREINO EM ANDAMENTO ----------
export async function telaTreino() {
  const t = treinoAtivo();
  if (!t) return ir("#/hoje");
  if (!D || D.sessaoId !== t.sessaoId) await carregar(t);
  if (!D.exs.length) { toast("Essa ficha não tem exercícios"); return ir(`#/ficha/${t.fichaId}`); }
  manterTelaLigada(true);
  desenharTreino(true);
  const prox = D.exs.findIndex((e) => D.feitas.filter((x) => x.exercicio_id === e.id).length < e.series);
  if (D.feitas.length && prox > 0) setTimeout(() => document.getElementById(`ex-${prox}`)?.scrollIntoView({ block: "start" }), 30);
  let pedirFim = false; try { pedirFim = !!sessionStorage.getItem("finalizar-ao-abrir"); sessionStorage.removeItem("finalizar-ao-abrir"); } catch { /* */ }
  if (pedirFim) setTimeout(() => acoes.finalizar(), 50);
  let avisou10 = false, avisou0 = false, ultimoAte = null;
  const timer = setInterval(() => {
    const tt = treinoAtivo(); if (!tt) return;
    const el = document.getElementById("decorrido");
    if (el) el.textContent = mmss((Date.now() - new Date(D.s.inicio)) / 1000);
    if (tt.descansoAte !== ultimoAte) { ultimoAte = tt.descansoAte; avisou10 = false; avisou0 = false; }
    if (!tt.descansoAte) return;
    const resta = (new Date(tt.descansoAte) - Date.now()) / 1000;
    const c = document.getElementById("cron"), card = document.getElementById("cardDescanso"), rot = document.getElementById("rotDescanso");
    // acabou há mais de 2 min: some sozinho (o tempo real de descanso continua sendo medido pela próxima série)
    if (resta < -120) { tt.descansoAte = null; salvarTreinoAtivo(tt); document.getElementById("cardDescanso")?.remove(); return; }
    const fim = resta <= 0;
    if (c) c.textContent = fim ? "Bora!" : mmss(resta);
    if (card) card.classList.toggle("pronto", fim);
    if (card) card.classList.toggle("ac-borda", fim);
    if (rot) rot.textContent = fim ? "Descanso acabou · hora da próxima série" : "Descanso";
    const bar = document.getElementById("barDescanso");
    if (bar) { const tot = tt.descansoTotal || 90; bar.style.width = `${fim ? 0 : Math.max(0, Math.min(100, (resta / tot) * 100))}%`; }
    if (resta <= 10 && resta > 0 && !avisou10) { avisou10 = true; bip(1); }
    if (resta <= 0 && !avisou0) { avisou0 = true; bip(3); }
  }, 1000);
  const tirarOuvinte = aoMudarFila(mostrarFila);
  limpeza.fn = () => { clearInterval(timer); manterTelaLigada(false); tirarOuvinte(); };
}
function mostrarFila(n = pendentes()) {
  const el = document.getElementById("filaInfo"); if (!el) return;
  el.hidden = !n;
  el.textContent = `Sem internet · ${n} ${n === 1 ? "registro guardado" : "registros guardados"} no celular`;
}

// Tela do treino: todos os exercícios numa lista só (rola para baixo), séries em tabela,
// descanso numa faixa embaixo e Finalizar sempre no alto.
const rasc = {};   // o que a pessoa digitou e ainda não marcou (não se perde ao redesenhar)
mudancas.rascunho = (el) => { rasc[el.dataset.k] = el.value; };
function recordesHoje() {
  let n = 0;
  for (const e of D.exs) {
    const antes = Math.max(0, ...D.hist.filter((x) => x.exercicio_id === e.id).map((x) => Number(x.carga) || 0));
    const hoje = Math.max(0, ...D.feitas.filter((x) => x.exercicio_id === e.id).map((x) => Number(x.carga) || 0));
    if (antes && hoje > antes) n++;
  }
  return n;
}
function cartaoExercicio(ex, i, t) {
  if (ex.tipo === "cardio") return cartaoCardio(ex, i);
  const opcao = t.opcoes[ex.id] || 1;
  const feitas = D.feitas.filter((x) => x.exercicio_id === ex.id);
  const uv = ultimaVez(ex.id, opcao);
  const meta = metaReps(ex.reps);
  const ultimaHoje = feitas[feitas.length - 1];
  let base = uv.carga ?? ex.carga_prevista;
  if (opcao === 1 && ex.carga_prevista != null && uv.carga != null && Number(ex.carga_prevista) > Number(uv.carga)) base = ex.carga_prevista;
  const cargaPadrao = ultimaHoje?.carga ?? base ?? "";
  const total = Math.max(ex.series, feitas.length);
  const completo = feitas.length >= ex.series;
  const linhas = [];
  for (let n = 1; n <= total; n++) {
    const f = feitas.find((x) => x.numero === n);
    const ant = uv.porNum[n];
    const kk = `${ex.id}-${n}`;
    const vKg = f ? f.carga ?? "" : rasc[kk + "-kg"] ?? cargaPadrao;
    const vRp = f ? f.reps ?? "" : rasc[kk + "-rp"] ?? (ant?.reps ?? meta?.max ?? "");
    linhas.push(`<div class="serie ${f ? "feita" : ""}">
      <b class="num-s">${n}</b>
      <span class="ant">${ant ? `${fmt(ant.carga)} × ${ant.reps ?? "—"}` : "—"}</span>
      <input id="kg-${i}-${n}" type="number" inputmode="decimal" step="0.5" aria-label="Carga série ${n}" value="${h(vKg)}" ${f ? "disabled" : `data-muda="rascunho" data-k="${kk}-kg"`}>
      <input id="rp-${i}-${n}" type="number" inputmode="numeric" aria-label="Repetições série ${n}" value="${h(vRp)}" ${f ? "disabled" : `data-muda="rascunho" data-k="${kk}-rp"`}>
      <button class="ok" data-acao="feitoSerie" data-ex="${i}" data-n="${n}" aria-label="${f ? "Desfazer série " + n : "Concluir série " + n}">${ico("check", 18, 'stroke-width="3"')}</button></div>`);
  }
  const avisos = D.avisos.filter((a) => a.exId === ex.id).map((a) => a.tipo === "acima" ? `
    <div class="aviso-ex ac"><span>Subiu para <b>${kg(a.carga)}</b>. ${h(a.refTxt)}. Usar daqui pra frente?</span>
      <div class="linha" style="gap:6px"><button class="btn peq pri" data-acao="novaCarga" data-ex="${i}" data-carga="${a.carga}">Sim</button><button class="btn peq" data-acao="fecharAviso" data-id="${a.id}">Só hoje</button></div></div>` : `
    <div class="aviso-ex lar"><span>${h(a.txt)}</span><button class="ico" style="width:30px;height:30px" data-acao="fecharAviso" data-id="${a.id}" aria-label="Fechar aviso">✕</button></div>`).join("");
  const musc = [...new Set(musculosDe(ex.nome).map((m) => m.nome))].slice(0, 3).join(" · ");
  return `<div class="ex-bloco ${ex.extra ? "extra" : ""} ${completo ? "completo" : ""}" id="ex-${i}">
    <div class="ex-cab">
      <button class="ex-foto" data-acao="exMais" data-ex="${i}" aria-label="Detalhes de ${h(ex.nome)}">${exImg(ex.nome)}</button>
      <button class="ex-tit" data-acao="exMais" data-ex="${i}"><b>${h(ex.nome)}</b><span>${musc || `${ex.series} × ${h(ex.reps)}`}</span></button>
      ${ex.extra ? `<span class="selo-extra">ADICIONADO HOJE</span>` : ""}
      ${completo ? `<span class="ex-ok">${ico("check", 16, 'stroke-width="3"')}</span>` : ""}
      <button class="ico ex-mais" data-acao="exMais" data-ex="${i}" aria-label="Mais opções">⋯</button>
    </div>
    ${blocoNota(ex, i)}
    <span class="ex-desc">${ico("relogio", 14)} Descanso: ${mmss(ex.descanso_seg)} · ${ex.series} × ${h(ex.reps)}${ex.carga_prevista ? " · ficha " + kg(ex.carga_prevista) : ""}</span>
    ${avisos}
    <div class="series"><div class="serie cab"><span>Série</span><span>Anterior</span><span>Kg</span><span>Reps</span><span>✓</span></div>${linhas.join("")}</div>
    <button class="btn peq blk add-serie" data-acao="maisSerie" data-ex="${i}">${ico("mais", 16)} Adicionar série</button>
  </div>`;
}
// ---------- exercícios adicionados no treino (cardio e musculação) ----------
const CARDIOS = [["Bicicleta", "🚴"], ["Esteira", "🏃"], ["Escada", "🪜"], ["Elíptico", "⚙️"], ["Corrida", "👟"], ["Outro", "➕"]];
const ESCADA_PATHS = ["M3 21h18", "M5 21v-3h4v-3h4v-3h4", "M17 12V4", "M14 4h6", "M19 21V8"];
const ESCADA_SVG = `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ESCADA_PATHS.map((d) => `<path d="${d}"/>`).join("")}</svg>`;
const iconeCardio = (nome) => (/escada/i.test(nome || "") ? ESCADA_SVG : emojiCardio(nome));
export const emojiCardio = (nome) => (CARDIOS.find(([n]) => normal(nome).includes(normal(n))) || [0, "🔥"])[1];
const ehEscada = (nome) => /escada/i.test(nome || "");
const extraSemFicha = (id) => String(id).startsWith("x-");
function cartaoCardio(ex, i) {
  const f = D.feitas.find((x) => x.exercicio_id === ex.id);
  const k = ex.id;
  const vT = f ? (f.tempo_seg ? Math.round(f.tempo_seg / 60) : "") : rasc[k + "-t"] ?? "";
  const vD = f ? (ehEscada(ex.nome) ? f.andares ?? "" : f.distancia_km ?? "") : rasc[k + "-d"] ?? "";
  return `<div class="ex-bloco cardio ${ex.extra ? "extra" : ""} ${f ? "completo" : ""}" id="ex-${i}">
    <div class="ex-cab"><span class="ex-foto cardio-ic">${iconeCardio(ex.nome)}</span>
      <div class="ex-tit"><b>${h(ex.nome)}</b><span>Cardio</span></div>
      ${ex.extra ? `<span class="selo-extra">ADICIONADO HOJE</span>` : ""}
      <button class="ico ex-mais" data-acao="exMais" data-ex="${i}" aria-label="Mais opções">⋯</button></div>
    ${blocoNota(ex, i)}
    <div class="cardio-campos ${f ? "feito" : ""}">
      <label><span>TEMPO (min)</span><input id="cd-t-${i}" type="number" inputmode="numeric" value="${h(vT)}" ${f ? "disabled" : `data-muda="rascunho" data-k="${k}-t"`}></label>
      <label><span>${ehEscada(ex.nome) ? "ANDARES" : "DISTÂNCIA (km)"}</span><input id="cd-d-${i}" type="number" inputmode="decimal" step="0.1" value="${h(vD)}" ${f ? "disabled" : `data-muda="rascunho" data-k="${k}-d"`}></label>
      <button class="ok" data-acao="feitoCardio" data-ex="${i}" aria-label="${f ? "Desfazer" : "Marcar como feito"}">${ico("check", 18, 'stroke-width="3"')}</button>
    </div>
  </div>`;
}
function registrarCardio(ex, minutos, valor) {
  const t = treinoAtivo();
  const linha = {
    id: idNovo(), sessao_id: t.sessaoId, exercicio_id: ex.id, exercicio_nome: ex.nome, equipamento_opcao: 1, numero: 1,
    carga: null, reps: null, descanso_seg: null, feita_em: new Date().toISOString(),
    tempo_seg: minutos ? Math.round(minutos * 60) : null,
    distancia_km: !ehEscada(ex.nome) && valor ? valor : null,
    andares: ehEscada(ex.nome) && valor ? Math.round(valor) : null,
  };
  enfileirar({ tipo: "ins", tab: "series_feitas", id: linha.id, dados: { ...linha, exercicio_id: extraSemFicha(ex.id) ? null : ex.id } });
  D.feitas.push(linha); t.feitas = D.feitas; salvarTreinoAtivo(t);
}
acoes.feitoCardio = (el) => {
  const t = treinoAtivo(); const i = Number(el.dataset.ex); const ex = D.exs[i];
  const ja = D.feitas.find((x) => x.exercicio_id === ex.id);
  if (ja) {
    enfileirar({ tipo: "del", tab: "series_feitas", id: ja.id });
    D.feitas = D.feitas.filter((x) => x.id !== ja.id); t.feitas = D.feitas; salvarTreinoAtivo(t);
    return desenharTreino();
  }
  const min = num(document.getElementById(`cd-t-${i}`).value), val = num(document.getElementById(`cd-d-${i}`).value);
  if (!min && !val) return toast("Coloque o tempo ou a distância");
  registrarCardio(ex, min, val);
  desenharTreino();
};
// janela "Adicionar exercício"
let addAba = "cardio", addTipo = "Bicicleta", addAbd = "Abdominal supra";
// opções prontas de abdominal: [nome, séries, repetições]
const ABDOMINAIS = [
  ["Abdominal supra", 3, "15"], ["Abdominal infra", 3, "15"], ["Abdominal oblíquo", 3, "15"],
  ["Prancha", 3, "30 s"], ["Prancha lateral", 3, "30 s"], ["Abdominal na máquina", 3, "15"],
  ["Abdominal remador", 3, "15"], ["Abdominal bicicleta", 3, "20"], ["Elevação de pernas", 3, "12"],
  ["Abdominal na polia", 3, "15"], ["Abdominal na bola", 3, "15"], ["Outro", 3, "15"],
];
function folhaAdicionar() {
  const abd = ABDOMINAIS.find(([n]) => n === addAbd) || ABDOMINAIS[0];
  const corpo = addAba === "abd" ? `
    <div class="add-tipos">${ABDOMINAIS.map(([n]) => `<button class="add-tipo ${addAbd === n ? "at" : ""}" data-acao="addAbd" data-t="${n}">${n}</button>`).join("")}</div>
    ${addAbd === "Outro" ? `<label class="campo">Nome<input id="addNome" class="inp" placeholder="Ex.: Abdominal declinado"></label>` : ""}
    <div class="grade2"><label class="campo">Séries<input id="addSeries" class="inp" type="number" inputmode="numeric" value="${abd[1]}"></label>
      <label class="campo">Repetições<input id="addReps" class="inp" value="${abd[2]}"></label></div>` : addAba === "cardio" ? `
    <div class="add-tipos">${CARDIOS.map(([n, e]) => `<button class="add-tipo ${addTipo === n ? "at" : ""}" data-acao="addTipo" data-t="${n}"><i>${iconeCardio(n) === ESCADA_SVG ? ESCADA_SVG : e}</i>${n}</button>`).join("")}</div>
    ${addTipo === "Outro" ? `<label class="campo">Nome<input id="addNome" class="inp" placeholder="Ex.: Remo, Pular corda"></label>` : ""}
    <div class="grade2"><label class="campo">Tempo (min)<input id="addTempo" class="inp" type="number" inputmode="numeric" placeholder="20"></label>
      <label class="campo">${ehEscada(addTipo) ? "Andares" : "Distância (km)"}<input id="addDist" class="inp" type="number" inputmode="decimal" step="0.1" placeholder="${ehEscada(addTipo) ? "40" : "5"}"></label></div>` : `
    <label class="campo">Nome do exercício<input id="addNome" class="inp" placeholder="Comece a digitar. Ex.: crucifixo" autocomplete="off" autocapitalize="sentences"></label>
    <div id="addSugs" class="sugs" role="listbox" aria-label="Sugestões de exercícios"></div>
    <div class="grade2"><label class="campo">Séries<input id="addSeries" class="inp" type="number" inputmode="numeric" value="3"></label>
      <label class="campo">Repetições<input id="addReps" class="inp" value="12"></label></div>`;
  abrirFolha(`<div class="entre"><h2>Adicionar exercício</h2><button class="ico" data-acao="fecharFolha" aria-label="Fechar">✕</button></div>
    <div class="seg-evo add-seg"><a href="#" class="${addAba === "forca" ? "at" : ""}" data-acao="addAba" data-a="forca">Musculação</a><a href="#" class="${addAba === "abd" ? "at" : ""}" data-acao="addAba" data-a="abd">Abdominal</a><a href="#" class="${addAba === "cardio" ? "at" : ""}" data-acao="addAba" data-a="cardio">Cardio</a></div>
    ${corpo}
    <label class="add-chk"><input id="addGuardar" type="checkbox"> Guardar na ficha para os próximos treinos</label>
    <button class="btn pri blk grande" data-acao="addConfirmar">Adicionar ao treino</button>`, "Adicionar exercício");
  if (addAba === "forca") ligarSugestoes();
}
// Sugestões enquanto digita: primeiro os exercícios que a pessoa já fez (mantêm o histórico de carga),
// depois a lista de academia. Cada um com a imagem do movimento.
function nomesConhecidos() {
  const meus = [...(D?.exs || []).map((e) => e.nome), ...(D?.hist || []).map((x) => x.exercicio_nome)];
  const vistos = new Set(), out = [];
  for (const [n, meu] of [...meus.map((n) => [n, true]), ...CATALOGO.map((n) => [n, false])]) {
    const k = normal(n || ""); if (!k || vistos.has(k)) continue;
    vistos.add(k); out.push({ nome: n.trim(), k, meu });
  }
  return out;
}
function ligarSugestoes() {
  const inp = document.getElementById("addNome"), box = document.getElementById("addSugs");
  if (!inp || !box) return;
  const lista = nomesConhecidos();
  let t = null;
  const mostrar = () => {
    const qn = normal(inp.value);
    if (qn.length < 2) { box.innerHTML = ""; return; }
    const partes = qn.split(" ");
    const achados = lista.filter((x) => partes.every((p) => x.k.includes(p)))
      .sort((a, b) => (b.meu - a.meu) || (b.k.startsWith(qn) - a.k.startsWith(qn)) || a.k.length - b.k.length).slice(0, 8);
    box.innerHTML = achados.map((x) => `<button type="button" class="sug-ex" role="option" data-acao="addSug" data-nome="${h(x.nome)}">
      ${exImg(x.nome, "sug-img")}<span class="col" style="gap:1px;min-width:0"><b>${h(x.nome)}</b><span class="mini mudo">${x.meu ? "Você já fez · usa a sua carga" : h(grupoDe(x.nome) === "Outros" ? "" : grupoDe(x.nome))}</span></span></button>`).join("")
      || `<span class="mini mudo">Nenhum exercício com esse nome. Pode adicionar assim mesmo.</span>`;
    clearTimeout(t);
    t = setTimeout(() => carregarMidia(achados.map((x) => x.nome)).then(() => preencherMidia(box)).catch(() => {}), 250);
  };
  inp.addEventListener("input", mostrar);
  if (inp.value) mostrar();
}
acoes.addSug = (el) => {
  const inp = document.getElementById("addNome"); if (!inp) return;
  inp.value = el.dataset.nome;
  const box = document.getElementById("addSugs");
  if (box) box.innerHTML = `<div class="sug-ex at">${exImg(el.dataset.nome, "sug-img")}<span class="col" style="gap:1px"><b>${h(el.dataset.nome)}</b><span class="mini mudo">Escolhido</span></span></div>`;
  carregarMidia([el.dataset.nome]).then(() => box && preencherMidia(box)).catch(() => {});
};
acoes.addExercicio = () => folhaAdicionar();
acoes.addAba = (el) => { addAba = el.dataset.a; folhaAdicionar(); };
acoes.addTipo = (el) => { addTipo = el.dataset.t; folhaAdicionar(); };
acoes.addAbd = (el) => { addAbd = el.dataset.t; folhaAdicionar(); };
acoes.addConfirmar = () => {
  const t = treinoAtivo();
  const cardio = addAba === "cardio";
  const nomeDigitado = (document.getElementById("addNome")?.value || "").trim();
  const nome = cardio ? (addTipo === "Outro" ? nomeDigitado : addTipo)
    : addAba === "abd" ? (addAbd === "Outro" ? nomeDigitado : addAbd) : nomeDigitado;
  if (!nome) return toast("Escreva o nome do exercício");
  const guardar = document.getElementById("addGuardar")?.checked;
  const ex = {
    id: guardar ? idNovo() : "x-" + idNovo(), nome, tipo: cardio ? "cardio" : "forca", extra: true,
    series: cardio ? 1 : Math.max(1, Number(document.getElementById("addSeries")?.value) || 3),
    reps: cardio ? "1" : String(document.getElementById("addReps")?.value || "12").trim(), carga_prevista: null, descanso_seg: cardio ? 0 : 60, obs: "",
  };
  const min = cardio ? num(document.getElementById("addTempo")?.value) : null;
  const val = cardio ? num(document.getElementById("addDist")?.value) : null;
  if (guardar) enfileirar({ tipo: "ins", tab: "exercicios", id: ex.id, dados: { id: ex.id, ficha_id: t.fichaId, ordem: D.exs.length, nome, tipo: ex.tipo, series: ex.series, reps: ex.reps, descanso_seg: ex.descanso_seg || 60 } });
  t.extras = [...(t.extras || []), ex]; salvarTreinoAtivo(t);
  D.exs.push(ex);
  trazerCargaAnterior(ex);
  if (cardio && (min || val)) registrarCardio(ex, min, val);
  fecharFolha();
  desenharTreino();
  const i = D.exs.length - 1;
  setTimeout(() => document.getElementById(`ex-${i}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  toast(guardar ? "Adicionado ao treino e à ficha" : "Adicionado ao treino");
};

// Exercício adicionado no meio do treino (avulso ou na ficha): procura pelo nome a última carga
// que a pessoa já usou nele, em qualquer ficha, e traz para cá.
function trazerCargaAnterior(ex) {
  const k = normal(ex.nome || "");
  const achados = (D.histTodo || []).filter((x) => x.exercicio_id !== ex.id && normal(x.exercicio_nome || "") === k);
  if (achados.length) { D.hist = D.hist.concat(achados.map((x) => ({ ...x, exercicio_id: ex.id }))); return; }
  if (!navigator.onLine) return;
  // não estava no histórico carregado: pergunta ao banco
  sb.rpc("ultima_carga", { p_nome: ex.nome }).then(({ data }) => {
    const u = Array.isArray(data) ? data[0] : data;
    if (!u || u.carga == null || D.hist.some((x) => x.exercicio_id === ex.id)) return;
    D.hist.push({ id: "ant-" + ex.id, sessao_id: "anterior", exercicio_id: ex.id, exercicio_nome: ex.nome,
      equipamento_opcao: 1, numero: 1, carga: u.carga, reps: u.reps, feita_em: u.feita_em });
    desenharTreino();
  }).catch(() => {});
}

function desenharTreino(rolar = false) {
  const t = treinoAtivo();
  const n = D.exs.length;
  const exsFeitos = D.exs.filter((e) => D.feitas.filter((x) => x.exercicio_id === e.id).length >= e.series).length;
  const previstas = D.exs.reduce((s, e) => s + e.series, 0);
  const pct = Math.round((Math.min(D.feitas.length, previstas) / (previstas || 1)) * 100);
  const rec = recordesHoje();

  let resta = t.descansoAte ? (new Date(t.descansoAte) - Date.now()) / 1000 : null;
  if (resta !== null && resta < -120) { t.descansoAte = null; salvarTreinoAtivo(t); resta = null; }
  const fim = resta !== null && resta <= 0;
  const exDesc = t.descansoEx ? D.exs.find((e) => e.id === t.descansoEx) : null;
  const descanso = t.descansoAte ? `
    <div id="cardDescanso" class="faixa-desc ${fim ? "pronto" : ""}">
      <span id="cron" class="cron">${fim ? "Bora!" : mmss(resta)}</span>
      <span class="fd-info"><span id="rotDescanso">${fim ? "Descanso acabou · hora da próxima série" : "Descanso"}</span>${exDesc ? ` · ${h(exDesc.nome)}` : ""}
        <i><b id="barDescanso" style="width:${fim ? 0 : Math.max(0, (resta / (t.descansoTotal || 90)) * 100)}%"></b></i></span>
      <button class="fd-bt" data-acao="ajusteDescanso" data-s="-15">−15</button><button class="fd-bt" data-acao="ajusteDescanso" data-s="15">+15</button>
      <button class="fd-bt az" data-acao="pularDescanso">Continuar</button></div>` : "";

  const html = `<section class="tela treino-lista">
    <div class="treino-topo">
      <div class="tt-l1">${botaoVoltar("#/hoje")}<span class="mt-logo" style="width:30px;height:30px;flex:none" role="img" aria-label="Meu Treino"></span><b class="tt-nome">${h(t.fichaNome)}</b><button class="btn pri tt-fim" data-acao="finalizar">Finalizar</button></div>
      <div class="tt-stats">
        <div><span>Duração</span><strong id="decorrido" class="ac">${mmss((Date.now() - new Date(D.s.inicio)) / 1000)}</strong></div>
        <div><span>Séries</span><strong>${D.feitas.length} de ${previstas}</strong></div>
        <div><span>Exercícios</span><strong>${exsFeitos} de ${n}</strong></div>
        <div><span>Recordes</span><strong>${rec ? "🏆 " + rec : "—"}</strong></div>
      </div>
      <div class="barra tt-barra"><div style="width:${pct}%"></div></div>
      <span id="filaInfo" class="fila-info" ${pendentes() ? "" : "hidden"}>Sem internet · ${pendentes()} registros guardados no celular</span>
    </div>
    ${D.exs.map((ex, i) => cartaoExercicio(ex, i, t)).join("")}
    <button class="add-ex" data-acao="addExercicio">${ico("mais", 18)} Adicionar exercício</button>
    <button class="btn perigo peq blk" data-acao="cancelarTreino" style="margin-top:8px">${ico("lixo", 16)} Cancelar treino</button>
  </section>
  ${descanso}`;
  rolar ? render(html) : renderSemRolar(html);
  preencherMidia();
}
// ---------- anotação de cada exercício (fica guardada no exercício, aparece em todo treino) ----------
function blocoNota(ex, i) {
  if (!ex.obs) return "";
  return `<button class="ex-nota" data-acao="editarNota" data-ex="${i}" aria-label="Editar anotação">${ico("info", 14)}<span>${h(ex.obs)}</span></button>`;
}
function campoNota(ex, i) {
  return `<div class="cartao col" style="gap:8px"><b>Anotações</b>
    <textarea id="notaEx" class="inp" maxlength="500" placeholder="Ex.: banco na posição 4, pegada fechada, senti o ombro na última série">${h(ex.obs || "")}</textarea>
    <button class="btn pri blk" data-acao="salvarNota" data-ex="${i}">Salvar anotação</button></div>`;
}
acoes.editarNota = (el) => {
  const i = Number(el.dataset.ex); const ex = D.exs[i];
  const corpo = abrirFolha(`<div class="entre"><h2>${h(ex.nome)}</h2><button class="ico" data-acao="fecharFolha" aria-label="Fechar">✕</button></div>${campoNota(ex, i)}`, "Anotações");
  setTimeout(() => corpo.querySelector("#notaEx")?.focus(), 80);
};
acoes.salvarNota = (el) => {
  const t = treinoAtivo(); const i = Number(el.dataset.ex); const ex = D.exs[i];
  const texto = String(document.getElementById("notaEx")?.value || "").trim().slice(0, 500);
  ex.obs = texto;
  // exercício só deste treino: guarda no celular; exercício da ficha: grava no servidor
  if (extraSemFicha(ex.id)) {
    t.extras = (t.extras || []).map((x) => (x.id === ex.id ? { ...x, obs: texto } : x)); salvarTreinoAtivo(t);
  } else {
    enfileirar({ tipo: "upd", tab: "exercicios", id: ex.id, dados: { obs: texto } });
    if (t.extras?.some((x) => x.id === ex.id)) { t.extras = t.extras.map((x) => (x.id === ex.id ? { ...x, obs: texto } : x)); salvarTreinoAtivo(t); }
    const g = guardado(t.fichaId);
    if (g?.exs) { g.exs = g.exs.map((x) => (x.id === ex.id ? { ...x, obs: texto } : x)); guardar(t.fichaId, g); }
  }
  fecharFolha(); desenharTreino();
  toast(texto ? "Anotação salva" : "Anotação apagada");
};

// ---------- apagar exercício adicionado manualmente ----------
// (também vale para exercício da ficha: sai da ficha e dos próximos treinos; o histórico de cargas continua)
acoes.apagarExtra = (el) => {
  const t = treinoAtivo(); const i = Number(el.dataset.ex); const ex = D.exs[i];
  if (!ex) return;
  const feitas = D.feitas.filter((x) => x.exercicio_id === ex.id);
  const naFicha = !extraSemFicha(ex.id);
  const msg = `Apagar "${ex.nome}" deste treino?` +
    (feitas.length ? `\n\n${feitas.length === 1 ? "A série marcada hoje também será apagada." : `As ${feitas.length} séries marcadas hoje também serão apagadas.`}` : "") +
    (naFicha ? "\n\nEle também sai da ficha e não aparece mais nos próximos treinos." + (ex.extra ? "" : " O histórico de cargas dos treinos anteriores continua salvo.") : "");
  if (!confirm(msg)) return;
  // primeiro as séries, depois o exercício (a fila envia em ordem)
  feitas.forEach((x) => enfileirar({ tipo: "del", tab: "series_feitas", id: x.id }));
  // da ficha: só desativa (como na tela da ficha), para não perder o histórico de cargas
  if (naFicha && !ex.extra) enfileirar({ tipo: "upd", tab: "exercicios", id: ex.id, dados: { ativo: false } });
  else if (naFicha) enfileirar({ tipo: "del", tab: "exercicios", id: ex.id });
  D.feitas = D.feitas.filter((x) => x.exercicio_id !== ex.id);
  D.exs.splice(i, 1);
  D.avisos = D.avisos.filter((a) => a.exId !== ex.id);
  t.feitas = D.feitas;
  t.extras = (t.extras || []).filter((x) => x.id !== ex.id);
  if (t.descansoEx === ex.id) { t.descansoAte = null; t.descansoEx = null; }
  if (t.idx >= D.exs.length) t.idx = Math.max(0, D.exs.length - 1);
  if (naFicha) { const g = guardado(t.fichaId); if (g?.exs) { g.exs = g.exs.filter((x) => x.id !== ex.id); guardar(t.fichaId, g); } }
  salvarTreinoAtivo(t);
  fecharFolha(); desenharTreino();
  toast("Exercício apagado");
};

// "⋯" do exercício: como fazer, aparelho, músculo, histórico de carga, anotações e apagar (se foi adicionado à mão)
const botaoApagarExtra = (ex, i) =>
  `<button class="btn perigo blk" data-acao="apagarExtra" data-ex="${i}">${ico("lixo", 16)} Apagar exercício</button>`;
acoes.exMais = (el) => {
  const t = treinoAtivo(); const i = Number(el.dataset.ex); const ex = D.exs[i];
  if (ex.tipo === "cardio") {
    return abrirFolha(`<div class="entre"><h2>${h(ex.nome)}</h2><button class="ico" data-acao="fecharFolha" aria-label="Fechar">✕</button></div>
      ${campoNota(ex, i)}${botaoApagarExtra(ex, i)}`, ex.nome);
  }
  const opcao = t.opcoes[ex.id] || 1;
  const eq = D.eqs.find((e) => e.exercicio_id === ex.id && e.opcao === opcao);
  const fotoEq = eq?.foto_path ? D.urls?.[eq.foto_path] : null;
  const ms = musculosDe(ex.nome);
  const porSessao = new Map();
  [...D.hist.filter((x) => x.exercicio_id === ex.id)].reverse().forEach((x) => {
    const c = Number(x.carga) || 0, v = porSessao.get(x.sessao_id);
    if (!v) porSessao.set(x.sessao_id, { c, d: x.feita_em }); else if (c > v.c) v.c = c;
  });
  const pts = [...porSessao.values()].slice(-9);
  const maxHoje = Math.max(0, ...D.feitas.filter((x) => x.exercicio_id === ex.id).map((x) => Number(x.carga) || 0));
  if (maxHoje) pts.push({ c: maxHoje, d: new Date().toISOString() });
  abrirFolha(`<div class="entre"><h2>${h(ex.nome)}</h2><button class="ico" data-acao="fecharFolha" aria-label="Fechar">✕</button></div>
    <div class="ex-img-folha" data-acao="verImagem" data-nome="${h(ex.nome)}" ${fotoEq ? `data-src="${h(fotoEq)}"` : ""} role="button" aria-label="Ver imagem inteira">${fotoEq ? `<img src="${h(fotoEq)}" alt="Foto do aparelho">` : exImg(ex.nome, "grande")}<span class="lupa">Toque para ampliar</span></div>
    <div class="grade2">
      <button class="btn" data-acao="comoFazer" data-nome="${h(ex.nome)}">${ico("play", 16)} Como fazer</button>
      ${extraSemFicha(ex.id) ? `<a class="btn" href="https://www.youtube.com/results?search_query=${encodeURIComponent(ex.nome + " execução correta academia")}" target="_blank" rel="noopener">${ico("play", 16)} Vídeos</a>`
        : `<a class="btn" href="#/equip/${ex.id}">${ico("imagem", 16)} ${eq?.nome ? h(eq.nome.slice(0, 14)) : "Aparelho"}</a>`}</div>
    ${ms.length ? `<div class="musc-ex">${corpoSvg(Object.fromEntries(ms.map((m) => [m.grupo, 1])))}<div class="col" style="gap:6px"><span class="rot">Músculo trabalhado</span>
      <div class="linha" style="gap:6px;flex-wrap:wrap">${[...new Set(ms.map((m) => m.nome))].map((m) => `<span class="chip ac">${h(m)}</span>`).join("")}</div></div></div>` : ""}
    ${pts.length >= 2 ? `<div class="cartao"><div class="entre"><b>Histórico de carga</b><span class="mini mudo">maior carga por treino</span></div>
      ${grafico(pts.map((x) => x.c), pts.map((x) => new Date(x.d).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })))}</div>` : ""}
    ${campoNota(ex, i)}
    ${botaoApagarExtra(ex, i)}`, ex.nome);
};

// lista de todos os exercícios para pular para qualquer um
acoes.listaExs = () => {
  const t = treinoAtivo();
  const itens = D.exs.map((e, i) => {
    const op = t.opcoes[e.id] || 1;
    const eqx = D.eqs.find((x) => x.exercicio_id === e.id && x.opcao === op) || D.eqs.find((x) => x.exercicio_id === e.id && x.foto_path);
    const foto = eqx?.foto_path ? D.urls?.[eqx.foto_path] : null;
    const feitas = D.feitas.filter((x) => x.exercicio_id === e.id).length;
    const ok = feitas >= e.series;
    return `<button class="item lista-ex ${i === t.idx ? "at" : ""}" data-acao="irExLista" data-i="${i}">
      <span class="lista-ft">${foto ? `<img src="${h(foto)}" alt="">` : `<b>${i + 1}</b>`}</span>
      <span class="col" style="flex:1;gap:2px;min-width:0"><b>${h(e.nome)}</b><span class="mini mudo">${e.series} × ${h(e.reps)}${eqx?.nome ? " · " + h(eqx.nome) : ""}</span></span>
      <span class="chip ${ok ? "cheio" : feitas ? "ac" : ""}">${ok ? "✓ feito" : `${feitas}/${e.series}`}</span></button>`;
  }).join("");
  abrirFolha(`<div class="entre"><h2>Exercícios do treino</h2><button class="ico" data-acao="fecharFolha" aria-label="Fechar">✕</button></div>
    <p class="mini mudo" style="margin:0">Toque para ir direto a qualquer exercício.</p><div class="col" style="gap:8px">${itens}</div>`, "Exercícios do treino");
};
acoes.irExLista = (el) => { fecharFolha(); acoes.irEx(el); };
acoes.verFoto = (el) => {
  abrirFolha(`<div class="entre"><h2>${h(el.dataset.tit || "Equipamento")}</h2><button class="ico" data-acao="fecharFolha" aria-label="Fechar">✕</button></div>
    <img class="foto-cheia" src="${h(el.dataset.src)}" alt="Foto do equipamento">`, "Foto do equipamento");
};
// como fazer: explicação por IA (guardada para todos) + vídeos reais no YouTube
const dicasCache = {};
// imagem do exercício em tela cheia (inteira, sem cortar); toque em qualquer lugar fecha
acoes.verImagem = (el) => {
  const fotos = el.dataset.src ? [el.dataset.src] : fotosDe(el.dataset.nome || "");
  if (!fotos.length) return;
  document.querySelector(".visor")?.remove();
  const v = document.createElement("div");
  v.className = "visor"; v.setAttribute("role", "dialog"); v.setAttribute("aria-label", "Imagem do exercício");
  v.innerHTML = fotos.map((s, i) => `<img class="${fotos.length === 1 ? "so" : ""}" src="${h(s)}" alt="${fotos.length > 1 ? (i ? "Fim do movimento" : "Começo do movimento") : "Foto"}">`).join("")
    + `<span>${fotos.length > 1 ? "Começo e fim do movimento · " : ""}Toque para fechar</span>`;
  v.addEventListener("click", (e) => { e.stopPropagation(); v.remove(); });
  document.body.appendChild(v);
};
acoes.comoFazer = async (el) => {
  const nome = el.dataset.nome;
  const yt = `https://www.youtube.com/results?search_query=${encodeURIComponent(nome + " execução correta academia")}`;
  const temFoto = fotosDe(nome).length > 0;
  const corpo = abrirFolha(`<div class="entre"><h2>${h(nome)}</h2><button class="ico" data-acao="fecharFolha" aria-label="Fechar">✕</button></div>
    ${temFoto ? `<div class="ex-img-folha" data-acao="verImagem" data-nome="${h(nome)}" role="button" aria-label="Ver imagem inteira">${exImg(nome, "grande")}<span class="lupa">Toque para ampliar</span></div>` : ""}
    <a class="btn pri blk" href="${yt}" target="_blank" rel="noopener">${ico("play", 18)} Ver vídeos de como fazer</a>
    <div id="dicas" class="col" style="gap:12px"><div class="cartao"><span class="mudo peq">Preparando a explicação…</span><div class="barra"><div class="carregando-barra"></div></div></div></div>`, "Como fazer");
  const alvo = corpo.querySelector("#dicas");
  try {
    let r = dicasCache[nome];
    if (!r) {
      const { data, error } = await sb.functions.invoke("como-fazer", { body: { nome } });
      if (error) { let m = "Não consegui carregar a explicação"; try { m = (await error.context.json()).erro || m; } catch { /* */ } throw new Error(m); }
      r = dicasCache[nome] = data.resultado;
    }
    if (!document.body.contains(alvo)) return;
    if (r.desconhecido) { alvo.innerHTML = `<div class="cartao"><span class="peq mudo">Não reconheci esse nome de exercício. Use os vídeos acima.</span></div>`; return; }
    const lista = (xs, cls) => (xs || []).map((x, i) => `<li class="${cls}"><span>${cls === "passo" ? i + 1 : "✕"}</span><p>${h(x)}</p></li>`).join("");
    alvo.innerHTML = `
      ${r.musculos?.length ? `<div class="linha" style="gap:6px;flex-wrap:wrap">${r.musculos.map((m) => `<span class="chip ac">${h(m)}</span>`).join("")}</div>` : ""}
      <div class="cartao"><b>Passo a passo</b><ol class="passos">${lista(r.passos, "passo")}</ol></div>
      ${r.erros?.length ? `<div class="cartao"><b>Evite</b><ul class="passos">${lista(r.erros, "erro")}</ul></div>` : ""}
      ${r.dica ? `<div class="cartao ac-borda"><div class="linha" style="align-items:flex-start"><span class="ac">${ico("info", 18)}</span><span class="peq">${h(r.dica)}</span></div></div>` : ""}
      <span class="mini mudo">Explicação gerada por IA. Na dúvida, peça ajuda ao professor da academia.</span>`;
  } catch (e) {
    if (document.body.contains(alvo)) alvo.innerHTML = `<div class="cartao"><span class="peq lar">${h(e.message || "Não consegui carregar a explicação")}</span><span class="mini mudo">Os vídeos acima continuam funcionando.</span></div>`;
  }
};
let verAparelho = false;
acoes.midiaAba = (el) => { verAparelho = el.dataset.v === "1"; desenharTreino(); };
acoes.irEx = (el) => { document.getElementById(`ex-${el.dataset.i}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); };
acoes.maisSerie = async (el) => {
  const ex = D.exs[Number(el.dataset.ex)];
  ex.series += 1; desenharTreino();
};
acoes.feitoSerie = async (el) => {
  destravarAudio();
  const t = treinoAtivo();
  const iEx = Number(el.dataset.ex); t.idx = iEx;
  const ex = D.exs[iEx];
  const n = Number(el.dataset.n);
  const opcao = t.opcoes[ex.id] || 1;
  const ja = D.feitas.find((x) => x.exercicio_id === ex.id && x.numero === n);
  if (ja) { // desfazer
    enfileirar({ tipo: "del", tab: "series_feitas", id: ja.id });
    D.feitas = D.feitas.filter((x) => x.id !== ja.id);
    t.feitas = D.feitas; salvarTreinoAtivo(t);
    return desenharTreino();
  }
  const carga = num(document.getElementById(`kg-${iEx}-${n}`).value);
  const reps = num(document.getElementById(`rp-${iEx}-${n}`).value);
  const agora = new Date();
  const descanso = t.ultimaSerie ? Math.round((agora - new Date(t.ultimaSerie)) / 1000) : null;
  const linha = {
    id: idNovo(), sessao_id: t.sessaoId, exercicio_id: ex.id, exercicio_nome: ex.nome, equipamento_opcao: opcao, numero: n,
    carga, reps: reps === null ? null : Math.round(reps), descanso_seg: descanso && descanso < 1800 ? descanso : null, feita_em: agora.toISOString(),
  };
  enfileirar({ tipo: "ins", tab: "series_feitas", id: linha.id, dados: { ...linha, exercicio_id: extraSemFicha(ex.id) ? null : ex.id } });
  D.feitas.push(linha);
  t.feitas = D.feitas;
  t.ultimaSerie = agora.toISOString();
  const feitasEx = D.feitas.filter((x) => x.exercicio_id === ex.id).length;
  if (feitasEx < ex.series || t.idx + 1 < D.exs.length) {
    t.descansoAte = new Date(agora.getTime() + ex.descanso_seg * 1000).toISOString();
    t.descansoTotal = ex.descanso_seg;
    t.descansoEx = ex.id;
  } else t.descansoAte = null;
  salvarTreinoAtivo(t);

  // ---- recorde na hora: maior carga que já fez neste exercício ----
  const maxAntes = Math.max(0, ...D.hist.filter((x) => x.exercicio_id === ex.id).map((x) => Number(x.carga) || 0));
  const maxHoje = Math.max(0, ...D.feitas.filter((x) => x.exercicio_id === ex.id && x.id !== linha.id).map((x) => Number(x.carga) || 0));
  if (carga && maxAntes && carga > maxAntes && carga > maxHoje) comemorar("Novo recorde!", `${ex.nome}: ${kg(carga)} (antes ${kg(maxAntes)})`);

  // ---- avisos: acima ou abaixo da ficha ----
  const uv = ultimaVez(ex.id, opcao);
  const ref = ex.carga_prevista ?? uv.max;
  if (carga !== null && ref && carga > Number(ref) && !D.avisouAcima[ex.id]) {
    D.avisouAcima[ex.id] = true;
    D.avisos.push({ id: Math.random().toString(36).slice(2), exId: ex.id, tipo: "acima", n, carga,
      refTxt: ex.carga_prevista ? `A ficha previa ${kg(ex.carga_prevista)}` : `Seu máximo era ${kg(uv.max)}` });
  }
  if (carga !== null && ex.carga_prevista && carga < Number(ex.carga_prevista)) {
    D.avisos.push({ id: Math.random().toString(36).slice(2), exId: ex.id, tipo: "menosCarga", txt: `Série ${n} com ${kg(carga)} (ficha: ${kg(ex.carga_prevista)}).` });
  }
  const meta = metaReps(ex.reps);
  if (meta && reps !== null && reps < meta.min) {
    const anterior = D.feitas.find((x) => x.exercicio_id === ex.id && x.numero === n - 1);
    const seguidas = anterior && anterior.reps !== null && anterior.reps < meta.min;
    D.avisos.push({ id: Math.random().toString(36).slice(2), exId: ex.id, tipo: "abaixo",
      txt: `Série ${n} com ${reps} repetições (meta ${meta.min === meta.max ? meta.min : meta.min + "–" + meta.max}).` + (seguidas ? " Duas séries seguidas abaixo: vale baixar um pouco a carga." : "") });
  }
  desenharTreino();
  if (feitasEx === ex.series && iEx + 1 < D.exs.length) setTimeout(() => document.getElementById(`ex-${iEx + 1}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 350);
};
acoes.fecharAviso = (el) => { D.avisos = D.avisos.filter((a) => a.id !== el.dataset.id); desenharTreino(); };
acoes.novaCarga = async (el) => {
  const ex = D.exs[Number(el.dataset.ex)]; const carga = num(el.dataset.carga);
  enfileirar({ tipo: "upd", tab: "exercicios", id: ex.id, dados: { carga_prevista: carga } });
  ex.carga_prevista = carga;
  D.avisos = D.avisos.filter((a) => !(a.exId === ex.id && a.tipo === "acima"));
  toast(`Nova carga: ${kg(carga)}`); desenharTreino();
};
acoes.ajusteDescanso = (el) => {
  const t = treinoAtivo(); if (!t.descansoAte) return;
  t.descansoAte = new Date(new Date(t.descansoAte).getTime() + Number(el.dataset.s) * 1000).toISOString();
  t.descansoTotal = Math.max(15, (t.descansoTotal || 90) + Number(el.dataset.s));
  salvarTreinoAtivo(t); desenharTreino();
};
acoes.pularDescanso = () => { const t = treinoAtivo(); t.descansoAte = null; salvarTreinoAtivo(t); desenharTreino(); };
// cancela sem finalizar: apaga o treino e as séries marcadas (não conta no histórico)
acoes.cancelarTreino = () => {
  const t = treinoAtivo(); if (!t) return ir("#/hoje");
  const n = (t.feitas || []).length;
  if (!confirm(n ? `Cancelar este treino? As ${n} séries marcadas serão apagadas e ele não conta no histórico.` : "Cancelar este treino?")) return;
  enfileirar({ tipo: "del", tab: "sessoes", id: t.sessaoId });
  salvarTreinoAtivo(null); D = null;
  toast("Treino cancelado"); ir("#/hoje");
};
let finalizando = false;
acoes.finalizar = async () => {
  if (finalizando) return;          // toque duplo no botão
  finalizando = true;
  try { await finalizar(); } catch (e) { console.error(e); toast("Não deu para finalizar agora. Tente de novo."); } finally { finalizando = false; }
};
async function finalizar() {
  const t = treinoAtivo();
  if (!t) return ir("#/hoje");      // já tinha sido finalizado
  if (!D || D.sessaoId !== t.sessaoId) await carregar(t);
  if (!D.feitas.length) {
    if (!confirm("Nenhuma série marcada. Descartar este treino?")) return;
    enfileirar({ tipo: "del", tab: "sessoes", id: t.sessaoId });
    salvarTreinoAtivo(null); D = null; return ir("#/hoje");
  }
  const faltam = D.exs.map((e) => ({ e, n: D.feitas.filter((x) => x.exercicio_id === e.id).length })).filter((x) => x.n < x.e.series);
  if (faltam.length) {
    const lista = faltam.slice(0, 8).map((x) => `• ${x.e.nome} (${x.n} de ${x.e.series} séries)`).join("\n") + (faltam.length > 8 ? `\n… e mais ${faltam.length - 8}` : "");
    if (!confirm(`Falta${faltam.length > 1 ? "m" : ""} ${faltam.length} exercício${faltam.length > 1 ? "s" : ""}:\n\n${lista}\n\nTem certeza que deseja concluir mesmo assim?`)) return;
  }
  enfileirar({ tipo: "upd", tab: "sessoes", id: t.sessaoId, dados: { fim: new Date().toISOString() } });
  salvarTreinoAtivo(null); D = null;
  if (await enviar()) {
    toast("Sem internet: o treino ficou salvo no celular e vai ser enviado quando a internet voltar", 6000);
    return ir("#/hoje");
  }
  ir(`#/fim/${t.sessaoId}`);
}

// ---------- OPÇÕES DE EQUIPAMENTO ----------
let selEquip = {};
export async function telaEquipamento(exId) {
  const t = treinoAtivo();
  const emTreino = !!(t && D && D.exs.some((e) => e.id === exId));
  // durante o treino usa o que já está carregado (abre na hora e funciona sem internet)
  let ex, eqs, hist, urls = {};
  if (emTreino) {
    ex = D.exs.find((e) => e.id === exId);
    eqs = D.eqs.filter((e) => e.exercicio_id === exId);
    hist = D.hist.filter((x) => x.exercicio_id === exId);
    try { urls = { ...(D.urls || {}), ...(await fotoUrls(eqs.map((e) => e.foto_path).filter((p) => p && !D.urls?.[p]))) }; } catch { urls = D.urls || {}; }
  } else {
    ex = q(await sb.from("exercicios").select("*").eq("id", exId).single());
    eqs = q(await sb.from("equipamentos").select("*").eq("exercicio_id", exId));
    hist = q(await sb.from("series_feitas").select("equipamento_opcao, carga, feita_em").eq("exercicio_id", exId).order("feita_em", { ascending: false }).limit(200));
    urls = await fotoUrls(eqs.map((e) => e.foto_path));
  }
  const sel = selEquip[exId] || (emTreino ? t.opcoes[exId] : null) || 1;
  carregarMidia([ex.nome]).then((novo) => { if (novo) preencherMidia(); }).catch(() => {});
  const op = (n) => eqs.find((e) => e.opcao === n);
  const ultCarga = (n) => hist.find((x) => x.equipamento_opcao === n)?.carga ?? null;
  const at = op(sel);
  const voltar = emTreino ? "#/treino" : `#/ex/${exId}`;

  render(`<section class="tela">
    <div class="topo">${botaoVoltar(voltar)}<div class="tit"><h2>${h(ex.nome)}</h2><span class="mini mudo">${ex.series} × ${h(ex.reps)} · escolha o equipamento</span></div></div>
    ${at?.foto_path && urls[at.foto_path]
      ? `<div class="foto-g" data-acao="verImagem" data-src="${h(urls[at.foto_path])}" role="button" aria-label="Ver foto inteira"><img src="${urls[at.foto_path]}" alt="Foto do equipamento, opção ${sel}"><span class="chip cheio">Opção ${sel}</span></div>`
      : `<div class="ex-img-folha" data-acao="verImagem" data-nome="${h(ex.nome)}" role="button" aria-label="Ver imagem inteira">${exImg(ex.nome, "grande")}<span class="lupa">Toque para ampliar</span></div>
        <span class="mini mudo" style="margin-top:-8px">Imagem de exemplo do movimento. Tire uma foto do aparelho da sua academia para a opção ${sel}.</span>`}
    <div class="grade2"><button class="btn" data-acao="fotoEquip" data-ex="${exId}" data-op="${sel}" data-cam="1">${ico("camera", 18)} Tirar foto</button>
      <button class="btn" data-acao="fotoEquip" data-ex="${exId}" data-op="${sel}">${ico("imagem", 18)} Da galeria</button></div>
    <div class="cartao"><div class="entre"><span class="rot">Opção ${sel}</span><span class="peq">Última carga: <b class="ac">${kg(ultCarga(sel))}</b></span></div>
      <label class="campo">Nome do aparelho<input class="inp" value="${h(at?.nome || "")}" placeholder="Ex.: Polia alta, barra larga" data-muda="campoEquip" data-ex="${exId}" data-op="${sel}" data-campo="nome"></label>
      <label class="campo">Onde fica<input class="inp" value="${h(at?.local || "")}" placeholder="Ex.: Máquina 12, fundo da sala" data-muda="campoEquip" data-ex="${exId}" data-op="${sel}" data-campo="local"></label></div>
    <div class="grade3">${[1, 2, 3].map((n) => { const e = op(n); return `<button class="opc ${n === sel ? "at" : ""}" data-acao="selEquip" data-ex="${exId}" data-op="${n}" aria-label="Escolher opção ${n}">
      <span class="ft">${e?.foto_path && urls[e.foto_path] ? `<img src="${urls[e.foto_path]}" alt="">` : ico(e ? "imagem" : "mais", 22)}</span>
      <b class="mini ${n === sel ? "ac" : ""}">Opção ${n}</b><span class="mini mudo">${h(e?.nome || (e ? "Sem nome" : "Adicionar"))}</span>
      <span class="mini">${kg(ultCarga(n))}</span></button>`; }).join("")}</div>
    <div class="cartao tracejado"><div class="linha" style="align-items:flex-start"><span class="ac">${ico("info", 20)}</span>
      <span class="peq mudo">Cada opção guarda a <b style="color:var(--txt)">própria carga</b>: o mesmo peso na polia não pesa igual na máquina. Se o aparelho estiver ocupado, é só trocar.</span></div></div>
  </section>
  ${emTreino ? `<div class="rodape"><div><button class="btn pri" data-acao="usarEquip" data-ex="${exId}" data-op="${sel}">Usar opção ${sel} agora</button></div></div>` : ""}`);
}
acoes.selEquip = (el) => { selEquip[el.dataset.ex] = Number(el.dataset.op); telaEquipamento(el.dataset.ex); };
acoes.usarEquip = (el) => {
  const t = treinoAtivo(); t.opcoes[el.dataset.ex] = Number(el.dataset.op); salvarTreinoAtivo(t);
  delete selEquip[el.dataset.ex]; ir("#/treino");
};
async function salvarEquip(exId, opcao, campos) {
  const r = q(await sb.from("equipamentos").upsert({ exercicio_id: exId, opcao, ...campos }, { onConflict: "exercicio_id,opcao" }).select().single());
  if (D) { D.eqs = D.eqs.filter((e) => !(e.exercicio_id === exId && e.opcao === opcao)); D.eqs.push(r); }
  if (D && r.foto_path) D.urls = { ...(D.urls || {}), ...(await fotoUrls([r.foto_path])) };
  return r;
}
mudancas.campoEquip = async (el) => {
  await salvarEquip(el.dataset.ex, Number(el.dataset.op), { [el.dataset.campo]: el.value.trim() });
  toast("Salvo");
};
acoes.fotoEquip = async (el) => {
  const file = await escolherFoto({ camera: !!el.dataset.cam });
  if (!file) return;
  toast("Enviando foto…");
  const blob = await reduzir(file, 1280);
  const path = await enviarFoto(blob, "equipamentos");
  await salvarEquip(el.dataset.ex, Number(el.dataset.op), { foto_path: path });
  selEquip[el.dataset.ex] = Number(el.dataset.op);
  toast("Foto salva"); telaEquipamento(el.dataset.ex);
};

// ---------- TREINO CONCLUÍDO ----------
async function resumoSessao(id) {
  const s = q(await sb.from("sessoes").select("*").eq("id", id).single());
  const ser = q(await sb.from("series_feitas").select("*").eq("sessao_id", id).order("feita_em"));
  const volume = ser.reduce((a, x) => a + (Number(x.carga) || 0) * (Number(x.reps) || 0), 0);
  const ids = [...new Set(ser.map((x) => x.exercicio_id).filter(Boolean))];
  const antes = ids.length ? q(await sb.from("series_feitas").select("exercicio_id, carga").in("exercicio_id", ids).lt("feita_em", s.inicio)) : [];
  const recordes = [];
  ids.forEach((exId) => {
    const hoje = ser.filter((x) => x.exercicio_id === exId);
    const maxHoje = Math.max(...hoje.map((x) => Number(x.carga) || 0));
    const ant = antes.filter((x) => x.exercicio_id === exId).map((x) => Number(x.carga) || 0);
    if (ant.length && maxHoje > Math.max(...ant)) {
      const melhor = hoje.filter((x) => Number(x.carga) === maxHoje).sort((a, b) => (b.reps || 0) - (a.reps || 0))[0];
      recordes.push({ nome: melhor.exercicio_nome, carga: maxHoje, reps: melhor.reps, ganho: maxHoje - Math.max(...ant) });
    }
  });
  const desc = ser.filter((x) => x.descanso_seg).map((x) => x.descanso_seg);
  const descMedio = desc.length ? desc.reduce((a, b) => a + b, 0) / desc.length : null;
  return { s, ser, volume, recordes, descMedio };
}
export const volumeTxt = (v) => `${Math.round(Number(v) || 0).toLocaleString("pt-BR")} kg`;

export async function telaFim(id) {
  const { s, ser, volume, recordes, descMedio } = await resumoSessao(id);
  const foto = s.foto_path ? await fotoUrl(s.foto_path) : null;
  const hm = (d) => d ? new Date(d).toTimeString().slice(0, 5) : "";
  render(`<section class="tela">
    <div class="topo">${botaoVoltar("#/hoje")}<div class="tit"><span class="rot ac">Treino concluído</span></div></div>
    <div class="col" style="gap:6px"><h1>${h(s.ficha_nome || "Treino")}</h1>
      <span class="peq mudo">${new Date(s.inicio).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}</span></div>
    <div class="cartao" style="display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:end;gap:8px">
      <label class="col" style="gap:2px"><span class="mini mudo">Início</span><input class="inp num" style="font-size:20px;font-weight:700;padding:0 6px;min-width:0" type="time" value="${hm(s.inicio)}" data-muda="horaSessao" data-id="${s.id}" data-campo="inicio"></label>
      <span class="chip ac" style="margin-bottom:12px">${s.fim ? duracao(s.inicio, s.fim) : "—"}</span>
      <label class="col" style="gap:2px"><span class="mini mudo">Fim</span><input class="inp num" style="font-size:20px;font-weight:700;padding:0 6px;min-width:0" type="time" value="${hm(s.fim)}" data-muda="horaSessao" data-id="${s.id}" data-campo="fim"></label></div>
    <span class="mini mudo" style="margin-top:-8px">Marcados ao tocar em Iniciar e Finalizar. Toque no horário para corrigir.</span>
    <div class="grade3"><div class="stat"><span class="mini mudo">Séries</span><span class="v">${ser.length}</span></div>
      <div class="stat"><span class="mini mudo">Volume</span><span class="v">${volumeTxt(volume)}</span></div>
      <div class="stat"><span class="mini mudo">Recordes</span><span class="v ac">${recordes.length}</span></div></div>
    ${recordes.length ? `<div class="cartao">${recordes.map((r) => `<div class="entre"><span>${h(r.nome)}</span><b>${kg(r.carga)} <span class="ac">+${fmt(r.ganho)}</span></b></div>`).join("")}</div>` : ""}
    ${descMedio ? `<span class="peq mudo">Descanso médio entre séries: <b style="color:var(--txt)">${mmss(descMedio)}</b></span>` : ""}
    <div class="col"><h3>Foto do final do treino</h3>
      <button class="foto-fim" data-acao="fotoFim" data-id="${s.id}">${foto ? `<img src="${foto}" alt="Foto do final do treino">` : `${ico("camera", 40, 'style="color:var(--ac)"')}<b style="color:var(--txt)">Tirar foto ou escolher da galeria</b><span class="mini">Fica salva no histórico, mesmo sem publicar</span>`}</button>
      ${foto ? `<button class="btn peq" data-acao="fotoFim" data-id="${s.id}">${ico("camera", 16)} Trocar foto</button>` : ""}</div>
    <button class="btn perigo peq" data-acao="apagarSessao" data-id="${s.id}">${ico("lixo", 16)} Apagar este treino</button>
  </section>
  <div class="rodape"><div><a class="btn" href="#/hoje">Só salvar</a><a class="btn pri" href="#/publicar/${s.id}">${ico("share", 18)} Publicar</a></div></div>`);
  // comemoração só na primeira vez que esta tela abre para este treino
  let jaFesta = false;
  try { jaFesta = !!sessionStorage.getItem("festa-" + s.id); sessionStorage.setItem("festa-" + s.id, "1"); } catch { /* */ }
  if (!jaFesta && s.fim && Date.now() - new Date(s.fim) < 30 * 60000) {   // só logo depois de terminar (não ao abrir pelo histórico)
    if (recordes.length) comemorar(recordes.length === 1 ? "Novo recorde!" : `${recordes.length} recordes!`, recordes.map((r) => `${r.nome} ${kg(r.carga)}`).join(" · "));
    import("./conquistas.js").then((m) => m.checarConquistas(recordes.length ? 3800 : 0)).catch(() => {});
  }
}
mudancas.horaSessao = async (el) => {
  if (!el.value) return;
  const s = q(await sb.from("sessoes").select("inicio, fim").eq("id", el.dataset.id).single());
  const base = new Date(s.inicio);
  const [hh, mm] = el.value.split(":").map(Number);
  base.setHours(hh, mm, 0, 0);
  q(await sb.from("sessoes").update({ [el.dataset.campo]: base.toISOString() }).eq("id", el.dataset.id));
  toast("Horário corrigido"); telaFim(el.dataset.id);
};
acoes.fotoFim = async (el) => {
  const file = await escolherFoto();
  if (!file) return;
  toast("Enviando foto…");
  const path = await enviarFoto(await reduzir(file, 1600, 0.85), "treinos");
  q(await sb.from("sessoes").update({ foto_path: path }).eq("id", el.dataset.id));
  toast("Foto salva"); telaFim(el.dataset.id);
};
acoes.apagarSessao = async (el) => {
  if (!confirm("Apagar este treino do histórico?")) return;
  q(await sb.from("sessoes").delete().eq("id", el.dataset.id));
  toast("Treino apagado"); ir("#/hoje");
};

// ---------- PUBLICAR ----------
// Modelo de compartilhamento: arte de academia escura, logo no topo e foto na moldura verde-limão
// (a pessoa escolhe, arrasta e dá zoom), "TREINO CONCLUÍDO", nome do treino, duração · séries · exercícios e data.
let formato = "story";
let ultimaImagem = null;
let imagemStatus = null;   // sempre no formato story (status do WhatsApp)
const ajuste = {};          // posição/zoom da foto por treino: { z, dx, dy } (dx/dy em fração da área da foto)
let pub = null;             // o que está na tela: { id, r, img }
let layoutAtual = null;     // área da foto no último desenho (para arrastar e limitar)
const LIMA = "#B5FF00";
const ZAP_SVG = `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.2-.2Z"/></svg>`;

export async function telaPublicar(id) {
  if (formato !== "story" && formato !== "post") formato = "story";
  const r = await resumoSessao(id);
  const foto = r.s.foto_path ? await fotoUrl(r.s.foto_path) : null;
  let img = null;
  if (foto) { try { img = await carregarImagem(foto); } catch { /* foto indisponível */ } }
  pub = { id, r, img };
  const aj = ajuste[id] || (ajuste[id] = { z: 1, dx: 0, dy: 0 });
  render(`<section class="tela">
    <div class="topo">${botaoVoltar(`#/fim/${id}`)}<div class="tit"><h2>Compartilhar treino</h2></div></div>
    <div class="abas">${[["story", "Story"], ["post", "Post"]].map(([k, t]) => `<button class="${formato === k ? "at" : ""}" data-acao="formato" data-f="${k}" data-id="${id}">${t}</button>`).join("")}</div>
    <canvas id="cv" class="prev pub-prev" aria-label="Prévia da imagem. ${img ? "Arraste para posicionar a foto" : "Toque para escolher a foto"}"></canvas>
    <div class="pub-ctl">
      <button class="btn" data-acao="fotoPublicar" data-id="${id}">${ico("camera", 18)} ${img ? "Trocar foto" : "Escolher foto"}</button>
      ${img ? `<label class="pub-zoom"><span>Zoom</span><input id="zoomFoto" type="range" min="1" max="3" step="0.01" value="${aj.z}" aria-label="Zoom da foto"></label>
        <span class="mini mudo" style="text-align:center">Arraste a foto na prévia para posicionar · <button class="link" data-acao="resetFoto">centralizar</button></span>` : ""}
      <button class="btn blk zap" data-acao="statusZap">${ZAP_SVG} Postar no status do WhatsApp</button>
    </div>
  </section>
  <div class="rodape"><div><button class="btn" data-acao="salvarImg">Salvar imagem</button><button class="btn pri" data-acao="compartilhar">${ico("share", 18)} Compartilhar</button></div></div>`);
  try { await Promise.all([700, 800, 900].map((p) => document.fonts.load(`italic ${p} 100px Montserrat`))); await document.fonts.ready; } catch { /* usa a fonte reserva */ }
  await carregarArte();
  redesenhar();
  ligarAjusteFoto();
}
acoes.formato = (el) => { formato = el.dataset.f; telaPublicar(el.dataset.id); };
acoes.fotoPublicar = async (el) => {
  const file = await escolherFoto();
  if (!file) return;
  toast("Enviando foto…");
  const path = await enviarFoto(await reduzir(file, 1800, 0.88), "treinos");
  q(await sb.from("sessoes").update({ foto_path: path }).eq("id", el.dataset.id));
  ajuste[el.dataset.id] = { z: 1, dx: 0, dy: 0 };
  toast("Foto salva"); telaPublicar(el.dataset.id);
};
acoes.resetFoto = () => { if (!pub) return; ajuste[pub.id] = { z: 1, dx: 0, dy: 0 }; const z = document.getElementById("zoomFoto"); if (z) z.value = 1; redesenhar(); };

// arrastar a foto na prévia e zoom pelo controle (ou pinça com dois dedos)
function ligarAjusteFoto() {
  const cv = document.getElementById("cv"); if (!cv || !pub) return;
  if (!pub.img) { cv.onclick = () => document.querySelector('[data-acao="fotoPublicar"]')?.click(); return; }
  const aj = ajuste[pub.id];
  const z = document.getElementById("zoomFoto");
  if (z) z.oninput = () => { aj.z = Number(z.value); limitar(aj); redesenhar(); };
  const toques = new Map(); let dist0 = 0, z0 = 1;
  cv.style.touchAction = "none";
  cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); toques.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (toques.size === 2) { const [a, b] = [...toques.values()]; dist0 = Math.hypot(a.x - b.x, a.y - b.y); z0 = aj.z; } };
  cv.onpointermove = (e) => {
    const ant = toques.get(e.pointerId); if (!ant) return;
    const L = layoutAtual, esc = cv.width / cv.clientWidth; if (!L) return;
    if (toques.size === 1) { aj.dx += ((e.clientX - ant.x) * esc) / L.fw; aj.dy += ((e.clientY - ant.y) * esc) / L.fh; }
    toques.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (toques.size === 2) { const [a, b] = [...toques.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (dist0) aj.z = Math.min(3, Math.max(1, z0 * d / dist0)); if (z) z.value = aj.z; }
    limitar(aj); redesenhar();
  };
  const fim = (e) => { toques.delete(e.pointerId); if (toques.size < 2) dist0 = 0; guardarImagem(); };
  cv.onpointerup = fim; cv.onpointercancel = fim;
  if (z) z.onchange = guardarImagem;
}
// a foto nunca deixa buraco na área: o deslocamento fica dentro da sobra da imagem
function limitar(aj) {
  const cv = document.getElementById("cv"); if (!cv || !pub?.img) return;
  const L = layoutAtual, img = pub.img; if (!L) return;
  const esc = Math.max(L.fw / img.width, L.fh / img.height) * aj.z;
  const sx = Math.max(0, (img.width * esc - L.fw) / 2) / L.fw, sy = Math.max(0, (img.height * esc - L.fh) / 2) / L.fh;
  aj.dx = Math.min(sx, Math.max(-sx, aj.dx)); aj.dy = Math.min(sy, Math.max(-sy, aj.dy));
}

// ---------- arte "Treino concluído": fundo com o casal, moldura da foto e cartões em verde-limão ----------
// posições em pixels da arte original (1088 × 1445); ARTE diz como ela entra em cada formato
// posições em pixels da arte original (1088 × 1445): ARTE diz como ela entra em cada formato;
// moldura e brilho já vêm em pixels da imagem final (no story a moldura é mais alta, para a foto ficar em pé)
const ARTE = { post: {"s": 0.93426, "ox": 32, "oy": 0, "moldura": [217, 181, 858, 669], "brilho": [189, 154]}, story: {"s": 0.99265, "ox": 0, "oy": 376, "moldura": [197, 289, 878, 1087], "brilho": [169, 262]} };
const MONT = "Montserrat, 'Barlow Condensed', sans-serif";
const PRATA = [[0, "#ffffff"], [0.6, "#f4f5f6"], [1, "#d9dcdf"]];
const VERDE = [[0, "#e1ff78"], [0.5, "#b5ff00"], [1, "#78c800"]];
const ROTULO = [[0, "#d7dadc"], [1, "#afb4b9"]];
const arte = {}, arteP = {};
const carregarArte = () => Promise.all(["pub-post.jpg", "pub-story.jpg", "pub-brilho-post.png", "pub-brilho-story.png"].map((n) =>
  arteP[n] || (arteP[n] = carregarImagem(n).then((i) => (arte[n] = i), () => { delete arteP[n]; return null; }))));

// texto em itálico pesado com degradê (prata ou verde), sombra e brilho opcional
function textoArte(c, txt, x, y, tam, peso, cores, { alinh = "center", sombra = true, brilho = null } = {}) {
  c.save();
  c.font = `italic ${peso} ${tam}px ${MONT}`; c.textAlign = alinh; c.textBaseline = "middle";
  const g = c.createLinearGradient(0, y - tam * 0.5, 0, y + tam * 0.5);
  cores.forEach(([p, cor]) => g.addColorStop(p, cor));
  if (brilho) { c.shadowColor = brilho; c.shadowBlur = tam * 0.35; }
  else if (sombra) { c.shadowColor = "rgba(0,0,0,.85)"; c.shadowBlur = tam * 0.22; c.shadowOffsetX = -tam * 0.04; c.shadowOffsetY = tam * 0.08; }
  c.fillStyle = g; c.fillText(txt, x, y);
  const w = c.measureText(txt).width;
  c.restore();
  return w;
}
// título em até 2 linhas; o final ("E BRAÇOS") sai em verde
function tituloArte(c, nome, cx, cy, larguraMax, tam0, tamMin) {
  const pal = nome.split(/\s+/).filter(Boolean);
  let iv = pal.lastIndexOf("E"); if (iv <= 0) iv = pal.length > 1 ? pal.length - 1 : 1;   // uma palavra só: fica toda prata
  const itens = pal.map((p, i) => ({ p, verde: i >= iv }));
  for (let t = tam0; t >= tamMin; t -= 4) {
    c.font = `italic 900 ${t}px ${MONT}`;
    const larg = (ls) => c.measureText(ls.map((x) => x.p).join(" ")).width;
    const linhas = []; let l = [];
    for (const it of itens) { if (l.length && larg([...l, it]) > larguraMax) { linhas.push(l); l = [it]; } else l.push(it); }
    if (l.length) linhas.push(l);
    if (linhas.length > 2 && t > tamMin) continue;
    const alt = t * 1.08, y0 = cy - ((linhas.length - 1) * alt) / 2;
    linhas.forEach((ln, li) => {
      const esp = c.measureText(" ").width;
      let x = cx - larg(ln) / 2;
      // junta palavras seguidas da mesma cor
      const grupos = []; ln.forEach((it) => { const u = grupos[grupos.length - 1]; if (u && u.verde === it.verde) u.p += " " + it.p; else grupos.push({ ...it }); });
      grupos.forEach((gr) => {
        const w = textoArte(c, gr.p, x, y0 + li * alt, t, 900, gr.verde ? VERDE : PRATA, { alinh: "left", brilho: gr.verde ? "rgba(181,255,0,.55)" : null });
        x += w + esp;
      });
    });
    return;
  }
}
function cameraArte(c, cx, cy, u) {
  c.save(); c.strokeStyle = LIMA; c.fillStyle = LIMA; c.lineWidth = u * 0.09;
  roundRect(c, cx - u, cy - u * 0.62, u * 2, u * 1.34, u * 0.27); c.stroke();
  roundRect(c, cx - u * 0.42, cy - u * 0.9, u * 0.84, u * 0.32, u * 0.1); c.fill();
  c.beginPath(); c.arc(cx, cy + u * 0.05, u * 0.44, 0, Math.PI * 2); c.stroke();
  c.restore();
}
function pintarPublicacao(c, W, H, { s, ser, recordes }, img, aj, previa) {
  const story = H > 1500, A = ARTE[story ? "story" : "post"];
  const X = (x) => A.ox + x * A.s, Y = (y) => A.oy + y * A.s, T = (v) => v * A.s;
  // fundo
  const fundo = arte[story ? "pub-story.jpg" : "pub-post.jpg"];
  if (fundo) c.drawImage(fundo, 0, 0, W, H); else { c.fillStyle = "#050505"; c.fillRect(0, 0, W, H); }

  // foto dentro da moldura reta, inteira (sem cantos cortados)
  const [mx0, my0, mx1, my1] = A.moldura;
  const fx = mx0, fy = my0, fw = mx1 - mx0, fh = my1 - my0;
  const caminho = () => roundRect(c, fx, fy, fw, fh, T(28));
  if (img) {
    c.save(); caminho(); c.clip();
    const esc = Math.max(fw / img.width, fh / img.height) * (aj?.z || 1);
    const w = img.width * esc, hh = img.height * esc;
    c.drawImage(img, fx + (fw - w) / 2 + (aj?.dx || 0) * fw, fy + (fh - hh) / 2 + (aj?.dy || 0) * fh, w, hh);
    c.restore();
    // o brilho verde da moldura passa por cima da borda da foto
    const br = arte[story ? "pub-brilho-story.png" : "pub-brilho-post.png"];
    if (br) { c.save(); c.globalCompositeOperation = "lighten"; c.drawImage(br, A.brilho[0], A.brilho[1]); c.restore(); }
  } else if (previa) {
    const cx = fx + fw / 2, cy = fy + fh / 2;
    cameraArte(c, cx, cy - T(40), T(95));
    textoArte(c, "TOQUE PARA ESCOLHER", cx, cy + T(100), T(30), 800, PRATA, { sombra: false });
    textoArte(c, "A FOTO DO TREINO", cx, cy + T(140), T(30), 800, PRATA, { sombra: false });
  }

  // TREINO CONCLUÍDO
  const wT = textoArte(c, "TREINO ", X(388), Y(786), T(44), 800, PRATA, { alinh: "left", sombra: false });
  textoArte(c, "CONCLUÍDO", X(388) + wT, Y(786), T(44), 800, VERDE, { alinh: "left", sombra: false });
  // nome do treino
  const nome = (gruposTreinados(ser) || (s.ficha_nome || "Treino").replace(/^Treino\s+\S+\s*·?\s*/, "").replace(/^Treino\s+\d+\s*[–-]\s*/, "") || "Treino")
    .replace(/\s*\+\s*/g, " e ").toUpperCase();
  tituloArte(c, nome, X(568), Y(942), T(720), T(90), T(52));

  // três cartões: duração, séries e exercícios
  const nEx = new Set(ser.map((x) => x.exercicio_id || x.exercicio_nome)).size;
  const dur = s.fim ? duracao(s.inicio, s.fim) : "—";
  [[305, dur, "DURAÇÃO"], [557, String(ser.length), "SÉRIES"], [797, String(nEx), "EXERCÍCIOS"]].forEach(([cx, v, rot]) => {
    const mm = /^(\d+) min$/.exec(v);
    if (mm) {
      c.font = `italic 900 ${T(72)}px ${MONT}`; const a = c.measureText(mm[1]).width;
      c.font = `italic 800 ${T(40)}px ${MONT}`; const b = c.measureText("min").width;
      const x0 = X(cx) - (a + b + T(4)) / 2;
      textoArte(c, mm[1], x0, Y(1182), T(72), 900, PRATA, { alinh: "left" });
      textoArte(c, "min", x0 + a + T(4), Y(1191), T(40), 800, PRATA, { alinh: "left" });
    } else {
      let t = T(72); c.font = `italic 900 ${t}px ${MONT}`;
      while (c.measureText(v).width > T(230) && t > T(40)) { t -= 2; c.font = `italic 900 ${t}px ${MONT}`; }
      textoArte(c, v, X(cx), Y(1182), t, 900, PRATA);
    }
    textoArte(c, rot, X(cx), Y(1237), T(26), 700, ROTULO, { sombra: false });
  });
  // data
  textoArte(c, new Date(s.inicio).toLocaleDateString("pt-BR"), X(825), Y(1340), T(40), 800, PRATA, { sombra: false });

  // recorde e cardio (quando tem): linhas curtas no canto de baixo, à esquerda da data
  const linhas = [];
  if (recordes.length) {
    const r0 = recordes[0];
    linhas.push(`🏆 ${recordes.length > 1 ? recordes.length + " RECORDES · " : "RECORDE · "}${r0.nome} ${fmt(r0.carga)} kg${recordes.length > 1 ? "  +" + (recordes.length - 1) : ""}`);
  }
  const cardio = new Map();
  ser.filter((x) => x.tempo_seg || x.distancia_km || x.andares).forEach((x) => {
    const v = cardio.get(x.exercicio_nome) || { t: 0, d: 0, a: 0 };
    v.t += Number(x.tempo_seg) || 0; v.d += Number(x.distancia_km) || 0; v.a += Number(x.andares) || 0;
    cardio.set(x.exercicio_nome, v);
  });
  if (cardio.size) {
    const [n, v] = [...cardio.entries()][0];
    linhas.push(`${emojiCardio(n)} ${n}${v.d ? " " + fmt(v.d) + " km" : v.a ? " " + v.a + " andares" : ""}${v.t ? " · " + Math.round(v.t / 60) + " min" : ""}${cardio.size > 1 ? "  +" + (cardio.size - 1) : ""}`);
  }
  linhas.slice(0, 2).forEach((ln, i) => {
    let t = T(26); c.font = `italic 800 ${t}px ${MONT}`;
    while (c.measureText(ln).width > T(530) && t > T(16)) { t -= 1; c.font = `italic 800 ${t}px ${MONT}`; }
    textoArte(c, ln, X(40), Y(1340 - i * 44), t, 800, i === 0 && recordes.length ? VERDE : PRATA, { alinh: "left" });
  });
  return { fx, fy, fw, fh };
}
// grupos trabalhados nas séries feitas, do mais para o menos. Ex.: "Peito, Ombro e Braço"
function gruposTreinados(ser) {
  const cont = {};
  ser.forEach((x) => {
    let g = grupoDe(x.exercicio_nome || "");
    if (g === "Outros") return;
    if (g === "Pernas") g = "Perna";
    cont[g] = (cont[g] || 0) + 1;
  });
  const gs = Object.keys(cont).sort((a, b) => cont[b] - cont[a]).slice(0, 4);
  return gs.length <= 1 ? gs[0] || "" : gs.slice(0, -1).join(", ") + " e " + gs[gs.length - 1];
}
// desenha a prévia (com "toque para escolher" se faltar foto) e guarda a imagem limpa para salvar/compartilhar
function redesenhar() {
  const cv = document.getElementById("cv"); if (!cv || !pub) return;
  const W = 1080, H = formato === "story" ? 1920 : 1350;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  layoutAtual = pintarPublicacao(cv.getContext("2d"), W, H, pub.r, pub.img, ajuste[pub.id], true);
  clearTimeout(redesenhar.t); redesenhar.t = setTimeout(guardarImagem, 250);
}
function guardarImagem() {
  if (!pub) return;
  const W = 1080, H = formato === "story" ? 1920 : 1350;
  const off = document.createElement("canvas"); off.width = W; off.height = H;
  pintarPublicacao(off.getContext("2d"), W, H, pub.r, pub.img, ajuste[pub.id], false);
  off.toBlob((b) => { if (b) ultimaImagem = b; }, "image/png");
  // versão em pé para o status do WhatsApp (JPEG: o WhatsApp aceita melhor e fica mais leve)
  const st = document.createElement("canvas"); st.width = 1080; st.height = 1920;
  pintarPublicacao(st.getContext("2d"), 1080, 1920, pub.r, pub.img, ajuste[pub.id], false);
  st.toBlob((b) => { if (b) imagemStatus = b; }, "image/jpeg", 0.92);
}

export function definirImagem(b) { ultimaImagem = b; }
export function roundRect(c, x, y, w, hh, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + hh, r); c.arcTo(x + w, y + hh, x, y + hh, r); c.arcTo(x, y + hh, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

acoes.compartilhar = async () => {
  if (!ultimaImagem) return toast("A imagem ainda está sendo montada");
  const png = ultimaImagem.type === "image/png";
  const arq = new File([ultimaImagem], png ? "meu-treino.png" : "meu-treino.jpg", { type: ultimaImagem.type || "image/jpeg" });
  if (navigator.canShare && navigator.canShare({ files: [arq] })) {
    try { await navigator.share({ files: [arq], title: "Meu Treino" }); } catch { /* cancelado */ }
  } else acoes.salvarImg();
};
// Status do WhatsApp: abre o compartilhar do celular com a imagem em pé; lá a pessoa escolhe WhatsApp → Meu status.
// (o WhatsApp não deixa um site publicar no status sozinho; o caminho é esse menu do próprio celular)
acoes.statusZap = async () => {
  if (!imagemStatus) return toast("A imagem ainda está sendo montada");
  const arq = new File([imagemStatus], "treino-status.jpg", { type: "image/jpeg" });
  if (navigator.canShare && navigator.canShare({ files: [arq] })) {
    toast("Escolha WhatsApp e depois “Meu status”", 4000);
    try { await navigator.share({ files: [arq] }); } catch { /* cancelado */ }
  } else {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(imagemStatus); a.download = "treino-status.jpg"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("Imagem salva. No WhatsApp, abra Status e escolha essa imagem", 5000);
  }
};
acoes.salvarImg = () => {
  if (!ultimaImagem) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(ultimaImagem); a.download = ultimaImagem.type === "image/png" ? "meu-treino.png" : "meu-treino.jpg"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};
