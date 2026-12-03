(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const ico = id => `<svg class="ico"><use href="#i-${id}"/></svg>`;

  const GALPOES = {
    "01": { nome: "Galpão 01", fase: "Crescimento", aves: "18.500" },
    "02": { nome: "Galpão 02", fase: "Terminação", aves: "22.000" },
    "03": { nome: "Galpão 03", fase: "Matriz / Postura", aves: "14.200" }
  };
  const estado = {
    "01": { galpao: "01", temperatura: 28.5, umidade: 68, luminosidade: 450, nivel_agua: 76 },
    "02": { galpao: "02", temperatura: 30.1, umidade: 64, luminosidade: 510, nivel_agua: 52 },
    "03": { galpao: "03", temperatura: 26.8, umidade: 71, luminosidade: 390, nivel_agua: 88 }
  };
  const historico = {};
  Object.keys(GALPOES).forEach(k => historico[k] = { l: ["agora"], t: [estado[k].temperatura], u: [estado[k].umidade] });

  const atuadores = { ventilador_01: false, iluminacao_01: false, abastecimento_01: false, cortina_01: false };
  const EQUIP = [
    ["ventilador_01", "Exaustores e ventilação", "fan", "Ligado", "Desligado"],
    ["iluminacao_01", "Iluminação da galeria", "bulb", "Ligada", "Desligada"],
    ["abastecimento_01", "Bomba de abastecimento", "pump", "Ligada", "Desligada"],
    ["cortina_01", "Cortinas laterais", "blinds", "Abertas", "Fechadas"]
  ];
  // min/max da escala, faixa ideal [de, até] e tipo de alerta
  const SENSORES = [
    { k: "temperatura", nome: "Temperatura interna", ic: "temp", un: "°C", min: 15, max: 40, ideal: [24, 32], dec: 1 },
    { k: "umidade", nome: "Umidade relativa", ic: "drop", un: "%", min: 30, max: 100, ideal: [50, 75] },
    { k: "luminosidade", nome: "Luminosidade", ic: "sun", un: "lux", min: 0, max: 1000, ideal: [100, 850] },
    { k: "nivel_agua", nome: "Reservatório de água", ic: "water", un: "%", min: 0, max: 100, critico: [0, 25] }
  ];

  let atual = "01", auto = true;

  /* ---------- Render inicial ---------- */
  $("#sensores").innerHTML = SENSORES.map(s => `
    <article class="card s" id="s_${s.k}">
      <div class="h"><span>${s.nome}</span>${ico(s.ic)}</div>
      <div class="v"><span id="v_${s.k}">–</span><small>${s.un}</small></div>
      <div class="track">${zona(s.ideal, s)}${zona(s.critico, s, "bad")}<span class="mark" id="m_${s.k}"></span></div>
      <div class="scale"><span>${s.min}</span><span>${s.max}</span></div>
      <p class="st" id="t_${s.k}"></p>
    </article>`).join("");
  function zona(z, s, c = "") {
    if (!z) return "";
    const p = v => (v - s.min) / (s.max - s.min) * 100;
    return `<span class="zone ${c}" style="left:${p(z[0])}%;width:${p(z[1]) - p(z[0])}%"></span>`;
  }

  $("#atuadores").innerHTML = EQUIP.map(([id, nome, ic]) => `
    <div class="act" id="a_${id}">
      <span class="ic">${ico(ic)}</span>
      <div><b>${nome}</b><small>${id}</small></div>
      <span class="sr" id="l_${id}"></span>
      <button class="sw" role="switch" aria-checked="false" aria-label="${nome}" data-id="${id}"></button>
    </div>`).join("");

  $("#listaGalpoes").innerHTML = Object.entries(GALPOES).map(([k, g]) => `
    <li><button class="house" data-g="${k}" aria-pressed="${k === atual}">
      <b>${g.nome}</b><span class="t"><i class="dot" id="d_${k}"></i><span id="ht_${k}"></span></span>
      <span>${g.fase} · ${g.aves} aves</span></button></li>`).join("");

  /* ---------- Gráfico ---------- */
  const eixo = (pos, cor, min, max) => ({ position: pos, min, max, ticks: { color: cor }, grid: { color: pos === "left" ? "#e6ece8" : "transparent" } });
  const grafico = new Chart($("#grafico"), {
    type: "line",
    data: { labels: [], datasets: [
      { label: "Temperatura (°C)", data: [], borderColor: "#d9822b", backgroundColor: "#d9822b22", yAxisID: "y", tension: .35, fill: true, pointRadius: 2 },
      { label: "Umidade (%)", data: [], borderColor: "#1f7a5a", yAxisID: "y1", tension: .35, pointRadius: 2 }
    ] },
    options: {
      responsive: true, maintainAspectRatio: false, animation: { duration: 400 },
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { position: "bottom", labels: { usePointStyle: true, color: "#33433c" } } },
      scales: { x: { ticks: { color: "#5a6a62", maxTicksLimit: 6 }, grid: { display: false } }, y: eixo("left", "#b0691d", 20, 40), y1: eixo("right", "#1f7a5a", 30, 100) }
    }
  });
  function carregarGrafico() {
    const h = historico[atual];
    grafico.data.labels = [...h.l]; grafico.data.datasets[0].data = [...h.t]; grafico.data.datasets[1].data = [...h.u];
    grafico.update();
  }

  /* ---------- Console ---------- */
  function log(txt, tipo = "") {
    const li = document.createElement("li");
    if (tipo) li.className = tipo;
    li.innerHTML = `<time>${new Date().toLocaleTimeString("pt-BR")}</time>`;
    li.append(txt);
    const el = $("#log"); el.append(li);
    while (el.children.length > 200) el.firstChild.remove();
    el.scrollTop = el.scrollHeight;
  }

  /* ---------- Atualização de interface ---------- */
  function pintarAtuadores() {
    EQUIP.forEach(([id, , , on, off]) => {
      const ativo = atuadores[id];
      $(`#a_${id}`).classList.toggle("on", ativo);
      $(`#a_${id} .sw`).setAttribute("aria-checked", ativo);
      $(`#l_${id}`).textContent = ativo ? on : off;
    });
  }
  function pintarModo() {
    document.querySelectorAll("[data-modo]").forEach(b => b.setAttribute("aria-checked", (b.dataset.modo === "auto") === auto));
  }
  function pintarCabecalho() {
    const g = GALPOES[atual];
    $("#tituloGalpao").textContent = g.nome;
    $("#subGalpao").textContent = `${g.fase} · ${g.aves} aves`;
    document.querySelectorAll(".house").forEach(b => b.setAttribute("aria-pressed", b.dataset.g === atual));
  }
  function pintarSidebar() {
    Object.keys(GALPOES).forEach(k => {
      const e = estado[k], ruim = e.temperatura > 32 || e.nivel_agua < 25;
      $(`#ht_${k}`).textContent = `${e.temperatura.toFixed(1)} °C`;
      $(`#d_${k}`).classList.toggle("bad", ruim);
    });
  }
  function pintarSensores(d) {
    const msg = {
      temperatura: d.temperatura > 32 ? ["Acima do limite seguro (32 °C)", 1] : d.temperatura < 24 ? ["Abaixo da faixa ideal", 1] : ["Faixa ideal (24 °C – 32 °C)"],
      umidade: d.umidade > 75 || d.umidade < 50 ? ["Fora da faixa ideal (50 – 75 %)", 1] : ["Faixa ideal (50 – 75 %)"],
      luminosidade: [atuadores.iluminacao_01 ? "Fotoperíodo ativo" : "Iluminação artificial desligada"],
      nivel_agua: d.nivel_agua < 25 ? ["Nível crítico, abastecer", 1] : ["Nível operacional normal"]
    };
    SENSORES.forEach(s => {
      const v = d[s.k], p = Math.min(100, Math.max(0, (v - s.min) / (s.max - s.min) * 100));
      $(`#v_${s.k}`).textContent = s.dec ? v.toFixed(s.dec) : v;
      $(`#m_${s.k}`).style.left = p + "%";
      const [t, ruim] = msg[s.k];
      $(`#t_${s.k}`).textContent = t;
      $(`#t_${s.k}`).classList.toggle("bad", !!ruim);
      $(`#s_${s.k}`).classList.toggle("bad", !!ruim && (s.k === "temperatura" || s.k === "nivel_agua"));
    });
  }

  /* ---------- Ações ---------- */
  function acionar(id, forcar = null) {
    if (forcar === null && auto) { auto = false; pintarModo(); }
    atuadores[id] = forcar !== null ? forcar : !atuadores[id];
    pintarAtuadores();
    const r = AgroSenseIoTService.enviarComandoAtuador(atual, id, atuadores[id]);
    log(`${r.mensagemTexto} | JSON -> ${JSON.stringify(r.payload)}`, "c");
  }

  function ciclo() {
    const pacote = AgroSenseIoTService.gerarTelemetriaFicticia(estado[atual], atuadores);
    const d = pacote.payload;
    estado[atual] = d;
    pintarSensores(d); pintarSidebar();

    const quente = d.temperatura > 32, seca = d.nivel_agua < 25, alerta = $("#alerta");
    alerta.classList.toggle("on", quente || seca);
    if (quente || seca) {
      $("#textoAlerta").textContent = quente
        ? `${GALPOES[atual].nome} atingiu ${d.temperatura} °C (limite: 32,0 °C). Ventilação de emergência recomendada.`
        : `Reservatório do ${GALPOES[atual].nome} em ${d.nivel_agua}%. Abastecimento necessário.`;
      if (auto && quente && !atuadores.ventilador_01) {
        log(`ALERTA: temperatura elevada (${d.temperatura} °C). Acionando ventilação e cortinas.`, "a");
        acionar("ventilador_01", true); acionar("cortina_01", true);
      }
    }

    const h = historico[atual];
    h.l.push(new Date().toLocaleTimeString("pt-BR", { minute: "2-digit", second: "2-digit" })); h.t.push(d.temperatura); h.u.push(d.umidade);
    if (h.l.length > 12) { h.l.shift(); h.t.shift(); h.u.shift(); }
    carregarGrafico();
    log(`TELEMETRIA [${pacote.topico}] ${JSON.stringify(d)}`, "s");
  }

  $("#atuadores").addEventListener("click", e => { const b = e.target.closest(".sw"); if (b) acionar(b.dataset.id); });
  $("#listaGalpoes").addEventListener("click", e => {
    const b = e.target.closest(".house"); if (!b || b.dataset.g === atual) return;
    atual = b.dataset.g; pintarCabecalho(); carregarGrafico(); pintarSensores(estado[atual]);
    log(`[PAINEL] Visualizando ${GALPOES[atual].nome}`);
  });
  document.querySelector(".seg").addEventListener("click", e => {
    const b = e.target.closest("[data-modo]"); if (!b) return;
    auto = b.dataset.modo === "auto"; pintarModo();
    log(auto ? "[AUTOMACAO] Modo automático reativado. Regras ambientais em vigor." : "[AUTOMACAO] Modo manual selecionado pelo operador.");
  });
  $("#btnPico").addEventListener("click", () => {
    estado[atual].temperatura = 35.2;
    log(`[SIMULACAO] Pico térmico injetado no ${GALPOES[atual].nome}: 35.2 °C`, "a");
    ciclo();
  });
  $("#btnLimpar").addEventListener("click", () => { $("#log").innerHTML = ""; });

  /* ---------- Início ---------- */
  log("[SISTEMA] AgroSenseIoTService inicializado em modo simulação.", "s");
  pintarAtuadores(); pintarModo(); pintarSidebar(); pintarSensores(estado[atual]); carregarGrafico();
  setInterval(ciclo, 3000);
})();
