import type { ReactNode } from 'react';
import './style.css';

export const metadata = {
  metadataBase: new URL('https://mistri.aiuohall.dev'),
  title: 'Mistri',
  description: 'Mistri roadside mechanic assistance in Bangladesh',
  // Only the landing page opts in to search results.
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
