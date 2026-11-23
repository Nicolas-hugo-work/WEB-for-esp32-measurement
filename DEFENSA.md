# Modo «defensa de proyecto»

Esta variante muestra el medidor en vivo sin el flujo comercial:

- **Sin login:** la web entra sola con una cuenta de demostración y abre directo el dashboard.
- **Sin portal WiFi ni códigos:** el ESP32 trae en el código las redes WiFi y su clave (`config.h`).
- **Con la web completa:** lecturas en vivo, histórico, costo en Bs, alertas en pantalla, fallas, «Recalibrar cero» y la página **Proyecto**, que explica el sistema.

La versión comercial (registro, portal WiFi y vinculación por código) quedó en el tag de git `v2-comercial`.

## Preparación (una sola vez)

### 1. Cuenta de demostración
Regístrate en la web con un correo solo para la demo, por ejemplo un alias de Gmail: `tucorreo+demo@gmail.com`. Confirma el correo con el enlace que llega a tu bandeja.

### 2. Web en modo defensa (Vercel)
En **Vercel → mi-consumo → Settings → Environment Variables → Production**, agrega:

| Variable | Valor |
|---|---|
| `VITE_DEMO_EMAIL` | correo de la cuenta demo |
| `VITE_DEMO_PASSWORD` | contraseña de la cuenta demo |

Después vuelve a desplegar (*Deployments → Redeploy*). Sin esas variables, la web funciona como siempre, con login.

> Las credenciales quedan visibles en el código de la página publicada. Usa una cuenta que solo tenga el medidor de la defensa y cambia su contraseña cuando termine.

### 3. Firmware
1. En `firmware/medidor_v2/`, copia `config.example.h` como `config.h`.
2. Sube el firmware con el Arduino IDE. Necesitas *Adafruit SSD1306* y *Adafruit GFX*; WiFiManager ya no hace falta.
3. Anota la **MAC** que muestran la OLED y el Monitor Serie (115200 baudios).

### 4. Vincular sin portal
Desde la raíz del repo:

```bash
npm run preparar-demo -- --mac A4:CF:12:9B:00:7E \
  --wifi "RedDeCasa:clave" --wifi "HotspotDelCelular:clave" \
  --aparato Plancha --nombre "Plancha" --umbral 4 --segundos 10
```

- El script pide el correo y la contraseña de la cuenta demo. También puedes pasarlos con `--email` y `--clave`, o con las variables de entorno `DEMO_EMAIL` y `DEMO_PASSWORD`.
- Vincula la MAC con la cuenta, escribe `config.h` con las redes y la clave del medidor, y comprueba la clave con la nube.
- Usa `--aparato` con un tipo del catálogo. `--umbral` (A) y `--segundos` son opcionales: si no los pones, el límite es automático (nominal + 20 %).
- Vuelve a subir el firmware **con el aparato apagado**. Con una clave nueva, el ESP32 mide el cero al arrancar.
- Puedes volver a ejecutar el script con la misma MAC: el historial se conserva.

## Antes de entrar al aula
- Activa el hotspot del celular con el nombre y la clave que pusiste en `--wifi`. Debe ser de 2,4 GHz.
- Enciende el ESP32: la OLED muestra la red y la IP. Al rato, la web muestra **En línea**.
- Abre https://mi-consumo-mu.vercel.app en el celular o el proyector. Entra directo al dashboard.
- Para recibir notificaciones push en Android: ve a Ajustes y toca **Activar avisos**.

## Guion sugerido (≈ 10 min)
1. **Proyecto:** el problema, el recorrido de la señal (sensor → divisor → ADC → nube → web) y las fórmulas.
2. **Hardware:** el SCT-013 abraza un solo conductor; el divisor centra la señal en 1,65 V.
3. **En vivo:** enciende el aparato. La corriente y los VA suben, y el gráfico muestra la línea del límite.
4. **Alerta:** supera el límite durante los segundos configurados. Aparece el aviso rojo (y el push en Android). Toca «Entendido».
5. **Histórico y costo:** pestañas *Por hora* y *Por día*, y el costo en Bs con la tarifa de Ajustes.
6. **Calibración y fallas:** apaga el aparato y toca «Recalibrar cero». La OLED muestra «CALIBRO RUIDO». Explica los códigos de falla.

## Si algo falla
| Síntoma | Qué hacer |
|---|---|
| OLED: «SIN WIFI» | El hotspot no es de 2,4 GHz, o el nombre o la clave no coinciden con `config.h`. |
| OLED: «CLAVE INVALIDA» | Ejecuta `npm run preparar-demo` de nuevo y vuelve a subir el firmware. |
| La web muestra un error al entrar | Revisa que la cuenta demo esté confirmada y que las variables de Vercel sean correctas. |
| Corriente distinta de 0 con el aparato apagado | Usa «Recalibrar cero», o envía `c` por el Monitor Serie. |
| La web dice «Todavía no hay un medidor» | Falta el paso 4. |

## Probar sin el ESP32 (local)
```bash
npm run db:start && npm run functions            # Supabase local
npm run preparar-demo -- --local --mac aa:bb:cc:dd:ee:01 --wifi "X:y" --aparato Refrigerador
npm run simular -- enviar 0.7 --pico 3 --cada 60  # usa la clave de config.h
cd web && VITE_DEMO_EMAIL=… VITE_DEMO_PASSWORD=… npm run dev
```
Las pruebas E2E del modo defensa están en `web/e2e/defensa.spec.ts`. Se corren con `E2E_DEMO_URL`, `E2E_DEMO_EMAIL`, `E2E_DEMO_PASSWORD` y `E2E_PUBLISHABLE_KEY`.
