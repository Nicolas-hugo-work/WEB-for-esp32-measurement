// ESP32 + SCT013 (50A/1V) + OLED  -  v3.1.2 "defensa"
// Medidor de corriente con WiFi fija y clave fija (sin portal ni vinculacion en vivo).
//
// Librerias (Gestor de librerias de Arduino IDE): Adafruit SSD1306, Adafruit GFX.
//
// Preparacion (una sola vez, en la PC del proyecto):
//   1) Sube este firmware con config.example.h copiado como config.h: la OLED y el
//      Monitor Serie muestran la MAC del ESP32.
//   2) npm run preparar-demo  -> vincula esa MAC con la cuenta de la demo y escribe
//      config.h con las redes WiFi y la clave (DEVICE_TOKEN).
//   3) Vuelve a subir el firmware. Desde ahi se conecta solo y envia un lote cada 3 s.
//   El cero se calibra (aparato APAGADO) al cambiar la clave, cuando la web lo pide con
//   "Recalibrar cero" o enviando "c" por el Monitor Serie.

#include <Arduino.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <math.h>
#include <algorithm>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <WiFiMulti.h>
#include <esp_mac.h>
#include <Preferences.h>

#if __has_include("config.h")
#include "config.h"  // WIFI_REDES y DEVICE_TOKEN (no se sube a git)
#else
#error "Falta config.h: ejecuta 'npm run preparar-demo' o copia config.example.h como config.h"
#endif

// ===================== SERVIDOR =====================
constexpr char SUPABASE_URL[] = "https://wnnevrbowgyepbkggwyr.supabase.co";
constexpr char RUTA_INGEST[] = "/functions/v1/ingest";
constexpr char FIRMWARE_VERSION[] = "3.1.2";

constexpr uint32_t INTERVALO_LECTURA_MS = 1000;   // una lectura por segundo
constexpr uint32_t INTERVALO_ENVIO_MS = 3000;     // un lote cada 3 s: la web en vivo se ve casi al instante
constexpr uint32_t REINTENTO_FALLA_MS = 5000;     // minimo entre envios urgentes
constexpr uint32_t REPETIR_FALLA_MS = 300000;     // repetir una falla persistente cada 5 min
constexpr uint8_t MAX_MUESTRAS = 60;              // buffer: 1 minuto sin WiFi
constexpr uint32_t ESPERA_CLAVE_INVALIDA_MS = 60000;  // reintento si la nube rechaza la clave
constexpr uint32_t REINTENTO_WIFI_MS = 10000;     // buscar otra red de WIFI_REDES
constexpr uint32_t ESPERA_CONEXION_WIFI_MS = 5000; // espera por intento de conexion
constexpr uint32_t ESPERA_WIFI_INICIAL_MS = 30000; // al arrancar, antes de empezar a medir
// ====================================================

constexpr uint8_t PIN_SENSOR = 34;
constexpr uint8_t PIN_SDA = 21;
constexpr uint8_t PIN_SCL = 22;
constexpr uint8_t PASADAS = 7;  // vueltas del cable por la pinza: rango ~7 A, menos ruido en A
constexpr double CALIBRACION = 1.0;
constexpr double VOLTAJE_RED = 220.0;
constexpr double ALPHA = 0.5;  // filtro suave; los picos ya los quita la mediana
constexpr double SALTO_MIN_A = 0.2;  // cambio mayor a esto (y a SALTO_REL) = carga nueva: sin filtro
constexpr double SALTO_REL = 0.3;    // fraccion del valor nuevo
constexpr uint16_t MUESTRAS = 1000;
constexpr uint32_t PERIODO_US = 500;
constexpr uint8_t VENTANAS_CERO = 8;
// Si el "ruido" medido al calibrar equivale a mas de esto, es que el aparato
// estaba encendido: se rechaza la calibracion. Ajustalo con tu hardware.
constexpr double RUIDO_MAX_EQUIV_A = 0.5;
// Proteccion: si el ruido de una calibracion nueva supera FACTOR_RUIDO_REF veces el del ultimo
// cero bueno, casi seguro habia una carga conectada; se rechaza y se conserva el cero anterior.
// Con 'C' (mayuscula) por Serie se fuerza y se toma ese ruido como nueva referencia.
constexpr double FACTOR_RUIDO_REF = 1.5;
constexpr double RUIDO_REF_MIN_A = 0.05;
// El ruido del ADC sube cuando el WiFi transmite (cada envio HTTPS). Para que eso no
// aparezca como "corriente fantasma": la varianza puede crecer hasta un 50 % sobre el
// ruido calibrado sin contar como carga, y por debajo de CORRIENTE_MINIMA_A se muestra 0.
constexpr double MARGEN_RUIDO = 0.5;
constexpr double CORRIENTE_MINIMA_A = 0.05;
// Picos de ruido de 1-2 lecturas seguidas: se filtran con la mediana de las ultimas 5.
constexpr uint8_t VENTANA_PICOS = 5;
static_assert(VENTANA_PICOS <= VENTANAS_CERO, "mediana() usa un buffer de VENTANAS_CERO");
static_assert(PASADAS > 0, "PASADAS debe ser mayor que cero");
static_assert(ALPHA > 0 && ALPHA <= 1, "ALPHA debe estar entre 0 y 1");

Adafruit_SSD1306 pantalla(128, 64, &Wire, -1);
Preferences prefs;
bool oledOK = false;
bool ceroOK = false;
bool ceroFallido = false;
bool filtroIniciado = false;
volatile bool solicitarCalibracion = false;  // la escribe tambien la tarea de red (nucleo 0)
bool forzarCalibracion = false;              // 'C' por Serie: sin comparar con la referencia
double ruidoVarianza = 0;
double umbralVarianza = 0;
double corrienteFiltrada = 0;
volatile bool claveRechazada = false;  // la nube respondio 401: DEVICE_TOKEN incorrecto
WiFiMulti wifiMulti;

struct Lectura {
  double medio;
  double varianza;
  double minimo;
  double maximo;
};

struct Muestra {
  uint32_t tMs;
  float a;
  uint32_t seq;
};
struct Falla {
  bool pendiente;
  char codigo[20];
  float bias;
  uint32_t seq;
};
Muestra muestras[MAX_MUESTRAS];
uint8_t nMuestras = 0;
uint32_t seqMuestra = 0;
Falla falla = {false, "", 0, 0};
// Resultado de la ultima calibracion, pendiente de informar a la nube (la web muestra el aviso).
struct ResultadoCalibracion {
  bool pendiente;
  bool ok;
  float ruidoA;  // NAN si no se llego a medir
  char motivo[12];
  uint32_t seq;
};
ResultadoCalibracion resultadoCalibracion = {false, false, NAN, "", 0};
char ultimaFallaCodigo[20] = "";
uint32_t ultimaFallaMs = 0;
portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;

Lectura medir();
bool divisorOK(const Lectura &r);
bool rangoOK(const Lectura &r);
double convertirAmperios(double voltajeRMS);
void mensaje(const char *a, const char *b);
void mostrar(double corriente, const Lectura &r, const char *estado);
double mediana(const double *valores, uint8_t n);
double varianzaSinPicos(double varianza);
void informarCalibracion(bool ok, double ruidoA, const char *motivo);
void calibrarRuido();
void guardarCalibracion();
bool cargarCalibracion();
void agregarMuestra(float a);
void reportarFalla(const char *codigo, double bias);
void esperarHasta(uint32_t t);
String macDelChip();
void conectarWiFi();
void reintentarWiFiSiToca();
void tareaRed(void *param);
void setup();
void loop();

// ---------------------------------------------------------------- medicion
Lectura medir() {
  double suma = 0;
  double suma2 = 0;
  uint32_t minimoMV = UINT32_MAX, maximoMV = 0;
  uint32_t siguiente = micros();
  for (uint16_t i = 0; i < MUESTRAS; i++) {
    while ((int32_t)(micros() - siguiente) < 0) delayMicroseconds(1);
    siguiente += PERIODO_US;
    const uint32_t mv = analogReadMilliVolts(PIN_SENSOR);
    const double v = mv / 1000.0;
    suma += v;
    suma2 += v * v;
    if (mv < minimoMV) minimoMV = mv;
    if (mv > maximoMV) maximoMV = mv;
  }
  const double medio = suma / MUESTRAS;
  double varianza = suma2 / MUESTRAS - medio * medio;
  if (varianza < 0) varianza = 0;
  return {medio, varianza, minimoMV / 1000.0, maximoMV / 1000.0};
}

bool divisorOK(const Lectura &r) {
  return r.medio >= 1.40 && r.medio <= 1.90;
}
bool rangoOK(const Lectura &r) {
  return r.minimo > 0.15 && r.maximo < 3.10;
}

double convertirAmperios(double voltajeRMS) {
  return voltajeRMS * 50.0 * CALIBRACION / PASADAS;
}

// ---------------------------------------------------------------- pantalla
void mensaje(const char *a, const char *b) {
  if (!oledOK) return;
  pantalla.clearDisplay();
  pantalla.setTextColor(SSD1306_WHITE);
  pantalla.setTextSize(1);
  pantalla.setCursor(0, 12);
  pantalla.println(a);
  pantalla.println();
  pantalla.println(b);
  pantalla.display();
}

void mostrar(double corriente, const Lectura &r, const char *estado) {
  if (!oledOK) return;
  pantalla.clearDisplay();
  pantalla.setTextColor(SSD1306_WHITE);
  pantalla.setTextSize(1);
  pantalla.setCursor(0, 0);
  pantalla.printf("SCT013 x%u vueltas", PASADAS);
  pantalla.setTextSize(2);
  pantalla.setCursor(0, 14);
  pantalla.print(corriente, 3);
  pantalla.print(" A");
  pantalla.setTextSize(1);
  pantalla.setCursor(0, 36);
  pantalla.print(estado);
  pantalla.setCursor(0, 46);
  pantalla.print("S~ ");
  pantalla.print(corriente * VOLTAJE_RED, 1);
  pantalla.print(" VA");
  pantalla.setCursor(0, 56);
  pantalla.print("Bias ");
  pantalla.print(r.medio, 2);
  pantalla.print(" V");
  pantalla.display();
}

// ------------------------------------------------------------- calibracion
void guardarCalibracion() {
  prefs.putDouble("ruido", ruidoVarianza);
  prefs.putDouble("umbral", umbralVarianza);
  prefs.putBool("calok", true);
  prefs.putDouble("ruidoref", ruidoVarianza);  // referencia para detectar cargas al recalibrar
}

bool cargarCalibracion() {
  if (!prefs.getBool("calok", false)) return false;
  ruidoVarianza = prefs.getDouble("ruido", 0);
  umbralVarianza = prefs.getDouble("umbral", 0);
  ceroOK = true;
  ceroFallido = false;
  Serial.println("Calibracion de cero cargada de la memoria.");
  return true;
}

// Mediana de n valores (n <= VENTANAS_CERO); ordena una copia.
double mediana(const double *valores, uint8_t n) {
  double copia[VENTANAS_CERO];
  memcpy(copia, valores, n * sizeof(double));
  std::sort(copia, copia + n);
  return (n % 2) ? copia[n / 2] : (copia[n / 2 - 1] + copia[n / 2]) / 2.0;
}

// Mediana de las ultimas VENTANA_PICOS ventanas: descarta los picos periodicos de ruido
// (llegan de a 1 o 2 lecturas seguidas) sin frenar una carga real, que dura mas.
double varianzaSinPicos(double varianza) {
  static double ultimas[VENTANA_PICOS];
  static uint8_t cantidad = 0, siguiente = 0;
  ultimas[siguiente] = varianza;
  siguiente = (siguiente + 1) % VENTANA_PICOS;
  if (cantidad < VENTANA_PICOS) cantidad++;
  return mediana(ultimas, cantidad);
}

void informarCalibracion(bool ok, double ruidoA, const char *motivo) {
  portENTER_CRITICAL(&mux);
  resultadoCalibracion.pendiente = true;
  resultadoCalibracion.ok = ok;
  resultadoCalibracion.ruidoA = (float)ruidoA;
  strncpy(resultadoCalibracion.motivo, motivo, sizeof(resultadoCalibracion.motivo) - 1);
  resultadoCalibracion.motivo[sizeof(resultadoCalibracion.motivo) - 1] = '\0';
  resultadoCalibracion.seq++;
  portEXIT_CRITICAL(&mux);
}

void calibrarRuido() {
  const bool forzada = forzarCalibracion;
  forzarCalibracion = false;
  const bool ceroAnteriorOK = ceroOK;
  ceroOK = false;
  ceroFallido = false;
  filtroIniciado = false;
  corrienteFiltrada = NAN;
  mensaje("CALIBRO RUIDO", "SIN corriente");
  Serial.println("Calibro SIN corriente; sensor y divisor siguen conectados.");
  double varianzas[VENTANAS_CERO];
  uint8_t aceptadas = 0;
  for (uint8_t intento = 1;
       intento <= VENTANAS_CERO * 2 && aceptadas < VENTANAS_CERO;
       intento++) {
    const Lectura r = medir();
    if (!divisorOK(r) || !rangoOK(r)) {
      Serial.printf("CERO: descarto ventana %u: %s | Bias=%.3f V | Min=%.3f V | Max=%.3f V\n",
                    intento, !divisorOK(r) ? "bias fuera de rango" : "extremos fuera de rango ADC",
                    r.medio, r.minimo, r.maximo);
      delay(10);
      continue;
    }
    varianzas[aceptadas++] = r.varianza;
    delay(10);
  }
  // En todo rechazo se conserva el cero anterior (si habia uno bueno se sigue midiendo con el):
  // ruidoVarianza y umbralVarianza solo se pisan cuando la calibracion nueva es valida.
  if (aceptadas < VENTANAS_CERO) {
    ceroOK = ceroAnteriorOK;
    ceroFallido = !ceroAnteriorOK;
    Serial.printf("CERO FALLIDO: %u/%u ventanas validas. Corrijo cableado y envio c SIN corriente.\n",
                  aceptadas, VENTANAS_CERO);
    mensaje("CERO FALLIDO", "Revisa cableado");
    informarCalibracion(false, NAN, "cableado");
    return;
  }
  // Mediana y MAD: un pico de ruido del WiFi en una ventana no infla el cero.
  const double ruido = mediana(varianzas, aceptadas);
  double desvios[VENTANAS_CERO];
  for (uint8_t i = 0; i < aceptadas; i++) desvios[i] = fabs(varianzas[i] - ruido);
  const double sigma = 1.4826 * mediana(desvios, aceptadas);  // desvio estandar robusto
  const double iEq = convertirAmperios(sqrt(ruido));
  if (iEq > RUIDO_MAX_EQUIV_A) {
    ceroOK = ceroAnteriorOK;
    ceroFallido = !ceroAnteriorOK;
    Serial.printf("CERO INVALIDO: el ruido equivale a %.3f A (max %.2f A). Apaga el aparato y repite.\n",
                  iEq, RUIDO_MAX_EQUIV_A);
    mensaje("CERO INVALIDO", "Apaga el aparato");
    informarCalibracion(false, iEq, "ruido_alto");
    return;
  }
  const double ref = prefs.getDouble("ruidoref", 0);
  const double iRef = convertirAmperios(sqrt(ref));
  if (!forzada && ref > 0 && iEq > RUIDO_REF_MIN_A && iEq > FACTOR_RUIDO_REF * iRef) {
    // Habia una carga: no se pisa el cero bueno; si existia, se sigue midiendo con el.
    ceroOK = ceroAnteriorOK;
    ceroFallido = !ceroAnteriorOK;
    Serial.printf("CERO RECHAZADO: ruido %.3f A > %.1f x referencia %.3f A. Desenchufa la carga y repite "
                  "(o envia C mayuscula para forzar).\n", iEq, FACTOR_RUIDO_REF, iRef);
    mensaje("CERO RECHAZADO", "Hay carga conectada?");
    informarCalibracion(false, iEq, "ruido_alto");
    return;
  }
  ruidoVarianza = ruido;
  umbralVarianza = 3.0 * sigma;
  ceroOK = true;
  guardarCalibracion();
  informarCalibracion(true, iEq, "");
  Serial.printf("CERO OK | Ruido=%.3f mV RMS | I_equivalente=%.4f A | Umbral extra=%.4f A\n",
                sqrt(ruidoVarianza) * 1000.0, iEq, convertirAmperios(sqrt(umbralVarianza)));
  Serial.println("Ya puedes conectar la carga.");
}

// ------------------------------------------------- buffer y fallas (compartido)
void agregarMuestra(float a) {
  portENTER_CRITICAL(&mux);
  if (nMuestras == MAX_MUESTRAS) {  // lleno: descarta la mas vieja
    memmove(&muestras[0], &muestras[1], (MAX_MUESTRAS - 1) * sizeof(Muestra));
    nMuestras--;
  }
  muestras[nMuestras++] = {millis(), a, ++seqMuestra};
  portEXIT_CRITICAL(&mux);
}

// Solo avisa cuando cambia la falla (o cada 5 min si persiste).
void reportarFalla(const char *codigo, double bias) {
  const uint32_t ahora = millis();
  if (strcmp(codigo, ultimaFallaCodigo) == 0 && ahora - ultimaFallaMs < REPETIR_FALLA_MS) return;
  strncpy(ultimaFallaCodigo, codigo, sizeof(ultimaFallaCodigo) - 1);
  ultimaFallaCodigo[sizeof(ultimaFallaCodigo) - 1] = '\0';
  ultimaFallaMs = ahora;
  portENTER_CRITICAL(&mux);
  falla.pendiente = true;
  strncpy(falla.codigo, codigo, sizeof(falla.codigo) - 1);
  falla.codigo[sizeof(falla.codigo) - 1] = '\0';
  falla.bias = (float)bias;
  falla.seq++;
  portEXIT_CRITICAL(&mux);
}

// ------------------------------------------------------------------ espera
void esperarHasta(uint32_t t) {
  while ((int32_t)(millis() - t) < 0) delay(10);
}

// ------------------------------------------------------------------- WiFi
// MAC de WiFi leida del eFuse (WiFi.macAddress() da 00:00:... hasta que la radio arranca).
String macDelChip() {
  uint8_t m[6];
  esp_read_mac(m, ESP_MAC_WIFI_STA);
  char texto[18];
  snprintf(texto, sizeof(texto), "%02X:%02X:%02X:%02X:%02X:%02X", m[0], m[1], m[2], m[3], m[4], m[5]);
  return String(texto);
}

// Prueba las redes de config.h (por ejemplo, la de casa y el hotspot del celular) durante
// ESPERA_WIFI_INICIAL_MS. Si ninguna esta, sigue midiendo igual: la tarea de red reintenta.
void conectarWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  // Sin ahorro de energia: la radio despertando cada ~100 ms mete picos en la alimentacion
  // del divisor y el ADC los ve como "corriente". Consume algo mas, pero mide limpio.
  WiFi.setSleep(false);
  const String mac = macDelChip();
  Serial.printf("MAC del ESP32: %s  (usala en 'npm run preparar-demo')\n", mac.c_str());
  for (const RedWifi &red : WIFI_REDES) wifiMulti.addAP(red.ssid, red.clave);

  mensaje("CONECTANDO WIFI...", mac.c_str());
  const uint32_t inicio = millis();
  while (wifiMulti.run(ESPERA_CONEXION_WIFI_MS) != WL_CONNECTED && millis() - inicio < ESPERA_WIFI_INICIAL_MS) {
    Serial.println("WIFI: ninguna red de config.h responde todavia...");
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("WIFI: conectado a \"%s\" | IP %s\n", WiFi.SSID().c_str(), WiFi.localIP().toString().c_str());
    mensaje(WiFi.SSID().c_str(), WiFi.localIP().toString().c_str());
  } else {
    Serial.println("WIFI: sin conexion; mido igual y reintento en segundo plano.");
    mensaje("SIN WIFI", "Revisa config.h");
  }
  delay(1500);
}

// Llamada desde la tarea de red mientras no hay WiFi: cada REINTENTO_WIFI_MS vuelve a
// probar las redes de config.h (WiFiMulti elige la disponible).
void reintentarWiFiSiToca() {
  static uint32_t ultimoIntento = 0;
  if (millis() - ultimoIntento < REINTENTO_WIFI_MS) return;
  ultimoIntento = millis();
  wifiMulti.run(ESPERA_CONEXION_WIFI_MS);
}

// ------------------------------------------------------------ envio (nucleo 0)
void tareaRed(void *param) {
  (void)param;
  WiFiClientSecure cliente;
  cliente.setInsecure();  // TODO: validar certificado (CA) antes de venderlo
  HTTPClient http;
  http.setReuse(true);
  http.setTimeout(10000);

  char url[160];
  snprintf(url, sizeof(url), "%s%s", SUPABASE_URL, RUTA_INGEST);
  static char cuerpo[2304];
  uint32_t ultimoIntento = 0;

  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(250));
    if (WiFi.status() != WL_CONNECTED) {
      reintentarWiFiSiToca();
      continue;
    }

    const uint32_t ahora = millis();
    bool urgente;
    uint8_t n;
    portENTER_CRITICAL(&mux);
    urgente = falla.pendiente || resultadoCalibracion.pendiente;
    n = nMuestras;
    portEXIT_CRITICAL(&mux);

    const uint32_t desde = ahora - ultimoIntento;
    if (!((urgente && desde >= REINTENTO_FALLA_MS) || (n > 0 && desde >= INTERVALO_ENVIO_MS))) continue;
    ultimoIntento = ahora;

    // Copia el estado compartido y arma el JSON fuera de la seccion critica.
    Muestra copia[MAX_MUESTRAS];
    uint8_t nc;
    Falla f;
    ResultadoCalibracion cal;
    portENTER_CRITICAL(&mux);
    nc = nMuestras;
    memcpy(copia, muestras, nc * sizeof(Muestra));
    f = falla;
    cal = resultadoCalibracion;
    portEXIT_CRITICAL(&mux);

    int len = snprintf(cuerpo, sizeof(cuerpo), "{\"fw\":\"%s\",\"lecturas\":[", FIRMWARE_VERSION);
    uint32_t ultimaSeqEnviada = 0;
    for (uint8_t i = 0; i < nc; i++) {
      if (len > (int)sizeof(cuerpo) - 200) break;  // deja sitio para falla, calibracion y cierre
      const float dt = (ahora - copia[i].tMs) / 1000.0f;
      len += snprintf(cuerpo + len, sizeof(cuerpo) - len, "%s{\"dt\":%.1f,\"a\":%.4f}",
                      i ? "," : "", dt, copia[i].a);
      ultimaSeqEnviada = copia[i].seq;
    }
    len += snprintf(cuerpo + len, sizeof(cuerpo) - len, "]");
    if (f.pendiente) {
      len += snprintf(cuerpo + len, sizeof(cuerpo) - len,
                      ",\"falla\":{\"codigo\":\"%s\",\"bias_v\":%.3f}", f.codigo, f.bias);
    }
    if (cal.pendiente) {
      len += snprintf(cuerpo + len, sizeof(cuerpo) - len, ",\"calibracion\":{\"ok\":%s", cal.ok ? "true" : "false");
      if (!isnan(cal.ruidoA)) len += snprintf(cuerpo + len, sizeof(cuerpo) - len, ",\"ruido_a\":%.4f", cal.ruidoA);
      if (!cal.ok) len += snprintf(cuerpo + len, sizeof(cuerpo) - len, ",\"motivo\":\"%s\"", cal.motivo);
      len += snprintf(cuerpo + len, sizeof(cuerpo) - len, "}");
    }
    snprintf(cuerpo + len, sizeof(cuerpo) - len, "}");

    if (!http.begin(cliente, url)) {
      Serial.println("RED: no pude iniciar la conexion HTTPS");
      continue;
    }
    http.addHeader("Content-Type", "application/json");
    http.addHeader("x-device-token", DEVICE_TOKEN);
    const int codigo = http.POST((uint8_t *)cuerpo, strlen(cuerpo));

    if (codigo == 200) {
      claveRechazada = false;
      // Leer siempre la respuesta (la conexion se reutiliza) y atender pedidos de la web.
      const String resp = http.getString();
      if (resp.indexOf("\"recalibrar\":true") >= 0) {
        Serial.println("RED: la web pidio recalibrar el cero.");
        solicitarCalibracion = true;
      }
      portENTER_CRITICAL(&mux);
      uint8_t k = 0;  // quita las muestras ya enviadas (por seq, aunque se hayan descartado otras)
      while (k < nMuestras && muestras[k].seq <= ultimaSeqEnviada) k++;
      if (k > 0) {
        memmove(&muestras[0], &muestras[k], (nMuestras - k) * sizeof(Muestra));
        nMuestras -= k;
      }
      if (f.pendiente && falla.seq == f.seq) falla.pendiente = false;
      if (cal.pendiente && resultadoCalibracion.seq == cal.seq) resultadoCalibracion.pendiente = false;
      portEXIT_CRITICAL(&mux);
    } else if (codigo == 401 || codigo == 403) {
      // La clave es fija (config.h): no se borra nada, se avisa y se reintenta mas tarde.
      Serial.println("RED: la nube rechazo DEVICE_TOKEN. Ejecuta 'npm run preparar-demo' y vuelve a subir el firmware.");
      claveRechazada = true;
      http.end();
      vTaskDelay(pdMS_TO_TICKS(ESPERA_CLAVE_INVALIDA_MS));
      continue;
    } else if (codigo > 0) {
      Serial.printf("RED: error HTTP %d: %s\n", codigo, http.getString().c_str());
    } else {
      Serial.printf("RED: error de conexion: %s\n", http.errorToString(codigo).c_str());
    }
    http.end();
  }
}

// ------------------------------------------------------------------- arduino
void setup() {
  Serial.begin(115200);
  Serial.printf("ESP32 SCT013 OLED v%s - GPIO34 - modo defensa (WiFi y clave fijas)\n", FIRMWARE_VERSION);
  Wire.begin(PIN_SDA, PIN_SCL);
  for (uint8_t direccion = 0x3C; direccion <= 0x3D; direccion++) {
    Wire.beginTransmission(direccion);
    if (Wire.endTransmission() == 0) {
      oledOK = pantalla.begin(SSD1306_SWITCHCAPVCC, direccion, true, false);
      if (oledOK) break;
    }
  }
  if (!oledOK) Serial.println("OLED no detectada: continuo por Monitor Serie.");
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_SENSOR, ADC_11db);

  prefs.begin("medidor", false);
  // Clave nueva (se volvio a ejecutar preparar-demo) = instalacion nueva: recalibrar el cero.
  if (prefs.getString("token", "") != DEVICE_TOKEN) {
    prefs.putString("token", DEVICE_TOKEN);
    prefs.remove("calok");
    prefs.remove("ruidoref");
  }
  conectarWiFi();

  if (!cargarCalibracion()) {
    Serial.println("Dejo SIN corriente el conductor durante el cero inicial.");
    mensaje("INICIO EN 5 SEGUNDOS", "Apaga el aparato");
    delay(5000);
    analogReadMilliVolts(PIN_SENSOR);
    calibrarRuido();
  }
  xTaskCreatePinnedToCore(tareaRed, "red", 16384, NULL, 1, NULL, 0);
}

void loop() {
  while (Serial.available()) {
    const char c = Serial.read();
    if (c == 'c' || c == 'C') solicitarCalibracion = true;
    if (c == 'C') forzarCalibracion = true;
  }
  if (solicitarCalibracion) {
    solicitarCalibracion = false;
    calibrarRuido();
  }

  const uint32_t t0 = millis();
  const Lectura r = medir();
  const bool valida = divisorOK(r) && rangoOK(r);

  if (!valida || !ceroOK) {
    filtroIniciado = false;
    corrienteFiltrada = NAN;
    const char *codigo;
    const char *estado;
    if (!divisorOK(r)) {
      codigo = "REVISAR_DIVISOR";
      estado = "REVISAR DIVISOR";
    } else if (!rangoOK(r)) {
      codigo = "FUERA_RANGO_ADC";
      estado = "FUERA RANGO ADC";
    } else {
      codigo = ceroFallido ? "CERO_FALLIDO" : "SIN_CALIBRAR_CERO";
      estado = ceroFallido ? "CERO FALLIDO" : "SIN CALIBRAR CERO";
    }
    mensaje(estado, (codigo[0] == 'S' || codigo[0] == 'C') ? "Envia c sin carga" : "Revisa cableado");
    Serial.printf("Vrms_bruto=%.3f mV | Bias=%.3f V | Min=%.3f V | Max=%.3f V | %s | A y VA no disponibles\n",
                  sqrt(r.varianza) * 1000.0, r.medio, r.minimo, r.maximo, estado);
    reportarFalla(codigo, r.medio);
    esperarHasta(t0 + INTERVALO_LECTURA_MS);
    return;
  }

  ultimaFallaCodigo[0] = '\0';  // sin falla: si reaparece, se vuelve a avisar
  const double corrienteBruta = convertirAmperios(sqrt(r.varianza));
  double varianzaNeta = varianzaSinPicos(r.varianza) - ruidoVarianza;
  // Se aplica aqui (no al calibrar) para que tambien valga con calibraciones ya guardadas.
  const double umbral = max(umbralVarianza, MARGEN_RUIDO * ruidoVarianza);
  bool bajoRuido = varianzaNeta <= umbral;
  if (varianzaNeta < 0 || bajoRuido) varianzaNeta = 0;
  double corrienteCorregida = convertirAmperios(sqrt(varianzaNeta));
  if (corrienteCorregida < CORRIENTE_MINIMA_A) {
    corrienteCorregida = 0;
    bajoRuido = true;
  }
  // Ante un salto grande (encender o cambiar de carga) se toma el valor medido: promediar
  // contra el valor viejo lo mostraba a medias 2-3 s y perdia energia en cada encendido.
  // La mediana pasa por un valor chico intermedio al encender, por eso no basta con "venia de 0".
  // El EMA queda solo para suavizar variaciones chicas de una misma carga.
  const bool salto = corrienteFiltrada == 0 ||
                     fabs(corrienteCorregida - corrienteFiltrada) > max(SALTO_MIN_A, SALTO_REL * corrienteCorregida);
  if (!filtroIniciado || bajoRuido || salto) corrienteFiltrada = corrienteCorregida;
  else corrienteFiltrada += ALPHA * (corrienteCorregida - corrienteFiltrada);
  filtroIniciado = true;
  const char *estado = claveRechazada ? "CLAVE INVALIDA" : bajoRuido ? "BAJO UMBRAL RUIDO" : "MIDIENDO RMS";
  mostrar(corrienteFiltrada, r, estado);
  Serial.printf("I_bruta=%.4f A | I_corregida=%.4f A | I_filtro=%.4f A | S~=%.2f VA | Bias=%.3f V | ruido_cal=%.4f A | %s\n",
                corrienteBruta, corrienteCorregida, corrienteFiltrada,
                corrienteFiltrada * VOLTAJE_RED, r.medio, convertirAmperios(sqrt(ruidoVarianza)), estado);
  agregarMuestra((float)corrienteFiltrada);
  esperarHasta(t0 + INTERVALO_LECTURA_MS);
}