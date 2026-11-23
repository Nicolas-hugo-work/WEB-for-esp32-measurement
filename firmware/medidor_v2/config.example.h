// Copia este archivo como config.h (o genéralo con `npm run preparar-demo`).
// config.h NO se sube a git: lleva las claves del WiFi y la clave del medidor.
#pragma once

struct RedWifi {
  const char *ssid;
  const char *clave;
};

// Redes que el ESP32 prueba en orden de disponibilidad (solo 2,4 GHz).
// Pon la de casa y el hotspot del celular que llevarás a la defensa.
constexpr RedWifi WIFI_REDES[] = {
    {"RedDeCasa", "clave-de-casa"},
    {"HotspotDefensa", "clave-del-hotspot"},
};

// Clave del medidor (64 caracteres hex). La escribe `npm run preparar-demo`.
// Con este valor de ejemplo la nube responde 401 y la OLED muestra «CLAVE INVALIDA».
constexpr char DEVICE_TOKEN[] = "0000000000000000000000000000000000000000000000000000000000000000";
