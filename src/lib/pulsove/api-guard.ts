// Pulso Venezuela Open — rate limit por IP en memoria (bucket propio) + helper JSON.

import { NextRequest } from 'next/server';

const ipHits = new Map<string, number[]>();

export function clientIp(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return req.headers.get('x-real-ip') || 'unknown';
}

/** true si la IP supero el limite del bucket dado. */
export function rateLimited(
  ip: string,
  opts?: { limit?: number; windowMs?: number; bucket?: string },
): boolean {
  const limit = opts?.limit ?? 15;
  const windowMs = opts?.windowMs ?? 5 * 60 * 1000;
  const key = `${opts?.bucket ?? 'pulsove'}:${ip}`;
  const now = Date.now();
  const hits = (ipHits.get(key) || []).filter((t) => now - t < windowMs);
  hits.push(now);
  ipHits.set(key, hits);
  return hits.length > limit;
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
