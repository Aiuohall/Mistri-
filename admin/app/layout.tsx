import type { ReactNode } from 'react';
import './style.css';

export const metadata = { title: 'Mistri Operations', robots: { index: false, follow: false } };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
