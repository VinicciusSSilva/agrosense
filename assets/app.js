(() => {
  "use strict";
  const IoT = AgroSenseIoTService;
  const $ = (s, r = document) => r.querySelector(s);
  const ico = id => `<svg class="ico"><use href="#i-${id}"/></svg>`;

  const GALPOES = {
    "01": { nome: "Galpão 01", fase: "Crescimento", aves: "18.500" },
    "02": { nome: "Galpão 02", fase: "Terminação", aves: "22.000" },
    "03": { nome: "Galpão 03", fase: "Matriz / Postura", aves: "14.200" }
  };
  // Limites ilustrativos da demonstração (não constituem recomendação zootécnica)
  const LIM = { tempAlerta: 32, tempDesliga: 30, aguaCritica: 25, aguaFecha: 60, umidMin: 50, umidMax: 75 };
  const BASE = {
    "01": { galpao: "01", temperatura: 28.5, umidade: 68, luminosidade: 450, nivel_agua: 76 },
    "02": { galpao: "02", temperatura: 30.1, umidade: 64, luminosidade: 510, nivel_agua: 52 },
    "03": { galpao: "03", temperatura: 26.8, umidade: 71, luminosidade: 390, nivel_agua: 88 }
  };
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

  const hora = ts => new Date(ts).toLocaleTimeString("pt-BR");
  const avaliar = d => ({
    temp: d.temperatura > LIM.tempAlerta,
    agua: d.nivel_agua < LIM.aguaCritica,
    umid: d.umidade < LIM.umidMin || d.umidade > LIM.umidMax
  });

  /* ---------- Estado por galpão (restaurado do histórico salvo) ---------- */
  const estado = {}, historico = {}, atuadores = {}, modo = {}, alertas = {};
  const salvo = IoT.lerEstadoAtuadores();
  Object.keys(GALPOES).forEach(g => {
    const leituras = IoT.lerLeituras(g), ult = leituras[leituras.length - 1];
    estado[g] = ult ? { galpao: g, temperatura: ult.t, umidade: ult.u, luminosidade: ult.l, nivel_agua: ult.a } : Object.assign({}, BASE[g]);
    const rec = leituras.slice(-12);
    historico[g] = rec.length
      ? { l: rec.map(p => hora(p.ts)), t: rec.map(p => p.t), u: rec.map(p => p.u) }
      : { l: ["agora"], t: [estado[g].temperatura], u: [estado[g].umidade] };
    atuadores[g] = Object.assign({ ventilador_01: false, iluminacao_01: false, abastecimento_01: false, cortina_01: false },
      (salvo.atuadores && salvo.atuadores[g]) || {});
    modo[g] = salvo.modo && salvo.modo[g] === "manual" ? "manual" : "auto";
    alertas[g] = avaliar(estado[g]);
  });
  const salvarEstado = () => IoT.salvarEstadoAtuadores({ atuadores, modo });

  let atual = "01";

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
      const ativo = atuadores[atual][id];
      $(`#a_${id}`).classList.toggle("on", ativo);
      $(`#a_${id} .sw`).setAttribute("aria-checked", ativo);
      $(`#l_${id}`).textContent = ativo ? on : off;
    });
  }
  function pintarModo() {
    const auto = modo[atual] === "auto";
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
      const e = estado[k], ruim = e.temperatura > LIM.tempAlerta || e.nivel_agua < LIM.aguaCritica;
      $(`#ht_${k}`).textContent = `${e.temperatura.toFixed(1)} °C`;
      $(`#d_${k}`).classList.toggle("bad", ruim);
    });
  }
  function pintarSensores(d) {
    const msg = {
      temperatura: d.temperatura > LIM.tempAlerta ? [`Acima do limite configurado (${LIM.tempAlerta} °C)`, 1] : d.temperatura < 24 ? ["Abaixo da faixa ideal", 1] : ["Faixa ideal (24 °C – 32 °C)"],
      umidade: d.umidade > LIM.umidMax || d.umidade < LIM.umidMin ? ["Fora da faixa ideal (50 – 75 %)", 1] : ["Faixa ideal (50 – 75 %)"],
      luminosidade: [atuadores[atual].iluminacao_01 ? "Fotoperíodo ativo" : "Iluminação artificial desligada"],
      nivel_agua: d.nivel_agua < LIM.aguaCritica ? ["Nível crítico, abastecer", 1] : ["Nível operacional normal"]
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
  function pintarBanner() {
    const d = estado[atual], quente = d.temperatura > LIM.tempAlerta, seca = d.nivel_agua < LIM.aguaCritica;
    $("#alerta").classList.toggle("on", quente || seca);
    if (quente || seca) {
      $("#textoAlerta").textContent = quente
        ? `${GALPOES[atual].nome} atingiu ${d.temperatura} °C (limite configurado: ${LIM.tempAlerta},0 °C). Ventilação recomendada.`
        : `Reservatório do ${GALPOES[atual].nome} em ${d.nivel_agua}%. Abastecimento necessário.`;
    }
  }
  function pintarStatus() {
    const cfg = IoT.getConfig(), st = IoT.getStatus();
    const textos = { conectado: "Broker MQTT: conectado", conectando: "Broker MQTT: conectando…", desconectado: "Broker MQTT: desconectado", erro: "Broker MQTT: erro" };
    $("#txtBroker").textContent = cfg.modo === "simulado" ? "Modo simulado (sem broker)" : textos[st.estado] + (st.detalhe ? ` (${st.detalhe})` : "");
    const cls = cfg.modo === "simulado" ? "" : st.estado === "conectado" ? "" : st.estado === "conectando" ? "wait" : "off";
    $("#dotBroker").className = "dot" + (cls ? " " + cls : "");
    $("#bloqueioConexao").hidden = cfg.modo === "simulado";
  }

  /* ---------- Histórico e tempo de operação ---------- */
  function fmtDuracao(ms) {
    const s = Math.round(ms / 1000);
    if (s < 60) return `${s} s`;
    const m = Math.floor(s / 60);
    return m < 60 ? `${m} min ${s % 60} s` : `${Math.floor(m / 60)} h ${m % 60} min`;
  }
  function renderEventos() {
    const el = $("#eventos"), lista = IoT.listarEventos(40);
    el.innerHTML = "";
    if (!lista.length) { el.innerHTML = '<li class="s">Nenhuma ocorrência registrada ainda.</li>'; return; }
    lista.forEach(e => {
      const li = document.createElement("li");
      li.className = e.tipo === "alerta" ? "a" : e.tipo === "comando" ? "c" : "s";
      li.innerHTML = `<time>${new Date(e.ts).toLocaleString("pt-BR")}</time>`;
      li.append(e.texto);
      el.append(li);
    });
  }
  function renderTempos() {
    const t = IoT.tempoFuncionamento(atual);
    $("#tempos").innerHTML = EQUIP.map(([id, nome]) => `<div class="tempo"><span>${nome}</span><b>${fmtDuracao(t[id] || 0)}</b></div>`).join("");
  }

  /* ---------- Ações ---------- */
  function mostrarUltimo(r) { $("#ultimoCmd").textContent = JSON.stringify(r.payload); }

  function definirModo(g, m) {
    if (modo[g] === m) return true;
    const r = IoT.enviarModo(g, m === "auto");
    log(`${r.mensagemTexto} | JSON -> ${JSON.stringify(r.payload)}`, "c");
    mostrarUltimo(r);
    if (!r.sucesso) { log("Modo não alterado: comando não chegou ao dispositivo.", "a"); renderEventos(); return false; }
    modo[g] = m; salvarEstado();
    if (g === atual) pintarModo();
    renderEventos();
    return true;
  }

  function acionar(g, id, forcar = null, origem = "dashboard") {
    if (forcar === null && !definirModo(g, "manual")) return;
    const novo = forcar !== null ? forcar : !atuadores[g][id];
    const r = IoT.enviarComandoAtuador(g, id, novo, origem);
    log(`${r.mensagemTexto} | JSON -> ${JSON.stringify(r.payload)}`, "c");
    mostrarUltimo(r);
    if (r.sucesso) { atuadores[g][id] = novo; salvarEstado(); }
    else log("Comando não executado: sem conexão com o dispositivo.", "a");
    if (g === atual) pintarAtuadores();
    renderEventos();
  }

  // Automação local (só no modo simulado: no modo conectado quem decide é o firmware)
  function automacaoLocal(g, d) {
    if (modo[g] !== "auto" || IoT.getConfig().modo !== "simulado") return;
    const a = atuadores[g], nome = GALPOES[g].nome;
    if (d.temperatura > LIM.tempAlerta && !a.ventilador_01) {
      log(`ALERTA: temperatura elevada no ${nome} (${d.temperatura} °C). Acionando ventilação e cortinas.`, "a");
      acionar(g, "ventilador_01", true, "automacao");
      if (!a.cortina_01) acionar(g, "cortina_01", true, "automacao");
    } else if (d.temperatura <= LIM.tempDesliga && a.ventilador_01) {
      log(`${nome}: temperatura normalizada (${d.temperatura} °C). Desligando ventilação.`, "s");
      acionar(g, "ventilador_01", false, "automacao");
      if (a.cortina_01) acionar(g, "cortina_01", false, "automacao");
    }
    if (d.nivel_agua < LIM.aguaCritica && !a.abastecimento_01) {
      log(`ALERTA: reservatório do ${nome} em ${d.nivel_agua}%. Acionando abastecimento.`, "a");
      acionar(g, "abastecimento_01", true, "automacao");
    } else if (d.nivel_agua >= LIM.aguaFecha && a.abastecimento_01) {
      acionar(g, "abastecimento_01", false, "automacao");
    }
  }

  function verificarAlertas(g, d) {
    const novo = avaliar(d), ant = alertas[g], nome = GALPOES[g].nome;
    const nomes = { temp: "temperatura", agua: "nível de água", umid: "umidade" };
    const msgs = {
      temp: `temperatura elevada (${d.temperatura} °C, limite ${LIM.tempAlerta} °C)`,
      agua: `nível de água baixo (${d.nivel_agua}%)`,
      umid: `umidade fora da faixa (${d.umidade}%)`
    };
    let mudou = false;
    Object.keys(novo).forEach(k => {
      if (novo[k] && !ant[k]) {
        IoT.registrarEvento({ tipo: "alerta", galpao: g, texto: `${nome}: ${msgs[k]}` });
        mudou = true;
      } else if (!novo[k] && ant[k]) {
        IoT.registrarEvento({ tipo: "sistema", galpao: g, texto: `${nome}: ${nomes[k]} normalizada` });
        mudou = true;
      }
    });
    alertas[g] = novo;
    if (mudou) renderEventos();
  }

  // Aplica uma leitura (simulada, MQTT ou importada do Serial) a um galpão
  function receber(g, d) {
    estado[g] = Object.assign({}, estado[g], d, { galpao: g });
    IoT.salvarLeitura(g, estado[g]);
    const h = historico[g];
    h.l.push(hora(Date.now())); h.t.push(estado[g].temperatura); h.u.push(estado[g].umidade);
    if (h.l.length > 12) { h.l.shift(); h.t.shift(); h.u.shift(); }
    verificarAlertas(g, estado[g]);
    automacaoLocal(g, estado[g]);
    pintarSidebar();
    if (g === atual) { pintarSensores(estado[g]); pintarBanner(); carregarGrafico(); }
  }

  function ciclo() {
    if (IoT.getConfig().modo === "simulado") {
      Object.keys(GALPOES).forEach(g => {
        const pacote = IoT.gerarTelemetriaFicticia(estado[g], atuadores[g]);
        receber(g, pacote.payload);
        if (g === atual) log(`TELEMETRIA [${pacote.topico}] ${JSON.stringify(pacote.payload)}`, "s");
      });
    }
    renderTempos();
  }

  // Entrada vinda do broker (modo conectado) ou colada do Serial (ponte manual)
  function processarEntrada(tipo, p, topico) {
    if (tipo === "telemetria") {
      const n = IoT.normalizarTelemetria(p);
      if (!n || !estado[n.galpao]) {
        log(`[${topico}] Telemetria incompleta ou galpão desconhecido: ${JSON.stringify(p)}`, "a");
        IoT.registrarEvento({ tipo: "alerta", galpao: p && p.galpao, texto: "Telemetria incompleta (possível falha de sensor)" });
        renderEventos();
        return;
      }
      receber(n.galpao, n);
      if (n.galpao === atual) log(`TELEMETRIA [${topico}] ${JSON.stringify(n)}`, "s");
    } else if (tipo === "estado") {
      const g = String(p.galpao == null ? "" : p.galpao).padStart(2, "0");
      if (!estado[g]) return;
      IoT.EQUIPAMENTOS.forEach(id => { if (typeof p[id] === "boolean") atuadores[g][id] = p[id]; });
      if (p.modo === "automatico" || p.modo === "manual") modo[g] = p.modo === "manual" ? "manual" : "auto";
      salvarEstado();
      if (g === atual) { pintarAtuadores(); pintarModo(); }
      log(`ESTADO [${topico}] ${JSON.stringify(p)}`, "s");
    }
  }
  IoT.aoReceber(({ tipo, topico, payload }) => processarEntrada(tipo, payload, topico));
  IoT.aoMudarStatus(st => {
    pintarStatus();
    log(`[MQTT] ${st.estado}${st.detalhe ? " - " + st.detalhe : ""}`, st.estado === "erro" ? "a" : "s");
  });

  /* ---------- Eventos da interface ---------- */
  $("#atuadores").addEventListener("click", e => { const b = e.target.closest(".sw"); if (b) acionar(atual, b.dataset.id); });
  $("#listaGalpoes").addEventListener("click", e => {
    const b = e.target.closest(".house"); if (!b || b.dataset.g === atual) return;
    atual = b.dataset.g; pintarCabecalho(); pintarAtuadores(); pintarModo(); carregarGrafico();
    pintarSensores(estado[atual]); pintarBanner(); renderTempos();
    log(`[PAINEL] Visualizando ${GALPOES[atual].nome}`);
  });
  document.querySelector(".seg").addEventListener("click", e => {
    const b = e.target.closest("[data-modo]"); if (!b) return;
    if (definirModo(atual, b.dataset.modo)) {
      log(modo[atual] === "auto" ? "[AUTOMACAO] Modo automático reativado. Regras ambientais em vigor." : "[AUTOMACAO] Modo manual selecionado pelo operador.");
    }
  });
  $("#btnPico").addEventListener("click", () => {
    log(`[SIMULACAO] Pico térmico injetado no ${GALPOES[atual].nome}: 35.2 °C`, "a");
    receber(atual, Object.assign({}, estado[atual], { temperatura: 35.2 }));
  });
  $("#btnLimpar").addEventListener("click", () => { $("#log").innerHTML = ""; });

  // Conexão
  $("#selModo").addEventListener("change", e => {
    const novo = e.target.value;
    IoT.setConfig({ modo: novo });
    if (novo === "simulado") IoT.desconectar();
    pintarStatus();
    log(novo === "simulado" ? "[SISTEMA] Modo simulado ativado." : "[SISTEMA] Modo conectado: informe o broker e clique em Conectar. A telemetria simulada foi pausada.", "s");
  });
  $("#btnConectar").addEventListener("click", () => {
    IoT.setConfig({ broker: $("#cfgBroker").value.trim(), prefixo: $("#cfgPrefixo").value.trim() || "agrosense", usuario: $("#cfgUsuario").value.trim() });
    IoT.conectar($("#cfgSenha").value);
  });
  // Ponte manual com o circuito
  $("#btnImportar").addEventListener("click", () => {
    const itens = IoT.importarLinhaSerial($("#serialIn").value);
    if (!itens.length) { log("[PONTE] Nenhuma linha TELEMETRIA: ou ESTADO: encontrada no texto colado.", "a"); return; }
    itens.forEach(i => processarEntrada(i.tipo, i.payload, i.topico));
    log(`[PONTE] ${itens.length} mensagem(ns) do Serial Monitor aplicada(s) ao painel.`, "s");
  });
  $("#btnCopiar").addEventListener("click", async () => {
    const txt = IoT.ultimoComando();
    if (!txt) { log("[PONTE] Ainda não há comando para copiar. Acione um atuador primeiro.", "a"); return; }
    try { await navigator.clipboard.writeText(txt); log("[PONTE] Comando copiado. Cole no Serial Monitor do circuito.", "s"); }
    catch (e) { log("[PONTE] Não foi possível copiar automaticamente. Selecione o texto do último comando.", "a"); }
  });
  // Histórico
  $("#btnCSV").addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([IoT.exportarCSV()], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "agrosense_historico.csv"; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $("#btnLimparHist").addEventListener("click", () => {
    if (!confirm("Apagar todo o histórico salvo neste navegador?")) return;
    IoT.limparHistorico(); renderEventos(); renderTempos();
    log("[SISTEMA] Histórico apagado.", "s");
  });

  /* ---------- Início ---------- */
  const cfg0 = IoT.getConfig();
  $("#cfgBroker").value = cfg0.broker; $("#cfgPrefixo").value = cfg0.prefixo; $("#cfgUsuario").value = cfg0.usuario;
  log("[SISTEMA] AgroSenseIoTService inicializado em modo simulação.", "s");
  const nEv = IoT.listarEventos(500).length;
  if (nEv) log(`[SISTEMA] ${nEv} ocorrência(s) anterior(es) restaurada(s) do histórico.`, "s");
  pintarAtuadores(); pintarModo(); pintarSidebar(); pintarSensores(estado[atual]); pintarBanner();
  pintarStatus(); carregarGrafico(); renderEventos(); renderTempos();
  setInterval(ciclo, 3000);
})();
