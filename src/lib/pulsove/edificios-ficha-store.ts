// Pulso Venezuela Open — FICHA TECNICA POR EDIFICIO (almacen server-only).
//
// Persistencia JSONL tolerante (una ficha por linea), authorHash = sha256(ip+ua),
// lectura/escritura defensivas. La ficha es un registro de EVALUACION ESTRUCTURAL
// que un ingeniero crea y actualiza: hay UNA ficha por edificio, identificada por
// su OBJECTID Esri (esriOid) o, en su defecto, por proximidad geografica (< 30 m).
// Server-only.

import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  type EdificioFicha,
  type FichaCategoria,
  type FichaNivelDano,
  type FichaTipoEstructura,
  type FichaUsoActual,
  type FichaRecomendacion,
  IMG_ID_RE,
} from './edificios-ficha-types';

// Re-export del esquema/enums para que la API importe todo desde el store.
export * from './edificios-ficha-types';

const FICHAS_PATH =
  process.env.PULSOVE_EDIFICIOS_FICHA_PATH ||
  path.join(process.cwd(), 'data', 'edificios-ficha.jsonl');

/** Radio de coincidencia cuando no hay esriOid (mismo edificio fisico). */
const RADIO_MATCH_M = 30;
const MAX_IMGS = 12;
const MAX_EXTRA = 30;

export function authorHash(ip: string, ua: string): string {
  return crypto.createHash('sha256').update(`${ip}|${ua}|pulsove-ficha`).digest('hex').slice(0, 16);
}

function distM(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371000;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLon = ((bLon - aLon) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** id estable: de esriOid si existe, si no de lat/lon redondeados a ~1 m. */
export function fichaId(esriOid?: string, lat?: number, lon?: number): string {
  const base =
    esriOid && esriOid.trim()
      ? `oid:${esriOid.trim()}`
      : `ll:${(lat ?? 0).toFixed(5)},${(lon ?? 0).toFixed(5)}`;
  return crypto.createHash('sha256').update(base).digest('hex').slice(0, 16);
}

export async function listFichas(): Promise<EdificioFicha[]> {
  try {
    const raw = await fs.readFile(FICHAS_PATH, 'utf8');
    return raw
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l) as EdificioFicha;
        } catch {
          return null;
        }
      })
      .filter((f): f is EdificioFicha => f !== null);
  } catch {
    return [];
  }
}

async function writeAll(list: EdificioFicha[]): Promise<void> {
  await fs.mkdir(path.dirname(FICHAS_PATH), { recursive: true });
  const body = list.map((f) => JSON.stringify(f)).join('\n');
  await fs.writeFile(FICHAS_PATH, list.length ? body + '\n' : '', 'utf8');
}

/** Busca la ficha de un edificio por esriOid exacto, por id derivado o por proximidad (< 30 m). */
export async function getFichaByBuilding(
  esriOid?: string,
  lat?: number,
  lon?: number,
): Promise<EdificioFicha | null> {
  const list = await listFichas();
  if (esriOid && esriOid.trim()) {
    const byOid = list.find((f) => f.esriOid === esriOid.trim());
    if (byOid) return byOid;
  }
  const byId = list.find((f) => f.id === fichaId(esriOid, lat, lon));
  if (byId) return byId;
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    let best: EdificioFicha | null = null;
    let bestD = RADIO_MATCH_M;
    for (const f of list) {
      const d = distM(f.lat, f.lon, lat as number, lon as number);
      if (d < bestD) {
        bestD = d;
        best = f;
      }
    }
    if (best) return best;
  }
  return null;
}

export interface FichaInput {
  esriOid?: string;
  lat: number;
  lon: number;
  nombre?: string;
  categoria?: FichaCategoria;
  direccion?: string;
  sector?: string;
  estado?: string;
  tipoEstructura?: FichaTipoEstructura;
  nroPisos?: number;
  usoActual?: FichaUsoActual;
  anioConstruccion?: number;
  ocupantes?: number;
  nivelDano?: FichaNivelDano;
  danosObservados?: string;
  recomendacion?: FichaRecomendacion;
  evaluadoPor?: string;
  credencial?: string;
  imagenes?: string[];
  camposExtra?: Record<string, string>;
}

// Aplica un texto provisto (recortado) o conserva el previo si viene undefined.
const pickStr = (v: string | undefined, prev: string | undefined): string | undefined =>
  v !== undefined ? v.trim() || undefined : prev;
const pickNum = (v: number | undefined, prev: number | undefined): number | undefined =>
  Number.isFinite(v) ? (v as number) : prev;

function sanitizeExtra(o: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  let n = 0;
  for (const [k, v] of Object.entries(o)) {
    const key = String(k).trim().slice(0, 60);
    if (!key) continue;
    out[key] = String(v ?? '').slice(0, 400);
    if (++n >= MAX_EXTRA) break;
  }
  return out;
}

/**
 * Crea o actualiza la ficha de un edificio. Coincide (en este orden) por:
 *   1) esriOid exacto, 2) id derivado, 3) proximidad < 30 m.
 * Solo sobrescribe los campos que vienen definidos en `input`; conserva el resto.
 * `fechaEvaluacion` se sella en cada guardado.
 */
export async function upsertFicha(
  input: FichaInput,
  ip: string,
  ua: string,
): Promise<{ ficha: EdificioFicha; nuevo: boolean }> {
  const list = await listFichas();
  const now = new Date().toISOString();
  const id = fichaId(input.esriOid, input.lat, input.lon);

  let idx = -1;
  if (input.esriOid && input.esriOid.trim()) idx = list.findIndex((f) => f.esriOid === input.esriOid!.trim());
  if (idx < 0) idx = list.findIndex((f) => f.id === id);
  if (idx < 0 && Number.isFinite(input.lat) && Number.isFinite(input.lon)) {
    let bestD = RADIO_MATCH_M;
    list.forEach((f, i) => {
      const d = distM(f.lat, f.lon, input.lat, input.lon);
      if (d < bestD) {
        bestD = d;
        idx = i;
      }
    });
  }

  const base: EdificioFicha =
    idx >= 0
      ? list[idx]
      : {
          id,
          esriOid: input.esriOid?.trim() || undefined,
          lat: input.lat,
          lon: input.lon,
          nombre: '',
          categoria: 'edificio',
          nivelDano: 'sin_evaluar',
          autorHash: authorHash(ip, ua),
          createdAt: now,
          updatedAt: now,
        };

  const next: EdificioFicha = {
    ...base,
    esriOid: input.esriOid?.trim() || base.esriOid,
    lat: Number.isFinite(input.lat) ? input.lat : base.lat,
    lon: Number.isFinite(input.lon) ? input.lon : base.lon,
    nombre: input.nombre !== undefined ? input.nombre.trim() : base.nombre,
    categoria: input.categoria ?? base.categoria,
    direccion: pickStr(input.direccion, base.direccion),
    sector: pickStr(input.sector, base.sector),
    estado: pickStr(input.estado, base.estado),
    tipoEstructura: input.tipoEstructura ?? base.tipoEstructura,
    nroPisos: pickNum(input.nroPisos, base.nroPisos),
    usoActual: input.usoActual ?? base.usoActual,
    anioConstruccion: pickNum(input.anioConstruccion, base.anioConstruccion),
    ocupantes: pickNum(input.ocupantes, base.ocupantes),
    nivelDano: input.nivelDano ?? base.nivelDano,
    danosObservados: pickStr(input.danosObservados, base.danosObservados),
    recomendacion: input.recomendacion ?? base.recomendacion,
    evaluadoPor: pickStr(input.evaluadoPor, base.evaluadoPor),
    credencial: pickStr(input.credencial, base.credencial),
    fechaEvaluacion: now,
    imagenes: input.imagenes
      ? input.imagenes.filter((x) => IMG_ID_RE.test(x)).slice(0, MAX_IMGS)
      : base.imagenes,
    camposExtra: input.camposExtra ? sanitizeExtra(input.camposExtra) : base.camposExtra,
    autorHash: base.autorHash,
    createdAt: base.createdAt,
    updatedAt: now,
  };

  if (idx >= 0) {
    list[idx] = next;
    await writeAll(list);
    return { ficha: next, nuevo: false };
  }
  list.push(next);
  await writeAll(list);
  return { ficha: next, nuevo: true };
}
