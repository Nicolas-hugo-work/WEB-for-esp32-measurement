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
npm run preparar-demo -- --mac A4:CF:12:9B:00:7E --wifi "HotspotDelCelular:clave" --wifi "RedDeCasa:clave" --aparato "Cargador laptop gamer" --umbral 2 --segundos 10
```

- Usa la cuenta de `web/.env.defensa.local`, vincula la MAC, escribe `config.h` con las redes y la clave del medidor, y comprueba la clave con la nube.
- `--aparato` debe ser un tipo del catálogo. `--umbral` (en A, admite `1,5`) y `--segundos` son opcionales: sin ellos, el límite es automático (nominal + 20 %).
- **Vuelve a subir el firmware** con el aparato apagado. Con la clave nueva, el ESP32 mide el cero al arrancar.
- Puedes repetirlo con la misma MAC: el historial se conserva.

## Antes del día
- **Supabase despierto:** el plan gratuito pausa el proyecto tras 7 días sin actividad. Enciende el ESP32 (o abre la web) al menos una vez en la semana previa.
- **Ensayo:** la tabla de la página **Proyecto** ya tiene «sin carga» y la plancha. `npm run ensayo` (3 etapas del cargador: sin carga, reposo, jugando) **reemplaza la tabla entera**: si lo vuelves a correr, la fila de la plancha desaparece.
- **Alerta de la demo:** 2 A sostenidos 10 s. La laptop jugando (≤ 1,2 A) nunca la dispara; la plancha sí.
- **Plancha sola:** con 7 vueltas el rango es ≈ 7 A. La plancha (≈ 5,8 A) más el cargador (≈ 1,2 A) quedan justo en el borde; si se pasa, el ESP32 marca `FUERA_RANGO_ADC` y no envía lecturas (ni alerta). Para la alerta, desenchufa antes el cargador.

## El día de la defensa
0. **Sincroniza la hora de Windows** (*Configuración → Hora e idioma → Sincronizar ahora*). Si el reloj se desfasa más de 60 s, la web marca «Sin conexión» aunque lleguen datos.
1. Activa el **hotspot** (2,4 GHz) y conecta la laptop a ese mismo hotspot.
2. En la laptop, desde la raíz del repo, ejecuta `npm run defensa`.
3. Abre **http://localhost:4173** en la laptop o el proyector. Entra directo al dashboard.
   - `npm run defensa` solo responde en esta laptop. Para abrirla desde un celular del mismo hotspot usa `npm run defensa:red` y entra a `http://IP-DE-LA-LAPTOP:4173`. ⚠️ Así cualquiera en esa red puede ver la contraseña de la cuenta dentro del código de la página.
4. Enciende el ESP32 **alimentado por la laptop a batería** (sin su cargador: así no entra ruido de la red). La OLED muestra la red y la IP. Al rato, la web muestra **En línea**.
5. El cable pasa **7 veces** por la pinza (rango ≈ 7 A, unos 1500 W). Recalibra el cero **siempre con todo desenchufado**: si había algo encendido, el ESP32 rechaza la calibración y la web muestra «Recalibración fallida». El medidor sigue midiendo con el cero anterior: desenchufa y repite.

### Notificaciones push en la laptop
Funcionan en **http://localhost:4173**: para el navegador, `localhost` cuenta como sitio seguro. No funcionan al entrar por la IP desde un celular, porque ahí hace falta HTTPS.

1. En la laptop, abre **Ajustes → Activar avisos** y acepta el permiso de Chrome. El registro con Google puede tardar hasta ~30 s.
2. Revisa que Windows deje mostrar notificaciones de Chrome (*Configuración → Sistema → Notificaciones*) y que el modo «No molestar» esté apagado.
3. Deja Chrome abierto. Cuando el aparato pase el límite, llega la notificación, y al tocarla se abre el dashboard.

El sistema manda **como máximo una alerta por minuto** por medidor, para no llenar de avisos mientras el sobreconsumo continúa. Ya está aplicado en la nube: **no pegues migraciones viejas en el SQL Editor**, porque usan nombres de tablas anteriores y romperían la recepción de lecturas.

## Guion sugerido (≈ 10 min)
1. **Proyecto:** el problema, el recorrido de la señal (sensor → divisor → ADC → nube → web) y las fórmulas.
2. **Hardware:** el SCT-013 abraza un solo conductor; el divisor centra la señal en 1,65 V.
3. **En vivo:** enchufa el cargador Acer (230 W) con la laptop en reposo y luego jugando. La corriente, los VA y los W estimados (FP 0,95) suben, y el gráfico muestra la línea del límite.
4. **Alerta:** desenchufa el cargador y enchufa **solo la plancha** (1000–1500 W, ≈ 4,5–6,8 A, resistiva) en la extensión que pasa por la pinza. Supera 2 A y, tras 10 s sostenidos, aparece el aviso rojo: en total tarda **unos 15–25 s** (filtro, 10 s sostenidos, envío cada 3 s y la web que consulta cada 10 s). Toca «Entendido». Su termostato la corta a ratos: si no llega a 10 s seguidos, baja «segundos» a 6.
5. **Histórico y costo:** pestañas *Por hora* y *Por día*, y el costo en Bs con la tarifa de Ajustes. El consumo y el costo de «hoy» se refrescan cada 5 min: pulsa **F5** para ver al instante lo que sumó la plancha.
6. **Calibración y fallas:** desenchufa todo y toca «Recalibrar cero». La OLED muestra «CALIBRO RUIDO». Explica los códigos de falla.

## Si algo falla
| Síntoma | Qué hacer |
|---|---|
| OLED: «SIN WIFI» | El hotspot no es de 2,4 GHz, o el nombre o la clave no coinciden con `config.h`. |
| OLED: «CLAVE INVALIDA» | Ejecuta `npm run preparar-demo` de nuevo y vuelve a subir el firmware. |
| La web muestra un error al entrar | Revisa el correo y la contraseña en `web/.env.defensa.local`, y que la laptop tenga internet. |
| Corriente distinta de 0 con el aparato apagado | Desenchufa todo y usa «Recalibrar cero», o envía `c` por el Monitor Serie. |
| OLED o web: «FUERA RANGO ADC» con la plancha enchufada | Plancha + cargador pasan el rango y no se envían lecturas. Deja solo la plancha. |
| El costo de hoy no cambia | Se refresca cada 5 min: pulsa F5. |
| «Recalibración fallida» con todo desenchufado | El ruido del circuito subió de verdad (revisa cables y alimentación). Para aceptar ese ruido como nuevo cero, envía `C` (mayúscula) por el Monitor Serie. |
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

## Límites conocidos (trabajo futuro)
- No se mide el voltaje: se suponen 220 V (±10 % real). Tampoco el factor de potencia: se supone 0,95, que es el del cargador con PFC. Para la plancha (resistiva, FP 1) los W, la energía y el costo salen ~5 % bajos; para el cargador en reposo (FP real menor) salen algo altos.
- Sin instrumento de referencia la precisión es estimada (±10–15 %). Con una pinza amperimétrica se podría calibrar la ganancia. Cerca del tope del ADC (≈ 2,5–3,1 V, cargas de más de ~5 A) el ESP32 es menos lineal y puede medir algo de menos.
- La tarifa es plana; la real es escalonada y tiene cargos fijos.
- Sin WiFi el ESP32 guarda solo 1 minuto de lecturas. Mientras calibra, está en falla o fuera de rango, no hay lecturas y esa energía cuenta como 0.
- Al encender una carga, la mediana de 5 lecturas (que descarta picos de ruido) tarda ~2 s en mostrarla: esos segundos no suman energía.
- Si una respuesta del servidor se pierde, el ESP32 reenvía el lote y esas lecturas pueden contarse dos veces (no se envía número de secuencia).
- Las horas guardadas antes del 3-dic-2026 tienen ~3 % menos lecturas de las reales (redondeo a segundos, ya corregido).
- Enviar cada 3 s gasta unas 864 000 llamadas al mes: para uso diario convendría cada 10–15 s (cuota del plan gratuito).
