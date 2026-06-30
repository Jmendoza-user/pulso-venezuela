import type { Metadata } from 'next';
import { Space_Grotesk, Inter } from 'next/font/google';
import '@/styles/globals.css';

const display = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-pulsove-display',
  display: 'swap',
  weight: ['400', '500', '600', '700'],
});

const body = Inter({
  subsets: ['latin'],
  variable: '--font-pulsove-body',
  display: 'swap',
  weight: ['400', '500', '600', '700'],
});

export const metadata: Metadata = {
  title: 'Pulso Venezuela Open — Evaluacion estructural post-terremoto',
  description:
    'Plataforma abierta para la evaluacion estructural de edificios tras un sismo (escala ATC-20), sobre un mapa 3D centralizado.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${display.variable} ${body.variable}`}>
      <body>{children}</body>
    </html>
  );
}
