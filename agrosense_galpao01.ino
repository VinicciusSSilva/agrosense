/*
  AGROSENSE - GALPAO 01 (ESP32)
  Firmware do circuito virtual (Cirkit/Wokwi). Sem conexao real: comandos entram
  pelo Serial Monitor (texto ou JSON) e a telemetria sai no Serial em JSON.

  Bibliotecas: DHT sensor library, Adafruit Unified Sensor, ESP32Servo.
  Serial: 115200 bps, terminar cada comando com Enter (nova linha).

  Comandos de texto:
    MODO AUTOMATICO | MODO MANUAL | STATUS
    LIGAR VENTILACAO | DESLIGAR VENTILACAO
    LIGAR ILUMINACAO | DESLIGAR ILUMINACAO
    ABRIR COMPORTA   | FECHAR COMPORTA
    ABRIR CORTINA    | FECHAR CORTINA   (cortina apenas simulada, sem atuador)

  Comandos JSON (mesmo contrato do dashboard):
    {"equipamento":"ventilador_01","comando":"LIGAR","origem":"dashboard","galpao":"01"}
    equipamentos: ventilador_01, iluminacao_01, abastecimento_01 (servo/comporta),
                  cortina_01 (simulada), modo (comando AUTOMATICO ou MANUAL)
    acoes: LIGAR/DESLIGAR (ou ABRIR/FECHAR para comporta e cortina)

  Os limites abaixo sao ilustrativos e nao constituem recomendacao zootecnica.
*/
#include <DHT.h>
#include <ESP32Servo.h>

// ---------- Pinos ----------
static const int PIN_DHT = 15, PIN_LDR = 34, PIN_TRIG = 5, PIN_ECHO = 18;
static const int PIN_GREEN = 25, PIN_YELLOW = 26, PIN_RED = 27;
static const int PIN_BUZZER = 14, PIN_FAN_RELAY = 33, PIN_SERVO = 13;

// ---------- Parametros ----------
static const unsigned long SAMPLE_MS = 3000;
static const unsigned long BEEP_MS = 150;
static const float ALTURA_RESERVATORIO_CM = 100.0f;  // distancia sensor -> fundo
static const bool LDR_INVERTIDO = false;  // true se o modulo der valor alto no escuro
static const float TEMP_ALERTA = 32.0f, TEMP_DESLIGA = 30.0f;
static const float UMID_MIN = 50.0f, UMID_MAX = 75.0f;
static const int LUX_LIGA = 200, LUX_DESLIGA = 300;
static const float AGUA_ALERTA = 25.0f, AGUA_FECHA = 60.0f;
static const int GALPAO_NUM = 1;

// ---------- Buzzer (LEDC, compativel com core 2.x e 3.x) ----------
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  #define BUZZER_ATTACH() ledcAttach(PIN_BUZZER, 2000, 8)
  #define BUZZER_TONE(f) ledcWriteTone(PIN_BUZZER, (f))
#else
  static const int BUZZER_CH = 4;
  #define BUZZER_ATTACH() do { ledcSetup(BUZZER_CH, 2000, 8); ledcAttachPin(PIN_BUZZER, BUZZER_CH); } while (0)
  #define BUZZER_TONE(f) ledcWriteTone(BUZZER_CH, (f))
#endif

DHT dht(PIN_DHT, DHT22);
Servo gateServo;

enum Mode { AUTOMATIC, MANUAL };
Mode modeNow = AUTOMATIC;

float lastTemp = 0.0f, lastHum = 0.0f, lastDistance = ALTURA_RESERVATORIO_CM;
bool haveDht = false, haveDistance = false, sensorFault = true;
bool fanOn = false, lightOn = false, curtainOpen = false;
int gateAngle = 0;
unsigned long lastSample = 0, beepUntil = 0;
bool beeping = false;
String serialLine;
bool lineOverflow = false;
String fanOrigin = "automatico";

void sampleAndReport();

// ---------- Utilitarios ----------
String upper(String s) { s.trim(); s.toUpperCase(); return s; }

String jsonValue(const String &s, const char *key) {
  String k = String("\"") + key + "\"";
  int p = s.indexOf(k); if (p < 0) return "";
  p = s.indexOf(':', p + k.length()); if (p < 0) return "";
  p++; while (p < (int)s.length() && (s[p] == ' ' || s[p] == '\t')) p++;
  if (p >= (int)s.length()) return "";
  if (s[p] == '\"') { int e = s.indexOf('\"', p + 1); return e < 0 ? "" : s.substring(p + 1, e); }
  int e = s.indexOf(',', p); if (e < 0) e = s.indexOf('}', p);
  String v = s.substring(p, e < 0 ? s.length() : e); v.trim(); return v;
}

void startBeep() { BUZZER_TONE(2000); beeping = true; beepUntil = millis() + BEEP_MS; }
void updateBeep() { if (beeping && (long)(millis() - beepUntil) >= 0) { BUZZER_TONE(0); beeping = false; } }

// ---------- Atuadores (imprimem evento quando o estado muda) ----------
void applyFan(bool on, const String &origin) {
  bool changed = (on != fanOn);
  fanOn = on; fanOrigin = origin;
  digitalWrite(PIN_FAN_RELAY, on ? HIGH : LOW);
  if (changed) Serial.println(on ? "EVENTO: Ventilador acionado!" : "EVENTO: Ventilador desligado.");
}
void applyLight(bool on) {
  bool changed = (on != lightOn);
  lightOn = on; digitalWrite(PIN_YELLOW, on ? HIGH : LOW);
  if (changed) Serial.println(on ? "EVENTO: Luz do galpao acionada!" : "EVENTO: Luz do galpao apagada.");
}
void applyGate(int angle) {
  bool changed = (angle != gateAngle);
  gateAngle = angle; gateServo.write(angle);
  if (changed) Serial.println(angle > 0 ? "EVENTO: Comporta de abastecimento ABERTA (90 graus)." : "EVENTO: Comporta de abastecimento FECHADA (0 graus).");
}
void applyCurtain(bool open) {
  bool changed = (open != curtainOpen);
  curtainOpen = open;
  if (changed) Serial.println(open ? "EVENTO: Cortina aberta (simulada)." : "EVENTO: Cortina fechada (simulada).");
}

// ---------- Comandos ----------
String jsonToCommand(const String &equipment, const String &action) {
  bool on = (action == "LIGAR" || action == "ABRIR");
  bool off = (action == "DESLIGAR" || action == "FECHAR");
  if (equipment == "MODO") {
    if (action == "AUTOMATICO") return "MODO AUTOMATICO";
    if (action == "MANUAL") return "MODO MANUAL";
    return "";
  }
  if (equipment.indexOf("VENTILADOR") >= 0 || equipment.indexOf("FAN") >= 0)
    return on ? "LIGAR VENTILACAO" : off ? "DESLIGAR VENTILACAO" : "";
  if (equipment.indexOf("ILUMINACAO") >= 0 || equipment.indexOf("LUZ") >= 0)
    return on ? "LIGAR ILUMINACAO" : off ? "DESLIGAR ILUMINACAO" : "";
  if (equipment.indexOf("ABASTECIMENTO") >= 0 || equipment.indexOf("COMPORTA") >= 0 || equipment.indexOf("AGUA") >= 0)
    return on ? "ABRIR COMPORTA" : off ? "FECHAR COMPORTA" : "";
  if (equipment.indexOf("CORTINA") >= 0)
    return on ? "ABRIR CORTINA" : off ? "FECHAR CORTINA" : "";
  return "";
}

bool isDeviceCommand(const String &c) {
  return c == "LIGAR VENTILACAO" || c == "DESLIGAR VENTILACAO" ||
         c == "LIGAR ILUMINACAO" || c == "DESLIGAR ILUMINACAO" ||
         c == "ABRIR COMPORTA" || c == "FECHAR COMPORTA" ||
         c == "ABRIR CORTINA" || c == "FECHAR CORTINA";
}

void handleCommand(String raw) {
  raw.trim(); if (!raw.length()) return;
  String cmd = upper(raw), source = "serial";

  if (raw.indexOf('{') >= 0) {
    String galp = jsonValue(raw, "galpao");
    if (galp.length() && galp.toInt() != GALPAO_NUM) { Serial.println("Comando ignorado: destinado a outro galpao."); return; }
    String origin = jsonValue(raw, "origem");
    source = origin.length() ? origin : "dashboard";
    cmd = jsonToCommand(upper(jsonValue(raw, "equipamento")), upper(jsonValue(raw, "comando")));
  }

  if (cmd == "STATUS") { sampleAndReport(); return; }
  if (cmd == "MODO AUTOMATICO") { modeNow = AUTOMATIC; Serial.println("Modo AUTOMATICO ativado."); return; }
  if (cmd == "MODO MANUAL") { modeNow = MANUAL; Serial.println("Modo MANUAL ativado."); return; }
  if (!isDeviceCommand(cmd)) { Serial.println("Comando desconhecido."); return; }
  if (modeNow == AUTOMATIC) { Serial.println("Comando ignorado: selecione MODO MANUAL."); return; }

  if (cmd == "LIGAR VENTILACAO") applyFan(true, source);
  else if (cmd == "DESLIGAR VENTILACAO") applyFan(false, source);
  else if (cmd == "LIGAR ILUMINACAO") applyLight(true);
  else if (cmd == "DESLIGAR ILUMINACAO") applyLight(false);
  else if (cmd == "ABRIR COMPORTA") applyGate(90);
  else if (cmd == "FECHAR COMPORTA") applyGate(0);
  else if (cmd == "ABRIR CORTINA") applyCurtain(true);
  else if (cmd == "FECHAR CORTINA") applyCurtain(false);

  Serial.print("Comando manual executado: "); Serial.print(cmd);
  Serial.print(" [origem: "); Serial.print(source); Serial.println("]");
}

void pollSerial() {
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (lineOverflow) { Serial.println("Linha muito longa descartada."); lineOverflow = false; serialLine = ""; }
      else if (serialLine.length()) { String l = serialLine; serialLine = ""; handleCommand(l); }
    } else if (serialLine.length() < 240) serialLine += c;
    else lineOverflow = true;
  }
}

// ---------- Sensores ----------
float readDistanceCm() {
  digitalWrite(PIN_TRIG, LOW); delayMicroseconds(2);
  digitalWrite(PIN_TRIG, HIGH); delayMicroseconds(10); digitalWrite(PIN_TRIG, LOW);
  unsigned long us = pulseIn(PIN_ECHO, HIGH, 30000UL);
  if (!us) return -1.0f;
  float cm = us * 0.0343f / 2.0f;
  return (cm >= 2.0f && cm <= 400.0f) ? cm : -1.0f;
}

void sampleAndReport() {
  float t = dht.readTemperature(), h = dht.readHumidity();
  bool dhtOk = !isnan(t) && !isnan(h) && t >= -40 && t <= 80 && h >= 0 && h <= 100;
  if (dhtOk) { lastTemp = t; lastHum = h; haveDht = true; }
  float distance = readDistanceCm();
  bool distanceOk = distance >= 0;
  if (distanceOk) { lastDistance = distance; haveDistance = true; }
  sensorFault = !dhtOk || !distanceOk;

  int rawLight = analogRead(PIN_LDR);
  if (LDR_INVERTIDO) rawLight = 4095 - rawLight;
  int lux = map(rawLight, 0, 4095, 0, 1000);
  float water = constrain((ALTURA_RESERVATORIO_CM - lastDistance) / ALTURA_RESERVATORIO_CM * 100.0f, 0.0f, 100.0f);

  if (modeNow == AUTOMATIC) {
    if (haveDht) { if (lastTemp > TEMP_ALERTA) applyFan(true, "automatico"); else if (lastTemp <= TEMP_DESLIGA) applyFan(false, "automatico"); }
    if (lux < LUX_LIGA) applyLight(true); else if (lux >= LUX_DESLIGA) applyLight(false);
    if (haveDistance) { if (water < AGUA_ALERTA) applyGate(90); else if (water >= AGUA_FECHA) applyGate(0); }
  }

  bool tempAlert = haveDht && lastTemp > TEMP_ALERTA;
  bool humidityAlert = haveDht && (lastHum < UMID_MIN || lastHum > UMID_MAX);
  bool waterAlert = haveDistance && water < AGUA_ALERTA;
  bool alert = sensorFault || tempAlert || humidityAlert || waterAlert;
  digitalWrite(PIN_GREEN, alert ? LOW : HIGH);
  digitalWrite(PIN_RED, alert ? HIGH : LOW);
  if (alert) startBeep();

  Serial.println("[AGROSENSE - GALPAO 01]");
  Serial.print("Temperatura: "); if (haveDht) Serial.print((int)round(lastTemp)); else Serial.print("--");
  Serial.print(" C | Umidade: "); if (haveDht) Serial.print((int)round(lastHum)); else Serial.print("--");
  Serial.print("% | Luminosidade: "); Serial.print(lux);
  Serial.print(" lux | Nivel de agua: "); if (haveDistance) Serial.print((int)round(water)); else Serial.print("--");
  Serial.println("%");
  Serial.print("Modo: "); Serial.println(modeNow == AUTOMATIC ? "AUTOMATICO" : "MANUAL");
  if (tempAlert) Serial.println("ALERTA: TEMPERATURA ELEVADA");
  if (humidityAlert) Serial.println("ALERTA: UMIDADE FORA DA FAIXA");
  if (waterAlert) Serial.println("ALERTA: NIVEL BAIXO DE AGUA - SOLICITAR ABASTECIMENTO");
  if (sensorFault) Serial.println("ALERTA: FALHA DE SENSOR");
  if (!alert) Serial.println("STATUS: OPERACAO NORMAL");
  Serial.print("Ventilador "); Serial.print(fanOn ? "acionado!" : "desligado.");
  Serial.print(" [origem: "); Serial.print(fanOrigin); Serial.println("]");
  Serial.print("Iluminacao: "); Serial.print(lightOn ? "LIGADA" : "DESLIGADA");
  Serial.print(" | Comporta: "); Serial.print(gateAngle > 0 ? "ABERTA" : "FECHADA");
  Serial.print(" | Cortina (simulada): "); Serial.println(curtainOpen ? "ABERTA" : "FECHADA");

  Serial.print("TELEMETRIA: {\"galpao\":\"01\",\"temperatura\":");
  if (haveDht) Serial.print(lastTemp, 1); else Serial.print("null");
  Serial.print(",\"umidade\":"); if (haveDht) Serial.print((int)round(lastHum)); else Serial.print("null");
  Serial.print(",\"luminosidade\":"); Serial.print(lux);
  Serial.print(",\"nivel_agua\":"); if (haveDistance) Serial.print((int)round(water)); else Serial.print("null");
  Serial.println("}");
  Serial.print("ESTADO: {\"galpao\":\"01\",\"modo\":\""); Serial.print(modeNow == AUTOMATIC ? "automatico" : "manual");
  Serial.print("\",\"ventilador_01\":"); Serial.print(fanOn ? "true" : "false");
  Serial.print(",\"iluminacao_01\":"); Serial.print(lightOn ? "true" : "false");
  Serial.print(",\"abastecimento_01\":"); Serial.print(gateAngle > 0 ? "true" : "false");
  Serial.print(",\"cortina_01\":"); Serial.print(curtainOpen ? "true" : "false");
  Serial.println("}");
  Serial.println();
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_TRIG, OUTPUT); pinMode(PIN_ECHO, INPUT);
  pinMode(PIN_GREEN, OUTPUT); pinMode(PIN_YELLOW, OUTPUT); pinMode(PIN_RED, OUTPUT);
  pinMode(PIN_FAN_RELAY, OUTPUT);
  digitalWrite(PIN_FAN_RELAY, LOW);
  analogReadResolution(12);
  dht.begin();
  gateServo.attach(PIN_SERVO); gateServo.write(0);
  BUZZER_ATTACH(); BUZZER_TONE(0);
  lastSample = millis() - SAMPLE_MS;
  Serial.println("AgroSense Galpao 01 iniciado. Digite STATUS ou um comando.");
}

void loop() {
  pollSerial();
  updateBeep();
  unsigned long now = millis();
  if (now - lastSample >= SAMPLE_MS) { lastSample = now; sampleAndReport(); }
}
