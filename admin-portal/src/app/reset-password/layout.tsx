import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Reset Password | Blogary by Jupsoft',
  description:
    'Set a new password for your Blogary by Jupsoft editorial dashboard account.',
  robots: {
    index: false,
    follow: false,
  },
};

export default function ResetPasswordLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
