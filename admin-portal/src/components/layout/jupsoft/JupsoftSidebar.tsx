'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useBlogStore } from '../../../store/useBlogStore';
import { useShallow } from 'zustand/react/shallow';
import { canAccessModule, AppModule } from '../../../utils/permissions';
import { APP_BUILD_LABEL, APP_VERSION_LABEL } from '../../../utils/appVersion';
import {
  LayoutDashboard,
  FileText,
  Kanban,
  Image as ImageIcon,
  Tags,
  BarChart3,
  Settings,
  Users,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  X,
  HelpCircle,
  Code,
  LifeBuoy
} from 'lucide-react';

export const JupsoftSidebar: React.FC = () => {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [navigatingTo, setNavigatingTo] = useState<string | null>(null);
  const { 
    blogs, 
    blogStatusCountsBySite,
    activeWebsiteId, 
    setActiveWebsite, 
    activeRole, 
    websites, 
    sidebarOpen,
    setSidebarOpen,
    currentUser,
    modules,
    setGuideOpen
  } = useBlogStore(
    useShallow((s) => ({
      blogs: s.blogs,
      blogStatusCountsBySite: s.blogStatusCountsBySite,
      activeWebsiteId: s.activeWebsiteId,
      setActiveWebsite: s.setActiveWebsite,
      activeRole: s.activeRole,
      websites: s.websites,
      sidebarOpen: s.sidebarOpen,
      setSidebarOpen: s.setSidebarOpen,
      currentUser: s.currentUser,
      modules: s.modules,
      setGuideOpen: s.setGuideOpen,
    }))
  );

  const [drawerCollapsed, setDrawerCollapsed] = useState(true);

  // Clear pending navigation state as soon as pathname updates
  useEffect(() => {
    queueMicrotask(() => setNavigatingTo(null));
  }, [pathname]);

  // Sync site param from URL
  const siteParam = searchParams.get('site');
  useEffect(() => {
    if (siteParam && siteParam !== activeWebsiteId) {
      if (siteParam === 'all' || websites.some((w) => w.id === siteParam)) {
        setActiveWebsite(siteParam);
      }
    }
  }, [siteParam, activeWebsiteId, websites, setActiveWebsite]);

  // Mobile drawer auto-close
  const handleNavClick = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  };

  const isAllSites = activeWebsiteId === 'all';
  const displayedBlogs = isAllSites ? blogs : blogs.filter((b) => b.websiteId === activeWebsiteId);
  const serverCounts = blogStatusCountsBySite[activeWebsiteId];
  const underReviewCount = serverCounts ? serverCounts['Under Review'] : displayedBlogs.filter((b) => b.status === 'Under Review').length;
  const publishedCount = serverCounts ? serverCounts.Published : displayedBlogs.filter((b) => b.status === 'Published').length;
  const draftCount = serverCounts ? serverCounts.Draft : displayedBlogs.filter((b) => b.status === 'Draft').length;
  const scheduledCount = serverCounts ? serverCounts.Scheduled : displayedBlogs.filter((b) => b.status === 'Scheduled').length;

  const siteQuery = `?site=${activeWebsiteId}`;
  const tabParam = searchParams.get('tab');

  // Primary Navigation Modules for Tier 1 Icon Rail
  const navItems: {
    href: string;
    basePath: string;
    module: AppModule;
    shortLabel: string;
    fullLabel: string;
    icon?: React.ComponentType<{ className?: string }>;
    badge?: number | null;
    isActive: boolean;
    isTextOnly?: boolean;
  }[] = [
    {
      href: `/dashboard${siteQuery}`,
      basePath: '/dashboard',
      module: 'dashboard',
      shortLabel: 'Home',
      fullLabel: 'Dashboard',
      icon: LayoutDashboard,
      isActive: pathname === '/dashboard' || pathname === '/',
    },
    {
      href: `/blogs${siteQuery}`,
      basePath: '/blogs',
      module: 'blogs',
      shortLabel: 'Blogs',
      fullLabel: 'Blogs',
      icon: FileText,
      isActive: pathname.startsWith('/blogs'),
    },
    {
      href: `/workflow${siteQuery}`,
      basePath: '/workflow',
      module: 'workflow',
      shortLabel: 'Workflow',
      fullLabel: 'Workflow Board',
      icon: Kanban,
      badge: underReviewCount > 0 ? underReviewCount : null,
      isActive: pathname === '/workflow',
    },
    {
      href: `/media${siteQuery}`,
      basePath: '/media',
      module: 'media',
      shortLabel: 'Media',
      fullLabel: 'Media Library',
      icon: ImageIcon,
      isActive: pathname === '/media',
    },
    {
      href: `/taxonomy${siteQuery}`,
      basePath: '/taxonomy',
      module: 'taxonomy',
      shortLabel: 'Categories',
      fullLabel: 'Categories & Tags',
      icon: Tags,
      isActive: pathname === '/taxonomy',
    },
    {
      href: `/analytics${siteQuery}`,
      basePath: '/analytics',
      module: 'analytics',
      shortLabel: 'Reports',
      fullLabel: 'Analytics',
      icon: BarChart3,
      isActive: pathname === '/analytics',
    },
    {
      href: `/users${siteQuery}`,
      basePath: '/users',
      module: 'users',
      shortLabel: 'Users',
      fullLabel: 'Team Roles & Permissions',
      icon: Users,
      isActive: pathname === '/users',
    },
    {
      href: activeRole === 'Developer'
        ? `/settings?tab=developer${siteQuery ? '&' + siteQuery.slice(1) : ''}`
        : `/settings${siteQuery}`,
      basePath: '/settings',
      module: 'settings',
      shortLabel: activeRole === 'Developer' ? 'Dev API' : 'Settings',
      fullLabel: activeRole === 'Developer' ? 'Developer Setting' : 'Website Settings',
      icon: activeRole === 'Developer' ? Code : Settings,
      isActive: activeRole === 'Developer'
        ? pathname === '/settings'
        : (pathname === '/settings' && tabParam !== 'developer'),
    },
    {
      href: `/support${siteQuery}`,
      basePath: '/support',
      module: 'support',
      shortLabel: 'Support',
      fullLabel: 'Support & Issues',
      icon: LifeBuoy,
      isActive: pathname.startsWith('/support'),
    },
  ];

  const visibleNavItems = navItems.filter((item) => {
    // 1. Role-based capability check (respects individual custom unlocked modules)
    if (!canAccessModule(activeRole, item.module, currentUser?.customModules)) return false;
    // 2. Admin modular toggle check (Plugins module is always visible to authorized admins to prevent lockout)
    if (item.module === 'plugins') return true;
    const modConfig = modules?.find((m) => m.id === item.module);
    if (modConfig && !modConfig.enabled) return false;
    // 3. Website/Tenant scope check
    if (modConfig && modConfig.allowedWebsites && !modConfig.allowedWebsites.includes('all')) {
      if (activeWebsiteId !== 'all' && !modConfig.allowedWebsites.includes(activeWebsiteId)) {
        return false;
      }
    }
    return true;
  });

  const statusFilter = searchParams.get('status') || '';

  return (
    <>
      {/* Mobile Backdrop */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-40 lg:hidden transition-opacity"
        />
      )}

      <aside
        className={`fixed lg:static top-0 bottom-0 left-0 z-50 flex h-full select-none transition-transform duration-200 ease-in-out shadow-2xl lg:shadow-none ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* ========================================================================= */}
        {/* TIER 1: Slim Dark Primary Icon Rail (64px wide)                           */}
        {/* ========================================================================= */}
        <div className="w-16 h-full bg-[#0d1527] border-r border-slate-800 flex flex-col justify-between items-center py-2.5 z-20 shrink-0">
          {/* Top Brand Logo */}
          <div className="flex flex-col items-center gap-1 mb-2">
            <Link
              href={`/dashboard${siteQuery}`}
              onClick={handleNavClick}
              className="w-10 h-10 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 flex items-center justify-center p-1.5 transition-transform hover:scale-105 border border-slate-700/60 shadow-xs"
              title="Jupsoft CMS - Editorial Studio"
            >
              <img src="/logomobileapp.png" alt="Jupsoft" className="w-full h-full object-contain" />
            </Link>
            {/* Multi-Tenant Status Indicator Dots */}
            <div className="flex items-center gap-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500" title="Editorial Engine" />
              <span className="w-1.5 h-1.5 rounded-full bg-green-500" title="Connected API" />
              <span className="w-1.5 h-1.5 rounded-full bg-blue-500" title="CDN Active" />
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" title="SEO Live" />
            </div>
          </div>

          {/* Module Icon List */}
          <nav className="flex-1 w-full flex flex-col items-center space-y-1 overflow-y-auto overflow-x-hidden scrollbar-none py-1">
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.isActive;
              const isPending = navigatingTo === item.basePath;
              return (
                <Link
                  key={item.basePath}
                  href={item.href}
                  prefetch={false}
                  onClick={() => {
                    if (!isActive) {
                      setNavigatingTo(item.basePath);
                    }
                    handleNavClick();
                  }}
                  title={item.fullLabel}
                  className={`relative w-full h-[52px] flex flex-col items-center justify-center transition-all group ${
                    isActive
                      ? 'bg-slate-800/90 text-white font-bold'
                      : isPending
                      ? 'bg-slate-800/60 text-amber-300'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/40'
                  }`}
                >
                  {/* Jupsoft signature active red rail bar */}
                  {isActive && (
                    <span className="absolute left-0 top-1 bottom-1 w-1 bg-red-500 rounded-r-sm" />
                  )}

                  {/* Micro pending loading pulse indicator */}
                  {isPending && !isActive && (
                    <span className="absolute left-0 top-1 bottom-1 w-1 bg-amber-400 animate-pulse rounded-r-sm" />
                  )}

                  <div className="relative">
                    {isPending ? (
                      <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
                    ) : (
                      Icon && (
                        <Icon
                          className={`w-4 h-4 transition-transform group-hover:scale-110 ${
                            isActive ? 'text-red-400' : 'text-slate-400 group-hover:text-slate-200'
                          }`}
                        />
                      )
                    )}
                    {item.badge !== undefined && item.badge !== null && item.badge > 0 && !isPending && (
                      <span className="absolute -top-1.5 -right-2 min-w-[14px] h-3.5 px-0.5 rounded-full bg-red-500 text-white text-[9px] font-mono font-bold flex items-center justify-center leading-none">
                        {item.badge > 99 ? '99+' : item.badge}
                      </span>
                    )}
                  </div>

                  <span
                    className={`text-[9px] tracking-tight mt-1 font-medium transition-colors ${
                      isActive
                        ? 'text-white font-bold'
                        : isPending
                        ? 'text-amber-300 font-bold animate-pulse'
                        : 'text-slate-400 group-hover:text-slate-300'
                    }`}
                  >
                    {isPending ? 'Loading...' : item.shortLabel}
                  </span>
                </Link>
              );
            })}
          </nav>

          {/* Bottom Actions: Sticky Developer Setting, Help Center & Mobile Close */}
          <div className="w-full flex flex-col items-center gap-1 pt-1.5 border-t border-slate-800/80">
            {(activeRole as string) !== 'Developer' && canAccessModule(activeRole, 'settings', currentUser?.customModules) && (() => {
              const isDevActive = pathname === '/settings' && tabParam === 'developer';
              const isDevPending = navigatingTo === '/settings-developer';
              const devHref = `/settings?tab=developer${siteQuery ? '&' + siteQuery.slice(1) : ''}`;
              return (
                <Link
                  href={devHref}
                  prefetch={false}
                  onClick={() => {
                    if (!isDevActive) {
                      setNavigatingTo('/settings-developer');
                    }
                    handleNavClick();
                  }}
                  title="Developer Setting"
                  className={`relative w-full h-[50px] flex flex-col items-center justify-center transition-all group ${
                    isDevActive
                      ? 'bg-slate-800/90 text-white font-bold'
                      : isDevPending
                      ? 'bg-slate-800/60 text-amber-300'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/40'
                  }`}
                >
                  {isDevActive && (
                    <span className="absolute left-0 top-1 bottom-1 w-1 bg-red-500 rounded-r-sm" />
                  )}
                  {isDevPending && !isDevActive && (
                    <span className="absolute left-0 top-1 bottom-1 w-1 bg-amber-400 animate-pulse rounded-r-sm" />
                  )}
                  <div className="relative">
                    {isDevPending ? (
                      <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
                    ) : (
                      <Code
                        className={`w-4 h-4 transition-transform group-hover:scale-110 ${
                          isDevActive ? 'text-red-400' : 'text-slate-400 group-hover:text-slate-200'
                        }`}
                      />
                    )}
                  </div>
                  <span
                    className={`text-[9px] tracking-tight mt-1 font-medium transition-colors text-center ${
                      isDevActive
                        ? 'text-white font-bold'
                        : isDevPending
                        ? 'text-amber-300 font-bold animate-pulse'
                        : 'text-slate-400 group-hover:text-slate-300'
                    }`}
                  >
                    {isDevPending ? 'Loading...' : 'Developer'}
                  </span>
                </Link>
              );
            })()}

            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="w-full h-11 flex flex-col items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors group cursor-pointer"
              title="Help Center & User Guide (सहायता)"
            >
              <HelpCircle className="w-4 h-4 text-slate-400 group-hover:text-red-400 transition-colors" />
              <span className="text-[9px] font-medium tracking-tight mt-0.5 text-slate-400 group-hover:text-slate-200">
                Help &amp; Guide
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="lg:hidden w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors"
              title="Close Navigation"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* TIER 2: Secondary Contextual Drawer (208px wide)                          */}
        {/* ========================================================================= */}
        <div
          className={`h-full bg-[#f8fafc] dark:bg-[#0a0f1d] border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between transition-all duration-200 ease-in-out relative ${
            drawerCollapsed ? 'w-0 overflow-hidden border-r-0 opacity-0' : 'w-52 opacity-100'
          }`}
        >
          {/* Top Section Header */}
          <div className="p-3 border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <img src="/logoadminapp.png" alt="Jupsoft CMS" className="h-4 w-auto object-contain shrink-0" />
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500 truncate">
                Editorial
              </span>
            </div>
            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-bold border border-slate-200 dark:border-slate-700 shrink-0">
              CMS
            </span>
          </div>

          {/* Contextual Sub-Nav Menu */}
          <div className="flex-1 overflow-y-auto p-2 space-y-4 scrollbar-none text-xs">
            {/* Context Filters */}
            <div className="space-y-1">
              <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Content Views
              </div>

              <Link
                href={`/blogs${siteQuery}`}
                prefetch={false}
                onClick={handleNavClick}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
                  pathname.startsWith('/blogs') && !statusFilter
                    ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>All Blogs</span>
                <span className="text-[10px] font-mono font-bold px-1.5 py-[1px] rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                  {displayedBlogs.length}
                </span>
              </Link>

              <Link
                href={`/blogs${siteQuery}&status=Published`}
                prefetch={false}
                onClick={handleNavClick}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
                  statusFilter === 'Published'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span>Published</span>
                </div>
                <span className="text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                  {publishedCount}
                </span>
              </Link>

              <Link
                href={`/blogs${siteQuery}&status=Under%20Review`}
                prefetch={false}
                onClick={handleNavClick}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
                  statusFilter === 'Under Review'
                    ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  <span>In Review</span>
                </div>
                <span className="text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                  {underReviewCount}
                </span>
              </Link>

              <Link
                href={`/blogs${siteQuery}&status=Draft`}
                prefetch={false}
                onClick={handleNavClick}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
                  statusFilter === 'Draft'
                    ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-white font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span>Drafts</span>
                </div>
                <span className="text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                  {draftCount}
                </span>
              </Link>

              <Link
                href={`/blogs${siteQuery}&status=Scheduled`}
                prefetch={false}
                onClick={handleNavClick}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
                  statusFilter === 'Scheduled'
                    ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                  <span>Scheduled</span>
                </div>
                <span className="text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                  {scheduledCount}
                </span>
              </Link>
            </div>
          </div>

          {/* Drawer Footer Status */}
          <div className="p-2.5 border-t border-slate-200 dark:border-slate-800/80 bg-white/50 dark:bg-slate-900/50 text-[10px] text-slate-400 dark:text-slate-500 font-mono flex items-center justify-between gap-2">
            <span className="truncate">Website: {isAllSites ? 'All Websites' : (websites.find(w => w.id === activeWebsiteId)?.name || 'Custom')}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <span title={`Blogary ${APP_BUILD_LABEL}`}>{APP_VERSION_LABEL}</span>
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" title="Connected" />
            </div>
          </div>

          {/* Drawer Collapse Button (Floating on the border edge) */}
          <button
            type="button"
            onClick={() => setDrawerCollapsed(!drawerCollapsed)}
            className="hidden lg:flex absolute -right-3 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white shadow-xs z-30 cursor-pointer transition-transform hover:scale-110"
            title={drawerCollapsed ? 'Expand secondary drawer' : 'Collapse secondary drawer'}
          >
            {drawerCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
          </button>
        </div>
      </aside>
    </>
  );
};
