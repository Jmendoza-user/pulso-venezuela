/**
 * Pulso Venezuela Open — FICHA TECNICA POR EDIFICIO.
 *
 *  GET /api/pulsove/edificios-ficha
 *      ?oid=<OBJECTID>            -> { ficha } de ese edificio (o null)
 *      ?lat=&lon=                 -> { ficha } por proximidad (< 30 m) o null
 *      ?bbox=w,s,e,n              -> { fichas } dentro del recuadro
 *      (sin params)               -> { fichas } todas
 *
 *  POST /api/pulsove/edificios-ficha -> crea o actualiza UNA ficha (upsert por
 *      esriOid / proximidad). Valida nivelDano, categoria y ubicacion VE.
 */

import type { NextRequest } from 'next/server';
import { clientIp, rateLimited, json } from '@/lib/pulsove/api-guard';
import {
  listFichas,
  getFichaByBuilding,
  upsertFicha,
  FICHA_CATEGORIAS,
  FICHA_NIVELES_DANO,
  FICHA_TIPOS_ESTRUCTURA,
  FICHA_USOS,
  FICHA_RECOMENDACIONES,
  type FichaInput,
  type FichaCategoria,
  type FichaNivelDano,
  type FichaTipoEstructura,
  type FichaUsoActual,
  type FichaRecomendacion,
} from '@/lib/pulsove/edificios-ficha-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const oid = url.searchParams.get('oid');
  const latS = url.searchParams.get('lat');
  const lonS = url.searchParams.get('lon');
  const bbox = url.searchParams.get('bbox');

  // Lookup de UNA ficha (el panel del edificio al abrir).
  if (oid || (latS && lonS)) {
    const lat = latS != null ? Number(latS) : undefined;
    const lon = lonS != null ? Number(lonS) : undefined;
    const ficha = await getFichaByBuilding(oid || undefined, lat, lon);
    return json({ ficha: ficha ?? null });
  }

  let fichas = await listFichas();
  if (bbox) {
    const p = bbox.split(',').map(Number);
    if (p.length === 4 && p.every((n) => Number.isFinite(n))) {
      const [w, s, e, n] = p;
      fichas = fichas.filter((f) => f.lon >= w && f.lon <= e && f.lat >= s && f.lat <= n);
    }
  }
  return new Response(JSON.stringify({ fichas }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, s-maxage=15, stale-while-revalidate=60',
    },
  });
}

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  if (rateLimited(ip, { bucket: 'pulsove-ficha', limit: 30, windowMs: 10 * 60 * 1000 })) {
    return json({ error: 'rate_limited', message: 'Demasiados cambios. Intenta en unos minutos.' }, 429);
  }
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad_request', message: 'JSON invalido.' }, 400);
  }
  if (typeof body.hp === 'string' && body.hp.trim() !== '') {
    return json({ ok: true }); // honeypot: finge exito
  }

  const lat = Number(body.lat);
  const lon = Number(body.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < 0 || lat > 13 || lon < -74 || lon > -59) {
    return json({ error: 'bad_request', message: 'Ubicacion fuera de Venezuela.' }, 400);
  }

  const categoria = body.categoria != null ? String(body.categoria) : undefined;
  if (categoria && !FICHA_CATEGORIAS.includes(categoria as FichaCategoria)) {
    return json({ error: 'bad_request', message: 'Categoria invalida.' }, 400);
  }
  const nivelDano = body.nivelDano != null ? String(body.nivelDano) : undefined;
  if (nivelDano && !FICHA_NIVELES_DANO.includes(nivelDano as FichaNivelDano)) {
    return json({ error: 'bad_request', message: 'Nivel de dano invalido.' }, 400);
  }

  // Helpers de saneo.
  const inEnum = <T extends string>(v: unknown, arr: readonly T[]): T | undefined =>
    v != null && arr.includes(String(v) as T) ? (String(v) as T) : undefined;
  const str = (v: unknown, max: number): string | undefined =>
    v != null && String(v).trim() !== '' ? String(v).slice(0, max) : undefined;
  const num = (v: unknown): number | undefined => {
    if (v === '' || v == null) return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };

  const camposExtra =
    body.camposExtra && typeof body.camposExtra === 'object' && !Array.isArray(body.camposExtra)
      ? (body.camposExtra as Record<string, string>)
      : undefined;

  const input: FichaInput = {
    esriOid: body.esriOid != null ? String(body.esriOid) : undefined,
    lat,
    lon,
    nombre: str(body.nombre, 160),
    categoria: categoria as FichaCategoria | undefined,
    direccion: str(body.direccion, 200),
    sector: str(body.sector, 120),
    estado: str(body.estado, 120),
    tipoEstructura: inEnum<FichaTipoEstructura>(body.tipoEstructura, FICHA_TIPOS_ESTRUCTURA),
    nroPisos: num(body.nroPisos),
    usoActual: inEnum<FichaUsoActual>(body.usoActual, FICHA_USOS),
    anioConstruccion: num(body.anioConstruccion),
    ocupantes: num(body.ocupantes),
    nivelDano: nivelDano as FichaNivelDano | undefined,
    danosObservados: str(body.danosObservados, 1000),
    recomendacion: inEnum<FichaRecomendacion>(body.recomendacion, FICHA_RECOMENDACIONES),
    evaluadoPor: str(body.evaluadoPor, 120),
    credencial: str(body.credencial, 120),
    imagenes: Array.isArray(body.imagenes)
      ? body.imagenes.filter((x): x is string => typeof x === 'string')
      : undefined,
    camposExtra,
  };

  const { ficha, nuevo } = await upsertFicha(input, ip, req.headers.get('user-agent') || '');
  return json({ ok: true, ficha, nuevo });
}
