# Modo «defensa de proyecto»

La web corre **en tu laptop**, conectada a Supabase en la nube:

- **Sin login:** entra sola con tu cuenta y abre directo el dashboard.
- **Sin portal WiFi ni códigos:** el ESP32 trae en el código las redes WiFi y su clave (`config.h`).
- **Sin Vercel ni cuentas nuevas.** Tu contraseña queda solo en tu PC (`web/.env.defensa.local`, que no se sube a git).
- **Con todo lo de la web:** lecturas en vivo, histórico, costo en Bs, alertas en pantalla, fallas, «Recalibrar cero» y la página **Proyecto**, que explica el sistema.

La versión comercial (registro, portal WiFi y vinculación por código) quedó en el tag de git `v2-comercial`.

## Preparación (una sola vez)

### 1. La cuenta
`web/.env.defensa.local` ya tiene tu cuenta (`VITE_DEMO_EMAIL` y `VITE_DEMO_PASSWORD`). Si cambias la contraseña, cámbiala también ahí.

### 2. Firmware y MAC
1. En `firmware/medidor_v2/`, copia `config.example.h` como `config.h`.
2. Sube el firmware con el Arduino IDE. Solo necesitas *Adafruit SSD1306* y *Adafruit GFX*.
3. Anota la **MAC** que muestran la OLED y el Monitor Serie (115200 baudios).

### 3. Vincular sin portal
Desde la raíz del repo:

```bash
npm run preparar-demo -- --mac A4:CF:12:9B:00:7E --wifi "HotspotDelCelular:clave" --wifi "RedDeCasa:clave" --aparato Plancha --umbral 4 --segundos 10
```

- Usa la cuenta de `web/.env.defensa.local`, vincula la MAC, escribe `config.h` con las redes y la clave del medidor, y comprueba la clave con la nube.
- `--aparato` debe ser un tipo del catálogo. `--umbral` (en A, admite `1,5`) y `--segundos` son opcionales: sin ellos, el límite es automático (nominal + 20 %).
- **Vuelve a subir el firmware** con el aparato apagado. Con la clave nueva, el ESP32 mide el cero al arrancar.
- Puedes repetirlo con la misma MAC: el historial se conserva.

## El día de la defensa
1. Activa el **hotspot del celular** (2,4 GHz) y conecta la laptop a ese mismo hotspot.
2. En la laptop, desde la raíz del repo, ejecuta `npm run defensa`.
3. Abre **http://localhost:4173** en la laptop o el proyector. Entra directo al dashboard.
   - Desde un celular conectado al mismo hotspot: `http://IP-DE-LA-LAPTOP:4173` (la IP aparece en la consola).
4. Enciende el ESP32: la OLED muestra la red y la IP. Al rato, la web muestra **En línea**.

### Notificaciones push en la laptop
Funcionan en **http://localhost:4173**: para el navegador, `localhost` cuenta como sitio seguro. No funcionan al entrar por la IP desde un celular, porque ahí hace falta HTTPS.

1. En la laptop, abre **Ajustes → Activar avisos** y acepta el permiso de Chrome. El registro con Google puede tardar hasta ~30 s.
2. Revisa que Windows deje mostrar notificaciones de Chrome (*Configuración → Sistema → Notificaciones*) y que el modo «No molestar» esté apagado.
3. Deja Chrome abierto. Cuando el aparato pase el límite, llega la notificación, y al tocarla se abre el dashboard.

El sistema manda **como máximo una alerta por minuto** por medidor, para no llenar de avisos mientras el sobreconsumo continúa. Antes eran 30 min.

Para que en la nube sea 1 min, pega el contenido de `supabase/migrations/20261123000000_enfriamiento_1min.sql` en el **SQL Editor** de Supabase y ejecútalo (una sola vez).

## Guion sugerido (≈ 10 min)
1. **Proyecto:** el problema, el recorrido de la señal (sensor → divisor → ADC → nube → web) y las fórmulas.
2. **Hardware:** el SCT-013 abraza un solo conductor; el divisor centra la señal en 1,65 V.
3. **En vivo:** enciende el aparato. La corriente y los VA suben, y el gráfico muestra la línea del límite.
4. **Alerta:** supera el límite durante los segundos configurados. Aparece el aviso rojo; toca «Entendido».
5. **Histórico y costo:** pestañas *Por hora* y *Por día*, y el costo en Bs con la tarifa de Ajustes.
6. **Calibración y fallas:** apaga el aparato y toca «Recalibrar cero». La OLED muestra «CALIBRO RUIDO». Explica los códigos de falla.

## Si algo falla
| Síntoma | Qué hacer |
|---|---|
| OLED: «SIN WIFI» | El hotspot no es de 2,4 GHz, o el nombre o la clave no coinciden con `config.h`. |
| OLED: «CLAVE INVALIDA» | Ejecuta `npm run preparar-demo` de nuevo y vuelve a subir el firmware. |
| La web muestra un error al entrar | Revisa el correo y la contraseña en `web/.env.defensa.local`, y que la laptop tenga internet. |
| Corriente distinta de 0 con el aparato apagado | Usa «Recalibrar cero», o envía `c` por el Monitor Serie. |
| La web dice «Todavía no hay un medidor» | Falta el paso 3 de la preparación. |

## Opcional: publicarla en internet (Vercel)
Si alguna vez la quieres en una URL pública con login automático, agrega `VITE_DEMO_EMAIL` y `VITE_DEMO_PASSWORD` en *Vercel → Settings → Environment Variables* y vuelve a desplegar. ⚠️ La contraseña quedaría visible en el código de la página: usa una cuenta solo para eso.

## Probar sin el ESP32 (todo local)
```bash
npm run db:start && npm run functions            # Supabase local
npm run preparar-demo -- --local --email … --clave … --mac aa:bb:cc:dd:ee:01 --wifi "X:y" --aparato Refrigerador
npm run simular -- enviar 0.7 --pico 3 --cada 60  # usa la clave de config.h
```
Las pruebas E2E del modo defensa están en `web/e2e/defensa.spec.ts`. Se corren con `E2E_DEMO_URL`, `E2E_DEMO_EMAIL`, `E2E_DEMO_PASSWORD` y `E2E_PUBLISHABLE_KEY`.
