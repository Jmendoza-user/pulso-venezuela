// Pulso Venezuela Open — Buscador de lugares (Nominatim/OSM), server-side.
//
// Proxy same-origin a Nominatim para el buscador del mapa:
//  - Evita CORS y protege el origen (User-Agent obligatorio; sin el, 403/406).
//  - Sesga a la franja costera La Guaira/Caracas (viewbox + sufijo), pais VE.
//  - Degrada con gracia: ante timeout/no-ok devuelve { resultados: [] }.
//
// NOTA: pon tu propio contacto en el User-Agent (politica de uso de Nominatim).
// El VIEWBOX se puede ajustar a la zona afectada que estes evaluando.
//
// GET /api/pulsove/buscar-osm?q=<texto>  -> { resultados: [{ nombre, lat, lon, tipo }] }

import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

// Caja de la zona afectada (lon_min, lat_max, lon_max, lat_min) — La Guaira/Caracas.
const VIEWBOX = '-67.10,10.66,-66.30,10.55';
const UA = 'PulsoVenezuelaOpen/1.0 (set-your-contact@example.com)';
const TIMEOUT_MS = 12000;

interface NominatimHit { lat?: string; lon?: string; display_name?: string; name?: string; type?: string; class?: string }

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = (searchParams.get('q') || '').trim();

  // Minimo 3 caracteres: queries cortas no valen el viaje a Nominatim.
  if (q.length < 3) {
    return NextResponse.json({ resultados: [] }, { headers: { 'Cache-Control': 'public, max-age=60' } });
  }

  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', `${q}, La Guaira, Venezuela`);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '6');
  url.searchParams.set('countrycodes', 've');
  url.searchParams.set('viewbox', VIEWBOX);
  url.searchParams.set('bounded', '1');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: ctrl.signal,
      cache: 'no-store',
    });
    if (!r.ok) {
      return NextResponse.json({ resultados: [] }, { headers: { 'Cache-Control': 'public, max-age=30' } });
    }
    const data: unknown = await r.json();
    const arr: NominatimHit[] = Array.isArray(data) ? data : [];
    const resultados = arr
      .map((d) => {
        const lat = Number(d.lat);
        const lon = Number(d.lon);
        const full = String(d.display_name || d.name || '').trim();
        const nombre = full.split(',').slice(0, 2).join(',').trim() || full;
        return { nombre, lat, lon, tipo: String(d.type || d.class || 'lugar') };
      })
      .filter((x) => x.nombre && Number.isFinite(x.lat) && Number.isFinite(x.lon));
    return NextResponse.json({ resultados }, { headers: { 'Cache-Control': 'public, max-age=120' } });
  } catch {
    return NextResponse.json({ resultados: [] }, { headers: { 'Cache-Control': 'public, max-age=15' } });
  } finally {
    clearTimeout(timer);
  }
}
