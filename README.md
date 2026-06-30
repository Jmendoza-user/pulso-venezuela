# Pulso Venezuela Open

**Plataforma abierta de evaluacion estructural post-terremoto.**

Tras un sismo, los equipos de ingenieria evaluan miles de edificios para decidir cuales
son habitables y cuales no. Ese trabajo suele quedar en planillas de papel dispersas. Esta
herramienta lo centraliza: un **mapa 3D** donde cada edificio se puede inspeccionar, y una
**ficha tecnica por edificio** siguiendo el semaforo de la escala **ATC-20**
(habitable / uso restringido / inseguro / colapsado).

> El objetivo es dar a ingenieros y personal de campo un registro vivo, compartido y
> geolocalizado de la evaluacion estructural, en lugar de formularios sueltos.

Es un nucleo extraido y depurado de un proyecto mayor, publicado como software libre para
que cualquier ciudad o brigada lo despliegue y lo adapte a su emergencia.

---

## Que hace

- **Mapa 3D real** (ArcGIS Maps SDK for JavaScript): terreno con relieve y edificios 3D
  reales (capa Esri3D), con seleccion y resaltado al pasar el cursor.
- **Ficha tecnica por edificio**: identificacion (uso, estructura, pisos, anio, ocupantes),
  evaluacion (nivel de dano ATC-20, danos observados, recomendacion, evaluador), fotos y
  campos personalizados. Una ficha por edificio (por OBJECTID o por proximidad < 30 m).
- **Semaforo en el mapa**: cada edificio con ficha se pinta segun su nivel de dano
  (gris / verde / amarillo / rojo / granate).
- **Buscador**: por nombre de edificio (fichas locales) y por lugar (OpenStreetMap / Nominatim).
- **Autocompletar con IA (opcional)**: dado el nombre + la ubicacion, sugiere campos a
  partir de busqueda web. Es **solo una sugerencia editable, nunca verdad automatica**, y
  si no hay clave de IA configurada, el boton degrada con un mensaje (no rompe).

---

## Stack

- **Next.js 16** (App Router) + **React 19** + **TypeScript**
- **Tailwind CSS v4**
- **framer-motion**, **lucide-react**
- **ArcGIS Maps SDK for JavaScript** — cargado desde el CDN de Esri en tiempo de ejecucion
  (no se empaqueta en el build).
- Persistencia **file-based** (JSONL): no requiere base de datos para arrancar.

---

## Requisitos

- **Node.js 20+** y npm.
- **API key de ArcGIS (obligatoria)** para que el mapa cargue. Es gratuita: crea una en
  [ArcGIS Location Platform](https://location.arcgis.com). Es una clave publica (va al
  navegador): restringela por dominio/referrer en el portal de ArcGIS.
- **API key de Gemini (opcional)** solo si quieres el boton "Autocompletar con IA". Clave
  gratuita en [Google AI Studio](https://aistudio.google.com/app/apikey).

---

## Configuracion

```bash
cp .env.example .env.local
# edita .env.local y pon tu NEXT_PUBLIC_ARCGIS_API_KEY (y, opcional, GEMINI_API_KEY)
```

Variables (ver `.env.example`):

| Variable | Obligatoria | Para que sirve |
|---|---|---|
| `NEXT_PUBLIC_ARCGIS_API_KEY` | Si | Cargar el mapa 3D de ArcGIS. |
| `GEMINI_API_KEY` | No | Autocompletar ficha con IA (tier free). |
| `GEMINI_PAID_API_KEY` | No | Fallback de pago ante limite 429. |
| `PULSOVE_EDIFICIOS_FICHA_PATH` | No | Ruta del JSONL de fichas (def. `data/edificios-ficha.jsonl`). |
| `PULSOVE_IMG_DIR` | No | Carpeta de fotos subidas (def. `data/reportes-img`). |

### Datos de ejemplo

El repo incluye `data/edificios-ficha.example.jsonl` con **una ficha ficticia** para
ilustrar el formato. Para arrancar con ese dato cargado:

```bash
cp data/edificios-ficha.example.jsonl data/edificios-ficha.jsonl
```

El archivo de runtime (`data/edificios-ficha.jsonl`) y las fotos subidas estan en
`.gitignore`: **nunca se versionan datos reales**.

---

## Como correr

```bash
npm install
npm run dev      # desarrollo en http://localhost:3000
```

```bash
npm run build    # build de produccion
npm run start    # servir el build
```

---

## Estructura

```
.
├── data/                         # almacen file-based (JSONL + fotos); solo el .example se versiona
├── src/
│   ├── app/
│   │   ├── page.tsx              # ruta principal
│   │   ├── EvaluacionClient.tsx  # vista: mapa + buscador + panel de ficha (ATC-20)
│   │   ├── EsriScene.tsx         # mapa 3D ArcGIS (SDK desde CDN)
│   │   └── api/pulsove/
│   │       ├── edificios-ficha/        # GET/POST de fichas (upsert por edificio)
│   │       ├── edificios-ficha/buscar/ # autocompletar con IA (Gemini, opcional)
│   │       ├── osm-nombre/              # nombre del edificio mas cercano (Overpass/OSM)
│   │       ├── buscar-osm/              # buscador de lugares (Nominatim/OSM)
│   │       ├── reporte/imagen/          # subida de fotos
│   │       └── img/[id]/                # servir fotos
│   ├── lib/pulsove/
│   │   ├── edificios-ficha-types.ts    # esquema + enums + colores ATC-20 (client-safe)
│   │   ├── edificios-ficha-store.ts    # persistencia JSONL (server-only)
│   │   ├── api-guard.ts                # rate limit por IP + helper JSON
│   │   └── gemini-grounding.ts         # busqueda web con grounding (opcional)
│   └── styles/globals.css
└── ...
```

---

## Notas

- Los servicios externos de OpenStreetMap (Overpass y Nominatim) exigen un `User-Agent`
  identificable. Cambia el contacto de ejemplo en
  `src/app/api/pulsove/osm-nombre/route.ts` y `buscar-osm/route.ts` por el tuyo, y respeta
  sus politicas de uso.
- El `VIEWBOX` del buscador de lugares esta sesgado a una zona costera de Venezuela;
  ajustalo a la region que estes evaluando en `src/app/api/pulsove/buscar-osm/route.ts`.
- La IA de autocompletado es **optimista**: trata sus sugerencias como datos a verificar,
  no como verdad. La decision estructural siempre es del ingeniero.

---

## Licencia

MIT — ver [LICENSE](./LICENSE). Copyright (c) 2026 J4 Smart Solutions.
