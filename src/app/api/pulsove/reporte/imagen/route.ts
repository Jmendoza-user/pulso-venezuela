/**
 * Pulso Venezuela Open — subida de imagenes (fotos de la ficha del edificio).
 * POST multipart (campo 'file') -> guarda en disco y devuelve un id seguro.
 * Validacion de tipo/tamano + rate-limit. Las sirve /api/pulsove/img/:id.
 */

import type { NextRequest } from 'next/server';
import { promises as fs } from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { clientIp, rateLimited, json } from '@/lib/pulsove/api-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DIR = process.env.PULSOVE_IMG_DIR || path.join(process.cwd(), 'data', 'reportes-img');
const OK_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  if (rateLimited(ip, { bucket: 'pulsove-img', limit: 24, windowMs: 10 * 60 * 1000 })) {
    return json({ error: 'rate_limited', message: 'Demasiadas imagenes. Intenta en unos minutos.' }, 429);
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: 'bad_request', message: 'Formato invalido.' }, 400);
  }
  const file = form.get('file');
  if (!(file instanceof File)) return json({ error: 'bad_request', message: 'Falta el archivo.' }, 400);
  const ext = OK_EXT[file.type];
  if (!ext) return json({ error: 'bad_request', message: 'Solo JPG, PNG o WEBP.' }, 400);
  if (file.size > 4 * 1024 * 1024) return json({ error: 'too_large', message: 'Maximo 4 MB por imagen.' }, 400);
  const buf = Buffer.from(await file.arrayBuffer());
  const id = `${crypto.randomBytes(8).toString('hex')}.${ext}`;
  await fs.mkdir(DIR, { recursive: true });
  await fs.writeFile(path.join(DIR, id), buf);
  return json({ ok: true, id });
}
