import './globals.css';
import type { ReactNode } from 'react';

export const metadata = { title: 'MediaFlow', description: 'Convert, compress, trim and transcribe media.' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
