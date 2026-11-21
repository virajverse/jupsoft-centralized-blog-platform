import type { Metadata } from 'next';
import { LandingPageClient } from '../components/landing/LandingPageClient';

export const metadata: Metadata = {
  title: 'Blogary by Jupsoft | School Management and Education Blogs',
  description:
    'Blogary is the central content hub for teams managing many websites. Author, review, and publish SEO-ready blogs from one panel.',
};

export default function RootPage() {
  return <LandingPageClient />;
}
