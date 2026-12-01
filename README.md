# Pad16 Mini

Controlador de ritmos de **16 pads** como aplicación web instalable (PWA), pensado para **iPhone 17** en pantalla completa. Funciona **100 % sin conexión**: todos los sonidos se sintetizan en el propio dispositivo, sin descargar samples.

Inspirado en el controlador de pads Donner STARRYPAD MINI. Proyecto no oficial, sin relación con Donner.

![icono](icons/icon-192.png)

## Funciones

| Función del hardware | En la app |
|---|---|
| 16 pads RGB sensibles a la velocidad | 16 pads de colores con brillo según la intensidad. La velocidad depende de **dónde tocas** (el centro suena más fuerte), o puede ser **fija** o **humanizada** |
| Aftertouch | Mantén un pad y **desliza el dedo hacia arriba**: sube la intensidad del Note Repeat y añade vibrato a los sonidos melódicos |
| Presets 1–4 (mantener PAD 13–16 al encender) | **SHIFT + PAD 13–16**, o los botones PRESET 1–4 |
| Preset 1: Drum Rack · 2: FPC · 3: Garage Band | Tres kits sintetizados: *Drum Rack*, *FPC 808* y *Garage Kit* |
| Preset 4: PAD 9–16 como botones de control | PAD 9 Note Repeat · 10 Rate − · 11 Rate + · 12 Swing − · 13 Swing + · 14 Pad Bank − · 15 Pad Bank + · 16 Latch |
| Note Repeat / Rate / Swing / Latch | Repetición sincronizada al tempo, divisiones 1/4 → 1/32 (con tresillos), swing 50–75 %, latch (toca el pad otra vez para soltarlo) |
| Pad Bank +/− | Transporta todos los pads ±2 octavas |
| Edición de pads con MIDI Suite | **EDIT**: sonido (más de 35), color, afinación ±24 semitonos, volumen, panorama y modo One-shot/Gate. Todo se guarda en el dispositivo |
| LED de encendido / interruptor | Botón de encendido con LED |

También incluye: tempo (40–240 BPM) con **TAP**, metrónomo, pantalla LCD de estado, *choke* de hi-hat (el cerrado corta al abierto), pantalla siempre encendida mientras tocas y diseño adaptado a vertical y horizontal.

**Sin vibración ni gestos del navegador:** la app nunca usa la vibración. Además bloquea el zoom, el doble toque, la lupa, la selección de texto, el menú de pulsación larga y el rebote del scroll.

**Versión 1.0 sin conectividad:** todavía no incluye MIDI USB ni Bluetooth.

## Publicar en GitHub Pages

1. Crea un repositorio nuevo en GitHub (por ejemplo `pad16-mini`) y sube el contenido de esta carpeta a la rama `main`:
   ```bash
   git init
   git add .
   git commit -m "Pad16 Mini v1.0.0"
   git branch -M main
   git remote add origin https://github.com/TU_USUARIO/pad16-mini.git
   git push -u origin main
   ```
2. En GitHub, ve a **Settings → Pages → Build and deployment → Source** y elige **GitHub Actions**.
3. El flujo `.github/workflows/pages.yml` publica la app automáticamente en cada `push`. Quedará en
   `https://TU_USUARIO.github.io/pad16-mini/`

Todas las rutas son relativas, así que funciona en cualquier subcarpeta.

## Instalar en el iPhone

1. Abre la URL en **Safari**.
2. Toca **Compartir** → **Añadir a pantalla de inicio**.
3. Ábrela desde el icono: se abre a pantalla completa y funciona sin conexión.

> Consejo: la app pide al sistema el modo de reproducción para que suene aunque tengas el interruptor de silencio activado. Si no oyes nada, sube el volumen.

## Probar en local

```bash
python3 -m http.server 8000
# abre http://localhost:8000
```

El *service worker* solo se activa con HTTPS o en `localhost`.

## Publicar una actualización

Cambia `CACHE_VERSION` en `sw.js` (por ejemplo `pad16mini-v1.0.1`) antes de hacer `push`. Así los iPhone que ya tienen la app instalada descargan la versión nueva.

## Estructura

```
├── index.html              Interfaz
├── manifest.webmanifest    Manifiesto PWA (pantalla completa, iconos)
├── sw.js                   Service worker (caché offline)
├── css/app.css             Estilos (iPhone 17: 402×874 pt, safe areas)
├── js/app.js               Lógica: pads, note repeat, presets, editor, ajustes
├── js/sounds.js            Síntesis de los sonidos (Web Audio)
├── icons/                  Iconos PWA, apple-touch-icon y favicon
└── .github/workflows/      Despliegue automático a GitHub Pages
```

## Ideas para la versión 2

- Conectividad MIDI. Safari para iOS **no** admite Web MIDI, así que en iPhone haría falta una app nativa (por ejemplo, un envoltorio con Capacitor y CoreMIDI/BLE-MIDI). En Chrome de escritorio y Android sí se puede usar Web MIDI.
- Grabador de patrones o looper.
- Importar tus propios samples.

## Licencia

MIT
