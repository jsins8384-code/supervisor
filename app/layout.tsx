import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, IBM_Plex_Mono } from 'next/font/google';
import { FirebaseProvider } from '@/components/FirebaseProvider';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Screen Operator',
  description:
    'Watch a shared screen and operate it with mouse and keyboard using Gemini Live, safety approval gates, and a local macOS helper.',
  openGraph: {
    title: 'Screen Operator',
    description:
      'Watch a shared screen and operate it with mouse and keyboard using Gemini Live, safety approval gates, and a local macOS helper.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Screen Operator',
    description:
      'Watch a shared screen and operate it with mouse and keyboard using Gemini Live, safety approval gates, and a local macOS helper.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`dark ${plusJakartaSans.variable} ${ibmPlexMono.variable}`}
      suppressHydrationWarning
    >
      <body
        className="min-h-screen bg-[#0c0e12] text-[#f1f5f9] font-sans antialiased selection:bg-blue-500/30 selection:text-white"
        suppressHydrationWarning
      >
        <FirebaseProvider>{children}</FirebaseProvider>
      </body>
    </html>
  );
}
