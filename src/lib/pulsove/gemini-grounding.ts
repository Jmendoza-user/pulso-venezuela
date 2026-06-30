// Pulso Venezuela Open — busqueda web con grounding (Gemini REST). OPCIONAL.
//
// gemini-2.5-flash + google_search. Corre en el servidor (runtime nodejs). NO usa MCP.
//
// ROUTING DE KEYS:
//   - GEMINI_API_KEY        -> free tier (primaria).
//   - GEMINI_PAID_API_KEY   -> key de PAGO, se usa SOLO como fallback si la free
//     devuelve 429. Si no esta configurada, degrada con gracia (ok:false).
//
// NUNCA lanza: ante 429/timeout/error devuelve ok:false + arrays vacios para que
// los flujos que la usen degraden con gracia (la IA es opcional).

const GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export interface PulsoFuente {
  nombre: string; // dominio o titulo de la fuente
  url: string; // URL real
}

export interface PulsoGrounding {
  text: string;
  sources: PulsoFuente[];
  ok: boolean;
  note: string; // 'ok', 'rate-limit', 'paid-fallback', mensaje de error, etc.
}

function cleanDomain(s: string): string {
  if (!s) return '';
  let d = s.trim().toLowerCase();
  d = d.replace(/^https?:\/\//, '').replace(/^www\./, '');
  d = d.split('/')[0];
  return d;
}

function dedupeSources(sources: PulsoFuente[]): PulsoFuente[] {
  const seen = new Set<string>();
  const out: PulsoFuente[] = [];
  for (const f of sources) {
    const key = f.url || f.nombre;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out;
}

interface RawCall {
  status: number;
  text: string;
  sources: PulsoFuente[];
  errBody: string;
}

async function callGemini(key: string, prompt: string, timeoutMs: number): Promise<RawCall> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(`${GEMINI_BASE}/${GEMINI_MODEL}:generateContent?key=${key}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }],
        generationConfig: { temperature: 0.2 },
      }),
    });

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      return { status: resp.status, text: '', sources: [], errBody };
    }

    const data = await resp.json();
    const cand = data?.candidates?.[0];
    const text: string =
      (cand?.content?.parts || []).map((p: { text?: string }) => p.text || '').join('') || '';
    const chunks = cand?.groundingMetadata?.groundingChunks || [];
    const sources: PulsoFuente[] = dedupeSources(
      chunks
        .map((c: { web?: { title?: string; uri?: string } }) => {
          const uri = c.web?.uri || '';
          const title = c.web?.title || '';
          return { nombre: cleanDomain(title) || title, url: uri };
        })
        .filter((f: PulsoFuente) => f.url),
    );
    return { status: 200, text, sources, errBody: '' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ejecuta una consulta a Gemini con Google Search grounding.
 * Primero free; si 429 y `allowPaid` + hay GEMINI_PAID_API_KEY, reintenta con la
 * de pago. Devuelve { text, sources, ok, note }. NUNCA lanza.
 */
export async function geminiGrounding(
  prompt: string,
  timeoutMs = 60_000,
  opts: { allowPaid?: boolean } = {},
): Promise<PulsoGrounding> {
  const freeKey = process.env.GEMINI_API_KEY;
  const paidKey = opts.allowPaid ? process.env.GEMINI_PAID_API_KEY : undefined;

  if (!freeKey && !paidKey) {
    return { text: '', sources: [], ok: false, note: 'GEMINI_API_KEY no configurada' };
  }

  // 1) intento con la free (si existe)
  if (freeKey) {
    try {
      const r = await callGemini(freeKey, prompt, timeoutMs);
      if (r.status === 200) {
        return { text: r.text, sources: r.sources, ok: true, note: 'ok' };
      }
      // 429 -> intenta paid (si esta permitido); otros errores -> reporta (no reintenta)
      if (r.status !== 429) {
        return {
          text: '',
          sources: [],
          ok: false,
          note: `gemini ${r.status}: ${r.errBody.slice(0, 120)}`,
        };
      }
    } catch (e) {
      const msg = (e as Error).message || 'error';
      return { text: '', sources: [], ok: false, note: /abort/i.test(msg) ? 'timeout' : msg };
    }
  }

  // 2) fallback de PAGO ante 429 (solo si allowPaid y hay key de pago)
  if (paidKey) {
    try {
      const r = await callGemini(paidKey, prompt, timeoutMs);
      if (r.status === 200) {
        return { text: r.text, sources: r.sources, ok: true, note: 'paid-fallback' };
      }
      const note = r.status === 429 ? 'rate-limit' : `gemini-paid ${r.status}: ${r.errBody.slice(0, 120)}`;
      return { text: '', sources: [], ok: false, note };
    } catch (e) {
      const msg = (e as Error).message || 'error';
      return { text: '', sources: [], ok: false, note: /abort/i.test(msg) ? 'timeout' : msg };
    }
  }

  // free dio 429 y no hay paid -> degrada con gracia
  return { text: '', sources: [], ok: false, note: 'rate-limit' };
}
