import { BlogList } from '../../../components/blogs/BlogList';
import { fetchInitialBlogsSSR } from '../../../lib/serverBlogs';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Blogs | Jupsoft CMS',
  description: 'Manage, search, and filter multi-tenant blogs across all connected websites',
};

interface BlogsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function pickString(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function BlogsPage({ searchParams }: BlogsPageProps) {
  const params = await searchParams;
  const site = pickString(params.site);
  const tenant = pickString(params.tenant);
  const status = pickString(params.status) || 'All';
  const search = pickString(params.q) || '';
  const page = Math.max(1, Number(pickString(params.page)) || 1);
  const rawLimit = Number(pickString(params.limit)) || 15;
  const limit = [15, 30, 50].includes(rawLimit) ? rawLimit : 15;

  const effectiveSite = site && site !== 'all' ? site : (tenant && tenant !== 'all' ? tenant : 'all');

  const initialServerData = await fetchInitialBlogsSSR({
    websiteId: effectiveSite,
    status,
    search,
    page,
    limit,
  });

  return (
    <BlogList
      initialServerData={initialServerData}
      initialServerScope={{
        websiteId: effectiveSite,
        status,
        search,
        page,
        limit,
      }}
    />
  );
}
