'use client';

/**
 * EsriScene — mapa REAL 3D con ArcGIS Maps SDK for JavaScript (@arcgis/core).
 *
 * Version slim para evaluacion estructural:
 *   - Terreno con relieve real (ground: world-elevation).
 *   - Edificios 3D realistas (Esri3D_Buildings_v1, I3S streaming/LOD).
 *   - Highlights por nivel de dano (semaforo ATC-20) sobre cada edificio con ficha.
 *   - Hover/seleccion de edificio -> click devuelve el edificio (onBuilding) para abrir su ficha.
 *   - Buscador: focusPoint vuela a una coordenada.
 *   - Marcadores genericos + marcadores de fichas geocodificadas (sin malla 3D bajo la coord).
 *
 * Todo el SDK se carga del CDN de Esri en RUNTIME (webpackIgnore/turbopackIgnore),
 * NO se bundlea: @arcgis/core es enorme y compilarlo revienta la memoria del build.
 */

import { useEffect, useRef } from 'react';
import { type EdificioFicha } from '@/lib/pulsove/edificios-ficha-types';

// Marcador generico en espacio-pantalla (epicentros / puntos de interes / fichas).
export interface WarMapMarker {
  id: string;
  lon: number;
  lat: number;
  color: string;
  size: number;       // diametro px (espacio-pantalla)
  shape?: 'dot' | 'diamond';
  ring?: boolean;     // anillo (resaltado)
  icon?: 'replica' | 'evento' | 'noticia';
  count?: number;
  label?: string;
  data: unknown;      // payload para el menu contextual
}

const ARCGIS_VER = '5.1';
const ARCGIS_CDN = `https://js.arcgis.com/${ARCGIS_VER}/@arcgis/core`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const loadArc = (m: string): Promise<any> =>
  import(/* webpackIgnore: true */ /* turbopackIgnore: true */ `${ARCGIS_CDN}/${m}.js`);

// Edificios 3D realistas de Esri (Esri3D_Buildings_v1, I3S) — ciudad entera en 3D
// con streaming/LOD, alturas y formas reales (no cubos).
const ESRI3D_BUILDINGS_URL =
  'https://basemaps3d.arcgis.com/arcgis/rest/services/Esri3D_Buildings_v1/SceneServer/layers/0';
// Etiquetas 3D (lugares/calles) variante oscura, para el tema dark.
const LABELS_3D_URL =
  'https://basemaps3d.arcgis.com/arcgis/rest/services/Open3D_DarkLabels_v1/SceneServer/layers/0';

// Vista nacional inicial (Venezuela desde arriba) + terreno real.
const HOME = { center: [-66.4, 8.0] as [number, number], zoom: 6, tilt: 8, heading: 0 };
const WORLD_ELEVATION_URL = 'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer';

// Iconos glificos (paths lucide, viewBox 24) para diferenciar marcadores.
const ICON_PATHS: Record<string, string> = {
  replica: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  evento: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  noticia: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/>',
};
function iconMarkerUrl(kind: string, color: string): string {
  const paths = ICON_PATHS[kind] || '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 36 36">`
    + `<circle cx="18" cy="18" r="15" fill="${color}" stroke="#0b1220" stroke-width="2.2"/>`
    + `<g transform="translate(8 8) scale(.83)" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`
    + `</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export default function EsriScene({
  markers, fichas, onMarker, showAfectados, pickMode, onMapPick, onBuilding, focusPoint,
}: {
  markers: WarMapMarker[];
  fichas?: EdificioFicha[];
  focusPoint?: { lat: number; lon: number; k: number } | null;
  onMarker: (data: unknown) => void;
  showAfectados?: boolean;
  pickMode?: boolean;
  onMapPick?: (p: { lat: number; lon: number }) => void;
  onBuilding?: (b: { id: string; lat: number; lon: number; damage: number; nombre?: string }) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const viewRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const markersLayerRef = useRef<any>(null);
  const fichasRef = useRef<EdificioFicha[]>(fichas ?? []);
  fichasRef.current = fichas ?? [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fichaHL = useRef<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fichaMkRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const buildingsLVRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const selectBldgH = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const baseRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const GraphicRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hoverHandle = useRef<any>(null);

  // Callbacks vivos (refs) para no reinicializar la escena en cada render.
  const onMarkerRef = useRef(onMarker); onMarkerRef.current = onMarker;
  const onMapPickRef = useRef(onMapPick); onMapPickRef.current = onMapPick;
  const onBuildingRef = useRef(onBuilding); onBuildingRef.current = onBuilding;
  const pickModeRef = useRef(pickMode); pickModeRef.current = pickMode;
  const markersData = useRef<WarMapMarker[]>(markers); markersData.current = markers;

  // ── Init de la escena (una vez) ──────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let view: any;
    (async () => {
      // Inyecta el CSS del SDK desde el CDN (no se bundlea).
      if (!document.getElementById('arcgis-css')) {
        const l = document.createElement('link');
        l.id = 'arcgis-css'; l.rel = 'stylesheet';
        l.href = `${ARCGIS_CDN}/assets/esri/themes/dark/main.css`;
        document.head.appendChild(l);
      }

      const [
        { default: esriConfig },
        { default: EsriMap },
        { default: SceneView },
        { default: GraphicsLayer },
        { default: Graphic },
        { default: ElevationLayer },
        { default: SceneLayer },
      ] = await Promise.all([
        loadArc('config'),
        loadArc('Map'),
        loadArc('views/SceneView'),
        loadArc('layers/GraphicsLayer'),
        loadArc('Graphic'),
        loadArc('layers/ElevationLayer'),
        loadArc('layers/SceneLayer'),
      ]);
      if (cancelled || !ref.current) return;
      GraphicRef.current = Graphic;

      // API key (para servicios Esri) y ruta de assets del CDN.
      esriConfig.apiKey = process.env.NEXT_PUBLIC_ARCGIS_API_KEY || '';
      esriConfig.assetsPath = `${ARCGIS_CDN}/assets`;

      const map = new EsriMap({
        basemap: 'arcgis/dark-gray',
        ground: { layers: [new ElevationLayer({ url: WORLD_ELEVATION_URL })] },
      });

      // CAPA DE EDIFICIOS 3D — Esri3D_Buildings_v1 (I3S, hospedada por Esri).
      try {
        const buildings = new SceneLayer({
          url: ESRI3D_BUILDINGS_URL,
          title: 'Edificios 3D',
          visible: !!showAfectados,
          popupEnabled: false,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          renderer: {
            type: 'simple',
            symbol: { type: 'mesh-3d', symbolLayers: [{ type: 'fill', material: { color: [148, 154, 165], colorMixMode: 'tint' } }] },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
          } as any,
        });
        map.add(buildings);
        baseRef.current = buildings;

        const labels3d = new SceneLayer({ url: LABELS_3D_URL, title: 'Lugares y calles', popupEnabled: false });
        map.add(labels3d);
      } catch (err) { console.error('[EsriScene] Esri 3D buildings error:', err); }

      // Marcadores genericos en tamano-pantalla.
      const mkLayer = new GraphicsLayer({ title: 'Marcadores', elevationInfo: { mode: 'on-the-ground' } });
      map.add(mkLayer);
      markersLayerRef.current = mkLayer;

      // Marcadores de fichas geocodificadas que no caen sobre una malla 3D.
      const fmk = new GraphicsLayer({ title: 'Fichas (marcadores)', elevationInfo: { mode: 'relative-to-ground' } });
      map.add(fmk);
      fichaMkRef.current = fmk;

      view = new SceneView({
        container: ref.current,
        map,
        center: HOME.center,
        zoom: HOME.zoom,
        qualityProfile: 'high',
        ui: { components: [] },
        environment: {
          atmosphereEnabled: true,
          starsEnabled: false,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          lighting: { type: 'sun', date: new Date('2026-06-29T20:30:00Z'), directShadowsEnabled: true, ambientOcclusionEnabled: true } as any,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any);
      viewRef.current = view;
      if (view.popup) view.popup.autoOpenEnabled = false;

      await view.when();
      if (cancelled) return;
      view.goTo({ center: HOME.center, zoom: HOME.zoom, tilt: HOME.tilt, heading: HOME.heading }, { animate: false }).catch(() => {});

      if (baseRef.current) view.whenLayerView(baseRef.current).then((lv: unknown) => { buildingsLVRef.current = lv; applyFichaHighlights(); }).catch(() => {});

      // Highlights nombrados (ArcGIS 5.x): 'hover', 'select' y un grupo por nivel de
      // dano (d_*) para PINTAR el edificio con su color de semaforo. Requiere CDN >=5.0.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (view as any).highlights = [
        { name: 'hover', color: [120, 215, 255], haloOpacity: 0.85, fillOpacity: 0.12 },
        { name: 'select', color: [0, 240, 255], haloColor: [255, 255, 255], haloOpacity: 1, fillOpacity: 0.5 },
        { name: 'd_sin_evaluar', color: [154, 167, 189], haloOpacity: 0.9, fillOpacity: 0.85 },
        { name: 'd_habitable', color: [47, 191, 113], haloOpacity: 0.9, fillOpacity: 0.85 },
        { name: 'd_uso_restringido', color: [224, 179, 65], haloOpacity: 0.9, fillOpacity: 0.85 },
        { name: 'd_inseguro', color: [229, 72, 77], haloOpacity: 0.95, fillOpacity: 0.88 },
        { name: 'd_colapsado', color: [122, 12, 24], haloColor: [255, 90, 90], haloOpacity: 1, fillOpacity: 0.92 },
      ];

      renderMarkers();

      // ── Click unificado ────────────────────────────────────────────────────
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      view.on('click', async (event: any) => {
        // Modo "marcar punto": cualquier clic devuelve coords y NO navega.
        if (pickModeRef.current) {
          const mp = event.mapPoint;
          if (mp && onMapPickRef.current) onMapPickRef.current({ lat: mp.latitude, lon: mp.longitude });
          return;
        }
        let hit;
        try { hit = await view.hitTest(event); } catch { return; }
        const results = hit?.results ?? [];

        // 1) Marcadores.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const mk = results.find((r: any) => r.graphic?.layer === markersLayerRef.current);
        if (mk) {
          const idx = mk.graphic.attributes?.__idx;
          const data = markersData.current[idx]?.data;
          if (data !== undefined && onMarkerRef.current) onMarkerRef.current(data);
          return;
        }

        // 1.5) Marcador de ficha geocodificada -> abre su ficha.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const fm = results.find((r: any) => r.graphic?.layer === fichaMkRef.current);
        if (fm && onBuildingRef.current) {
          const a = fm.graphic?.attributes ?? {};
          onBuildingRef.current({ id: '', lat: Number(a.__fLat), lon: Number(a.__fLon), damage: -1, nombre: String(a.__fNombre || '') });
          return;
        }

        // 2) Cualquier edificio 3D (Esri3D): seleccionar -> ficha. Color fuerte (highlight 'select').
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const bl = results.find((r: any) => r.graphic?.layer === baseRef.current);
        if (bl && onBuildingRef.current) {
          const mp = bl.mapPoint ?? event.mapPoint;
          const oid = bl.graphic?.attributes?.OBJECTID ?? bl.graphic?.getObjectId?.();
          if (selectBldgH.current) { try { selectBldgH.current.remove(); } catch { /* noop */ } selectBldgH.current = null; }
          // Si el edificio YA tiene ficha, NO lo tapes con el select (cian): deja ver su color de dano.
          const tieneFicha = fichasRef.current.some((f) => String(f.esriOid) === String(oid));
          if (!tieneFicha && buildingsLVRef.current) {
            try { selectBldgH.current = buildingsLVRef.current.highlight(bl.graphic, { name: 'select' }); } catch { /* noop */ }
          }
          // Nombre OSM del edificio (si lo trae) -> pre-llena la ficha gratis.
          const osmName = String(bl.graphic?.attributes?.name ?? '').trim();
          onBuildingRef.current({ id: String(oid ?? ''), lat: mp?.latitude, lon: mp?.longitude, damage: -1, nombre: osmName });
          return;
        }
      });

      // ── Hover: resalta el edificio 3D bajo el cursor ──
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      view.on('pointer-move', async (event: any) => {
        const layer = baseRef.current;
        if (!layer || !layer.visible) { setCursor(''); return; }
        let hit;
        try { hit = await view.hitTest(event, { include: [layer] }); } catch { return; }
        const rs = hit?.results ?? [];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const r = rs.find((x: any) => x.graphic?.layer === baseRef.current);
        if (hoverHandle.current) { try { hoverHandle.current.remove(); } catch { /* noop */ } hoverHandle.current = null; }
        if (r && buildingsLVRef.current) {
          try { hoverHandle.current = buildingsLVRef.current.highlight(r.graphic, { name: 'hover' }); } catch { /* noop */ }
          setCursor('pointer');
        } else {
          setCursor('');
        }
      });
    })();

    return () => {
      cancelled = true;
      if (hoverHandle.current) { try { hoverHandle.current.remove(); } catch { /* noop */ } }
      if (view) { try { view.destroy(); } catch { /* noop */ } }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function setCursor(c: string) {
    const v = viewRef.current;
    if (v?.container) v.container.style.cursor = c;
  }

  // ── Marcadores (re-pinta al cambiar) ────────────────────────────────────────
  function renderMarkers() {
    const layer = markersLayerRef.current;
    const Graphic = GraphicRef.current;
    if (!layer || !Graphic) return;
    layer.removeAll();
    markersData.current.forEach((mk, i) => {
      if (mk.ring) {
        layer.add(new Graphic({
          geometry: { type: 'point', longitude: mk.lon, latitude: mk.lat },
          symbol: { type: 'simple-marker', style: 'circle', size: mk.size + 12, color: [0, 0, 0, 0], outline: { color: mk.color, width: 1.5 } },
          attributes: { __idx: i },
        }));
      }
      if (mk.icon) {
        const px = Math.max(22, Math.min(34, mk.size + 12));
        layer.add(new Graphic({
          geometry: { type: 'point', longitude: mk.lon, latitude: mk.lat },
          symbol: { type: 'picture-marker', url: iconMarkerUrl(mk.icon, mk.color), width: px, height: px },
          attributes: { __idx: i },
        }));
        if (mk.count && mk.count > 0) {
          layer.add(new Graphic({
            geometry: { type: 'point', longitude: mk.lon, latitude: mk.lat },
            symbol: { type: 'text', text: String(mk.count), color: '#ffffff', haloColor: mk.color, haloSize: 1.4, font: { size: 10, weight: 'bold' }, xoffset: px * 0.5, yoffset: px * 0.42 },
            attributes: { __idx: i },
          }));
        }
        return;
      }
      layer.add(new Graphic({
        geometry: { type: 'point', longitude: mk.lon, latitude: mk.lat },
        symbol: {
          type: 'simple-marker',
          style: mk.shape === 'diamond' ? 'diamond' : 'circle',
          size: mk.size,
          color: mk.color,
          outline: { color: '#ffffff', width: 1.5 },
        },
        attributes: { __idx: i },
      }));
    });
  }

  useEffect(() => {
    markersData.current = markers;
    if (viewRef.current && markersLayerRef.current) renderMarkers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markers]);

  // Pinta cada edificio con ficha (por su ObjectID Esri3D) con el highlight de su nivel de dano.
  const DANO_RGB: Record<string, number[]> = {
    sin_evaluar: [154, 167, 189], habitable: [47, 191, 113], uso_restringido: [224, 179, 65], inseguro: [229, 72, 77], colapsado: [122, 12, 24],
  };

  function applyFichaHighlights() {
    const lv = buildingsLVRef.current;
    fichaHL.current.forEach((h) => { try { h.remove(); } catch { /* noop */ } });
    fichaHL.current = [];
    if (fichaMkRef.current) fichaMkRef.current.removeAll();
    if (!lv || !baseRef.current?.visible) return;
    for (const f of fichasRef.current) {
      const oid = Number(f.esriOid);
      if (Number.isFinite(oid) && oid > 0) {
        try { fichaHL.current.push(lv.highlight(oid, { name: `d_${f.nivelDano}` })); } catch { /* noop */ }
      } else if (Number.isFinite(f.lat) && Number.isFinite(f.lon)) {
        resolveAndHighlight(lv, f);
      }
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function resolveAndHighlight(lv: any, f: EdificioFicha) {
    try {
      const q = lv.createQuery();
      q.geometry = { type: 'point', longitude: f.lon, latitude: f.lat };
      q.distance = 50; q.units = 'meters'; q.spatialRelationship = 'intersects';
      q.returnGeometry = false; q.outFields = ['OBJECTID'];
      const res = await lv.queryFeatures(q);
      const g = res?.features?.[0];
      const oid = g?.attributes?.OBJECTID ?? g?.getObjectId?.();
      if (oid != null && baseRef.current?.visible) {
        fichaHL.current.push(lv.highlight(Number(oid), { name: `d_${f.nivelDano}` }));
        return;
      }
    } catch { /* cae al marcador */ }
    addFichaMarker(f);
  }

  function addFichaMarker(f: EdificioFicha) {
    const layer = fichaMkRef.current;
    const Graphic = GraphicRef.current;
    if (!layer || !Graphic || !baseRef.current?.visible) return;
    const color = DANO_RGB[f.nivelDano] || DANO_RGB.sin_evaluar;
    layer.add(new Graphic({
      geometry: { type: 'point', longitude: f.lon, latitude: f.lat, z: 10 },
      symbol: { type: 'simple-marker', style: 'circle', size: 15, color, outline: { color: '#ffffff', width: 2 } },
      attributes: { __fLat: f.lat, __fLon: f.lon, __fNombre: f.nombre || '' },
    }));
    if (f.nombre) layer.add(new Graphic({
      geometry: { type: 'point', longitude: f.lon, latitude: f.lat, z: 10 },
      symbol: { type: 'text', text: f.nombre, color: '#ffffff', haloColor: [18, 10, 12], haloSize: 1.6, font: { size: 10, weight: 'bold' }, yoffset: 13 },
    }));
  }

  useEffect(() => {
    fichasRef.current = fichas ?? [];
    if (viewRef.current && buildingsLVRef.current) applyFichaHighlights();
    if (selectBldgH.current) { try { selectBldgH.current.remove(); } catch { /* noop */ } selectBldgH.current = null; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fichas]);

  // ── Edificios 3D: solo visibilidad (NO mueve la camara al activarse) ─────────
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !baseRef.current) return;
    baseRef.current.visible = !!showAfectados;
    applyFichaHighlights();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showAfectados]);

  // ── Buscador: vuela a la coordenada elegida (focusPoint.k re-dispara) ────────
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !focusPoint || !Number.isFinite(focusPoint.lat) || !Number.isFinite(focusPoint.lon)) return;
    view.goTo({ center: [focusPoint.lon, focusPoint.lat], zoom: 17, tilt: 60, heading: view.camera?.heading ?? 0 }, { duration: 1600 }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusPoint?.k]);

  // ── Controles propios (zoom + home) ─────────────────────────────────────────
  const zoomBy = (d: number) => { const v = viewRef.current; if (v) v.goTo({ zoom: Math.max(3, Math.min(20, (v.zoom ?? HOME.zoom) + d)) }).catch(() => {}); };
  const goHome = () => { const v = viewRef.current; if (v) v.goTo({ center: HOME.center, zoom: HOME.zoom, tilt: HOME.tilt, heading: HOME.heading }).catch(() => {}); };

  return (
    <>
      <div ref={ref} className="esc-mlmap" style={{ position: 'absolute', inset: 0 }} />
      <div className="esc-zoom">
        <button onClick={() => zoomBy(1)} aria-label="Acercar">+</button>
        <button onClick={() => zoomBy(-1)} aria-label="Alejar">−</button>
        <button onClick={goHome} aria-label="Ver todo">⟲</button>
      </div>
    </>
  );
}
