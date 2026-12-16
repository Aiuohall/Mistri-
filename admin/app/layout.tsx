import type { ReactNode } from 'react';
import './style.css';

export const metadata = {
  title: 'Mistri Operations',
  description: 'Mistri roadside mechanic assistance account and operations portal',
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
