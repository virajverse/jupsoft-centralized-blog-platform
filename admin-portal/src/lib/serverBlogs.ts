import { cookies } from 'next/headers';
import type { BlogListResponse } from '../services/apiClient';

function getServerApiCandidates(): string[] {
  const candidates = [
    process.env.INTERNAL_API_URL,
    `http://127.0.0.1:${process.env.BACKEND_PORT || '4010'}`,
    process.env.NEXT_PUBLIC_API_URL,
  ]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map((v) => v.trim().replace(/\/+$/, ''));

  return Array.from(new Set(candidates));
}

export interface InitialBlogsSSRParams {
  websiteId?: string;
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}

/**
 * Fetches paginated blogs directly on the Next.js server during SSR using the user's session cookie.
 * Returns null if unauthenticated or backend is unreachable so client components can seamlessly fall back.
 */
export async function fetchInitialBlogsSSR(
  params: InitialBlogsSSRParams,
): Promise<BlogListResponse | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('jupsoft_auth_token')?.value;
    if (!token || token.startsWith('offline_token_')) {
      return null;
    }

    const query = new URLSearchParams();
    if (params.websiteId && params.websiteId !== 'all') {
      query.append('websiteId', params.websiteId);
    }
    if (params.status && params.status !== 'All') {
      query.append('status', params.status);
    }
    if (params.search && params.search.trim()) {
      query.append('search', params.search.trim());
    }
    query.append('page', String(Math.max(1, params.page || 1)));
    query.append('limit', String(Math.max(1, Math.min(params.limit || 15, 100))));

    const qs = query.toString();

    for (const baseUrl of getServerApiCandidates()) {
      try {
        const res = await fetch(`${baseUrl}/admin/blogs?${qs}`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          cache: 'no-store',
          signal: AbortSignal.timeout(3500),
        });

        if (!res.ok) {
          if (res.status === 401 || res.status === 403) return null;
          continue;
        }

        const data = (await res.json()) as BlogListResponse;
        if (data && Array.isArray(data.data)) {
          return data;
        }
      } catch {
        // Try next backend candidate (loopback vs public URL)
      }
    }
  } catch {
    return null;
  }

  return null;
}
