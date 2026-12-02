import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'CyberOrbit | Browser Ground Station',
  description: 'A three-step browser demo of satellite tracking, signed command uplink, and a tamper-evident audit log.',
  applicationName: 'CyberOrbit',
  keywords: ['satellite', 'SGP4', 'telemetry', 'Ed25519', 'ground station', 'simulation'],
};

export const viewport: Viewport = {
  themeColor: '#09090b',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
