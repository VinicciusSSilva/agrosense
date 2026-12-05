# AgroSense – Gestão inteligente de granjas

Projeto acadêmico de Automação e IoT (curso Técnico em Desenvolvimento de Sistemas).
Sistema de gerenciamento de granja com **dashboard do cliente** e **circuito IoT virtual** (ESP32),
preparados para integração futura via MQTT. Os dados são fictícios.

## Estrutura
| Arquivo | Função |
|---|---|
| `index.html`, `assets/` | Dashboard (HTML, CSS, JavaScript, Chart.js) |
| `iotService.js` | Camada de comunicação: modo simulado/conectado, mensagens JSON, histórico |
| `agrosense_galpao01.ino` | Firmware do ESP32 (Cirkit/Wokwi); comandos e telemetria pelo Serial Monitor |
| `IOT_GALPAO.ckt` | Circuito no Cirkit Designer (se incluído na entrega) |
| `.github/workflows/static.yml` | Publicação no GitHub Pages |

## Como executar
1. **Dashboard:** abra `index.html` no navegador (ou use o link do GitHub Pages).
2. **Circuito:** abra o `.ckt` no Cirkit Designer, confira o código `agrosense_galpao01.ino` e inicie a simulação (Serial a 115200 bps). Bibliotecas: DHT sensor library, Adafruit Unified Sensor, ESP32Servo.

## Funcionalidades do dashboard
- 3 galpões com temperatura, umidade, luminosidade e nível de água, com faixas ideais e alertas.
- Controle de 4 atuadores (ventilação, iluminação, abastecimento, cortinas) e modos automático/manual por galpão.
- Automação com histerese (liga acima de 32 °C, desliga em 30 °C ou menos) e abastecimento por nível de água.
- Registro de mensagens IoT (JSON) e histórico de ocorrências salvo no navegador, exportável em CSV.
- Tempo de operação por equipamento e gráfico de temperatura/umidade.

## Integração dashboard ⇄ circuito
**Sem conexão real (demonstração):** o painel monta o comando em JSON (botão *Copiar comando*) e o circuito o recebe pelo Serial Monitor.
As linhas `TELEMETRIA:` e `ESTADO:` do Serial podem ser coladas em *Aplicar leitura do Serial* para atualizar o painel.

**Com conexão real (futuro):** em *Conexão com o dispositivo*, escolha *Conectado (MQTT)*. O painel assina
`<prefixo>/+/telemetria` e `<prefixo>/+/estado` e publica em `<prefixo>/galpao_XX/comandos`. Falta acrescentar Wi-Fi e MQTT ao firmware, além de autenticação e persistência no servidor.

### Mensagens (JSON)
Comando: `{"equipamento":"ventilador_01","comando":"LIGAR","origem":"dashboard","galpao":"01"}`
Equipamentos: `ventilador_01`, `iluminacao_01`, `abastecimento_01` (comporta/servo), `cortina_01` (simulada), `modo` (`AUTOMATICO`/`MANUAL`).
Telemetria: `{"galpao":"01","temperatura":35,"umidade":72,"luminosidade":450,"nivel_agua":30}`

## Limitações
- Valores de sensores, limites e preços são ilustrativos e não constituem recomendação zootécnica.
- Benefícios (economia, redução de perdas) são objetivos esperados e dependem de testes em implantação real.
- O histórico fica no navegador; uma versão comercial exigiria banco de dados, autenticação e segurança.

## Equipe
Nomes dos integrantes: Vinicius Santos, Delane Miranda, Reginaldo Neto
