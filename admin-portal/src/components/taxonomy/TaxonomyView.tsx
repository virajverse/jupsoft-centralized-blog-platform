'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { useBlogStore } from '../../store/useBlogStore';
import { useShallow } from 'zustand/react/shallow';
import { useQueryState } from '../../hooks/useQueryState';
import { 
  FolderTree, 
  Hash, 
  CornerDownRight,
  Trash2,
  RefreshCw,
  ChevronRight,
  ChevronDown
} from 'lucide-react';
import { Category, Tag } from '../../types';
import { DeleteConfirmModal } from '../common/DeleteConfirmModal';
import { buildOrderedCategoryNodes, hasCategoryHierarchy } from '../../utils/categoryTree';

export const TaxonomyView: React.FC = () => {
  const searchParams = useSearchParams();
  const { setParam } = useQueryState();

  const { 
    blogs,
    categories, 
    tags, 
    activeWebsiteId, 
    websites, 
    fetchCategories, 
    fetchTags,
    fetchWebsites,
    addCategory, 
    deleteCategory,
    addTag,
    deleteTag,
    setActiveWebsite,
    showNotification,
  } = useBlogStore(
    useShallow((s) => ({
      blogs: s.blogs,
      categories: s.categories,
      tags: s.tags,
      activeWebsiteId: s.activeWebsiteId,
      websites: s.websites,
      fetchCategories: s.fetchCategories,
      fetchTags: s.fetchTags,
      fetchWebsites: s.fetchWebsites,
      addCategory: s.addCategory,
      deleteCategory: s.deleteCategory,
      addTag: s.addTag,
      deleteTag: s.deleteTag,
      setActiveWebsite: s.setActiveWebsite,
      showNotification: s.showNotification,
    }))
  );

  // URL state
  const siteParam = searchParams.get('site');
  const tenantParam = searchParams.get('tenant');
  const tabParam = (searchParams.get('tab') as 'all' | 'categories' | 'tags') || 'all';
  const activeTab = ['all', 'categories', 'tags'].includes(tabParam) ? tabParam : 'all';

  const effectiveSiteId = siteParam && (siteParam === 'all' || websites.some((w) => w.id === siteParam))
    ? siteParam
    : activeWebsiteId;

  const isAllSites = effectiveSiteId === 'all';

  // Derive target site directly from URL state
  const targetSiteId = (tenantParam && websites.some((w) => w.id === tenantParam))
    ? tenantParam
    : (isAllSites ? websites[0]?.id : effectiveSiteId);

  const [isLoadingTaxonomy, setIsLoadingTaxonomy] = useState(true);

  useEffect(() => {
    if (websites.length === 0) {
      fetchWebsites().catch(() => {});
    }
  }, [websites.length, fetchWebsites]);

  useEffect(() => {
    let active = true;
    if (siteParam && siteParam !== activeWebsiteId && (siteParam === 'all' || websites.some((w) => w.id === siteParam))) {
      queueMicrotask(() => setActiveWebsite(siteParam));
    }
    if (targetSiteId) {
      queueMicrotask(() => {
        if (active) setIsLoadingTaxonomy(true);
      });
      Promise.all([
        fetchCategories(targetSiteId),
        fetchTags(targetSiteId)
      ]).finally(() => {
        if (active) setIsLoadingTaxonomy(false);
      });
    }
    return () => { active = false; };
  }, [siteParam, activeWebsiteId, websites, setActiveWebsite, fetchCategories, fetchTags, targetSiteId]);

  const handleTabChange = (tab: 'all' | 'categories' | 'tags') => {
    setParam('tab', tab === 'all' ? null : tab);
  };

  const activeSite = websites.find((w) => w.id === targetSiteId) || websites[0];
  const siteCategories = useMemo(() => categories[targetSiteId] || [], [categories, targetSiteId]);
  const siteTags = useMemo(() => tags[targetSiteId] || [], [tags, targetSiteId]);

  const orderedCategories = useMemo(
    () => buildOrderedCategoryNodes(siteCategories),
    [siteCategories]
  );

  const showHierarchy = useMemo(
    () => hasCategoryHierarchy(siteCategories),
    [siteCategories]
  );

  const [expandedParents, setExpandedParents] = useState<Record<string, boolean>>({});

  const toggleParentExpand = (parentId: string) => {
    setExpandedParents((prev) => ({ ...prev, [parentId]: !prev[parentId] }));
  };

  const parentIdsWithChildren = useMemo(
    () => orderedCategories.filter((n) => !n.isChild && n.childCount > 0).map((n) => n.category.id),
    [orderedCategories]
  );

  const allParentsExpanded =
    parentIdsWithChildren.length > 0 && parentIdsWithChildren.every((id) => Boolean(expandedParents[id]));

  const handleToggleAllParents = () => {
    const nextValue = !allParentsExpanded;
    const next: Record<string, boolean> = {};
    for (const id of parentIdsWithChildren) {
      next[id] = nextValue;
    }
    setExpandedParents(next);
  };

  const { categoryPostCounts, tagPostCounts } = useMemo(() => {
    const catCounts = new Map<string, number>();
    const tagCounts = new Map<string, number>();
    for (const blog of blogs) {
      for (const catId of blog.categoryIds || []) {
        catCounts.set(catId, (catCounts.get(catId) ?? 0) + 1);
      }
      for (const tagId of blog.tagIds || []) {
        tagCounts.set(tagId, (tagCounts.get(tagId) ?? 0) + 1);
      }
    }
    return { categoryPostCounts: catCounts, tagPostCounts: tagCounts };
  }, [blogs]);

  const [newCatName, setNewCatName] = useState('');
  const [newCatSlug, setNewCatSlug] = useState('');
  const [newCatParentId, setNewCatParentId] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [newTagName, setNewTagName] = useState('');
  const [isSubmittingCat, setIsSubmittingCat] = useState(false);
  const [isSubmittingTag, setIsSubmittingTag] = useState(false);
  const [deletingCatId, setDeletingCatId] = useState<string | null>(null);
  const [deletingTagId, setDeletingTagId] = useState<string | null>(null);
  const [deleteModal, setDeleteModal] = useState<{
    isOpen: boolean;
    type: 'category' | 'tag';
    id: string;
    name: string;
    forceDelete?: boolean;
    affectedBlogsCount?: number;
  }>({
    isOpen: false,
    type: 'category',
    id: '',
    name: '',
  });

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim() || isSubmittingCat) return;
    setIsSubmittingCat(true);
    const slug = newCatSlug.trim() || newCatName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    try {
      const parentToExpand = newCatParentId;
      await addCategory({
        websiteId: targetSiteId,
        name: newCatName.trim(),
        slug,
        parentId: newCatParentId || null,
        description: newCatDesc.trim() || undefined,
      });
      if (parentToExpand) {
        setExpandedParents((prev) => ({ ...prev, [parentToExpand]: true }));
      }
      setNewCatName('');
      setNewCatSlug('');
      setNewCatParentId('');
      setNewCatDesc('');
    } finally {
      setIsSubmittingCat(false);
    }
  };

  const handleDeleteCategory = (catId: string, catName: string, childCount = 0) => {
    if (deletingCatId) return;
    if (childCount > 0) {
      showNotification(
        `Cannot delete "${catName}" while it has ${childCount} subcategor${childCount === 1 ? 'y' : 'ies'}. Delete child categories first.`,
        'warning'
      );
      return;
    }
    setDeleteModal({
      isOpen: true,
      type: 'category',
      id: catId,
      name: catName,
    });
  };

  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim() || isSubmittingTag) return;
    setIsSubmittingTag(true);
    try {
      await addTag({
        websiteId: targetSiteId,
        name: newTagName.trim(),
        slug: newTagName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
      });
      setNewTagName('');
    } finally {
      setIsSubmittingTag(false);
    }
  };

  const handleDeleteTag = (tagId: string, tagName: string) => {
    if (deletingTagId) return;
    setDeleteModal({
      isOpen: true,
      type: 'tag',
      id: tagId,
      name: tagName,
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteModal.id) return;
    if (deleteModal.type === 'category') {
      setDeletingCatId(deleteModal.id);
      try {
        const res = await deleteCategory(
          deleteModal.id,
          targetSiteId,
          Boolean(deleteModal.forceDelete),
        );
        if (res && !res.success && res.requiresConfirmation) {
          setDeleteModal((prev) => ({
            ...prev,
            forceDelete: true,
            affectedBlogsCount: res.affectedBlogsCount || 1,
          }));
          return;
        }
        setDeleteModal({ isOpen: false, type: 'category', id: '', name: '' });
        if (res?.success && targetSiteId) {
          await fetchCategories(targetSiteId);
        }
      } finally {
        setDeletingCatId(null);
      }
    } else {
      setDeletingTagId(deleteModal.id);
      try {
        await deleteTag(deleteModal.id, targetSiteId);
        setDeleteModal({ isOpen: false, type: 'tag', id: '', name: '' });
      } finally {
        setDeletingTagId(null);
      }
    }
  };

  return (
    <div className="w-full space-y-4">
      {/* Header */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              Categories &amp; Tags
            </h1>
            <select
              value={targetSiteId || ''}
              onChange={(e) => {
                const newSite = e.target.value;
                setActiveWebsite(newSite);
                setParam('site', newSite);
              }}
              className="text-xs px-2.5 py-1 rounded-md font-semibold border bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700 shadow-xs cursor-pointer focus:outline-none focus:ring-1 focus:ring-slate-400"
              title="Switch Target Website"
            >
              {websites.length === 0 ? (
                <option value="">Loading Websites...</option>
              ) : (
                websites.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.domain})
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {/* Section Filter Tabs - URL bound (?tab=all|categories|tags) */}
        <div className="flex items-center gap-1 mt-4 bg-white dark:bg-[#0f172a] p-1 rounded-lg w-fit border border-slate-200 dark:border-slate-800 shadow-xs">
          <button
            onClick={() => handleTabChange('all')}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'all'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            All Categories &amp; Tags ({siteCategories.length + siteTags.length})
          </button>
          <button
            onClick={() => handleTabChange('categories')}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'categories'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Categories ({siteCategories.length})
          </button>
          <button
            onClick={() => handleTabChange('tags')}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'tags'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Tags ({siteTags.length})
          </button>
        </div>
      </div>

      <div className={`grid gap-6 ${activeTab === 'all' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1 max-w-2xl'}`}>
        {/* Categories Manager */}
        {(activeTab === 'all' || activeTab === 'categories') && (
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800/80 rounded-2xl p-6 space-y-4 shadow-xs">
            <div className="pb-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <FolderTree className="w-4 h-4 text-slate-500" />
                Categories ({siteCategories.length})
              </h3>
              {showHierarchy && parentIdsWithChildren.length > 0 && (
                <button
                  type="button"
                  onClick={handleToggleAllParents}
                  className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  {allParentsExpanded ? 'Collapse All' : 'Expand All'}
                </button>
              )}
            </div>

            {/* Add Category Form (TRD Section 9: parent_id, description) */}
            <form onSubmit={handleCreateCategory} className="space-y-2.5 p-3 rounded-xl bg-slate-50/50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Category name (e.g. Technology, Updates, News)"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  required
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
                <input
                  type="text"
                  placeholder="Slug (optional, e.g. technology-updates)"
                  value={newCatSlug}
                  onChange={(e) => setNewCatSlug(e.target.value)}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-400 font-mono"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={newCatParentId}
                  onChange={(e) => setNewCatParentId(e.target.value)}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none cursor-pointer"
                >
                  <option value="">None (Top-Level Category)</option>
                  {siteCategories.filter((c) => !c.parentId).map((c) => (
                    <option key={c.id} value={c.id}>
                      Parent: {c.name}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  placeholder="Description (optional)"
                  value={newCatDesc}
                  onChange={(e) => setNewCatDesc(e.target.value)}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={!newCatName.trim() || isSubmittingCat}
                  className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-600 disabled:cursor-not-allowed text-white text-xs font-bold shadow-xs transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  title={!newCatName.trim() ? 'Please enter a category name' : 'Create Category'}
                >
                  {isSubmittingCat && <RefreshCw className="w-3 h-3 animate-spin" />}
                  <span>{isSubmittingCat ? 'Creating...' : '+ Create Category'}</span>
                </button>
              </div>
            </form>

            {/* Hierarchical Categories List */}
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {isLoadingTaxonomy ? (
                <div className="space-y-2 py-1">
                  {[...Array(4)].map((_, i) => (
                    <div key={i} className="flex items-center justify-between p-3 rounded-xl border bg-slate-50/75 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 animate-pulse">
                      <div className="space-y-1.5 flex-1">
                        <div className="h-3.5 bg-slate-200 dark:bg-slate-800 rounded w-1/3" />
                        <div className="h-2.5 bg-slate-100 dark:bg-slate-850 rounded w-1/4" />
                      </div>
                      <div className="w-12 h-4 bg-slate-200 dark:bg-slate-800 rounded" />
                    </div>
                  ))}
                </div>
              ) : siteCategories.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">No categories added yet.</div>
              ) : (
                orderedCategories.map(({ category: cat, parent, isChild, childCount }) => {
                  if (isChild && parent && !expandedParents[parent.id]) {
                    return null;
                  }
                  const isExpanded = Boolean(expandedParents[cat.id]);
                  const hasChildren = !isChild && childCount > 0;
                  const catCount =
                    typeof cat.count === 'number'
                      ? cat.count
                      : (categoryPostCounts.get(cat.id) ?? 0);
                  return (
                    <div
                      key={cat.id}
                      onClick={hasChildren ? () => toggleParentExpand(cat.id) : undefined}
                      className={`flex items-center justify-between p-3 rounded-xl border text-xs transition-colors ${
                        isChild
                          ? 'ml-6 bg-slate-50/40 dark:bg-slate-900/30 border-slate-200/80 dark:border-slate-800/60'
                          : hasChildren
                          ? 'bg-slate-50/75 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 cursor-pointer'
                          : 'bg-slate-50/75 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        {hasChildren && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleParentExpand(cat.id);
                            }}
                            className="p-0.5 mt-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0 cursor-pointer"
                            aria-label={isExpanded ? `Collapse ${cat.name} subcategories` : `Expand ${cat.name} subcategories`}
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-indigo-500" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        {isChild && (
                          <CornerDownRight className="w-3.5 h-3.5 text-indigo-500 mt-0.5 shrink-0" />
                        )}
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-slate-900 dark:text-white">{cat.name}</span>
                            {hasChildren && (
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                {childCount} sub
                              </span>
                            )}
                            {parent && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                Sub of {parent.name}
                              </span>
                            )}
                          </div>
                          {cat.description && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{cat.description}</p>
                          )}
                          <div className="text-[10px] text-slate-400 font-mono mt-0.5">{cat.slug}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 shrink-0">
                          {catCount} posts
                        </span>
                        <button
                          type="button"
                          disabled={deletingCatId === cat.id}
                          onClick={() => handleDeleteCategory(cat.id, cat.name, childCount)}
                          className={`p-1 rounded-md transition-colors cursor-pointer disabled:opacity-50 ${
                            childCount > 0
                              ? 'text-slate-300 dark:text-slate-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 hover:text-amber-600'
                              : 'text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                          }`}
                          title={
                            childCount > 0
                              ? `Remove ${childCount} subcategor${childCount === 1 ? 'y' : 'ies'} before deleting "${cat.name}"`
                              : `Delete category "${cat.name}"`
                          }
                        >
                          <Trash2 className={`w-3.5 h-3.5 ${deletingCatId === cat.id ? 'animate-spin text-rose-500' : ''}`} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Tags Manager */}
        {(activeTab === 'all' || activeTab === 'tags') && (
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800/80 rounded-2xl p-6 space-y-4 shadow-xs">
            <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Hash className="w-4 h-4 text-slate-500" />
                Tags ({siteTags.length})
              </h3>
            </div>

            {/* Add Tag Form */}
            <form onSubmit={handleCreateTag} className="flex gap-2">
              <input
                type="text"
                placeholder="New tag label (e.g. Featured, News, Guide)"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-400"
              />
              <button
                type="submit"
                disabled={!newTagName.trim() || isSubmittingTag}
                className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-600 disabled:cursor-not-allowed text-white text-xs font-bold shadow-xs transition-colors cursor-pointer inline-flex items-center gap-1.5"
                title={!newTagName.trim() ? 'Please enter a tag label' : 'Add Tag'}
              >
                {isSubmittingTag && <RefreshCw className="w-3 h-3 animate-spin" />}
                <span>{isSubmittingTag ? 'Adding...' : 'Add'}</span>
              </button>
            </form>

            {/* Tags Cloud */}
            <div className="flex flex-wrap gap-2 pt-2">
              {isLoadingTaxonomy ? (
                <div className="flex flex-wrap gap-2 w-full py-1">
                  {[...Array(6)].map((_, i) => (
                    <div key={i} className="h-7 w-20 bg-slate-200 dark:bg-slate-800 rounded-lg animate-pulse" />
                  ))}
                </div>
              ) : siteTags.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400 w-full">No tags created yet.</div>
              ) : (
                siteTags.map((tag) => {
                  const tagCount =
                    typeof tag.count === 'number'
                      ? tag.count
                      : (tagPostCounts.get(tag.id) ?? 0);
                  return (
                    <span
                      key={tag.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono font-medium text-slate-700 dark:text-slate-300"
                    >
                      <span>#{tag.name}</span>
                      <span className="text-[10px] text-slate-400">({tagCount})</span>
                      <button
                        type="button"
                        disabled={deletingTagId === tag.id}
                        onClick={() => handleDeleteTag(tag.id, tag.name)}
                        className="text-slate-400 hover:text-rose-500 transition-colors cursor-pointer ml-1 disabled:opacity-50"
                        title={`Delete tag "#${tag.name}"`}
                      >
                        <Trash2 className={`w-3 h-3 ${deletingTagId === tag.id ? 'animate-spin text-rose-500' : ''}`} />
                      </button>
                    </span>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Delete Taxonomy Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={deleteModal.isOpen}
        title={
          deleteModal.forceDelete
            ? 'Category In Use — Confirm Force Delete'
            : deleteModal.type === 'category'
            ? 'Delete Category'
            : 'Delete Tag'
        }
        itemName={deleteModal.type === 'category' ? deleteModal.name : `#${deleteModal.name}`}
        itemType={deleteModal.type}
        message={
          deleteModal.forceDelete
            ? `"${deleteModal.name}" is currently assigned to ${deleteModal.affectedBlogsCount || 1} article(s). Force deleting will permanently delete this category and unlink it from all assigned blogs.`
            : `Are you sure you want to permanently delete this ${deleteModal.type}? It will be removed from all associated blogs.`
        }
        confirmText={
          deleteModal.forceDelete
            ? `Force Delete (${deleteModal.affectedBlogsCount || 1} Articles)`
            : `Delete ${deleteModal.type === 'category' ? 'Category' : 'Tag'}`
        }
        isLoading={Boolean(deletingCatId || deletingTagId)}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteModal({ isOpen: false, type: 'category', id: '', name: '' })}
      />
    </div>
  );
};
