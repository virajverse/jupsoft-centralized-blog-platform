'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useBlogStore } from '../../store/useBlogStore';
import { useShallow } from 'zustand/react/shallow';
import { useQueryState } from '../../hooks/useQueryState';
import { apiClient, BlogListResponse, BlogStatusCounts } from '../../services/apiClient';
import { Blog } from '../../types';
import { JupsoftBlogListView } from './JupsoftBlogListView';

interface BlogListProps {
  initialServerData?: BlogListResponse | null;
  initialServerScope?: {
    websiteId: string;
    status: string;
    search: string;
    page: number;
    limit: number;
  };
}

function buildScopeKey(params: {
  websiteId: string;
  status: string;
  search: string;
  page: number;
  limit: number;
}): string {
  return JSON.stringify(params);
}

export const BlogList: React.FC<BlogListProps> = ({
  initialServerData = null,
  initialServerScope,
}) => {
  const searchParams = useSearchParams();
  const { setParam, setParams } = useQueryState();

  const {
    blogs,
    activeWebsiteId,
    setActiveWebsite,
    websites,
    activeRole,
    deleteBlog,
    deleteBlogsBulk,
    fetchBlogs,
    fetchCategories,
    fetchTags,
    setSiteStatusCounts,
    isLoading: storeLoading,
  } = useBlogStore(
    useShallow((s) => ({
      blogs: s.blogs,
      activeWebsiteId: s.activeWebsiteId,
      setActiveWebsite: s.setActiveWebsite,
      websites: s.websites,
      activeRole: s.activeRole,
      deleteBlog: s.deleteBlog,
      deleteBlogsBulk: s.deleteBlogsBulk,
      fetchBlogs: s.fetchBlogs,
      fetchCategories: s.fetchCategories,
      fetchTags: s.fetchTags,
      setSiteStatusCounts: s.setSiteStatusCounts,
      isLoading: s.isLoading,
    })),
  );

  const siteParam = searchParams.get('site');
  const effectiveSiteId =
    siteParam && (siteParam === 'all' || websites.some((w) => w.id === siteParam))
      ? siteParam
      : activeWebsiteId;

  const statusParam = searchParams.get('status') || 'All';
  const tenantParam = searchParams.get('tenant') || 'all';
  const queryParam = searchParams.get('q') || '';
  const pageParam = Math.max(1, Number(searchParams.get('page')) || 1);
  const rawLimitParam = Number(searchParams.get('limit')) || 15;
  const pageSize = [15, 30, 50].includes(rawLimitParam) ? rawLimitParam : 15;

  const selectedStatus = statusParam;
  const selectedTenantFilter = tenantParam;
  const isAllSites = effectiveSiteId === 'all';
  const activeSite = websites.find((w) => w.id === effectiveSiteId) || websites[0];

  const apiWebsiteScope = !isAllSites
    ? effectiveSiteId
    : selectedTenantFilter !== 'all'
    ? selectedTenantFilter
    : 'all';

  const currentScopeKey = buildScopeKey({
    websiteId: apiWebsiteScope,
    status: selectedStatus,
    search: queryParam.trim(),
    page: pageParam,
    limit: pageSize,
  });

  const initialKeyRef = useRef<string | null>(
    initialServerData && initialServerScope
      ? buildScopeKey({
          websiteId: initialServerScope.websiteId || 'all',
          status: initialServerScope.status || 'All',
          search: (initialServerScope.search || '').trim(),
          page: initialServerScope.page || 1,
          limit: initialServerScope.limit || 15,
        })
      : null,
  );

  const [serverPageData, setServerPageData] = useState<BlogListResponse | null>(initialServerData);
  const [serverLoading, setServerLoading] = useState<boolean>(!initialServerData);

  // Sync SSR statusCounts into shared store on mount so sidebar reflects true DB totals immediately
  useEffect(() => {
    if (initialServerData?.statusCounts && !(initialServerScope?.search || '').trim()) {
      setSiteStatusCounts(initialServerScope?.websiteId || 'all', initialServerData.statusCounts);
    }
  }, [initialServerData, initialServerScope, setSiteStatusCounts]);

  const loadServerPage = useCallback(async () => {
    setServerLoading(true);
    try {
      const res = await apiClient.getBlogs({
        websiteId: apiWebsiteScope === 'all' ? undefined : apiWebsiteScope,
        status: selectedStatus !== 'All' ? selectedStatus : undefined,
        search: queryParam.trim() || undefined,
        page: pageParam,
        limit: pageSize,
      });
      if (res && Array.isArray(res.data)) {
        setServerPageData(res);
        if (res.statusCounts && !queryParam.trim()) {
          setSiteStatusCounts(apiWebsiteScope, res.statusCounts);
        }
      }
    } catch (err) {
      console.warn('Server-paginated getBlogs failed, falling back to store cache:', err);
    } finally {
      setServerLoading(false);
    }
  }, [apiWebsiteScope, selectedStatus, queryParam, pageParam, pageSize, setSiteStatusCounts]);

  // Keep activeWebsite & taxonomy synced when site scope changes
  const lastTaxSiteRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      siteParam &&
      siteParam !== activeWebsiteId &&
      (siteParam === 'all' || websites.some((w) => w.id === siteParam))
    ) {
      setActiveWebsite(siteParam);
    }
    if (lastTaxSiteRef.current !== effectiveSiteId) {
      lastTaxSiteRef.current = effectiveSiteId;
      if (fetchCategories) fetchCategories(effectiveSiteId === 'all' ? undefined : effectiveSiteId);
      if (fetchTags) fetchTags(effectiveSiteId === 'all' ? undefined : effectiveSiteId);
    }
  }, [effectiveSiteId, siteParam, activeWebsiteId, websites, setActiveWebsite, fetchCategories, fetchTags]);

  // Trigger server-side fetch whenever scope/page/filter changes (skipping initial mount if SSR already matched)
  useEffect(() => {
    if (initialKeyRef.current && initialKeyRef.current === currentScopeKey) {
      initialKeyRef.current = null;
      return;
    }
    initialKeyRef.current = null;
    loadServerPage();
  }, [currentScopeKey, loadServerPage]);

  // Persist current list query (page, limit, status, q, tenant, site) so exiting/saving from Editor restores it
  useEffect(() => {
    try {
      const qs = searchParams.toString();
      sessionStorage.setItem('blogary_blogs_list_query', qs ? `?${qs}` : '');
    } catch {}
  }, [searchParams]);

  // Search input state: sync external URL changes without clobbering in-flight typing
  const [searchVal, setSearchVal] = useState<string>(queryParam);
  const lastPushedQueryRef = useRef<string | null>(null);

  useEffect(() => {
    if (lastPushedQueryRef.current !== null && queryParam === lastPushedQueryRef.current) {
      lastPushedQueryRef.current = null;
      return;
    }
    lastPushedQueryRef.current = null;
    setSearchVal(queryParam);
  }, [queryParam]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const nextQ = searchVal.trim();
      if (nextQ !== queryParam.trim()) {
        lastPushedQueryRef.current = nextQ;
        setParams({ q: nextQ || null, page: null });
      }
    }, 280);
    return () => clearTimeout(timer);
  }, [searchVal, queryParam, setParams]);

  const handleStatusChange = (status: string) => {
    setParams({
      status: status === 'All' ? null : status,
      page: null,
    });
  };

  const handleTenantChange = (tenant: string) => {
    setParams({
      tenant: tenant === 'all' ? null : tenant,
      page: null,
    });
  };

  const handlePageChange = (nextPage: number) => {
    const safeNext = Math.max(1, nextPage);
    setParam('page', safeNext <= 1 ? null : String(safeNext));
  };

  const handlePageSizeChange = (nextSize: number) => {
    setParams({
      limit: nextSize === 15 ? null : String(nextSize),
      page: null,
    });
  };

  // Fallback client calculation if server response hasn't arrived yet or offline fallback
  const fallbackBaseBlogs = useMemo(() => {
    return isAllSites
      ? selectedTenantFilter === 'all'
        ? blogs
        : blogs.filter((b) => b.websiteId === selectedTenantFilter)
      : blogs.filter((b) => b.websiteId === effectiveSiteId);
  }, [isAllSites, blogs, selectedTenantFilter, effectiveSiteId]);

  const fallbackFilteredBlogs = useMemo(() => {
    const query = queryParam.trim().toLowerCase();
    const result = fallbackBaseBlogs.filter((blog) => {
      const matchesStatus = selectedStatus === 'All' || blog.status === selectedStatus;
      if (!matchesStatus) return false;
      if (!query) return true;

      const titleMatch = Object.values(blog.translations || {}).some(
        (t) => t?.title?.toLowerCase().includes(query) || t?.slug?.toLowerCase().includes(query),
      );
      const authorMatch = blog.authorName ? blog.authorName.toLowerCase().includes(query) : false;
      return titleMatch || authorMatch;
    });

    return result.sort((a, b) => {
      const timeA = new Date(a.publishDate || a.scheduledAt || a.createdAt || 0).getTime();
      const timeB = new Date(b.publishDate || b.scheduledAt || b.createdAt || 0).getTime();
      if (timeB !== timeA) return timeB - timeA;
      return (b.id || '').localeCompare(a.id || '');
    });
  }, [fallbackBaseBlogs, selectedStatus, queryParam]);

  const activeBlogs: Blog[] = serverPageData?.data ?? fallbackFilteredBlogs.slice((pageParam - 1) * pageSize, pageParam * pageSize);
  const totalRecords = serverPageData?.total ?? fallbackFilteredBlogs.length;
  const totalPages = Math.max(1, serverPageData?.totalPages || Math.ceil(totalRecords / pageSize));
  const safeCurrentPage = Math.min(pageParam, totalPages);

  const statusCounts: BlogStatusCounts = serverPageData?.statusCounts ?? {
    All: fallbackBaseBlogs.length,
    Published: fallbackBaseBlogs.filter((b) => b.status === 'Published').length,
    'Under Review': fallbackBaseBlogs.filter((b) => b.status === 'Under Review').length,
    Approved: fallbackBaseBlogs.filter((b) => b.status === 'Approved').length,
    Draft: fallbackBaseBlogs.filter((b) => b.status === 'Draft').length,
    Scheduled: fallbackBaseBlogs.filter((b) => b.status === 'Scheduled').length,
    Archived: fallbackBaseBlogs.filter((b) => b.status === 'Archived').length,
  };

  const handleRefresh = async () => {
    await Promise.all([loadServerPage(), fetchBlogs(effectiveSiteId)]);
  };

  const handleDeleteSingle = async (id: string) => {
    await deleteBlog(id);
    await loadServerPage();
  };

  const handleDeleteBulk = async (ids: string[]) => {
    await deleteBlogsBulk(ids);
    await loadServerPage();
  };

  return (
    <JupsoftBlogListView
      blogs={blogs}
      baseBlogs={fallbackBaseBlogs}
      filteredBlogs={activeBlogs}
      totalRecords={totalRecords}
      totalPages={totalPages}
      currentPage={safeCurrentPage}
      pageSize={pageSize}
      statusCounts={statusCounts}
      onPageChange={handlePageChange}
      onPageSizeChange={handlePageSizeChange}
      activeWebsiteId={activeWebsiteId}
      websites={websites}
      activeRole={activeRole}
      isAllSites={isAllSites}
      activeSite={activeSite}
      selectedStatus={selectedStatus}
      selectedTenantFilter={selectedTenantFilter}
      searchVal={searchVal}
      queryParam={queryParam}
      handleStatusChange={handleStatusChange}
      handleTenantChange={handleTenantChange}
      handleSearchChange={(val) => setSearchVal(val)}
      clearSearch={() => {
        lastPushedQueryRef.current = '';
        setSearchVal('');
        setParams({ q: null, page: null });
      }}
      deleteBlog={handleDeleteSingle}
      deleteBlogsBulk={handleDeleteBulk}
      fetchBlogs={handleRefresh}
      isLoading={serverLoading || (!serverPageData && storeLoading)}
    />
  );
};
