import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'CyberOrbit | Browser Ground Station',
  description: 'Browser-simulated satellite telemetry, tracking, and cryptographically signed command ground station.',
  applicationName: 'CyberOrbit',
  keywords: ['satellite', 'SGP4', 'telemetry', 'Ed25519', 'ground station', 'simulation'],
};

export const viewport: Viewport = {
  themeColor: '#06090f',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
