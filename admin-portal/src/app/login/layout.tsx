import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Blogary Login | Jupsoft School Blog Management Dashboard',
  description:
    'Sign in to the Blogary by Jupsoft centralized multi-site blog management dashboard.',
  robots: {
    index: false,
    follow: false,
  },
};

export default function LoginLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
