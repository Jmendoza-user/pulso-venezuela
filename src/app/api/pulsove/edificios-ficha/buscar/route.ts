/**
 * Pulso Venezuela Open — AUTOCOMPLETAR FICHA DE EDIFICIO CON IA (sugerencia editable).
 *
 *  POST /api/pulsove/edificios-ficha/buscar  { nombre, lat, lon, sector? }
 *
 * Dado el NOMBRE que escribe el ingeniero + la UBICACION del edificio, usa el
 * grounding web de Gemini para buscar informacion del edificio y devolver campos
 * PRE-LLENADOS como SUGERENCIA. NUNCA se guarda: el ingeniero revisa y confirma.
 *
 * Regla de calidad: la IA es optimista -> estos datos son SUGERENCIA verificable,
 * jamas verdad automatica. Degrada con gracia ante 429/timeout (ok:false honesto).
 * Si no hay GEMINI_API_KEY configurada, responde ok:false con un mensaje (NO rompe).
 */

import type { NextRequest } from 'next/server';
import { clientIp, rateLimited, json } from '@/lib/pulsove/api-guard';
import { geminiGrounding } from '@/lib/pulsove/gemini-grounding';
import {
  FICHA_USOS,
  FICHA_USO_LABEL,
  FICHA_TIPOS_ESTRUCTURA,
  FICHA_ESTRUCTURA_LABEL,
  type FichaUsoActual,
  type FichaTipoEstructura,
} from '@/lib/pulsove/edificios-ficha-types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface CamposSugeridos {
  usoActual?: FichaUsoActual;
  tipoEstructura?: FichaTipoEstructura;
  nroPisos?: number;
  anioConstruccion?: number;
  ocupantes?: number;
  direccion?: string;
  sector?: string;
  camposExtra?: Record<string, string>;
}

/** Extrae el primer bloque {...} de un texto que puede traer markdown/ruido alrededor. */
function safeJson(text: string): Record<string, unknown> | null {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    /* sigue al extractor */
  }
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]);
  } catch {
    return null;
  }
}

/** Mapea un string libre (ES) a un valor del enum, comparando contra value y label. */
function toEnum<T extends string>(
  v: unknown,
  values: readonly T[],
  labels: Record<T, string>,
): T | undefined {
  if (v == null) return undefined;
  const norm = String(v).trim().toLowerCase();
  if (!norm) return undefined;
  for (const val of values) {
    if (norm === val) return val;
    if (norm === labels[val].toLowerCase()) return val;
  }
  for (const val of values) {
    if (norm.includes(val) || norm.includes(labels[val].toLowerCase())) return val;
  }
  return undefined;
}

/** Numero finito y razonable, o undefined. */
function toNum(v: unknown, min: number, max: number): number | undefined {
  if (v === '' || v == null) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) return undefined;
  if (n < min || n > max) return undefined;
  return Math.round(n);
}

/** String saneado (recortado) o undefined. */
function toStr(v: unknown, max: number): string | undefined {
  if (v == null) return undefined;
  const s = String(v).trim();
  if (!s || s.toLowerCase() === 'null') return undefined;
  return s.slice(0, max);
}

function buildPrompt(nombre: string, lat: number, lon: number, sector?: string): string {
  const ubic = `latitud ${lat.toFixed(5)}, longitud ${lon.toFixed(5)}${sector ? `, sector "${sector}"` : ''}`;
  return `Eres un asistente de campo para una sala situacional de evaluacion estructural post-terremoto en Venezuela. Un ingeniero esta levantando la ficha tecnica de un edificio y necesita pre-llenar datos.

EDIFICIO: "${nombre}"
UBICACION: ${ubic} (Venezuela).

Busca en la web informacion REAL y verificable sobre este edificio concreto. Si no encuentras datos confiables de un campo, deja ese campo en null. NO INVENTES NI ESTIMES datos que no encuentres: es preferible null a un dato falso.

Responde EXCLUSIVAMENTE con un objeto JSON (sin markdown, sin texto alrededor) con exactamente estas claves:
{
  "usoActual": <uno de: "residencial","comercial","mixto","institucional","industrial","educativo","salud","otro" o null>,
  "tipoEstructura": <uno de: "concreto_armado","mamposteria","mixta","acero","otro" o null>,
  "nroPisos": <numero entero o null>,
  "anioConstruccion": <anio (numero) o null>,
  "ocupantes": <numero aproximado de ocupantes o null>,
  "direccion": <direccion o referencia textual o null>,
  "sector": <sector / parroquia / urbanizacion o null>,
  "resumen": <1-2 frases describiendo que es el edificio, o null si no hay informacion>
}`;
}

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  if (rateLimited(ip, { bucket: 'pulsove-ficha-buscar', limit: 20, windowMs: 10 * 60 * 1000 })) {
    return json(
      { ok: false, campos: {}, resumen: '', fuentes: [], nota: 'Demasiadas busquedas. Intenta en unos minutos.' },
      429,
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, campos: {}, resumen: '', fuentes: [], nota: 'JSON invalido.' }, 400);
  }

  const nombre = String(body.nombre ?? '').trim();
  const lat = Number(body.lat);
  const lon = Number(body.lon);
  const sector = toStr(body.sector, 120);

  if (nombre.length < 2) {
    return json(
      { ok: false, campos: {}, resumen: '', fuentes: [], nota: 'Escribe primero el nombre del edificio.' },
      400,
    );
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < 0 || lat > 13 || lon < -74 || lon > -59) {
    return json(
      { ok: false, campos: {}, resumen: '', fuentes: [], nota: 'Ubicacion fuera de Venezuela.' },
      400,
    );
  }

  // IA OPCIONAL: si no hay key configurada, degrada con gracia (no rompe la UI).
  if (!process.env.GEMINI_API_KEY && !process.env.GEMINI_PAID_API_KEY) {
    return json({ ok: false, campos: {}, resumen: '', fuentes: [], nota: 'La busqueda con IA no esta configurada en el servidor.' });
  }

  // Busqueda interactiva, bajo volumen -> se permite fallback de PAGO.
  const g = await geminiGrounding(buildPrompt(nombre, lat, lon, sector), 40_000, { allowPaid: true });
  if (!g.ok || !g.text) {
    const nota =
      g.note === 'rate-limit'
        ? 'La busqueda con IA esta saturada ahora mismo (limite de consultas). Intenta de nuevo en unos minutos.'
        : g.note === 'timeout'
          ? 'La busqueda tardo demasiado. Intenta de nuevo en unos segundos.'
          : 'No pude consultar fuentes en vivo en este momento. Llena la ficha manualmente o reintenta.';
    return json({ ok: false, campos: {}, resumen: '', fuentes: [], nota });
  }

  const parsed = safeJson(g.text);
  if (!parsed) {
    return json({
      ok: false,
      campos: {},
      resumen: '',
      fuentes: g.sources.slice(0, 8).map((s) => ({ nombre: s.nombre || s.url, url: s.url })),
      nota: 'La IA respondio pero no pude interpretar los datos. Llena la ficha manualmente.',
    });
  }

  // Normaliza al esquema EdificioFicha (sin tocar el esquema).
  const campos: CamposSugeridos = {};
  const usoActual = toEnum<FichaUsoActual>(parsed.usoActual, FICHA_USOS, FICHA_USO_LABEL);
  const tipoEstructura = toEnum<FichaTipoEstructura>(
    parsed.tipoEstructura,
    FICHA_TIPOS_ESTRUCTURA,
    FICHA_ESTRUCTURA_LABEL,
  );
  if (usoActual) campos.usoActual = usoActual;
  if (tipoEstructura) campos.tipoEstructura = tipoEstructura;

  const nroPisos = toNum(parsed.nroPisos, 1, 200);
  const anioConstruccion = toNum(parsed.anioConstruccion, 1800, 2026);
  const ocupantes = toNum(parsed.ocupantes, 0, 100000);
  if (nroPisos != null) campos.nroPisos = nroPisos;
  if (anioConstruccion != null) campos.anioConstruccion = anioConstruccion;
  if (ocupantes != null) campos.ocupantes = ocupantes;

  const direccion = toStr(parsed.direccion, 200);
  const sectorOut = toStr(parsed.sector, 120);
  if (direccion) campos.direccion = direccion;
  if (sectorOut) campos.sector = sectorOut;

  // Si la IA dio un valor que no encajo en el enum, lo preservamos como dato
  // adicional para que el ingeniero lo vea (no se pierde informacion).
  const camposExtra: Record<string, string> = {};
  const usoRaw = toStr(parsed.usoActual, 120);
  if (usoRaw && !usoActual) camposExtra['Uso (IA, sin clasificar)'] = usoRaw;
  const estrRaw = toStr(parsed.tipoEstructura, 120);
  if (estrRaw && !tipoEstructura) camposExtra['Estructura (IA, sin clasificar)'] = estrRaw;
  if (Object.keys(camposExtra).length) campos.camposExtra = camposExtra;

  const resumen = toStr(parsed.resumen, 600) ?? '';
  const fuentes = g.sources.slice(0, 8).map((s) => ({ nombre: s.nombre || s.url, url: s.url }));

  const hayAlgo = Object.keys(campos).length > 0 || resumen.length > 0;

  return json({
    ok: true,
    campos,
    resumen,
    fuentes,
    nota: hayAlgo
      ? undefined
      : 'No encontre informacion especifica de este edificio. Llena la ficha manualmente.',
  });
}
