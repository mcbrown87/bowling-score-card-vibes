import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Bowling Scorecard Vibes',
  description: 'Upload a bowling scorecard image and auto-extract scores for every player.',
  manifest: '/manifest.json',
  icons: {
    icon: { url: '/icons/scorecard-192.png', sizes: '192x192', type: 'image/png' },
    apple: { url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }
  }
};

export const viewport: Viewport = {
  themeColor: '#060b1f'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="stylesheet" href="/styles/auth.css" />
      </head>
      <body>{children}</body>
    </html>
  );
}
