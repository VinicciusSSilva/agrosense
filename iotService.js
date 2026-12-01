/**
 * AGROSENSE - CAMADA DE COMUNICAÇÃO IoT (MODO SIMULAÇÃO)
 * -------------------------------------------------------------------------
 * Arquitetura preparada para integração futura via Broker MQTT (ex: Mosquitto/HiveMQ).
 * Para implantação em produção com o ESP32 físico, basta substituir o corpo
 * das funções abaixo pelas chamadas mqttClient.publish() e mqttClient.subscribe().
 */

const AgroSenseIoTService = {
  // Tópicos MQTT planejados para comunicação bidirecional
  obterTopicosMQTT(galpaoId) {
    return {
      telemetria: `agrosense/galpao_${galpaoId}/telemetria`,
      comandos: `agrosense/galpao_${galpaoId}/comandos`
    };
  },

  // Simula o recebimento de telemetria enviada pelo ESP32
  gerarTelemetriaFicticia(dadosAtuais, atuadores) {
    let { temperatura, umidade, luminosidade, nivel_agua } = dadosAtuais;

    // Se o ventilador estiver ligado, a temperatura tende a cair gradualmente
    if (atuadores.ventilador_01) {
      temperatura = Math.max(23.5, temperatura - (Math.random() * 0.6 + 0.2));
    } else {
      temperatura = Math.min(38.0, temperatura + (Math.random() * 0.5 - 0.15));
    }

    // Variação natural de umidade e luminosidade
    umidade = Math.min(90, Math.max(45, umidade + (Math.random() * 2 - 1)));
    luminosidade = atuadores.iluminacao_01
      ? Math.min(850, Math.max(500, luminosidade + (Math.random() * 20 - 10)))
      : Math.min(480, Math.max(120, luminosidade + (Math.random() * 20 - 10)));

    // Se o abastecimento estiver ligado, o reservatório enche; senão, consome aos poucos
    if (atuadores.abastecimento_01) {
      nivel_agua = Math.min(100, nivel_agua + 4);
    } else {
      nivel_agua = Math.max(10, nivel_agua - 0.5);
    }

    const payloadTelemetria = {
      galpao: dadosAtuais.galpao,
      temperatura: Number(temperatura.toFixed(1)),
      umidade: Math.round(umidade),
      luminosidade: Math.round(luminosidade),
      nivel_agua: Math.round(nivel_agua)
    };

    return {
      topico: this.obterTopicosMQTT(dadosAtuais.galpao).telemetria,
      payload: payloadTelemetria
    };
  },

  // Simula o disparo de comando dos botões do Dashboard para o ESP32
  enviarComandoAtuador(galpaoId, equipamento, ligar) {
    const acao = ligar ? "LIGAR" : "DESLIGAR";

    // Contrato JSON padronizado conforme especificação do AgroSense
    const payloadComando = {
      equipamento: equipamento,
      comando: acao,
      origem: "dashboard",
      galpao: galpaoId
    };

    const topico = this.obterTopicosMQTT(galpaoId).comandos;

    // Registro técnico no console do navegador para auditoria
    console.info(`[MQTT SIMULADO -> ${topico}]`, JSON.stringify(payloadComando));

    return {
      sucesso: true,
      timestamp: new Date().toLocaleTimeString("pt-BR"),
      topico: topico,
      mensagemTexto: `Comando: ${acao} ${equipamento.toUpperCase()} (Galpão ${galpaoId})`,
      payload: payloadComando
    };
  }
};