// Pulso Venezuela Open — FICHA TECNICA POR EDIFICIO (evaluacion post-terremoto, ATC-20).
//
// Tipos + enums + etiquetas + colores del semaforo. Modulo CLIENT-SAFE (sin
// node:fs): lo comparten el store server-only (edificios-ficha-store.ts) y el
// panel de la vista 3D (EdificioPanel), para que haya UNA sola fuente de verdad
// del esquema sin arrastrar `fs` al bundle del cliente.

export type FichaCategoria = 'edificio' | 'refugio' | 'hospital' | 'estatal';
export type FichaTipoEstructura = 'concreto_armado' | 'mamposteria' | 'mixta' | 'acero' | 'otro';
export type FichaUsoActual =
  | 'residencial' | 'comercial' | 'mixto' | 'institucional' | 'industrial' | 'educativo' | 'salud' | 'otro';
export type FichaNivelDano = 'sin_evaluar' | 'habitable' | 'uso_restringido' | 'inseguro' | 'colapsado';
export type FichaRecomendacion = 'habitable' | 'inspeccion_detallada' | 'evacuar' | 'demoler';

/** Ficha tecnica de un edificio levantada por ingenieros en campo. */
export interface EdificioFicha {
  id: string; // hash estable: de esriOid si existe, si no de lat/lon redondeados
  esriOid?: string; // OBJECTID del edificio en la capa Esri3D
  lat: number;
  lon: number;
  nombre: string;
  categoria: FichaCategoria; // default 'edificio'
  direccion?: string;
  sector?: string;
  estado?: string;
  tipoEstructura?: FichaTipoEstructura;
  nroPisos?: number;
  usoActual?: FichaUsoActual;
  anioConstruccion?: number;
  ocupantes?: number;
  nivelDano: FichaNivelDano; // semaforo ATC-20; default 'sin_evaluar'
  danosObservados?: string;
  recomendacion?: FichaRecomendacion;
  evaluadoPor?: string;
  credencial?: string;
  fechaEvaluacion?: string; // ISO — se sella al guardar
  imagenes?: string[]; // ids de imagenes (servidas por /api/pulsove/img/:id)
  camposExtra?: Record<string, string>;
  autorHash: string;
  createdAt: string;
  updatedAt: string;
}

// ── Enums + etiquetas (para selects y vistas) ─────────────────────────────────
export const FICHA_CATEGORIAS: FichaCategoria[] = ['edificio', 'refugio', 'hospital', 'estatal'];
export const FICHA_CATEGORIA_LABEL: Record<FichaCategoria, string> = {
  edificio: 'Edificio', refugio: 'Refugio', hospital: 'Hospital', estatal: 'Estatal',
};

export const FICHA_NIVELES_DANO: FichaNivelDano[] = ['sin_evaluar', 'habitable', 'uso_restringido', 'inseguro', 'colapsado'];
export const FICHA_DANO_LABEL: Record<FichaNivelDano, string> = {
  sin_evaluar: 'Sin evaluar', habitable: 'Habitable', uso_restringido: 'Uso restringido', inseguro: 'Inseguro', colapsado: 'Colapsado',
};
/** Colores del semaforo ATC-20 (gris/verde/amarillo/rojo) + colapso total (granate). */
export const FICHA_DANO_COLOR: Record<FichaNivelDano, string> = {
  sin_evaluar: '#9aa7bd', habitable: '#2fbf71', uso_restringido: '#e0b341', inseguro: '#e5484d', colapsado: '#7a0c18',
};

export const FICHA_TIPOS_ESTRUCTURA: FichaTipoEstructura[] = ['concreto_armado', 'mamposteria', 'mixta', 'acero', 'otro'];
export const FICHA_ESTRUCTURA_LABEL: Record<FichaTipoEstructura, string> = {
  concreto_armado: 'Concreto armado', mamposteria: 'Mamposteria', mixta: 'Mixta', acero: 'Acero', otro: 'Otro',
};

export const FICHA_USOS: FichaUsoActual[] = [
  'residencial', 'comercial', 'mixto', 'institucional', 'industrial', 'educativo', 'salud', 'otro',
];
export const FICHA_USO_LABEL: Record<FichaUsoActual, string> = {
  residencial: 'Residencial', comercial: 'Comercial', mixto: 'Mixto', institucional: 'Institucional',
  industrial: 'Industrial', educativo: 'Educativo', salud: 'Salud', otro: 'Otro',
};

export const FICHA_RECOMENDACIONES: FichaRecomendacion[] = ['habitable', 'inspeccion_detallada', 'evacuar', 'demoler'];
export const FICHA_RECOMENDACION_LABEL: Record<FichaRecomendacion, string> = {
  habitable: 'Habitable', inspeccion_detallada: 'Inspeccion detallada', evacuar: 'Evacuar', demoler: 'Demoler',
};

/** id seguro de imagen (mismo formato que reportes: 16 hex + extension). */
export const IMG_ID_RE = /^[a-f0-9]{16}\.(jpg|png|webp)$/;
