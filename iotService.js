/**
 * AGROSENSE - CAMADA DE COMUNICACAO IoT
 * -------------------------------------------------------------------------
 * Dois modos de operacao:
 *   "simulado"  (padrao): telemetria ficticia gerada no navegador; comandos so
 *                         sao montados (JSON) e registrados.
 *   "conectado": MQTT sobre WebSocket (biblioteca mqtt.js carregada sob demanda).
 *                O dashboard assina  <prefixo>/+/telemetria  e  <prefixo>/+/estado
 *                e publica comandos em  <prefixo>/galpao_XX/comandos.
 *
 * Tambem guarda no navegador (localStorage): eventos, leituras e estado dos
 * atuadores. A senha do broker NUNCA e gravada.
 */
const AgroSenseIoTService = (() => {
  "use strict";

  const LS = { cfg: "agrosense.cfg.v1", eventos: "agrosense.eventos.v1", leituras: "agrosense.leituras.v1", estado: "agrosense.estado.v1" };
  const MAX_EVENTOS = 500, MAX_LEITURAS = 60;
  const MQTT_CDN = "https://cdn.jsdelivr.net/npm/mqtt@5.10.1/dist/mqtt.min.js";
  const EQUIPAMENTOS = ["ventilador_01", "iluminacao_01", "abastecimento_01", "cortina_01"];

  /* ---------- Armazenamento seguro ---------- */
  const store = {
    ler(chave, padrao) {
      try { const v = localStorage.getItem(chave); return v ? JSON.parse(v) : padrao; } catch (e) { return padrao; }
    },
    gravar(chave, valor) {
      try { localStorage.setItem(chave, JSON.stringify(valor)); return true; } catch (e) { return false; }
    }
  };

  /* ---------- Configuracao (o modo nao e persistido: sempre inicia simulado) ---------- */
  const cfgPadrao = { broker: "wss://broker.hivemq.com:8884/mqtt", prefixo: "agrosense", usuario: "" };
  let cfg = Object.assign({ modo: "simulado" }, cfgPadrao, store.ler(LS.cfg, {}));
  cfg.modo = "simulado";

  function getConfig() { return Object.assign({}, cfg); }
  function setConfig(parcial) {
    cfg = Object.assign(cfg, parcial);
    store.gravar(LS.cfg, { broker: cfg.broker, prefixo: cfg.prefixo, usuario: cfg.usuario });
    return getConfig();
  }

  /* ---------- Status da conexao ---------- */
  let status = { estado: "desconectado", detalhe: "" };
  const ouvintesStatus = [], ouvintesMsg = [];
  function mudarStatus(estado, detalhe) {
    status = { estado, detalhe: detalhe || "" };
    ouvintesStatus.forEach(fn => { try { fn(status); } catch (e) { /* ignora */ } });
  }
  function aoMudarStatus(fn) { ouvintesStatus.push(fn); }
  function aoReceber(fn) { ouvintesMsg.push(fn); }
  function getStatus() { return Object.assign({}, status); }

  /* ---------- Topicos MQTT ---------- */
  function obterTopicosMQTT(galpaoId) {
    const base = `${cfg.prefixo}/galpao_${galpaoId}`;
    return { telemetria: `${base}/telemetria`, estado: `${base}/estado`, comandos: `${base}/comandos` };
  }

  /* ---------- Validacao da telemetria ---------- */
  function normalizarTelemetria(p) {
    if (!p || typeof p !== "object") return null;
    const saida = { galpao: String(p.galpao == null ? "" : p.galpao).padStart(2, "0") };
    const campos = ["temperatura", "umidade", "luminosidade", "nivel_agua"];
    for (let i = 0; i < campos.length; i++) {
      const v = p[campos[i]];
      if (typeof v !== "number" || !isFinite(v)) return null;
      saida[campos[i]] = v;
    }
    return saida;
  }

  /* ---------- MQTT (modo conectado) ---------- */
  let cliente = null;
  function carregarMqtt() {
    return new Promise((resolve, reject) => {
      if (window.mqtt) return resolve();
      const s = document.createElement("script");
      s.src = MQTT_CDN; s.async = true;
      s.onload = () => (window.mqtt ? resolve() : reject(new Error("mqtt.js indisponivel")));
      s.onerror = () => reject(new Error("falha ao carregar mqtt.js"));
      document.head.appendChild(s);
    });
  }

  function tratarMensagem(topico, buffer) {
    const partes = topico.split("/");
    const tipo = partes[partes.length - 1];
    let payload;
    try { payload = JSON.parse(buffer.toString()); } catch (e) { return; }
    if (!payload || typeof payload !== "object") return;
    if (payload.galpao == null) payload.galpao = (partes[partes.length - 2] || "").replace("galpao_", "");
    payload.galpao = String(payload.galpao).padStart(2, "0");
    ouvintesMsg.forEach(fn => { try { fn({ tipo, topico, payload }); } catch (e) { /* ignora */ } });
  }

  async function conectar(senha) {
    if (cfg.modo !== "conectado") return;
    mudarStatus("conectando");
    try {
      await carregarMqtt();
      if (cliente) { cliente.end(true); cliente = null; }
      cliente = window.mqtt.connect(cfg.broker, {
        clientId: "agrosense_web_" + Math.random().toString(16).slice(2, 10),
        username: cfg.usuario || undefined,
        password: senha || undefined,
        reconnectPeriod: 4000, connectTimeout: 8000, clean: true
      });
      cliente.on("connect", () => {
        mudarStatus("conectado");
        cliente.subscribe([`${cfg.prefixo}/+/telemetria`, `${cfg.prefixo}/+/estado`]);
      });
      cliente.on("reconnect", () => mudarStatus("conectando"));
      cliente.on("close", () => { if (cfg.modo === "conectado") mudarStatus("desconectado"); });
      cliente.on("error", e => mudarStatus("erro", e && e.message));
      cliente.on("message", tratarMensagem);
    } catch (e) {
      mudarStatus("erro", e.message);
    }
  }

  function desconectar() {
    if (cliente) { try { cliente.end(true); } catch (e) { /* ignora */ } cliente = null; }
    mudarStatus("desconectado");
  }

  function publicar(topico, payload) {
    if (cfg.modo !== "conectado") return { enviado: false, motivo: "modo simulado" };
    if (!cliente || status.estado !== "conectado") return { enviado: false, motivo: "sem conexao com o broker" };
    cliente.publish(topico, JSON.stringify(payload), { qos: 1 });
    return { enviado: true, motivo: "" };
  }

  /* ---------- Ponte manual: le linhas coladas do Serial Monitor ---------- */
  function importarLinhaSerial(texto) {
    const itens = [];
    String(texto || "").split(/\r?\n/).forEach(linha => {
      const m = linha.match(/(TELEMETRIA|ESTADO)\s*:\s*(\{.*\})/);
      if (!m) return;
      try { itens.push({ tipo: m[1].toLowerCase(), topico: "serial", payload: JSON.parse(m[2]) }); } catch (e) { /* linha invalida */ }
    });
    return itens;
  }

  /* ---------- Historico persistente ---------- */
  function registrarEvento(ev) {
    const lista = store.ler(LS.eventos, []);
    const e = { ts: new Date().toISOString(), tipo: ev.tipo, galpao: ev.galpao == null ? null : String(ev.galpao), texto: ev.texto, payload: ev.payload || null };
    lista.push(e);
    while (lista.length > MAX_EVENTOS) lista.shift();
    store.gravar(LS.eventos, lista);
    return e;
  }
  function listarEventos(n) { return store.ler(LS.eventos, []).slice(-(n || 50)).reverse(); }

  function salvarLeitura(galpao, d) {
    const todas = store.ler(LS.leituras, {});
    if (!todas[galpao]) todas[galpao] = [];
    todas[galpao].push({ ts: Date.now(), t: d.temperatura, u: d.umidade, l: d.luminosidade, a: d.nivel_agua });
    while (todas[galpao].length > MAX_LEITURAS) todas[galpao].shift();
    store.gravar(LS.leituras, todas);
  }
  function lerLeituras(galpao) { return (store.ler(LS.leituras, {})[galpao]) || []; }

  function salvarEstadoAtuadores(obj) { store.gravar(LS.estado, obj); }
  function lerEstadoAtuadores() { return store.ler(LS.estado, {}); }

  function limparHistorico() {
    try { [LS.eventos, LS.leituras, LS.estado].forEach(k => localStorage.removeItem(k)); } catch (e) { /* ignora */ }
  }

  function exportarCSV() {
    const aspas = v => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const linhas = ["data_hora,tipo,galpao,texto,payload"];
    store.ler(LS.eventos, []).forEach(e => {
      linhas.push([e.ts, e.tipo, e.galpao, e.texto, e.payload ? JSON.stringify(e.payload) : ""].map(aspas).join(","));
    });
    return "\uFEFF" + linhas.join("\r\n");
  }

  // Tempo acumulado (ms) em que cada equipamento ficou ligado, a partir dos comandos registrados.
  function tempoFuncionamento(galpao) {
    const g = String(galpao), ini = {}, total = {};
    store.ler(LS.eventos, []).forEach(e => {
      const p = e.payload;
      if (e.tipo !== "comando" || !p || String(p.galpao) !== g || p.equipamento === "modo") return;
      const q = p.equipamento, t = Date.parse(e.ts);
      if (p.comando === "LIGAR") { if (ini[q] == null) ini[q] = t; }
      else if (p.comando === "DESLIGAR" && ini[q] != null) { total[q] = (total[q] || 0) + (t - ini[q]); ini[q] = null; }
    });
    const agora = Date.now();
    Object.keys(ini).forEach(q => { if (ini[q] != null) total[q] = (total[q] || 0) + (agora - ini[q]); });
    return total;
  }

  /* ---------- Comandos ---------- */
  let ultimo = "";
  function montarResposta(galpaoId, payload, texto) {
    const topico = obterTopicosMQTT(galpaoId).comandos;
    const pub = publicar(topico, payload);
    const sucesso = cfg.modo === "simulado" ? true : pub.enviado;
    let sufixo = "";
    if (cfg.modo === "conectado") sufixo = pub.enviado ? " [publicado no broker]" : ` [NAO enviado: ${pub.motivo}]`;
    ultimo = JSON.stringify(payload);
    console.info(`[MQTT ${cfg.modo.toUpperCase()} -> ${topico}]`, ultimo);
    const resposta = {
      sucesso, publicado: pub.enviado, timestamp: new Date().toLocaleTimeString("pt-BR"),
      topico, mensagemTexto: texto + sufixo, payload
    };
    registrarEvento({ tipo: "comando", galpao: galpaoId, texto: resposta.mensagemTexto, payload });
    return resposta;
  }

  // Contrato JSON padronizado conforme a especificacao do AgroSense
  function enviarComandoAtuador(galpaoId, equipamento, ligar, origem) {
    const acao = ligar ? "LIGAR" : "DESLIGAR";
    const payload = { equipamento, comando: acao, origem: origem || "dashboard", galpao: galpaoId };
    return montarResposta(galpaoId, payload, `Comando: ${acao} ${equipamento.toUpperCase()} (Galpão ${galpaoId})`);
  }

  // Troca do modo de operacao do dispositivo (o firmware ignora atuadores em modo automatico)
  function enviarModo(galpaoId, automatico) {
    const acao = automatico ? "AUTOMATICO" : "MANUAL";
    const payload = { equipamento: "modo", comando: acao, origem: "dashboard", galpao: galpaoId };
    return montarResposta(galpaoId, payload, `Modo: ${acao} (Galpão ${galpaoId})`);
  }

  function ultimoComando() { return ultimo; }

  /* ---------- Telemetria ficticia (modo simulado) ---------- */
  function gerarTelemetriaFicticia(dadosAtuais, atuadores) {
    let { temperatura, umidade, luminosidade, nivel_agua } = dadosAtuais;

    // Com o ventilador ligado a temperatura cai; desligado, tende a subir
    if (atuadores.ventilador_01) {
      temperatura = Math.max(23.5, temperatura - (Math.random() * 0.6 + 0.2));
    } else {
      temperatura = Math.min(38.0, temperatura + (Math.random() * 0.5 - 0.15));
    }

    umidade = Math.min(90, Math.max(45, umidade + (Math.random() * 2 - 1)));
    luminosidade = atuadores.iluminacao_01
      ? Math.min(850, Math.max(500, luminosidade + (Math.random() * 20 - 10)))
      : Math.min(480, Math.max(120, luminosidade + (Math.random() * 20 - 10)));

    // Abastecimento ligado enche o reservatorio; desligado, consome aos poucos
    if (atuadores.abastecimento_01) nivel_agua = Math.min(100, nivel_agua + 4);
    else nivel_agua = Math.max(10, nivel_agua - 0.5);

    return {
      topico: obterTopicosMQTT(dadosAtuais.galpao).telemetria,
      payload: {
        galpao: dadosAtuais.galpao,
        temperatura: Number(temperatura.toFixed(1)),
        umidade: Math.round(umidade),
        luminosidade: Math.round(luminosidade),
        nivel_agua: Math.round(nivel_agua)
      }
    };
  }

  return {
    EQUIPAMENTOS, obterTopicosMQTT, gerarTelemetriaFicticia, normalizarTelemetria,
    enviarComandoAtuador, enviarModo, ultimoComando,
    conectar, desconectar, getConfig, setConfig, getStatus, aoMudarStatus, aoReceber,
    importarLinhaSerial,
    registrarEvento, listarEventos, salvarLeitura, lerLeituras,
    salvarEstadoAtuadores, lerEstadoAtuadores, limparHistorico, exportarCSV, tempoFuncionamento
  };
})();
