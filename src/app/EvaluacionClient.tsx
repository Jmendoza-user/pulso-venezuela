'use client';

/**
 * EvaluacionClient — vista slim de EVALUACION ESTRUCTURAL POST-TERREMOTO.
 *
 * El mapa 3D (EsriScene) es el centro. Encima, un HUD minimo:
 *   - Lupa: buscador de edificios (fichas locales) + lugares (OSM/Nominatim).
 *   - Toggle "Edificios": muestra/oculta la malla 3D de edificios.
 * Al hacer clic en un edificio se abre, en un panel lateral, su FICHA TECNICA
 * (registro/edicion/vista, semaforo ATC-20, fotos, autocompletar con IA opcional).
 *
 * NO incluye: cifras, oraculo, noticias, replicas/sismos, reportes ciudadanos ni
 * el analisis 360. Solo evaluacion estructural por edificio.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import EsriScene, { type WarMapMarker } from './EsriScene';
import {
  Building2, Search, X, ImagePlus, ClipboardList, Pencil, Plus, Trash2, Save,
  ShieldCheck, SearchCheck, TriangleAlert, ExternalLink, MapPin, Layers,
} from 'lucide-react';
import {
  type EdificioFicha, type FichaCategoria, type FichaNivelDano,
  FICHA_CATEGORIAS, FICHA_CATEGORIA_LABEL, FICHA_NIVELES_DANO, FICHA_DANO_LABEL, FICHA_DANO_COLOR,
  FICHA_TIPOS_ESTRUCTURA, FICHA_ESTRUCTURA_LABEL, FICHA_USOS, FICHA_USO_LABEL,
  FICHA_RECOMENDACIONES, FICHA_RECOMENDACION_LABEL,
} from '@/lib/pulsove/edificios-ficha-types';

// ── Paleta ────────────────────────────────────────────────────────────────────
const INK = '#0b1220';
const PANEL = '#101a30';
const BORDER = 'rgba(232,237,245,.12)';
const BORDER_STRONG = 'rgba(232,237,245,.22)';
const TXT = '#e8edf5';
const TXT_DIM = '#b6c2d6';
const TXT_FAINT = '#8ea0bd';
const ACCENT = '#3bc6e0';
const VERDE = '#34d399';
const AMBAR = '#f0a830';

const FONT_DISPLAY = "var(--font-pulsove-display), 'Space Grotesk', sans-serif";
const FONT_BODY = "var(--font-pulsove-body), 'Inter', sans-serif";

// Tinte translucido a partir de un hex (rgba .14 por defecto).
function tintOf(hex: string, alpha = 0.14): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function fmtFecha(iso: string): string {
  try { return new Intl.DateTimeFormat('es-VE', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)); }
  catch { return iso.slice(0, 10); }
}

type Building = { id: string; lat: number; lon: number; damage: number; nombre?: string };

export default function EvaluacionClient() {
  const [showAfectados, setShowAfectados] = useState(true);
  const [fichas, setFichas] = useState<EdificioFicha[]>([]);
  const [selBuilding, setSelBuilding] = useState<Building | null>(null);

  // ── Buscador (lupa del HUD) ──────────────────────────────────────────────────
  const [buscar, setBuscar] = useState(false);
  const [query, setQuery] = useState('');
  const [resOsm, setResOsm] = useState<{ nombre: string; lat: number; lon: number; tipo: string }[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [focusPoint, setFocusPoint] = useState<{ lat: number; lon: number; k: number } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const loadFichas = useCallback(async () => {
    try {
      const r = await fetch('/api/pulsove/edificios-ficha', { cache: 'no-store' });
      if (r.ok) { const d = await r.json(); if (Array.isArray(d?.fichas)) setFichas(d.fichas); }
    } catch { /* sin fichas */ }
  }, []);

  useEffect(() => { loadFichas(); }, [loadFichas]);

  // Fichas que coinciden por nombre (filtro local, case-insensitive).
  const fichasMatch = useMemo(() => {
    const t = query.trim().toLowerCase();
    if (t.length < 2) return [];
    return fichas.filter((f) => (f.nombre || '').toLowerCase().includes(t)).slice(0, 6);
  }, [query, fichas]);

  // Foco al input al abrir la barra.
  useEffect(() => {
    if (buscar) { const id = setTimeout(() => searchInputRef.current?.focus(), 60); return () => clearTimeout(id); }
  }, [buscar]);

  // OSM con debounce (>=3 chars). Degrada a [] ante error.
  useEffect(() => {
    const t = query.trim();
    if (!buscar || t.length < 3) { setResOsm([]); setBuscando(false); return; }
    setBuscando(true);
    const id = setTimeout(async () => {
      try {
        const r = await fetch(`/api/pulsove/buscar-osm?q=${encodeURIComponent(t)}`, { cache: 'no-store' });
        const d = await r.json();
        setResOsm(Array.isArray(d?.resultados) ? d.resultados : []);
      } catch { setResOsm([]); }
      setBuscando(false);
    }, 350);
    return () => clearTimeout(id);
  }, [query, buscar]);

  const closeBuscar = () => { setBuscar(false); setQuery(''); setResOsm([]); };
  const flyTo = (lat: number, lon: number) => setFocusPoint({ lat, lon, k: Date.now() });
  const onPickFicha = (f: EdificioFicha) => {
    flyTo(f.lat, f.lon);
    setSelBuilding({ id: f.esriOid || '', lat: f.lat, lon: f.lon, damage: -1, nombre: f.nombre });
    closeBuscar();
  };
  const onPickOsm = (r: { lat: number; lon: number }) => { flyTo(r.lat, r.lon); closeBuscar(); };

  const mapMarkers: WarMapMarker[] = [];

  return (
    <div style={{ background: INK, color: TXT, fontFamily: FONT_BODY, padding: 'clamp(10px,2vw,18px)' }}>
      <Styles />
      <header style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <span style={{ width: 38, height: 38, borderRadius: 11, background: tintOf(ACCENT, 0.16), display: 'grid', placeItems: 'center', flex: 'none' }}>
          <Building2 size={20} color={ACCENT} />
        </span>
        <div>
          <h1 style={{ margin: 0, fontFamily: FONT_DISPLAY, fontWeight: 800, fontSize: 19, letterSpacing: '.01em' }}>Evaluacion estructural post-terremoto</h1>
          <p style={{ margin: 0, fontSize: 12, color: TXT_FAINT }}>Mapa 3D centralizado · fichas tecnicas ATC-20 por edificio</p>
        </div>
      </header>

      <div className="esc-stage">
        {/* ── MAPA (centro) ── */}
        <div className="esc-map">
          <EsriScene
            markers={mapMarkers}
            fichas={fichas}
            onMarker={() => {}}
            showAfectados={showAfectados}
            onBuilding={(b) => setSelBuilding(b)}
            focusPoint={focusPoint}
          />
          <div className="esc-grid" />
          <div className="esc-vignette" />
        </div>

        {/* ── Accesos rapidos ── */}
        <div className="esc-tools">
          <HudBtn active={buscar} onClick={() => (buscar ? closeBuscar() : setBuscar(true))} icon={<Search size={14} />} label="Buscar" />
          <HudBtn active={showAfectados} onClick={() => setShowAfectados((v) => !v)} icon={<Layers size={14} />} label="Edificios" />
        </div>

        {/* ── Buscador: barra + resultados (fichas + OSM) ── */}
        <div style={{ position: 'absolute', top: 12, left: '50%', transform: 'translateX(-50%)', zIndex: 16, width: 'min(420px, 92%)' }}>
          <AnimatePresence>
            {buscar && (
              <motion.div
                initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
                className="esc-glass" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px' }}
              >
                <Search size={16} color={ACCENT} style={{ flex: 'none' }} />
                <input
                  ref={searchInputRef} value={query} onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape') closeBuscar(); }}
                  placeholder="Buscar edificio o lugar…"
                  style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', outline: 'none', color: TXT, font: 'inherit', fontSize: 13.5 }}
                />
                <button onClick={closeBuscar} aria-label="Cerrar busqueda" style={{ flex: 'none', width: 24, height: 24, display: 'grid', placeItems: 'center', borderRadius: 7, border: `1px solid ${BORDER}`, background: 'transparent', color: TXT_FAINT, cursor: 'pointer' }}><X size={14} /></button>
              </motion.div>
            )}
          </AnimatePresence>

          {buscar && query.trim().length >= 2 && (
            <div className="esc-glass pve-scroll" style={{ marginTop: 6, maxHeight: 320, overflowY: 'auto', padding: 6 }}>
              {fichasMatch.map((f) => (
                <button key={`f-${f.id}`} className="esc-resrow" onClick={() => onPickFicha(f)} style={resRow()}>
                  <Building2 size={15} color={FICHA_DANO_COLOR[f.nivelDano]} style={{ flex: 'none' }} />
                  <span style={resName()}>{f.nombre || 'Edificio sin nombre'}</span>
                  <span style={resBadge(FICHA_DANO_COLOR[f.nivelDano])}>Ficha</span>
                </button>
              ))}
              {resOsm.map((r, i) => (
                <button key={`o-${i}`} className="esc-resrow" onClick={() => onPickOsm(r)} style={resRow()}>
                  <MapPin size={15} color={TXT_FAINT} style={{ flex: 'none' }} />
                  <span style={resName()}>{r.nombre}</span>
                  <span style={resBadge(TXT_FAINT)}>OSM</span>
                </button>
              ))}
              {buscando && resOsm.length === 0 && fichasMatch.length === 0 && (
                <div style={{ padding: '8px 10px', fontSize: 12, color: TXT_FAINT }}>Buscando…</div>
              )}
              {!buscando && query.trim().length >= 3 && fichasMatch.length === 0 && resOsm.length === 0 && (
                <div style={{ padding: '8px 10px', fontSize: 12, color: TXT_FAINT }}>Sin resultados.</div>
              )}
            </div>
          )}
        </div>

        {/* ── Overlay derecho: ficha del edificio ── */}
        <AnimatePresence>
          {selBuilding && (
            <motion.div className="esc-overlay" initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', stiffness: 320, damping: 34 }}>
              <button className="esc-ctx-x" style={{ top: 12, right: 12 }} onClick={() => setSelBuilding(null)} aria-label="Cerrar"><X size={16} /></button>
              <div className="pve-scroll" style={{ height: '100%', overflowY: 'auto', padding: '16px 16px 24px' }}>
                <EdificioPanel b={selBuilding} onDone={() => { setSelBuilding(null); loadFichas(); }} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <p style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12, fontSize: 12, color: TXT_FAINT }}>
        <TriangleAlert size={14} />
        <span>Herramienta de apoyo para evaluacion estructural en campo (escala ATC-20). Las fichas son registros de ingenieria sujetos a verificacion; no sustituyen una inspeccion oficial.</span>
      </p>
    </div>
  );
}

// ── Ficha tecnica del edificio: registro / vista / edicion de evaluacion ───────
type FichaTab = 'ident' | 'eval' | 'fotos' | 'extra';
const FICHA_TABS: { id: FichaTab; label: string; icon: React.ReactNode }[] = [
  { id: 'ident', label: 'Identificacion', icon: <Building2 size={13} /> },
  { id: 'eval', label: 'Evaluacion', icon: <ClipboardList size={13} /> },
  { id: 'fotos', label: 'Fotos', icon: <ImagePlus size={13} /> },
  { id: 'extra', label: 'Datos adicionales', icon: <Plus size={13} /> },
];

function EdificioPanel({ b, onDone }: { b: Building; onDone: () => void }) {
  const [loading, setLoading] = useState(true);
  const [ficha, setFicha] = useState<EdificioFicha | null>(null);
  const [edit, setEdit] = useState(false);
  const [tab, setTab] = useState<FichaTab>('ident');

  // Campos del formulario (strings para inputs controlados).
  const [nombre, setNombre] = useState('');
  const [categoria, setCategoria] = useState<FichaCategoria>('edificio');
  const [direccion, setDireccion] = useState('');
  const [sector, setSector] = useState('');
  const [usoActual, setUsoActual] = useState('');
  const [tipoEstructura, setTipoEstructura] = useState('');
  const [nroPisos, setNroPisos] = useState('');
  const [anioConstruccion, setAnioConstruccion] = useState('');
  const [ocupantes, setOcupantes] = useState('');
  const [nivelDano, setNivelDano] = useState<FichaNivelDano>('sin_evaluar');
  const [danosObservados, setDanosObservados] = useState('');
  const [recomendacion, setRecomendacion] = useState('');
  const [evaluadoPor, setEvaluadoPor] = useState('');
  const [credencial, setCredencial] = useState('');
  const [imgs, setImgs] = useState<string[]>([]);
  const [extra, setExtra] = useState<{ k: string; v: string }[]>([]);

  const [busy, setBusy] = useState(false);
  const [upBusy, setUpBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [okMsg, setOkMsg] = useState(false);

  // Autocompletar con IA (sugerencia editable — NUNCA autoguarda).
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNota, setAiNota] = useState('');
  const [aiResumen, setAiResumen] = useState('');
  const [aiFuentes, setAiFuentes] = useState<{ nombre: string; url: string }[]>([]);
  const [aiAplicado, setAiAplicado] = useState(false);

  const fillFrom = useCallback((f: EdificioFicha) => {
    setNombre(f.nombre || '');
    setCategoria(f.categoria || 'edificio');
    setDireccion(f.direccion || '');
    setSector(f.sector || '');
    setUsoActual(f.usoActual || '');
    setTipoEstructura(f.tipoEstructura || '');
    setNroPisos(f.nroPisos != null ? String(f.nroPisos) : '');
    setAnioConstruccion(f.anioConstruccion != null ? String(f.anioConstruccion) : '');
    setOcupantes(f.ocupantes != null ? String(f.ocupantes) : '');
    setNivelDano(f.nivelDano || 'sin_evaluar');
    setDanosObservados(f.danosObservados || '');
    setRecomendacion(f.recomendacion || '');
    setEvaluadoPor(f.evaluadoPor || '');
    setCredencial(f.credencial || '');
    setImgs(f.imagenes || []);
    setExtra(f.camposExtra ? Object.entries(f.camposExtra).map(([k, v]) => ({ k, v })) : []);
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const q = new URLSearchParams({ oid: b.id, lat: String(b.lat), lon: String(b.lon) });
    fetch(`/api/pulsove/edificios-ficha?${q.toString()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive) return;
        const f = (d?.ficha ?? null) as EdificioFicha | null;
        if (f) { setFicha(f); fillFrom(f); setEdit(false); return; }
        setEdit(true);
        if (b.nombre) { setNombre(b.nombre); return; }
        // Sin nombre en el poligono -> busca el POI nombrado mas cercano en OSM.
        fetch(`/api/pulsove/osm-nombre?lat=${b.lat}&lon=${b.lon}`, { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .then((o) => { if (alive && o?.nombre) setNombre((prev) => prev || o.nombre); })
          .catch(() => {});
      })
      .catch(() => { if (alive) setEdit(true); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [b.id, b.lat, b.lon, b.nombre, fillFrom]);

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    setUpBusy(true);
    for (const f of Array.from(files).slice(0, 8)) {
      try {
        const fd = new FormData(); fd.append('file', f);
        const r = await fetch('/api/pulsove/reporte/imagen', { method: 'POST', body: fd });
        const d = await r.json();
        if (d.ok && d.id) setImgs((p) => [...p, d.id].slice(0, 12));
      } catch { /* ignora una imagen fallida */ }
    }
    setUpBusy(false);
  };

  const submit = async () => {
    if (nombre.trim().length < 2) { setTab('ident'); setMsg('Ponle un nombre al edificio (minimo 2 caracteres).'); setOkMsg(false); return; }
    setBusy(true); setMsg('');
    const camposExtra: Record<string, string> = {};
    for (const { k, v } of extra) { const key = k.trim(); if (key) camposExtra[key] = v; }
    try {
      const r = await fetch('/api/pulsove/edificios-ficha', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          esriOid: b.id, lat: b.lat, lon: b.lon, nombre, categoria,
          direccion, sector, usoActual: usoActual || undefined, tipoEstructura: tipoEstructura || undefined,
          nroPisos: nroPisos || undefined, anioConstruccion: anioConstruccion || undefined, ocupantes: ocupantes || undefined,
          nivelDano, danosObservados, recomendacion: recomendacion || undefined, evaluadoPor, credencial,
          imagenes: imgs, camposExtra,
        }),
      });
      const d = await r.json();
      if (d.ok) { setOkMsg(true); setMsg('Ficha guardada. Gracias.'); setTimeout(onDone, 1200); }
      else setMsg(d.message || 'No se pudo guardar.');
    } catch { setMsg('Error de conexion.'); }
    setBusy(false);
  };

  // Autocompletar con IA: busca por NOMBRE + UBICACION y PRE-LLENA solo los campos
  // vacios como SUGERENCIA. No guarda nada (el ingeniero revisa). IA opcional.
  const autocompletar = async () => {
    if (nombre.trim().length < 2) { setTab('ident'); setAiNota('Escribe primero el nombre del edificio.'); setAiAplicado(false); return; }
    setAiBusy(true); setAiNota(''); setAiResumen(''); setAiFuentes([]); setAiAplicado(false);
    try {
      const r = await fetch('/api/pulsove/edificios-ficha/buscar', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: nombre.trim(), lat: b.lat, lon: b.lon, sector: sector || undefined }),
      });
      const d = await r.json();
      if (!d.ok) { setAiNota(d.nota || 'No se pudo completar con IA.'); setAiBusy(false); return; }
      const c = (d.campos || {}) as Record<string, unknown>;
      let aplicados = 0;
      if (c.usoActual && !usoActual) { setUsoActual(String(c.usoActual)); aplicados++; }
      if (c.tipoEstructura && !tipoEstructura) { setTipoEstructura(String(c.tipoEstructura)); aplicados++; }
      if (c.nroPisos != null && !nroPisos) { setNroPisos(String(c.nroPisos)); aplicados++; }
      if (c.anioConstruccion != null && !anioConstruccion) { setAnioConstruccion(String(c.anioConstruccion)); aplicados++; }
      if (c.ocupantes != null && !ocupantes) { setOcupantes(String(c.ocupantes)); aplicados++; }
      if (c.direccion && !direccion) { setDireccion(String(c.direccion)); aplicados++; }
      if (c.sector && !sector) { setSector(String(c.sector)); aplicados++; }
      if (c.camposExtra && typeof c.camposExtra === 'object') {
        const nuevos = Object.entries(c.camposExtra as Record<string, string>)
          .filter(([k]) => !extra.some((x) => x.k.trim().toLowerCase() === k.toLowerCase()))
          .map(([k, v]) => ({ k, v: String(v) }));
        if (nuevos.length) { setExtra((p) => [...p, ...nuevos]); aplicados += nuevos.length; }
      }
      setAiResumen(typeof d.resumen === 'string' ? d.resumen : '');
      setAiFuentes(Array.isArray(d.fuentes) ? d.fuentes : []);
      setAiAplicado(true);
      setAiNota(d.nota || (aplicados > 0 ? '' : 'No encontre datos nuevos para pre-llenar (puede que ya esten escritos).'));
    } catch {
      setAiNota('Error de conexion con la busqueda IA.');
    }
    setAiBusy(false);
  };

  const fieldStyle: React.CSSProperties = { width: '100%', background: 'rgba(16,26,48,.6)', border: `1px solid ${BORDER}`, borderRadius: 9, color: TXT, font: 'inherit', fontSize: 13, padding: '9px 11px', boxSizing: 'border-box' };
  const lbl: React.CSSProperties = { fontSize: 11, color: TXT_FAINT, textTransform: 'uppercase', letterSpacing: '.06em', margin: '14px 0 6px', display: 'block' };
  const Sel = ({ value, onChange, opts, placeholder }: { value: string; onChange: (v: string) => void; opts: [string, string][]; placeholder: string }) => (
    <select value={value} onChange={(e) => onChange(e.target.value)} style={fieldStyle}>
      <option value="">{placeholder}</option>
      {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );

  const danoCol = FICHA_DANO_COLOR[nivelDano];
  const pct = b.damage >= 0 ? Math.round(b.damage * 100) : null;

  if (loading) return <p style={{ margin: 0, fontSize: 13, color: TXT_FAINT }}>Cargando ficha del edificio…</p>;

  // ── MODO VISTA ──────────────────────────────────────────────────────────────
  if (ficha && !edit) {
    return (
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <span style={{ width: 46, height: 46, borderRadius: 13, background: tintOf(danoCol, 0.16), display: 'grid', placeItems: 'center', flex: 'none' }}><Building2 size={24} color={danoCol} /></span>
          <div style={{ minWidth: 0 }}>
            <h3 style={{ margin: 0, fontFamily: FONT_DISPLAY, fontWeight: 800, fontSize: 20, overflow: 'hidden', textOverflow: 'ellipsis' }}>{ficha.nombre || 'Edificio'}</h3>
            <span style={{ fontSize: 12.5, color: TXT_FAINT }}>{FICHA_CATEGORIA_LABEL[ficha.categoria]}{b.id ? ` · id ${b.id.slice(0, 8)}` : ''}</span>
          </div>
        </div>

        <DanoBadge nivel={ficha.nivelDano} />

        <div style={{ marginTop: 14 }}>
          <SecTitle icon={<Building2 size={13} />} text="Identificacion" />
          <Dato label="Direccion" value={ficha.direccion} />
          <Dato label="Sector" value={ficha.sector} />
          <Dato label="Estado" value={ficha.estado} />
          <Dato label="Uso actual" value={ficha.usoActual ? FICHA_USO_LABEL[ficha.usoActual] : undefined} />
          <Dato label="Estructura" value={ficha.tipoEstructura ? FICHA_ESTRUCTURA_LABEL[ficha.tipoEstructura] : undefined} />
          <Dato label="N. de pisos" value={ficha.nroPisos != null ? String(ficha.nroPisos) : undefined} />
          <Dato label="Anio construccion" value={ficha.anioConstruccion != null ? String(ficha.anioConstruccion) : undefined} />
          <Dato label="Ocupantes" value={ficha.ocupantes != null ? String(ficha.ocupantes) : undefined} />
          {pct != null && <Dato label="Dano estimado (mapa)" value={`${pct}%`} />}
        </div>

        <div style={{ marginTop: 12 }}>
          <SecTitle icon={<ClipboardList size={13} />} text="Evaluacion" />
          {ficha.danosObservados && <p style={{ margin: '4px 0', fontSize: 13, color: TXT_DIM, lineHeight: 1.5 }}>{ficha.danosObservados}</p>}
          <Dato label="Recomendacion" value={ficha.recomendacion ? FICHA_RECOMENDACION_LABEL[ficha.recomendacion] : undefined} />
          <Dato label="Evaluado por" value={ficha.evaluadoPor} />
          <Dato label="Credencial" value={ficha.credencial} />
          <Dato label="Fecha" value={ficha.fechaEvaluacion ? fmtFecha(ficha.fechaEvaluacion) : undefined} />
        </div>

        {ficha.imagenes && ficha.imagenes.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <SecTitle icon={<ImagePlus size={13} />} text="Fotos" />
            <ImgStrip ids={ficha.imagenes} size={64} />
          </div>
        )}

        {ficha.camposExtra && Object.keys(ficha.camposExtra).length > 0 && (
          <div style={{ marginTop: 12 }}>
            <SecTitle icon={<Plus size={13} />} text="Datos adicionales" />
            {Object.entries(ficha.camposExtra).map(([k, v]) => <Dato key={k} label={k} value={v} />)}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 18 }}>
          <button onClick={() => { setEdit(true); setTab('ident'); setMsg(''); }} style={btnPrimary()}><Pencil size={15} /> Editar ficha</button>
        </div>
      </div>
    );
  }

  // ── MODO REGISTRAR / EDITAR ─────────────────────────────────────────────────
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4 }}>
        <span style={{ width: 46, height: 46, borderRadius: 13, background: tintOf(danoCol, 0.16), display: 'grid', placeItems: 'center', flex: 'none' }}><Building2 size={24} color={danoCol} /></span>
        <div>
          <h3 style={{ margin: 0, fontFamily: FONT_DISPLAY, fontWeight: 800, fontSize: 20 }}>{ficha ? 'Editar ficha' : 'Registrar edificio'}</h3>
          <span style={{ fontSize: 12.5, color: TXT_FAINT }}>{b.id ? `id ${b.id.slice(0, 8)} · ` : ''}{b.lat.toFixed(4)}, {b.lon.toFixed(4)}</span>
        </div>
      </div>
      <p style={{ margin: '6px 0 12px', fontSize: 12, color: TXT_FAINT, lineHeight: 1.5 }}>Ficha tecnica de evaluacion estructural (escala ATC-20). Para uso de ingenieros y personal de campo.</p>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
        {FICHA_TABS.map((t) => {
          const on = tab === t.id;
          return (
            <button key={t.id} onClick={() => setTab(t.id)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', font: 'inherit', fontSize: 12, fontWeight: 700, padding: '6px 11px', borderRadius: 999, border: `1px solid ${on ? ACCENT : BORDER}`, background: on ? tintOf(ACCENT, 0.16) : 'transparent', color: on ? ACCENT : TXT_DIM }}>
              {t.icon}{t.label}
            </button>
          );
        })}
      </div>

      {tab === 'ident' && (
        <div>
          <label style={lbl}>Nombre del edificio</label>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={160} placeholder="Ej: Residencias El Avila, Torre B" style={fieldStyle} />
          <button
            type="button"
            onClick={autocompletar}
            disabled={aiBusy || nombre.trim().length < 2}
            title="Busca por nombre y ubicacion, y sugiere datos (no se guardan)"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 7, marginTop: 8, height: 36, padding: '0 13px', borderRadius: 9, cursor: aiBusy || nombre.trim().length < 2 ? 'not-allowed' : 'pointer', font: 'inherit', fontSize: 12.5, fontWeight: 700, border: `1px solid ${BORDER_STRONG}`, background: tintOf(ACCENT, 0.1), color: ACCENT, opacity: aiBusy || nombre.trim().length < 2 ? 0.55 : 1 }}
          >
            <SearchCheck size={14} /> {aiBusy ? 'Buscando…' : 'Autocompletar con IA'}
          </button>
          {(aiAplicado || aiNota) && (
            <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, border: `1px solid ${tintOf(ACCENT, 0.4)}`, background: tintOf(ACCENT, 0.07) }}>
              {aiAplicado && (
                <p style={{ margin: 0, fontSize: 11.5, fontWeight: 700, color: AMBAR, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <TriangleAlert size={13} /> Datos sugeridos por IA — verifica antes de guardar.
                </p>
              )}
              {aiResumen && <p style={{ margin: '7px 0 0', fontSize: 12.5, color: TXT_DIM, lineHeight: 1.5 }}>{aiResumen}</p>}
              {aiNota && <p style={{ margin: aiResumen || aiAplicado ? '7px 0 0' : 0, fontSize: 12, color: TXT_FAINT, lineHeight: 1.45 }}>{aiNota}</p>}
              {aiFuentes.length > 0 && (
                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 10.5, color: TXT_FAINT, textTransform: 'uppercase', letterSpacing: '.06em' }}>Fuentes</span>
                  {aiFuentes.map((f, i) => (
                    <a key={i} href={f.url} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: ACCENT, textDecoration: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <ExternalLink size={12} style={{ flex: 'none' }} /> {f.nombre || f.url}
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
          <label style={lbl}>Categoria</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {FICHA_CATEGORIAS.map((c) => {
              const on = categoria === c;
              return <button key={c} onClick={() => setCategoria(c)} style={{ cursor: 'pointer', font: 'inherit', fontSize: 12, fontWeight: 700, padding: '5px 10px', borderRadius: 999, border: `1px solid ${on ? ACCENT : BORDER}`, background: on ? tintOf(ACCENT, 0.18) : 'transparent', color: on ? ACCENT : TXT_DIM }}>{FICHA_CATEGORIA_LABEL[c]}</button>;
            })}
          </div>
          <label style={lbl}>Direccion</label>
          <input value={direccion} onChange={(e) => setDireccion(e.target.value)} maxLength={200} placeholder="Calle / av., referencia" style={fieldStyle} />
          <label style={lbl}>Sector / parroquia</label>
          <input value={sector} onChange={(e) => setSector(e.target.value)} maxLength={120} placeholder="Ej: Catia, Sabana Grande" style={fieldStyle} />
          <label style={lbl}>Uso actual</label>
          <Sel value={usoActual} onChange={setUsoActual} placeholder="Sin especificar" opts={FICHA_USOS.map((u) => [u, FICHA_USO_LABEL[u]])} />
          <label style={lbl}>Tipo de estructura</label>
          <Sel value={tipoEstructura} onChange={setTipoEstructura} placeholder="Sin especificar" opts={FICHA_TIPOS_ESTRUCTURA.map((t) => [t, FICHA_ESTRUCTURA_LABEL[t]])} />
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1 }}>
              <label style={lbl}>N. de pisos</label>
              <input value={nroPisos} onChange={(e) => setNroPisos(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" placeholder="0" style={fieldStyle} />
            </div>
            <div style={{ flex: 1 }}>
              <label style={lbl}>Anio construccion</label>
              <input value={anioConstruccion} onChange={(e) => setAnioConstruccion(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" maxLength={4} placeholder="Ej: 1985" style={fieldStyle} />
            </div>
            <div style={{ flex: 1 }}>
              <label style={lbl}>Ocupantes</label>
              <input value={ocupantes} onChange={(e) => setOcupantes(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" placeholder="0" style={fieldStyle} />
            </div>
          </div>
        </div>
      )}

      {tab === 'eval' && (
        <div>
          <label style={lbl}>Nivel de dano (semaforo ATC-20)</label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {FICHA_NIVELES_DANO.map((n) => {
              const on = nivelDano === n; const c = FICHA_DANO_COLOR[n];
              return (
                <button key={n} onClick={() => setNivelDano(n)} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', font: 'inherit', fontSize: 12.5, fontWeight: 700, padding: '9px 11px', borderRadius: 10, border: `1px solid ${on ? c : BORDER}`, background: on ? tintOf(c, 0.18) : 'transparent', color: on ? c : TXT_DIM }}>
                  <span style={{ width: 12, height: 12, borderRadius: '50%', background: c, flex: 'none', boxShadow: on ? `0 0 8px ${c}` : 'none' }} />
                  {FICHA_DANO_LABEL[n]}
                </button>
              );
            })}
          </div>
          <label style={lbl}>Danos observados</label>
          <textarea value={danosObservados} onChange={(e) => setDanosObservados(e.target.value)} maxLength={1000} rows={4} placeholder="Grietas, asentamientos, columnas afectadas, etc." style={{ ...fieldStyle, resize: 'vertical' }} />
          <label style={lbl}>Recomendacion</label>
          <Sel value={recomendacion} onChange={setRecomendacion} placeholder="Sin especificar" opts={FICHA_RECOMENDACIONES.map((r) => [r, FICHA_RECOMENDACION_LABEL[r]])} />
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1 }}>
              <label style={lbl}>Evaluado por</label>
              <input value={evaluadoPor} onChange={(e) => setEvaluadoPor(e.target.value)} maxLength={120} placeholder="Nombre del evaluador" style={fieldStyle} />
            </div>
            <div style={{ flex: 1 }}>
              <label style={lbl}>Credencial</label>
              <input value={credencial} onChange={(e) => setCredencial(e.target.value)} maxLength={120} placeholder="Ej: CIV 12345" style={fieldStyle} />
            </div>
          </div>
          <p style={{ marginTop: 10, fontSize: 11, color: TXT_FAINT, display: 'inline-flex', alignItems: 'center', gap: 6 }}><ShieldCheck size={13} /> La fecha de evaluacion se registra al guardar.</p>
        </div>
      )}

      {tab === 'fotos' && (
        <div>
          <label style={lbl}>Fotos del edificio (hasta 12)</label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', border: `1px dashed ${BORDER_STRONG}`, borderRadius: 9, padding: '9px 12px', color: TXT_DIM, fontSize: 13 }}>
            <ImagePlus size={15} /> {upBusy ? 'Subiendo…' : 'Adjuntar fotos'}
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => onFiles(e.target.files)} style={{ display: 'none' }} />
          </label>
          {imgs.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              {imgs.map((id) => (
                <div key={id} style={{ position: 'relative' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/pulsove/img/${id}`} alt="foto del edificio" style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 8, border: `1px solid ${BORDER}` }} />
                  <button onClick={() => setImgs((p) => p.filter((x) => x !== id))} aria-label="Quitar" style={{ position: 'absolute', top: -6, right: -6, width: 20, height: 20, borderRadius: '50%', background: INK, border: `1px solid ${BORDER_STRONG}`, color: TXT_DIM, cursor: 'pointer', fontSize: 11, lineHeight: 1 }}>×</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'extra' && (
        <div>
          <label style={lbl}>Campos personalizados (clave / valor)</label>
          <div style={{ display: 'grid', gap: 8 }}>
            {extra.map((row, i) => (
              <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input value={row.k} onChange={(e) => setExtra((p) => p.map((x, j) => (j === i ? { ...x, k: e.target.value } : x)))} maxLength={60} placeholder="Campo" style={{ ...fieldStyle, flex: 1 }} />
                <input value={row.v} onChange={(e) => setExtra((p) => p.map((x, j) => (j === i ? { ...x, v: e.target.value } : x)))} maxLength={400} placeholder="Valor" style={{ ...fieldStyle, flex: 1.4 }} />
                <button onClick={() => setExtra((p) => p.filter((_, j) => j !== i))} aria-label="Quitar campo" style={{ flex: 'none', width: 36, height: 36, display: 'grid', placeItems: 'center', borderRadius: 9, border: `1px solid ${BORDER}`, background: 'transparent', color: TXT_FAINT, cursor: 'pointer' }}><Trash2 size={15} /></button>
              </div>
            ))}
          </div>
          <button onClick={() => setExtra((p) => [...p, { k: '', v: '' }])} disabled={extra.length >= 30} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 10, cursor: 'pointer', font: 'inherit', fontSize: 12.5, fontWeight: 700, padding: '7px 12px', borderRadius: 9, border: `1px solid ${BORDER}`, background: 'transparent', color: TXT_DIM }}><Plus size={14} /> Anadir campo</button>
        </div>
      )}

      <button onClick={submit} disabled={busy} style={{ ...btnPrimary(), marginTop: 18, opacity: busy ? 0.6 : 1 }}><Save size={15} /> {busy ? 'Guardando…' : 'Guardar ficha'}</button>
      {ficha && <button onClick={() => { fillFrom(ficha); setEdit(false); setMsg(''); }} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, height: 40, padding: '0 14px', marginLeft: 8, marginTop: 18, border: `1px solid ${BORDER}`, background: 'transparent', color: TXT_DIM, borderRadius: 10, cursor: 'pointer', font: 'inherit', fontSize: 13.5, fontWeight: 700 }}>Cancelar</button>}
      {msg && <p style={{ marginTop: 12, fontSize: 13, color: okMsg ? VERDE : AMBAR }}>{msg}</p>}
    </div>
  );
}

// ── Helpers de presentacion ───────────────────────────────────────────────────
function Dato({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <div style={{ display: 'flex', gap: 10, fontSize: 13, padding: '3px 0', alignItems: 'baseline' }}>
      <span style={{ color: TXT_FAINT, minWidth: 132, flex: 'none' }}>{label}</span>
      <span style={{ color: TXT }}>{value}</span>
    </div>
  );
}

function SecTitle({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 7, margin: '0 0 6px', color: TXT_FAINT }}>
      {icon}
      <strong style={{ fontFamily: FONT_DISPLAY, fontSize: 12.5, color: TXT, textTransform: 'uppercase', letterSpacing: '.04em' }}>{text}</strong>
    </div>
  );
}

function DanoBadge({ nivel }: { nivel: FichaNivelDano }) {
  const c = FICHA_DANO_COLOR[nivel];
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 12px', borderRadius: 999, border: `1px solid ${c}`, background: tintOf(c, 0.16), color: c, fontWeight: 800, fontSize: 12.5 }}>
      <span style={{ width: 11, height: 11, borderRadius: '50%', background: c, boxShadow: `0 0 8px ${c}` }} />
      {FICHA_DANO_LABEL[nivel]}
    </span>
  );
}

function ImgStrip({ ids, size = 46 }: { ids: string[]; size?: number }) {
  if (!ids || ids.length === 0) return null;
  return (
    <div style={{ display: 'flex', gap: 6, marginTop: 7, flexWrap: 'wrap' }}>
      {ids.slice(0, 12).map((id) => (
        <a key={id} href={`/api/pulsove/img/${id}`} target="_blank" rel="noopener noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/pulsove/img/${id}`} alt="foto del edificio" style={{ width: size, height: size, objectFit: 'cover', borderRadius: 6, border: `1px solid ${BORDER}`, display: 'block' }} />
        </a>
      ))}
    </div>
  );
}

function HudBtn({ icon, label, active, onClick }: { icon: React.ReactNode; label: string; active?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className="esc-glass esc-hudbtn" style={{ color: active ? ACCENT : TXT_DIM, borderColor: active ? 'rgba(59,198,224,.5)' : BORDER }}>
      {icon}<span>{label}</span>
    </button>
  );
}

function btnPrimary(): React.CSSProperties {
  return { display: 'inline-flex', alignItems: 'center', gap: 7, height: 40, padding: '0 16px', border: `1px solid ${BORDER_STRONG}`, background: tintOf(ACCENT, 0.14), color: ACCENT, borderRadius: 10, cursor: 'pointer', font: 'inherit', fontSize: 13.5, fontWeight: 700 };
}

function resRow(): React.CSSProperties {
  return { display: 'flex', alignItems: 'center', gap: 9, width: '100%', padding: '8px 9px', borderRadius: 9, border: '1px solid transparent', background: 'transparent', color: TXT, font: 'inherit', textAlign: 'left', cursor: 'pointer' };
}
function resName(): React.CSSProperties {
  return { flex: 1, minWidth: 0, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
}
function resBadge(color: string): React.CSSProperties {
  return { flex: 'none', fontSize: 9.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em', color, border: `1px solid ${tintOf(color, 0.5)}`, background: tintOf(color, 0.14), borderRadius: 999, padding: '2px 7px' };
}

// ── Estilos (layout + efectos) ────────────────────────────────────────────────
function Styles() {
  return (
    <style>{`
      .esc-stage { position: relative; width: 100%; height: clamp(600px, 80vh, 920px); border-radius: 16px; overflow: hidden; border: 1px solid ${BORDER_STRONG}; background: radial-gradient(120% 90% at 50% 0%, #0e1d35, ${INK} 70%); box-shadow: inset 0 0 80px rgba(0,0,0,.5); }
      .esc-map { position: absolute; inset: 0; }
      .esc-mlmap { position: absolute; inset: 0; background: ${INK}; }
      .esc-grid { position: absolute; inset: 0; pointer-events: none; background-image: linear-gradient(rgba(59,198,224,.05) 1px, transparent 1px), linear-gradient(90deg, rgba(59,198,224,.05) 1px, transparent 1px); background-size: 40px 40px; mask-image: radial-gradient(120% 100% at 50% 50%, #000 40%, transparent 85%); }
      .esc-vignette { position: absolute; inset: 0; pointer-events: none; box-shadow: inset 0 0 160px rgba(0,0,0,.65); }

      .esc-glass { background: rgba(11,18,32,.72); backdrop-filter: blur(12px); border: 1px solid ${BORDER}; border-radius: 12px; }

      .esc-tools { position: absolute; top: 12px; left: 12px; z-index: 12; display: flex; flex-direction: column; gap: 8px; }
      .esc-hudbtn { display: inline-flex; align-items: center; gap: 7px; padding: 7px 11px; font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
      .esc-resrow:hover { background: rgba(59,198,224,.10) !important; border-color: ${BORDER} !important; }

      .esc-zoom { position: absolute; left: 12px; bottom: 16px; z-index: 12; display: flex; flex-direction: column; gap: 6px; }
      .esc-zoom button { width: 34px; height: 34px; display: grid; place-items: center; border-radius: 9px; border: 1px solid ${BORDER}; background: rgba(11,18,32,.72); backdrop-filter: blur(12px); color: ${TXT_DIM}; cursor: pointer; font-size: 16px; line-height: 1; }
      .esc-zoom button:hover { color: ${ACCENT}; border-color: rgba(59,198,224,.5); }

      .esc-ctx-x { position: absolute; width: 28px; height: 28px; display: grid; place-items: center; border-radius: 8px; border: 1px solid ${BORDER}; background: rgba(11,18,32,.85); color: ${TXT_FAINT}; cursor: pointer; z-index: 22; }
      .esc-ctx-x:hover { color: ${TXT}; }

      .esc-overlay { position: absolute; top: 0; right: 0; bottom: 0; z-index: 20; width: min(440px, 92%); background: linear-gradient(180deg, #0e1d35, ${INK}); border-left: 1px solid ${BORDER_STRONG}; box-shadow: -16px 0 50px rgba(0,0,0,.5); }

      .pve-scroll { scrollbar-width: thin; scrollbar-color: rgba(59,198,224,.4) transparent; }
      .pve-scroll::-webkit-scrollbar { width: 8px; height: 8px; }
      .pve-scroll::-webkit-scrollbar-thumb { background: rgba(59,198,224,.35); border-radius: 8px; }
      .pve-scroll::-webkit-scrollbar-track { background: transparent; }

      @media (max-width: 860px) {
        .esc-tools { top: 10px; }
        .esc-zoom { bottom: 12px; }
      }
    `}</style>
  );
}
