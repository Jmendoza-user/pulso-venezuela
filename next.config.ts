import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Ancla la raiz del proyecto a esta carpeta (evita que Next infiera otra raiz
  // si existen lockfiles en directorios superiores).
  turbopack: { root: __dirname },
  // El chequeo de tipos en el build carga los .d.ts gigantes que el SDK de ArcGIS
  // arrastraria; aqui el SDK se carga del CDN (no se bundlea), pero mantenemos el
  // patron de validar tipos aparte con `npx tsc --noEmit` (manual / CI).
  typescript: { ignoreBuildErrors: true },
  images: {
    formats: ['image/webp', 'image/avif'],
  },
};

export default nextConfig;
