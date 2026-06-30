/**
 * Pulso Venezuela Open — sirve una imagen por id seguro.
 * GET /api/pulsove/img/:id  (id = 16 hex . ext). Anti path-traversal por regex.
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';

export const runtime = 'nodejs';

const DIR = process.env.PULSOVE_IMG_DIR || path.join(process.cwd(), 'data', 'reportes-img');
const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const SAFE = /^[a-f0-9]{16}\.(jpg|png|webp)$/;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!SAFE.test(id)) return new Response('not found', { status: 404 });
  try {
    const buf = await fs.readFile(path.join(DIR, id));
    const ext = id.split('.').pop() as string;
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: { 'Content-Type': TYPES[ext] ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable' },
    });
  } catch {
    return new Response('not found', { status: 404 });
  }
}
