import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Forgot Password | Blogary by Jupsoft',
  description:
    'Request a password reset link for your Blogary by Jupsoft editorial dashboard account.',
  robots: {
    index: false,
    follow: false,
  },
};

export default function ForgotPasswordLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
