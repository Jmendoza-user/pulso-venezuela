/**
 * Pulso Venezuela Open — GET /api/pulsove/osm-nombre?lat=&lon=
 *
 * Busca en OpenStreetMap (Overpass) el lugar NOMBRADO mas cercano al punto (<=~45 m)
 * para pre-llenar el "Nombre" de la ficha. Los nombres en OSM suelen estar en POIs
 * (puntos: comercios, instituciones, farmacias...), no en el poligono del edificio,
 * asi que buscamos por cercania. Gratis y con licencia que permite usarlo.
 * Server-side (Overpass exige User-Agent).
 *
 * NOTA: pon tu propio contacto en el User-Agent (politica de uso de Overpass/OSM).
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const OVERPASS = 'https://overpass-api.de/api/interpreter';
const UA = 'PulsoVenezuelaOpen/1.0 (set-your-contact@example.com)';
const RADIUS = 45; // metros

function haversine(la1: number, lo1: number, la2: number, lo2: number): number {
  const R = 6371000, toRad = (d: number) => (d * Math.PI) / 180;
  const dLa = toRad(la2 - la1), dLo = toRad(lo2 - lo1);
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(toRad(la1)) * Math.cos(toRad(la2)) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const lat = Number(url.searchParams.get('lat'));
    const lon = Number(url.searchParams.get('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return Response.json({ nombre: null }, { status: 200 });
    }
    const q = `[out:json][timeout:20];(`
      + `nwr["name"]["building"](around:${RADIUS},${lat},${lon});`
      + `nwr["name"]["amenity"](around:${RADIUS},${lat},${lon});`
      + `nwr["name"]["shop"](around:${RADIUS},${lat},${lon});`
      + `nwr["name"]["office"](around:${RADIUS},${lat},${lon});`
      + `nwr["name"]["tourism"](around:${RADIUS},${lat},${lon});`
      + `nwr["name"]["leisure"](around:${RADIUS},${lat},${lon});`
      + `);out center 20;`;
    const r = await fetch(OVERPASS, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA, Accept: 'application/json' },
      body: `data=${encodeURIComponent(q)}`,
      signal: AbortSignal.timeout(22_000),
    });
    if (!r.ok) return Response.json({ nombre: null }, { status: 200 });
    const j = await r.json();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const els: any[] = j.elements ?? [];
    let best: { nombre: string; tipo: string; dist: number } | null = null;
    for (const e of els) {
      const name = e.tags?.name;
      if (!name) continue;
      const c = e.center || e;
      if (typeof c.lat !== 'number' || typeof c.lon !== 'number') continue;
      const d = haversine(lat, lon, c.lat, c.lon);
      const tipo = e.tags?.amenity || e.tags?.shop || e.tags?.office || e.tags?.tourism || e.tags?.leisure || e.tags?.building || '';
      if (!best || d < best.dist) best = { nombre: name, tipo, dist: d };
    }
    return new Response(JSON.stringify(best ? { nombre: best.nombre, tipo: best.tipo, dist: Math.round(best.dist) } : { nombre: null }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, s-maxage=86400' },
    });
  } catch {
    return Response.json({ nombre: null }, { status: 200 });
  }
}
