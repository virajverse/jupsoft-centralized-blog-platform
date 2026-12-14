'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useBlogStore } from '../../store/useBlogStore';
import { useShallow } from 'zustand/react/shallow';
import { useQueryState } from '../../hooks/useQueryState';
import { useEditor, EditorContent, Extension } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { ResizableImage } from './ResizableImage';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import { CalloutBox } from './CalloutBox';
import TiptapLink from '@tiptap/extension-link';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import Placeholder from '@tiptap/extension-placeholder';
import { canSplit } from '@tiptap/pm/transform';
import { analyzeSEO } from '../../utils/seoAuditor';
import { 
  ArrowLeft, 
  Save, 
  Search, 
  Image as ImageIcon, 
  AlertTriangle, 
  Check, 
  X, 
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  Highlighter,
  Heading1,
  Heading2,
  Heading3,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  Minus,
  RemoveFormatting,
  FileCode,
  Link2,
  Unlink,
  List,
  ListOrdered,
  Quote,
  Code,
  Undo,
  Redo,
  Tag as TagIcon,
  Calendar,
  RefreshCw,
  Share2,
  Copy,
  Code2,
  Eye,
  ExternalLink,
  Clock,
  Globe, 
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  XCircle,
  ChevronDown,
  SlidersHorizontal,
  UploadCloud,
  FileText,
  Languages,
  UserCheck,
  User,
  Upload,
  Trash2,
  Table as TableIcon,
  Columns,
  Rows,
  Plus,
  Box as BoxIcon,
  CornerDownRight
} from 'lucide-react';
import { LanguageCode, BlogStatus, Blog, BlogTranslation, BlogSEO, MediaItem } from '../../types';
import { createEmptySEO } from '../../data/initialData';
import { canPublish, canApprove } from '../../utils/permissions';
import { apiClient } from '../../services/apiClient';
import { resolveMediaUrl, extractS3Key } from '../../utils/mediaUtils';
import {
  buildOrderedCategoryNodes,
  hasCategoryHierarchy,
  toggleCategorySelection,
} from '../../utils/categoryTree';
import {
  sanitizeCustomSchemaInput,
  validateCustomSchema,
  sanitizeCanonicalUrlInput,
  isValidCanonicalUrl,
} from '../../utils/schemaUtils';
import { BlogEditorSkeleton } from './BlogEditorSkeleton';

interface BlogTranslationPayload {
  lang?: LanguageCode;
  languageCode?: LanguageCode;
  title?: string;
  slug?: string;
  excerpt?: string;
  content?: string;
  seo?: Partial<BlogSEO>;
  [key: string]: unknown;
}

// Professional CMS Heading Behavior: Pressing Enter at the end of a heading exits to a normal paragraph
const HeadingEnterExit = Extension.create({
  name: 'headingEnterExit',
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { state } = editor;
        const { selection } = state;
        const { $from, empty } = selection;

        if (!empty || $from.parent.type.name !== 'heading') {
          return false;
        }

        const isAtEnd = $from.parentOffset === $from.parent.content.size;
        if (isAtEnd) {
          return editor.chain().splitBlock().setParagraph().run();
        }

        return false;
      },
    };
  },
});

/**
 * Preserve empty paragraphs authored in WYSIWYG editor.
 * ProseMirror serializes empty lines as <p></p>. On browsers, an empty <p></p> tag has 0px height and collapses adjoining margins.
 * Converting empty <p></p> (or whitespace-only paragraphs) to <p><br></p> guarantees visible line breaks across all frontend renderers.
 */
export const preserveEmptyParagraphs = (html?: string): string => {
  if (!html) return '';
  return html.replace(/<p>(\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, '<p><br></p>');
};

function splitMarkdownRow(row: string): string[] {
  let content = row.trim();
  if (content.startsWith('|')) content = content.slice(1);
  if (content.endsWith('|')) content = content.slice(0, -1);
  return content.split('|').map((s) => s.trim());
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function parseMarkdownToHTML(text: string): string | null {
  if (!text || typeof text !== 'string') return null;
  const lines = text.split(/\r?\n/);
  let hasSpecial = false;
  let html = '';
  let inTable = false;
  let currentCallout: 'info' | 'warning' | 'success' | 'neutral' | null = null;
  let calloutLines: string[] = [];

  function flushCallout() {
    if (currentCallout && calloutLines.length > 0) {
      const inner = calloutLines.map((l) => `<p>${escapeHtml(l.trim())}</p>`).join('');
      html += `<div class="callout-box callout-${currentCallout}" data-type="${currentCallout}">${inner}</div>`;
      currentCallout = null;
      calloutLines = [];
    }
  }

  function flushTable() {
    if (inTable) {
      html += '</tbody></table>';
      inTable = false;
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Markdown callouts: > [!NOTE], > [!WARNING], > [!TIP], > [!IMPORTANT], etc.
    const calloutMatch = trimmed.match(/^>\s*\[!(NOTE|INFO|TIP|SUCCESS|WARNING|CAUTION|IMPORTANT)\]\s*(.*)$/i);
    if (calloutMatch) {
      flushTable();
      flushCallout();
      hasSpecial = true;
      const tag = calloutMatch[1].toUpperCase();
      currentCallout = (tag === 'WARNING' || tag === 'CAUTION') ? 'warning' : (tag === 'TIP' || tag === 'SUCCESS') ? 'success' : 'info';
      if (calloutMatch[2]) calloutLines.push(calloutMatch[2]);
      continue;
    }

    if (currentCallout && trimmed.startsWith('>')) {
      calloutLines.push(trimmed.replace(/^>\s?/, ''));
      continue;
    } else if (currentCallout && trimmed === '') {
      flushCallout();
      continue;
    } else if (currentCallout) {
      flushCallout();
    }

    const isPipeLine = trimmed.includes('|');
    const nextLine = lines[i + 1] ? lines[i + 1].trim() : '';
    const isNextSep = nextLine.includes('|') && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(nextLine);

    if (!inTable && isPipeLine && isNextSep) {
      hasSpecial = true;
      inTable = true;
      const cells = splitMarkdownRow(trimmed);
      html += '<table><thead><tr>' + cells.map((c) => `<th><p>${escapeHtml(c)}</p></th>`).join('') + '</tr></thead><tbody>';
      i++; // skip separator line
      continue;
    }

    if (inTable) {
      if (isPipeLine && !/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(trimmed)) {
        const cells = splitMarkdownRow(trimmed);
        html += '<tr>' + cells.map((c) => `<td><p>${escapeHtml(c)}</p></td>`).join('') + '</tr>';
        continue;
      } else {
        flushTable();
      }
    }

    if (trimmed) {
      html += `<p>${escapeHtml(trimmed)}</p>`;
    }
  }

  flushTable();
  flushCallout();
  return hasSpecial ? html : null;
}

interface BlogEditorProps {
  blogId?: string | null;
}

export const BlogEditor: React.FC<BlogEditorProps> = ({ blogId }) => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setParam } = useQueryState();

  const { 
    editingBlogId, 
    blogs, 
    activeWebsiteId, 
    websites, 
    categories, 
    tags, 
    media,
    addMediaItem,
    fetchMedia,
    fetchCategories,
    fetchTags,
    saveBlog, 
    showNotification,
    activeRole,
    addRedirect,
    currentUser,
    users,
    fetchUsers,
    fetchWebsites,
  } = useBlogStore(
    useShallow((s) => ({
      editingBlogId: s.editingBlogId,
      blogs: s.blogs,
      activeWebsiteId: s.activeWebsiteId,
      websites: s.websites,
      categories: s.categories,
      tags: s.tags,
      media: s.media,
      addMediaItem: s.addMediaItem,
      fetchMedia: s.fetchMedia,
      fetchCategories: s.fetchCategories,
      fetchTags: s.fetchTags,
      saveBlog: s.saveBlog,
      showNotification: s.showNotification,
      activeRole: s.activeRole,
      addRedirect: s.addRedirect,
      currentUser: s.currentUser,
      users: s.users,
      fetchUsers: s.fetchUsers,
      fetchWebsites: s.fetchWebsites,
    }))
  );

  const targetBlogId = blogId !== undefined ? blogId : editingBlogId;

  // Fast In-Memory & SessionStorage Cache: Instant 0ms render on navigation or reload
  const cachedBlogFromSession = useMemo(() => {
    if (!targetBlogId || typeof window === 'undefined') return null;
    try {
      const stored = sessionStorage.getItem(`jupsoft_editing_blog_${targetBlogId}`);
      if (stored) return JSON.parse(stored);
    } catch {}
    return null;
  }, [targetBlogId]);

  // Find existing blog from memory store or fast session cache
  const existingBlog = useMemo(() => {
    if (!targetBlogId) return null;
    const inStore = blogs.find((b) => b.id === targetBlogId);
    return inStore || cachedBlogFromSession || null;
  }, [targetBlogId, blogs, cachedBlogFromSession]);

  // Target website selection: scoped to existing post's site or current filter or fallback to first site
  const [selectedWebsiteId, setSelectedWebsiteId] = useState<string>(() => {
    if (existingBlog?.websiteId) return existingBlog.websiteId;
    const siteQuery = searchParams.get('site');
    if (siteQuery && siteQuery !== 'all' && websites.some((w) => w.id === siteQuery)) return siteQuery;
    if (activeWebsiteId && activeWebsiteId !== 'all' && websites.some((w) => w.id === activeWebsiteId)) return activeWebsiteId;
    return websites[0]?.id || '';
  });

  // Ensure websites are fetched if not yet loaded
  useEffect(() => {
    if (websites.length === 0) {
      fetchWebsites().catch(() => {});
    }
  }, [websites.length, fetchWebsites]);

  // Synchronize selectedWebsiteId once websites load asynchronously from API
  useEffect(() => {
    if (websites.length > 0) {
      if (!selectedWebsiteId || !websites.some((w) => w.id === selectedWebsiteId)) {
        const blogSite = existingBlog?.websiteId && websites.some((w) => w.id === existingBlog.websiteId)
          ? existingBlog.websiteId
          : null;
        const siteQuery = searchParams.get('site');
        const matched = siteQuery && siteQuery !== 'all' ? websites.find((w) => w.id === siteQuery) : null;
        const validSite = blogSite || matched?.id || (activeWebsiteId && activeWebsiteId !== 'all' ? websites.find((w) => w.id === activeWebsiteId)?.id : null) || websites[0]?.id || '';
        if (validSite) {
          setSelectedWebsiteId(validSite);
        }
      }
    }
  }, [websites, selectedWebsiteId, activeWebsiteId, searchParams, existingBlog?.websiteId]);

  const activeSite = useMemo(
    () => websites.find((w) => w.id === selectedWebsiteId) || websites[0] || {
      id: selectedWebsiteId || '',
      name: 'Website',
      domain: 'website.com',
      status: 'active' as const,
      defaultLanguage: 'en',
      supportedLanguages: ['en'],
      apiKey: '',
      s3Prefix: '',
      revalidateWebhookUrl: '',
      createdAt: ''
    },
    [websites, selectedWebsiteId]
  );
  const siteCategories = useMemo(
    () => categories[selectedWebsiteId] || [],
    [categories, selectedWebsiteId]
  );
  const showCategoryHierarchy = useMemo(
    () => hasCategoryHierarchy(siteCategories),
    [siteCategories]
  );
  const orderedCategories = useMemo(
    () => buildOrderedCategoryNodes(siteCategories),
    [siteCategories]
  );
  const [expandedCategoryParents, setExpandedCategoryParents] = useState<Record<string, boolean>>({});
  const siteTags = tags[selectedWebsiteId] || [];

  const [mediaSiteScope, setMediaSiteScope] = useState<'site' | 'all'>('site');

  const siteMedia = useMemo(() => {
    const raw = mediaSiteScope === 'all'
      ? media
      : media.filter((m) => m.websiteId === selectedWebsiteId);
    const seen = new Set<string>();
    return raw.filter((m) => {
      if (!m?.id || seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });
  }, [media, selectedWebsiteId, mediaSiteScope]);

  // URL query params for language, inspector tab, and status
  const urlLang = searchParams.get('lang') as LanguageCode;
  const validLang = ['en', 'hi', 'fr', 'ar'].includes(urlLang) ? urlLang : 'en';
  
  const urlTab = searchParams.get('tab') as 'seo' | 'social' | 'metadata' | 'media';
  const validTab = ['seo', 'social', 'metadata', 'media'].includes(urlTab) ? urlTab : 'seo';

  const urlStatus = searchParams.get('status') as BlogStatus;
  const validStatuses: BlogStatus[] = ['Draft', 'Under Review', 'Approved', 'Scheduled', 'Published', 'Archived'];

  const currentLang = validLang;
  const activeInspectorTab = validTab;
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const [mediaPickerTarget, setMediaPickerTarget] = useState<'editor' | 'cover' | 'avatar'>('editor');
  const [mediaModalTab, setMediaModalTab] = useState<'upload' | 'library' | 'url'>('upload');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingAuthorAvatar, setUploadingAuthorAvatar] = useState(false);
  const [mediaSearchQuery, setMediaSearchQuery] = useState('');
  const [isDraggingMedia, setIsDraggingMedia] = useState(false);
  const [customImageUrl, setCustomImageUrl] = useState('');
  const [customImageAlt, setCustomImageAlt] = useState('');
  const [copiedSchema, setCopiedSchema] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const authorAvatarFileInputRef = useRef<HTMLInputElement>(null);

  // Premium Link Manager State
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkText, setLinkText] = useState('');
  const [linkOpenNewTab, setLinkOpenNewTab] = useState(true);
  const [linkNoFollow, setLinkNoFollow] = useState(false);

  // Table & Callout Menu State
  const [tableDropdownOpen, setTableDropdownOpen] = useState(false);
  const [boxDropdownOpen, setBoxDropdownOpen] = useState(false);

  const filteredSiteMedia = useMemo(() => {
    if (!mediaSearchQuery.trim()) return siteMedia;
    const q = mediaSearchQuery.toLowerCase();
    return siteMedia.filter(
      (m) => m.fileName.toLowerCase().includes(q) || m.altText?.toLowerCase().includes(q)
    );
  }, [siteMedia, mediaSearchQuery]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [lastSavedTime, setLastSavedTime] = useState<string | null>(null);
  const [recoverableDraft, setRecoverableDraft] = useState<{ savedAt: number; draft: any } | null>(null);
  const [sessionExpiredWarning, setSessionExpiredWarning] = useState(false);

  const draftStorageKey = useMemo(() => {
    return targetBlogId
      ? `blogary_draft_${targetBlogId}`
      : `blogary_draft_new_${selectedWebsiteId || 'global'}`;
  }, [targetBlogId, selectedWebsiteId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    sessionStorage.setItem('blogary_is_editing', 'true');

    const handleSessionExpired = () => {
      setSessionExpiredWarning(true);
    };
    window.addEventListener('blogary:session_expired', handleSessionExpired);

    try {
      const rawDraft = localStorage.getItem(draftStorageKey);
      if (rawDraft) {
        const parsed = JSON.parse(rawDraft);
        if (parsed?.savedAt && Date.now() - parsed.savedAt < 7 * 24 * 60 * 60 * 1000) {
          const hasContent = Object.values(parsed.translations || {}).some(
            (t: any) => Boolean(t?.title?.trim()) || (Boolean(t?.content) && t?.content !== '<p></p>')
          );
          if (hasContent) {
            setRecoverableDraft({ savedAt: parsed.savedAt, draft: parsed });
          }
        }
      }
    } catch (err) {
      console.warn('Failed reading local draft from storage:', err);
    }

    return () => {
      sessionStorage.removeItem('blogary_is_editing');
      window.removeEventListener('blogary:session_expired', handleSessionExpired);
    };
  }, [draftStorageKey]);
  const autoSaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isInternalLangSwitchRef = useRef(false);
  const [, setSelectionTick] = useState(0);
  const editorSyncedBlogIdRef = useRef<string | null>(null);
  const editorSyncedLangRef = useRef<LanguageCode | null>(null);
  const editorSyncedContentRef = useRef<string | null>(null);

  const handleLanguageTabClick = (lang: LanguageCode) => {
    if (lang === currentLang) return;
    isInternalLangSwitchRef.current = true;
    if (editor) {
      const currentHtml = editor.getHTML();
      setTranslations((prev) => {
        const next = {
          ...prev,
          [currentLang]: {
            ...prev[currentLang],
            content: currentHtml,
          },
        };
        const nextContent = next[lang]?.content || '<p></p>';
        editor.commands.setContent(nextContent);
        editorSyncedLangRef.current = lang;
        return next;
      });
    }
    setParam('lang', lang === 'en' ? null : lang);
  };

  const handleInspectorTabClick = (tab: 'seo' | 'social' | 'metadata' | 'media') => {
    setParam('tab', tab === 'seo' ? null : tab);
    setInspectorOpen(true);
  };

  const allowedStatuses = useMemo(() => {
    const list: BlogStatus[] = ['Draft', 'Under Review'];
    if (canApprove(activeRole)) {
      list.push('Approved', 'Archived');
    }
    if (canPublish(activeRole)) {
      list.push('Scheduled', 'Published');
      if (!list.includes('Archived')) list.push('Archived');
    }
    return list;
  }, [activeRole]);

  // Working state for the post
  const [status, setStatus] = useState<BlogStatus>(
    existingBlog?.status || (validStatuses.includes(urlStatus) ? urlStatus : 'Draft')
  );

  const handleStatusChange = (newStatus: BlogStatus) => {
    if (!allowedStatuses.includes(newStatus)) {
      showNotification(`Your role (${activeRole}) cannot transition article to "${newStatus}".`, 'warning');
      return;
    }
    setStatus(newStatus);
    setParam('status', newStatus === 'Draft' ? null : newStatus);
  };

  const [featuredImage, setFeaturedImage] = useState(existingBlog?.featuredImage || '');
  const [featuredImageAlt, setFeaturedImageAlt] = useState(existingBlog?.featuredImageAlt || '');
  const [selectedCategories, setSelectedCategories] = useState<string[]>(existingBlog?.categoryIds || []);
  const [selectedTags, setSelectedTags] = useState<string[]>(existingBlog?.tagIds || []);
  const [scheduledAt, setScheduledAt] = useState(existingBlog?.scheduledAt || '');
  const [publishDate, setPublishDate] = useState<string>(existingBlog?.publishDate || '');

  // Synchronize publishDate if existingBlog loads from store or session
  useEffect(() => {
    if (existingBlog?.publishDate && !publishDate) {
      setPublishDate(existingBlog.publishDate);
    }
  }, [existingBlog?.publishDate, publishDate]);

  const formattedPublishDate = useMemo(() => {
    if (!publishDate) return { inputVal: '', displayVal: '' };
    try {
      const d = new Date(publishDate);
      if (isNaN(d.getTime())) return { inputVal: '', displayVal: '' };
      return {
        inputVal: d.toISOString().slice(0, 10),
        displayVal: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      };
    } catch {
      return { inputVal: '', displayVal: '' };
    }
  }, [publishDate]);

  // Author & Byline state
  const cleanCurrentName = (currentUser?.name || 'Sachin Sharma').replace(/\s*\([^)]*Admin[^)]*\)/gi, '').trim();

  // Determine whether existing blog uses a team member or custom byline
  const isCustomAuthorInitial = useMemo(() => {
    if (!existingBlog) return false;
    if (!existingBlog.authorId || existingBlog.authorId === 'usr-custom') return true;
    if (existingBlog.authorName) {
      const cleanName = existingBlog.authorName.replace(/\s*\([^)]*Admin[^)]*\)/gi, '').trim();
      const matchesCurrentUser = cleanCurrentName && cleanName.toLowerCase() === cleanCurrentName.toLowerCase();
      const matchesTeamUser = users.some((u) => {
        const uName = (u.name || u.email || '').replace(/\s*\([^)]*Admin[^)]*\)/gi, '').trim();
        return uName.toLowerCase() === cleanName.toLowerCase() || (existingBlog.authorId && existingBlog.authorId !== 'usr-custom' && u.id === existingBlog.authorId);
      });
      if (!matchesCurrentUser && !matchesTeamUser) return true;
    }
    return false;
  }, [existingBlog, cleanCurrentName, users]);

  const [authorMode, setAuthorMode] = useState<'user' | 'custom'>(() => {
    if (!existingBlog?.authorId || existingBlog?.authorId === 'usr-custom' || isCustomAuthorInitial) return 'custom';
    return 'user';
  });
  const [selectedAuthorId, setSelectedAuthorId] = useState<string>(() => {
    if (existingBlog?.authorId && existingBlog.authorId !== 'usr-custom') return existingBlog.authorId;
    return currentUser?.id || 'usr-superadmin';
  });
  const [authorName, setAuthorName] = useState<string>(() => {
    if (existingBlog?.authorName) {
      return existingBlog.authorName.replace(/\s*\([^)]*Admin[^)]*\)/gi, '').trim();
    }
    return cleanCurrentName;
  });
  const [authorAvatar, setAuthorAvatar] = useState<string>(() => {
    const raw = existingBlog?.authorAvatar;
    const authorIsSachin = (existingBlog?.authorName || '').toLowerCase().includes('sachin');
    if (raw && raw.includes('usr-superadmin') && !authorIsSachin) {
      return '';
    }
    const isPlaceholder = !raw || raw.includes('avatar-1.webp') || raw.includes('avatar-default.webp');
    if (!isPlaceholder) return raw;
    if (currentUser?.avatar && authorIsSachin && (existingBlog?.authorId === currentUser?.id || cleanCurrentName.toLowerCase().includes('sachin'))) {
      return currentUser.avatar;
    }
    return '';
  });

  const effectiveAuthorName = useMemo(() => {
    if (authorMode === 'user') {
      const matched = users.find((u) => u.id === selectedAuthorId) || (currentUser?.id === selectedAuthorId ? currentUser : null);
      if (matched) {
        return (matched.name || matched.email || 'Author').replace(/\s*\([^)]*Admin[^)]*\)/gi, '').trim();
      }
      return cleanCurrentName;
    }
    return authorName.trim() || cleanCurrentName;
  }, [authorMode, selectedAuthorId, users, currentUser, cleanCurrentName, authorName]);

  const effectiveAuthorAvatar = useMemo(() => {
    const isSachin = effectiveAuthorName.toLowerCase().includes('sachin');

    // 1. Explicit authorAvatar set on blog (via direct upload or media library) takes priority
    if (authorAvatar && (!authorAvatar.includes('usr-superadmin') || isSachin)) {
      const isPlaceholder = authorAvatar.includes('avatar-1.webp') || authorAvatar.includes('avatar-default.webp');
      if (!isPlaceholder) return authorAvatar;
    }

    // 2. In team user mode, fall back to the selected user's profile avatar
    if (authorMode === 'user') {
      const matched = users.find((u) => u.id === selectedAuthorId) || (currentUser?.id === selectedAuthorId ? currentUser : null);
      if (matched?.avatar && !matched.avatar.includes('avatar-1.webp') && !matched.avatar.includes('avatar-default.webp')) {
        const isMatchedSachin = (matched.name || '').toLowerCase().includes('sachin');
        if (!matched.avatar.includes('usr-superadmin') || isMatchedSachin) {
          return matched.avatar;
        }
        return '';
      }
      if (currentUser?.avatar && isSachin && selectedAuthorId === currentUser?.id) {
        return currentUser.avatar;
      }
      return '';
    }

    return '';
  }, [authorMode, selectedAuthorId, users, currentUser, cleanCurrentName, authorAvatar, effectiveAuthorName]);

  useEffect(() => {
    if (fetchMedia) fetchMedia(selectedWebsiteId);
    if (fetchCategories) fetchCategories(selectedWebsiteId);
    if (fetchTags) fetchTags(selectedWebsiteId);
    if (fetchUsers) fetchUsers();
  }, [selectedWebsiteId, fetchMedia, fetchCategories, fetchTags, fetchUsers]);

  const currentAuthorBio = useMemo(() => {
    if (authorMode === 'custom') {
      return 'Official editorial desk and contributor team publishing curated educational insights and announcements.';
    }
    if (selectedAuthorId === currentUser?.id || effectiveAuthorName.includes('Sachin')) {
      return currentUser?.bio || (typeof window !== 'undefined' ? localStorage.getItem(`profile_bio_${currentUser?.id}`) : '') || '';
    }
    const matched = users.find((u) => u.id === selectedAuthorId);
    return matched?.bio || '';
  }, [authorMode, selectedAuthorId, currentUser, effectiveAuthorName, users]);

  const currentAuthorLinkedin = useMemo(() => {
    if (authorMode === 'custom') return '';
    if (selectedAuthorId === currentUser?.id || effectiveAuthorName.includes('Sachin')) {
      return currentUser?.linkedinUrl || (typeof window !== 'undefined' ? localStorage.getItem(`profile_linkedin_${currentUser?.id}`) : '') || '';
    }
    return users.find((u) => u.id === selectedAuthorId)?.linkedinUrl || '';
  }, [authorMode, selectedAuthorId, currentUser, effectiveAuthorName, users]);

  const currentAuthorTwitter = useMemo(() => {
    if (authorMode === 'custom') return '';
    if (selectedAuthorId === currentUser?.id || effectiveAuthorName.includes('Sachin')) {
      return currentUser?.twitterUrl || (typeof window !== 'undefined' ? localStorage.getItem(`profile_twitter_${currentUser?.id}`) : '') || '';
    }
    return users.find((u) => u.id === selectedAuthorId)?.twitterUrl || '';
  }, [authorMode, selectedAuthorId, currentUser, effectiveAuthorName, users]);

  // Real-Time Author Bio Sync State for Editor Sidebar (TRD §13)
  const [editorBio, setEditorBio] = useState(currentUser?.bio || '');

  useEffect(() => {
    if (typeof window === 'undefined' || !currentUser?.id) return;
    const cachedBio = localStorage.getItem(`profile_bio_${currentUser.id}`);
    if (cachedBio && !editorBio) setEditorBio(cachedBio);
  }, [currentUser?.id]);
  const [editorBioSyncStatus, setEditorBioSyncStatus] = useState<'synced' | 'syncing' | 'error' | 'idle'>('synced');
  const lastSyncedEditorBioRef = useRef(editorBio);
  const editorBioDebounceRef = useRef<NodeJS.Timeout | null>(null);

  // Sync editorBio when selected author or currentUser changes
  useEffect(() => {
    if (authorMode === 'user') {
      if (selectedAuthorId === currentUser?.id || effectiveAuthorName.includes('Sachin')) {
        const b = currentUser?.bio || (typeof window !== 'undefined' && currentUser?.id ? localStorage.getItem(`profile_bio_${currentUser.id}`) : '') || '';
        setEditorBio(b);
        lastSyncedEditorBioRef.current = b.trim();
      } else {
        const found = users.find((u) => u.id === selectedAuthorId);
        const b = found?.bio || '';
        setEditorBio(b);
        lastSyncedEditorBioRef.current = b.trim();
      }
    } else {
      setEditorBio('');
    }
  }, [selectedAuthorId, currentUser?.bio, currentUser?.id, authorMode, users, effectiveAuthorName]);

  const syncEditorBioToBackend = async (newBio: string) => {
    const cleanBio = newBio.trim();
    if (cleanBio === lastSyncedEditorBioRef.current) {
      setEditorBioSyncStatus('synced');
      return;
    }
    setEditorBioSyncStatus('syncing');
    try {
      const updated = await apiClient.updateProfile({ bio: cleanBio });
      lastSyncedEditorBioRef.current = cleanBio;
      useBlogStore.setState((prev) => ({
        currentUser: prev.currentUser ? { ...prev.currentUser, bio: updated.bio !== undefined ? updated.bio : cleanBio } : null,
      }));
      if (typeof window !== 'undefined' && currentUser?.id) {
        localStorage.setItem(`profile_bio_${currentUser.id}`, cleanBio);
      }
      setEditorBioSyncStatus('synced');
    } catch {
      setEditorBioSyncStatus('error');
    }
  };

  const handleEditorBioChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setEditorBio(val);
    if (selectedAuthorId === currentUser?.id || effectiveAuthorName.includes('Sachin')) {
      useBlogStore.setState((prev) => ({
        currentUser: prev.currentUser ? { ...prev.currentUser, bio: val } : null,
      }));
    }
    setEditorBioSyncStatus('syncing');
    if (editorBioDebounceRef.current) {
      clearTimeout(editorBioDebounceRef.current);
    }
    editorBioDebounceRef.current = setTimeout(() => {
      syncEditorBioToBackend(val);
    }, 800);
  };

  const handleEditorBioBlur = () => {
    if (editorBioDebounceRef.current) {
      clearTimeout(editorBioDebounceRef.current);
    }
    syncEditorBioToBackend(editorBio);
  };

  // Per-language dictionary state
  const defaultTrans = useCallback((lang: LanguageCode): BlogTranslation => ({
    id: `trans-${lang}-${Date.now()}`,
    blogId: existingBlog?.id || `blog-${Date.now()}`,
    languageCode: lang,
    title: '',
    slug: '',
    excerpt: '',
    content: '<p></p>',
    seo: createEmptySEO(),
  }), [existingBlog?.id]);

  const [translations, setTranslations] = useState<Record<LanguageCode, BlogTranslation>>(() => {
    if (existingBlog?.translations) {
      return {
        en: existingBlog.translations.en || defaultTrans('en'),
        hi: existingBlog.translations.hi || defaultTrans('hi'),
        fr: existingBlog.translations.fr || defaultTrans('fr'),
        ar: existingBlog.translations.ar || defaultTrans('ar'),
      };
    }
    return {
      en: defaultTrans('en'),
      hi: defaultTrans('hi'),
      fr: defaultTrans('fr'),
      ar: defaultTrans('ar'),
    };
  });

  const activeTrans = translations[currentLang];

  // Tiptap Editor instance with rich extensions & professional CMS behavior
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: false,
        underline: false,
        heading: {
          levels: [1, 2, 3],
        },
      }),
      Underline,
      Highlight.configure({
        multicolor: true,
      }),
      TextAlign.configure({
        types: ['heading', 'paragraph'],
      }),
      Table.configure({
        resizable: true,
        handleWidth: 6,
        cellMinWidth: 60,
        lastColumnResizable: true,
        HTMLAttributes: {
          class: 'tiptap-table',
        },
      }),
      TableRow,
      TableHeader,
      TableCell,
      CalloutBox,
      Placeholder.configure({
        placeholder: ({ node }) => {
          if (node.type.name === 'heading') {
            return 'Heading...';
          }
          return 'Start drafting your story or article...';
        },
        emptyNodeClass: 'is-empty',
      }),
      HeadingEnterExit,
      ResizableImage.configure({
        inline: false,
        allowBase64: true,
      }),
      TiptapLink.configure({
        openOnClick: false,
        autolink: true,
        defaultProtocol: 'https',
        HTMLAttributes: {
          class: 'text-blue-600 underline hover:text-blue-800 transition-colors cursor-pointer',
          rel: 'noopener noreferrer',
          target: '_blank',
        },
      }),
    ],
    content: activeTrans.content,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: 'tiptap focus:outline-none min-h-[420px]',
      },
      transformPastedText(text) {
        // If the text contains a markdown table or callout, keep newlines intact so table rows don't separate
        if (text.includes('|') && /\|?\s*:?-{2,}:?\s*\|/.test(text)) {
          return text;
        }
        // Convert single newlines to double newlines so each line becomes its own block
        // instead of <br> hard breaks trapped in a single paragraph
        return text.replace(/\r\n/g, '\n').replace(/(?<!\n)\n(?!\n)/g, '\n\n');
      },
      transformPastedHTML(html) {
        // If the HTML contains tables, table cells, or callout boxes, preserve internal structure without injecting destructive </p><p>
        if (/<(table|thead|tbody|tr|td|th|callout)/i.test(html)) {
          return html;
        }
        // Replace <br> tags with paragraph boundaries so pasted lines don't get trapped in a single block
        return html
          .replace(/<br\s*[\/]?>\s*<\/p>/gi, '</p>')
          .replace(/<br\s*[\/]?>/gi, '</p><p>')
          .replace(/<p>\s*<\/p>/gi, '');
      },
      handlePaste(view, event) {
        const text = event.clipboardData?.getData('text/plain');
        const html = event.clipboardData?.getData('text/html');

        // If plain text has markdown tables or callout boxes and clipboard doesn't already have HTML table markup:
        if (text && (!html || !/<table/i.test(html))) {
          const parsedHTML = parseMarkdownToHTML(text);
          if (parsedHTML) {
            editor?.commands.insertContent(parsedHTML);
            return true;
          }
        }
        return false;
      },
    },
    onSelectionUpdate: () => {
      setSelectionTick((t) => t + 1);
    },
    onUpdate: ({ editor }) => {
      const html = editor.getHTML();
      setTranslations((prev) => ({
        ...prev,
        [currentLang]: {
          ...prev[currentLang],
          content: html,
        },
      }));
      // Keep synced-content ref current so the load-sync effect never
      // mistakes user-typed content for a fresh API payload (which would
      // call setContent() and jump the cursor to the end).
      editorSyncedContentRef.current = html;
      setHasUnsavedChanges(true);
    },
  });

  // Close table and callout toolbar menus when clicking outside
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.table-menu-trigger') && !target?.closest('.table-menu-dropdown')) {
        setTableDropdownOpen(false);
      }
      if (!target?.closest('.box-menu-trigger') && !target?.closest('.box-menu-dropdown')) {
        setBoxDropdownOpen(false);
      }
    };
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, []);

  // Open Media Picker with live server refresh & smart tab defaulting
  const handleOpenMediaPicker = (target: 'editor' | 'cover' | 'avatar') => {
    setMediaPickerTarget(target);
    if (fetchMedia) {
      fetchMedia(selectedWebsiteId);
      fetchMedia('all');
    }
    const hasSiteMedia = media.some((m) => m.websiteId === selectedWebsiteId);
    setMediaModalTab(hasSiteMedia || media.length > 0 ? 'library' : 'upload');
    setMediaPickerOpen(true);
  };

  // Open Premium Link Modal with active selection / URL
  const handleOpenLinkModal = () => {
    if (!editor) return;
    const previousUrl = editor.getAttributes('link').href || '';
    const { from, to } = editor.state.selection;
    const selectedText = editor.state.doc.textBetween(from, to, ' ');
    setLinkUrl(previousUrl);
    setLinkText(selectedText);
    setLinkOpenNewTab(editor.getAttributes('link').target === '_blank');
    setLinkNoFollow(editor.getAttributes('link').rel?.includes('nofollow') || false);
    setLinkModalOpen(true);
  };

  // Save / Apply Link from modal
  const handleSaveLink = () => {
    if (!editor) return;
    if (!linkUrl.trim()) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      setLinkModalOpen(false);
      return;
    }

    let href = linkUrl.trim();
    if (
      !href.startsWith('http://') &&
      !href.startsWith('https://') &&
      !href.startsWith('mailto:') &&
      !href.startsWith('tel:') &&
      !href.startsWith('/')
    ) {
      href = `https://${href}`;
    }

    const { from, to } = editor.state.selection;
    const currentSelectedText = editor.state.doc.textBetween(from, to, ' ');

    if (linkText && linkText !== currentSelectedText) {
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'text',
          text: linkText,
          marks: [
            {
              type: 'link',
              attrs: {
                href,
                target: linkOpenNewTab ? '_blank' : null,
                rel: linkNoFollow ? 'nofollow noopener noreferrer' : 'noopener noreferrer',
              },
            },
          ],
        })
        .run();
    } else {
      editor
        .chain()
        .focus()
        .extendMarkRange('link')
        .setLink({
          href,
          target: linkOpenNewTab ? '_blank' : null,
          rel: linkNoFollow ? 'nofollow noopener noreferrer' : 'noopener noreferrer',
        })
        .run();
    }
    setLinkModalOpen(false);
    showNotification('Link applied successfully!', 'success');
  };

  // Remove Link handler
  const handleRemoveLink = () => {
    if (!editor) return;
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
    setLinkModalOpen(false);
    showNotification('Link removed.', 'info');
  };

  // Splits any embedded <br> (hardBreak) nodes in the current block into separate paragraph blocks
  const handleSplitHardBreaksBeforeBlock = (action?: () => void) => {
    if (!editor) return;
    const { state, view } = editor;
    const { selection } = state;
    const { $from } = selection;
    const parent = $from.parent;
    const parentStart = $from.start();

    const hardBreakOffsets: number[] = [];
    parent.descendants((child, pos) => {
      if (child.type.name === 'hardBreak') {
        hardBreakOffsets.push(pos);
      }
    });

    if (hardBreakOffsets.length > 0) {
      let tr = state.tr;
      for (let i = hardBreakOffsets.length - 1; i >= 0; i--) {
        const absPos = parentStart + hardBreakOffsets[i];
        try {
          tr = tr.delete(absPos, absPos + 1);
          if (canSplit(tr.doc, absPos)) {
            tr = tr.split(absPos);
          }
        } catch {
          // Safely catch any edge-case boundary errors
        }
      }
      view.dispatch(tr);
    }

    if (action) {
      action();
    }
  };

  // Convert current block to normal paragraph cleanly without affecting other lines
  const handleFormatParagraph = () => {
    if (!editor) return;
    handleSplitHardBreaksBeforeBlock();
    editor.chain().focus().setParagraph().run();
  };

  // Professional Heading Formatter:
  // Converts ONLY the active line or user selection into a heading without cascading to adjacent text
  const handleFormatHeading = (level: 1 | 2 | 3) => {
    if (!editor) return;

    // 1. If this heading level is already active, toggle it back to paragraph
    if (editor.isActive('heading', { level })) {
      editor.chain().focus().setParagraph().run();
      return;
    }

    const { state, view } = editor;
    const { selection } = state;
    const { $from, from, to, empty } = selection;
    const parent = $from.parent;
    const parentStart = $from.start();
    const parentEnd = $from.end();

    // 2. Check if parent contains any <br> (hardBreak) nodes
    const hardBreakOffsets: number[] = [];
    parent.descendants((child, pos) => {
      if (child.type.name === 'hardBreak') {
        hardBreakOffsets.push(pos);
      }
    });

    if (hardBreakOffsets.length > 0) {
      // Split all hard breaks into distinct blocks so only the targeted line is transformed
      let tr = state.tr;
      for (let i = hardBreakOffsets.length - 1; i >= 0; i--) {
        const absPos = parentStart + hardBreakOffsets[i];
        try {
          tr = tr.delete(absPos, absPos + 1);
          if (canSplit(tr.doc, absPos)) {
            tr = tr.split(absPos);
          }
        } catch {
          // Safely catch any edge-case boundary errors
        }
      }
      view.dispatch(tr);
      editor.chain().focus().setHeading({ level }).run();
      return;
    }

    // 3. If user selected a sub-portion of text inside the block
    if (!empty && (from > parentStart || to < parentEnd)) {
      let tr = state.tr;
      try {
        if (to < parentEnd && canSplit(tr.doc, to)) {
          tr = tr.split(to);
        }
        if (from > parentStart && canSplit(tr.doc, from)) {
          tr = tr.split(from);
        }
      } catch {
        // Safely catch any edge-case boundary errors
      }
      view.dispatch(tr);
      editor.chain().focus().setHeading({ level }).run();
      return;
    }

    // 4. Default: convert the clean isolated block to heading
    editor.chain().focus().setHeading({ level }).run();
  };

  // Keyboard shortcut (Ctrl+K / Cmd+K) listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (editor && editor.isFocused) {
          e.preventDefault();
          handleOpenLinkModal();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editor, handleOpenLinkModal]);

  // Load full blog detail from backend API once on initial mount (never during typing)
  const [isLoadingFullBlog, setIsLoadingFullBlog] = useState(false);
  const loadedBlogIdRef = useRef<string | null>(null);
  const initialBlogRef = useRef<Blog | null>(existingBlog);

  useEffect(() => {
    if (!targetBlogId) return;
    if (loadedBlogIdRef.current === targetBlogId) return; // Only fetch once!
    let active = true;
    setIsLoadingFullBlog(true);
    apiClient.getBlogById(targetBlogId)
      .then((fullBlog: Blog) => {
        if (!active || !fullBlog) return;
        loadedBlogIdRef.current = targetBlogId;
        initialBlogRef.current = fullBlog;
        try {
          sessionStorage.setItem(`jupsoft_editing_blog_${targetBlogId}`, JSON.stringify(fullBlog));
        } catch {}

        const rawTrans = fullBlog.translations as unknown;
        const normTrans: Record<string, BlogTranslationPayload> = {};
        if (Array.isArray(rawTrans)) {
          rawTrans.forEach((t: BlogTranslationPayload) => {
            const l = t.lang || t.languageCode;
            if (l) normTrans[l] = t;
          });
        } else if (rawTrans && typeof rawTrans === 'object') {
          Object.entries(rawTrans).forEach(([language, translation]) => {
            if (translation && typeof translation === 'object') {
              normTrans[language] = translation as BlogTranslationPayload;
            }
          });
        }

        if (Object.keys(normTrans).length > 0) {
          setTranslations((prev) => {
            const next = { ...prev };
            (['en', 'hi', 'fr', 'ar'] as LanguageCode[]).forEach((l) => {
              if (normTrans[l]) {
                const rawSeo = normTrans[l].seo || {};
                next[l] = {
                  ...defaultTrans(l),
                  ...normTrans[l],
                  content: normTrans[l].content || '<p></p>',
                  seo: {
                    ...createEmptySEO(),
                    ...rawSeo,
                    metaTitle: rawSeo.metaTitle || normTrans[l].metaTitle || '',
                    metaDescription: rawSeo.metaDescription || normTrans[l].metaDescription || '',
                    metaKeywords: rawSeo.metaKeywords || normTrans[l].metaKeywords || '',
                    canonicalUrl: rawSeo.canonicalUrl || normTrans[l].canonicalUrl || '',
                    focusKeyword: rawSeo.focusKeyword || normTrans[l].focusKeyword || '',
                    robots: rawSeo.robots || normTrans[l].robots || 'index, follow',
                    ogTitle: rawSeo.ogTitle || normTrans[l].ogTitle || '',
                    ogDescription: rawSeo.ogDescription || normTrans[l].ogDescription || '',
                    ogImage: rawSeo.ogImage || normTrans[l].ogImage || '',
                    twitterTitle: rawSeo.twitterTitle || normTrans[l].twitterTitle || '',
                    twitterDescription: rawSeo.twitterDescription || normTrans[l].twitterDescription || '',
                    twitterImage: rawSeo.twitterImage || normTrans[l].twitterImage || '',
                  } as BlogSEO,
                };
              }
            });
            return next;
          });

          // If editor is already initialized and mounted, sync content immediately
          const curContent = normTrans[currentLang]?.content;
          if (editor && curContent && curContent !== '<p></p>') {
            editor.commands.setContent(curContent);
            editorSyncedBlogIdRef.current = targetBlogId;
            editorSyncedLangRef.current = currentLang;
            editorSyncedContentRef.current = curContent;
          }
        }

        if (fullBlog.websiteId) {
          setSelectedWebsiteId(fullBlog.websiteId);
        }
        if (fullBlog.status) setStatus(fullBlog.status as BlogStatus);
        if (fullBlog.featuredImage) setFeaturedImage(fullBlog.featuredImage);
        if (fullBlog.featuredImageAlt) setFeaturedImageAlt(fullBlog.featuredImageAlt);
        if (Array.isArray(fullBlog.categoryIds)) setSelectedCategories(fullBlog.categoryIds);
        if (Array.isArray(fullBlog.tagIds)) setSelectedTags(fullBlog.tagIds);
        if (fullBlog.scheduledAt) setScheduledAt(fullBlog.scheduledAt);
        if (fullBlog.publishDate) setPublishDate(fullBlog.publishDate);
        if (fullBlog.authorId || fullBlog.authorName) {
          const rawAuthorName = (fullBlog.authorName || '').replace(/\s*\([^)]*Admin[^)]*\)/gi, '').trim();
          const isExplicitCustom = !fullBlog.authorId || fullBlog.authorId === 'usr-custom';

          // Check if authorName or authorId matches any team member
          const matchesTeam = users.find((u) => {
            const uClean = (u.name || u.email || '').replace(/\s*\([^)]*Admin[^)]*\)/gi, '').trim();
            return (fullBlog.authorId && fullBlog.authorId !== 'usr-custom' && u.id === fullBlog.authorId) || 
                   (rawAuthorName && uClean.toLowerCase() === rawAuthorName.toLowerCase());
          }) || (currentUser && (
            (fullBlog.authorId && fullBlog.authorId !== 'usr-custom' && currentUser.id === fullBlog.authorId) || 
            (rawAuthorName && (currentUser.name || '').replace(/\s*\([^)]*Admin[^)]*\)/gi, '').trim().toLowerCase() === rawAuthorName.toLowerCase())
          ) ? currentUser : null);

          if (isExplicitCustom || (!matchesTeam && rawAuthorName)) {
            // Custom desk / editorial byline (e.g. Queen Mary's Editorial Desk)
            setAuthorMode('custom');
            setSelectedAuthorId('usr-custom');
            setAuthorName(rawAuthorName);
          } else {
            // Registered team user
            setAuthorMode('user');
            const targetUser = matchesTeam || currentUser;
            const targetId = targetUser?.id || fullBlog.authorId || currentUser?.id || 'usr-superadmin';
            const targetName = (targetUser?.name || rawAuthorName || cleanCurrentName).replace(/\s*\([^)]*Admin[^)]*\)/gi, '').trim();
            setSelectedAuthorId(targetId);
            setAuthorName(targetName);
            if (targetUser) {
              const isTargetSachin = (targetUser.name || '').toLowerCase().includes('sachin');
              if (targetUser.avatar && (!targetUser.avatar.includes('usr-superadmin') || isTargetSachin)) {
                setAuthorAvatar(targetUser.avatar);
              } else {
                setAuthorAvatar('');
              }
            }
          }
        }
        if (fullBlog.authorAvatar !== undefined) {
          const isSachin = (fullBlog.authorName || '').toLowerCase().includes('sachin');
          let av = fullBlog.authorAvatar?.trim() || '';
          if (av.includes('usr-superadmin') && !isSachin) {
            av = '';
          }
          const isPlaceholder = !av || av.includes('avatar-1.webp') || av.includes('avatar-default.webp');
          if (!isPlaceholder) {
            setAuthorAvatar(av);
          } else if (isSachin && currentUser?.avatar && fullBlog.authorId === currentUser.id) {
            setAuthorAvatar(currentUser.avatar);
          } else {
            setAuthorAvatar('');
          }
        }
      })
      .catch((err) => {
        console.warn('API getBlogById fetch failed, using local store data:', err);
      })
      .finally(() => {
        if (active) setIsLoadingFullBlog(false);
      });

    return () => {
      active = false;
    };
  }, [targetBlogId, currentLang, defaultTrans, editor]);

  // Synchronize editor content when editor becomes ready or when blog/language data changes
  const prevLangRef = useRef<LanguageCode>(currentLang);
  useEffect(() => {
    if (!editor) return;

    // Case 1: Active language switched via external URL change
    if (prevLangRef.current !== currentLang) {
      prevLangRef.current = currentLang;
      if (isInternalLangSwitchRef.current) {
        isInternalLangSwitchRef.current = false;
      } else {
        const langContent = translations[currentLang]?.content || '<p></p>';
        editor.commands.setContent(langContent);
        editorSyncedLangRef.current = currentLang;
        editorSyncedContentRef.current = langContent;
      }
      return;
    }

    // Case 2: Editing an existing blog post
    if (targetBlogId) {
      const targetContent = translations[currentLang]?.content;
      const hasRealContent = Boolean(
        targetContent &&
        targetContent !== '<p></p>'
      );

      const isSynced = editorSyncedBlogIdRef.current === targetBlogId && editorSyncedLangRef.current === currentLang;

      // Sync if not yet synced, or if real content arrived from API but editor hasn't synced it yet
      if (!isSynced || (hasRealContent && editorSyncedContentRef.current !== targetContent)) {
        if (hasRealContent) {
          editor.commands.setContent(targetContent);
          editorSyncedBlogIdRef.current = targetBlogId;
          editorSyncedLangRef.current = currentLang;
          editorSyncedContentRef.current = targetContent;
        } else if (!isSynced && targetContent !== undefined && !isLoadingFullBlog) {
          editor.commands.setContent(targetContent);
          editorSyncedBlogIdRef.current = targetBlogId;
          editorSyncedLangRef.current = currentLang;
          editorSyncedContentRef.current = targetContent;
        }
      }
      return;
    }

    // Case 3: Creating a brand new blog draft
    if (!editorSyncedBlogIdRef.current) {
      editorSyncedBlogIdRef.current = 'new-blog';
      editorSyncedLangRef.current = currentLang;
      const initialHtml = translations[currentLang]?.content;
      if (initialHtml && initialHtml !== '<p></p>') {
        editor.commands.setContent(initialHtml);
      }
    }
  }, [editor, targetBlogId, isLoadingFullBlog, currentLang, translations, defaultTrans]);

  // Strictly typed helper functions
  const updateActiveTransField = <K extends keyof BlogTranslation>(
    field: K,
    value: BlogTranslation[K]
  ) => {
    setTranslations((prev) => ({
      ...prev,
      [currentLang]: {
        ...prev[currentLang],
        [field]: value,
      },
    }));
    setHasUnsavedChanges(true);
  };

  const updateActiveSeoField = <K extends keyof BlogSEO>(
    field: K,
    value: BlogSEO[K]
  ) => {
    setTranslations((prev) => ({
      ...prev,
      [currentLang]: {
        ...prev[currentLang],
        seo: {
          ...prev[currentLang].seo,
          [field]: value,
        },
      },
    }));
    setHasUnsavedChanges(true);
  };

  function slugify(text: string) {
    return text
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
      .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-')
      .replace(/[\/\\|]+/g, '-')
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  // Handle title change & auto-generate slug atomically
  const handleTitleChange = (newTitle: string) => {
    setTranslations((prev) => {
      const current = prev[currentLang];
      const shouldAutoSlug = !current.slug || current.slug === slugify(current.title || '');
      const newSlug = shouldAutoSlug ? slugify(newTitle) : current.slug;

      const updatedSeo = { ...current.seo };
      if (!updatedSeo.metaTitle || updatedSeo.metaTitle === current.title) {
        updatedSeo.metaTitle = newTitle;
      }
      if (!updatedSeo.ogTitle || updatedSeo.ogTitle === current.title) {
        updatedSeo.ogTitle = newTitle;
      }
      if (!updatedSeo.twitterTitle || updatedSeo.twitterTitle === current.title) {
        updatedSeo.twitterTitle = newTitle;
      }
      if (shouldAutoSlug) {
        updatedSeo.canonicalUrl = `https://${activeSite.domain}/blog/${newSlug}`;
      }

      return {
        ...prev,
        [currentLang]: {
          ...current,
          title: newTitle,
          slug: newSlug,
          seo: updatedSeo,
        },
      };
    });
    setHasUnsavedChanges(true);
  };

  // Real-Time Local Draft Auto-Save: Debounced 1.5 seconds after editing stops
  // Zero server overhead — persists complete draft to client localStorage for instantaneous crash recovery
  useEffect(() => {
    if (!hasUnsavedChanges || isSaving) return;
    if (typeof window === 'undefined') return;

    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);

    autoSaveTimerRef.current = setTimeout(() => {
      try {
        const currentContent = editor ? editor.getHTML() : (translations[currentLang]?.content || '');
        const snapshotTranslations = {
          ...translations,
          [currentLang]: {
            ...translations[currentLang],
            content: currentContent,
          },
        };

        const draftPayload = {
          savedAt: Date.now(),
          blogId: targetBlogId || existingBlog?.id || null,
          websiteId: selectedWebsiteId,
          translations: snapshotTranslations,
          currentLang,
          featuredImage,
          featuredImageAlt,
          selectedCategories,
          selectedTags,
          authorMode,
          selectedAuthorId,
          authorName,
          authorAvatar,
          status,
          scheduledAt,
        };

        localStorage.setItem(draftStorageKey, JSON.stringify(draftPayload));
        const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        setLastSavedTime(timeStr);
      } catch (err) {
        console.warn('Failed writing local draft to storage:', err);
      }
    }, 1500);

    const autoSaveTimer = autoSaveTimerRef.current;
    return () => {
      if (autoSaveTimer) clearTimeout(autoSaveTimer);
    };
  }, [
    hasUnsavedChanges,
    isSaving,
    draftStorageKey,
    translations,
    currentLang,
    editor,
    featuredImage,
    featuredImageAlt,
    selectedCategories,
    selectedTags,
    authorMode,
    selectedAuthorId,
    authorName,
    authorAvatar,
    status,
    scheduledAt,
    selectedWebsiteId,
    targetBlogId,
    existingBlog?.id,
  ]);

  // Enterprise Hardening: Prevent accidental data loss on tab close, back button, or refresh with synchronous backup
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges && !isSaving) {
        try {
          const currentContent = editor ? editor.getHTML() : (translations[currentLang]?.content || '');
          const snapshotTranslations = {
            ...translations,
            [currentLang]: {
              ...translations[currentLang],
              content: currentContent,
            },
          };
          const draftPayload = {
            savedAt: Date.now(),
            blogId: targetBlogId || existingBlog?.id || null,
            websiteId: selectedWebsiteId,
            translations: snapshotTranslations,
            currentLang,
            featuredImage,
            featuredImageAlt,
            selectedCategories,
            selectedTags,
            authorMode,
            selectedAuthorId,
            authorName,
            authorAvatar,
            status,
            scheduledAt,
          };
          localStorage.setItem(draftStorageKey, JSON.stringify(draftPayload));
        } catch {}
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [
    hasUnsavedChanges,
    isSaving,
    draftStorageKey,
    translations,
    currentLang,
    editor,
    featuredImage,
    featuredImageAlt,
    selectedCategories,
    selectedTags,
    authorMode,
    selectedAuthorId,
    authorName,
    authorAvatar,
    status,
    scheduledAt,
    selectedWebsiteId,
    targetBlogId,
    existingBlog?.id,
  ]);

  const [isTranslating, setIsTranslating] = useState(false);

  const handleAiTranslate = async () => {
    const enSource = translations['en'];
    if (!enSource?.title && !enSource?.content) {
      showNotification('Please enter an English title or content first to translate from.', 'warning');
      return;
    }
    setIsTranslating(true);
    try {
      const sourceContent = currentLang === 'en' ? (editor?.getHTML() || enSource.content) : enSource.content;
      const res = await apiClient.translateText({
        from: 'en',
        to: currentLang,
        title: enSource.title,
        excerpt: enSource.excerpt,
        content: sourceContent,
      });

      const translatedTitle = res.title || enSource.title;
      const translatedExcerpt = res.excerpt || enSource.excerpt;
      const translatedContent = res.content || sourceContent;
      const newSlug = slugify(translatedTitle) || `post-${Date.now()}`;

      setTranslations((prev) => ({
        ...prev,
        [currentLang]: {
          ...prev[currentLang],
          title: translatedTitle,
          slug: newSlug,
          excerpt: translatedExcerpt,
          content: translatedContent,
          seo: {
            ...prev[currentLang].seo,
            metaTitle: translatedTitle,
            metaDescription: translatedExcerpt,
            canonicalUrl: `https://${activeSite.domain}/blog/${newSlug}`,
          },
        },
      }));

      if (editor && translatedContent) {
        editor.commands.setContent(translatedContent);
      }
      showNotification(`AI Translation complete for ${currentLang.toUpperCase()}!`, 'success');
    } catch (err: unknown) {
      console.error('AI translation failed:', err);
      showNotification(err instanceof Error ? err.message : 'AI translation service unavailable', 'warning');
    } finally {
      setIsTranslating(false);
    }
  };

  // Live SEO Analysis (TRD Section 11)
  const seoResult = useMemo(() => {
    return analyzeSEO({
      title: activeTrans.title,
      slug: activeTrans.slug,
      content: activeTrans.content,
      seo: activeTrans.seo,
      featuredImage,
      featuredImageAlt,
    });
  }, [activeTrans, featuredImage, featuredImageAlt]);

  // Live Document Word Count, Character Count & Reading Time
  const docStats = useMemo(() => {
    const text = (activeTrans.content || '').replace(/<[^>]*>/g, ' ').trim();
    const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
    const chars = text.length;
    const readTime = Math.max(1, Math.ceil(words / 200));
    return { words, chars, readTime };
  }, [activeTrans.content]);

  const customSchemaValidation = useMemo(
    () => validateCustomSchema(activeTrans.seo.customSchema),
    [activeTrans.seo.customSchema]
  );

  // JSON-LD Schema Generator (TRD Section 11 & 12)
  const jsonLdSchema = useMemo(() => {
    if (!customSchemaValidation.isEmpty && customSchemaValidation.isValid && customSchemaValidation.formatted) {
      return customSchemaValidation.formatted;
    }
    return JSON.stringify(
      {
        '@context': 'https://schema.org',
        '@type': activeTrans.seo.schemaType || 'BlogPosting',
        headline: activeTrans.title || 'Untitled Post',
        description: activeTrans.seo.metaDescription || activeTrans.excerpt || 'Blog summary',
        image: [featuredImage || 'https://blogary.s3.ap-south-1.amazonaws.com/blogs/default-blog-cover.webp'],
        datePublished: existingBlog?.publishDate || new Date().toISOString(),
        dateModified: new Date().toISOString(),
        author: {
          '@type': 'Person',
          name: effectiveAuthorName || 'Staff Writer',
        },
        publisher: {
          '@type': 'Organization',
          name: activeSite.name,
          ...(activeSite.logoUrl ? {
            logo: {
              '@type': 'ImageObject',
              url: activeSite.logoUrl,
            },
          } : {}),
        },
        mainEntityOfPage: {
          '@type': 'WebPage',
          '@id': `https://${activeSite.domain}/blog/${activeTrans.slug || 'draft'}`,
        },
      },
      null,
      2
    );
  }, [activeTrans, customSchemaValidation, featuredImage, existingBlog, activeSite, effectiveAuthorName]);

  const copySchemaJson = () => {
    navigator.clipboard.writeText(jsonLdSchema);
    setCopiedSchema(true);
    setTimeout(() => setCopiedSchema(false), 2000);
  };

  // Unified handler to apply selected image (cover, avatar, or editor body)
  const handleApplySelectedMedia = (
    item: { cdnUrl: string; altText?: string },
    targetOverride?: 'editor' | 'cover' | 'avatar'
  ) => {
    const target = targetOverride || mediaPickerTarget;
    const finalUrl = resolveMediaUrl(item.cdnUrl);
    const alt = item.altText || activeTrans.title || 'Blog image';

    if (target === 'cover') {
      setFeaturedImage(item.cdnUrl);
      setFeaturedImageAlt(alt);
      showNotification('Featured cover image updated.', 'success');
    } else if (target === 'avatar') {
      setAuthorAvatar(item.cdnUrl);
      setHasUnsavedChanges(true);
      showNotification('Author photo / avatar updated.', 'success');
    } else {
      if (editor) {
        const ok = editor.chain().focus().setImage({ src: finalUrl, alt, title: alt }).run();
        if (!ok) {
          editor.commands.insertContent({
            type: 'image',
            attrs: { src: finalUrl, alt, title: alt },
          });
        }
        showNotification('Image inserted into article.', 'success');
      }
    }
    setMediaPickerOpen(false);
  };

  // Upload image file with automated WebP conversion
  const handleUploadWebpImage = async (file: File, targetOverride?: 'editor' | 'cover' | 'avatar') => {
    if (!file) return;

    // Guard: Reject files > 10MB before attempting any upload (server or canvas)
    const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
    if (file.size > MAX_FILE_SIZE_BYTES) {
      showNotification(`File is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Maximum allowed size is 10 MB.`, 'warning');
      return;
    }

    setUploadingImage(true);
    const cleanName = file.name.replace(/\.[^/.]+$/, '') + '.webp';
    const uploadSiteId = selectedWebsiteId || existingBlog?.websiteId || activeSite?.id || websites[0]?.id || '';
    const uploadSite = websites.find((w) => w.id === uploadSiteId) || websites[0];

    try {
      // Step 1: Attempt server-side WebP pipeline via backend
      const res = await apiClient.uploadMedia(file, uploadSiteId, cleanName);
      if (res && res.cdnUrl) {
        const newItem: MediaItem = {
          id: res.id || `med-${Date.now()}`,
          websiteId: uploadSiteId,
          fileName: res.fileName || cleanName,
          fileType: 'image/webp',
          fileSizeBytes: res.fileSizeBytes || file.size,
          s3Key: extractS3Key(res.s3Key || res.cdnUrl),
          cdnUrl: resolveMediaUrl(res.cdnUrl),
          altText: cleanName.replace(/[-_]/g, ' ').replace('.webp', ''),
          dimensions: res.dimensions || { width: 1200, height: 800 },
          uploadedBy: currentUser?.name || activeRole,
          createdAt: new Date().toISOString(),
        };
        addMediaItem(newItem);
        handleApplySelectedMedia(newItem, targetOverride);
        setUploadingImage(false);
        return;
      }
    } catch (err: any) {
      console.warn('Server media upload failed, converting to WebP on client canvas:', err);
    }

    // Step 2: Fallback to client-side HTML5 canvas WebP conversion
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new window.Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          const webpDataUrl = canvas.toDataURL('image/webp', 0.88);
          const head = 'data:image/webp;base64,';
          const sizeInBytes = Math.round((webpDataUrl.length - head.length) * 3 / 4);

          const now = new Date();
          const yyyy = now.getFullYear();
          const mm = String(now.getMonth() + 1).padStart(2, '0');

          const newItem: MediaItem = {
            id: `med-${Date.now()}`,
            websiteId: uploadSiteId,
            fileName: cleanName,
            fileType: 'image/webp',
            fileSizeBytes: sizeInBytes,
            s3Key: `blogs/${uploadSite?.s3Prefix || 'general'}/${yyyy}/${mm}/${cleanName}`,
            cdnUrl: webpDataUrl,
            altText: cleanName.replace(/[-_]/g, ' ').replace('.webp', ''),
            dimensions: { width: img.width, height: img.height },
            uploadedBy: currentUser?.name || activeRole,
            createdAt: new Date().toISOString(),
          };

          addMediaItem(newItem);
          handleApplySelectedMedia(newItem, targetOverride);
        }
        setUploadingImage(false);
      };
      img.onerror = () => {
        setUploadingImage(false);
        showNotification('Failed to process and convert image.', 'warning');
      };
      img.src = event.target?.result as string;
    };
    reader.onerror = () => {
      setUploadingImage(false);
      showNotification('Failed to read image file.', 'error');
    };
    reader.readAsDataURL(file);
  };

  const handleApplyCustomUrl = () => {
    if (!customImageUrl.trim()) {
      showNotification('Please enter a valid image URL', 'warning');
      return;
    }
    handleApplySelectedMedia({
      cdnUrl: customImageUrl.trim(),
      altText: customImageAlt.trim() || activeTrans.title || 'Blog image',
    });
    setCustomImageUrl('');
    setCustomImageAlt('');
  };

  const handleRestoreDraft = () => {
    if (!recoverableDraft?.draft) return;
    const d = recoverableDraft.draft;
    try {
      if (d.translations) {
        setTranslations(d.translations);
        const targetContent = d.translations[currentLang]?.content || '<p></p>';
        if (editor) {
          editor.commands.setContent(targetContent);
          editorSyncedContentRef.current = targetContent;
        }
      }
      if (d.featuredImage !== undefined) setFeaturedImage(d.featuredImage);
      if (d.featuredImageAlt !== undefined) setFeaturedImageAlt(d.featuredImageAlt);
      if (d.selectedCategories !== undefined) setSelectedCategories(d.selectedCategories);
      if (d.selectedTags !== undefined) setSelectedTags(d.selectedTags);
      if (d.authorMode !== undefined) setAuthorMode(d.authorMode);
      if (d.selectedAuthorId !== undefined) setSelectedAuthorId(d.selectedAuthorId);
      if (d.authorName !== undefined) setAuthorName(d.authorName);
      if (d.authorAvatar !== undefined) setAuthorAvatar(d.authorAvatar);
      setHasUnsavedChanges(true);
      setRecoverableDraft(null);
      showNotification('Local draft restored successfully!', 'info');
    } catch (err) {
      console.error('Failed restoring draft:', err);
      showNotification('Failed restoring local draft.', 'warning');
    }
  };

  const handleDiscardDraft = () => {
    try {
      localStorage.removeItem(draftStorageKey);
    } catch {}
    setRecoverableDraft(null);
    showNotification('Local draft discarded.', 'info');
  };

  // Save handler with TRD 301 Permanent Redirect Guard
  const handleSave = async () => {
    // 1. Validation: ensure primary title is provided
    const currentTrans = translations[currentLang];
    const enTrans = translations.en;
    const effectiveTitle = currentTrans?.title?.trim() || enTrans?.title?.trim();
    if (!effectiveTitle) {
      showNotification('Please enter an article title before saving.', 'warning');
      return;
    }

    const baseBlog = initialBlogRef.current || existingBlog;
    const targetSiteId = (selectedWebsiteId && selectedWebsiteId !== 'all')
      ? selectedWebsiteId
      : (baseBlog?.websiteId || websites[0]?.id || '');
    const isCurrentlyPublished = baseBlog?.status === 'Published' || status === 'Published';
    const isNewDraft = !baseBlog?.id || baseBlog.id.startsWith('new-') || baseBlog.id.startsWith('temp-') || baseBlog.id.startsWith('draft-');
    const id = isNewDraft ? `new-${Date.now()}` : baseBlog.id;

    // Ensure active editor HTML is synced into the active language translation
    const currentEditorHtml = editor ? editor.getHTML() : undefined;
    const cleanedTranslations = { ...translations };
    if (currentEditorHtml !== undefined && cleanedTranslations[currentLang]) {
      cleanedTranslations[currentLang] = {
        ...cleanedTranslations[currentLang],
        content: preserveEmptyParagraphs(currentEditorHtml),
      };
    }

    // Normalize empty paragraphs, canonical URLs, and strip <script> wrappers from customSchema across all authored translations
    for (const l of (['en', 'hi', 'fr', 'ar'] as LanguageCode[])) {
      if (cleanedTranslations[l]) {
        const sanitizedSchema = cleanedTranslations[l].seo?.customSchema
          ? sanitizeCustomSchemaInput(cleanedTranslations[l].seo.customSchema).cleaned
          : cleanedTranslations[l].seo?.customSchema;
        const sanitizedCanonical = cleanedTranslations[l].seo?.canonicalUrl
          ? sanitizeCanonicalUrlInput(cleanedTranslations[l].seo.canonicalUrl).cleaned.trim()
          : '';
        cleanedTranslations[l] = {
          ...cleanedTranslations[l],
          ...(cleanedTranslations[l].content
            ? { content: preserveEmptyParagraphs(cleanedTranslations[l].content) }
            : {}),
          seo: {
            ...cleanedTranslations[l].seo,
            canonicalUrl: sanitizedCanonical,
            customSchema: sanitizedSchema || '',
          },
        };
      }
    }

    // Ensure all authored translations have a valid slug
    for (const l of (['en', 'hi', 'fr', 'ar'] as LanguageCode[])) {
      if (cleanedTranslations[l]?.title && !cleanedTranslations[l]?.slug) {
        cleanedTranslations[l] = {
          ...cleanedTranslations[l],
          slug: slugify(cleanedTranslations[l].title),
        };
      }
    }

    // TRD Section 7: If published slug changed in ANY language, auto-record 301 permanent redirect
    if (isCurrentlyPublished && baseBlog?.translations) {
      for (const l of (['en', 'hi', 'fr', 'ar'] as LanguageCode[])) {
        const origSlug = baseBlog.translations[l]?.slug?.trim()?.replace(/^\/+|\/+$/g, '');
        const nextSlug = cleanedTranslations[l]?.slug?.trim()?.replace(/^\/+|\/+$/g, '');
        if (origSlug && nextSlug && origSlug !== nextSlug) {
          try {
            await addRedirect({
              id: `red-${Date.now()}-${l}`,
              websiteId: targetSiteId,
              fromSlug: origSlug,
              toSlug: nextSlug,
              statusCode: 301,
              hitCount: 0,
              createdAt: new Date().toISOString(),
            });
            showNotification(`301 Permanent Redirect created: /blog/${origSlug} → /blog/${nextSlug}`, 'success');
          } catch (e) {
            console.warn('Auto redirect creation error:', e);
          }
        }
      }
    }

    const isTeamMode = authorMode === 'user';
    const selectedTeamUser = isTeamMode 
      ? (users.find((u) => u.id === selectedAuthorId) || (currentUser?.id === selectedAuthorId ? currentUser : null))
      : null;
    
    const finalAuthorId = isTeamMode 
      ? (selectedTeamUser?.id || selectedAuthorId || currentUser?.id || 'usr-superadmin')
      : null;
      
    const finalAuthorName = isTeamMode
      ? (selectedTeamUser?.name || cleanCurrentName).replace(/\s*\([^)]*Admin[^)]*\)/gi, '').trim()
      : (authorName.trim() || cleanCurrentName);

    const isSachin = finalAuthorName.toLowerCase().includes('sachin');
    let finalAuthorAvatar = '';
    // Priority 1: explicitly set blog authorAvatar (via upload or media library)
    if (authorAvatar && !authorAvatar.includes('avatar-1.webp') && !authorAvatar.includes('avatar-default.webp')) {
      if (!authorAvatar.includes('usr-superadmin') || isSachin) {
        finalAuthorAvatar = authorAvatar;
      }
    } else if (isTeamMode && selectedTeamUser) {
      // Priority 2: team member's profile avatar
      if (selectedTeamUser.avatar && !selectedTeamUser.avatar.includes('avatar-1.webp') && !selectedTeamUser.avatar.includes('avatar-default.webp')) {
        const isSelectedSachin = (selectedTeamUser.name || '').toLowerCase().includes('sachin');
        if (!selectedTeamUser.avatar.includes('usr-superadmin') || isSelectedSachin) {
          finalAuthorAvatar = selectedTeamUser.avatar;
        }
      } else if (isSachin && currentUser?.avatar) {
        finalAuthorAvatar = currentUser.avatar;
      }
    }

    const newBlog: Blog = {
      id,
      websiteId: targetSiteId,
      authorId: finalAuthorId,
      authorName: finalAuthorName,
      authorAvatar: finalAuthorAvatar,
      featuredImage,
      featuredImageAlt,
      status,
      publishDate: publishDate || (status === 'Published' && !baseBlog?.publishDate ? new Date().toISOString() : baseBlog?.publishDate),
      scheduledAt: scheduledAt || undefined,
      publishedBy: status === 'Published' ? (currentUser?.name || `User (${activeRole})`) : baseBlog?.publishedBy,
      viewCount: baseBlog?.viewCount || 0,
      readTimeMinutes: Math.max(2, Math.round((editor?.getText().split(/\s+/).length || 200) / 180)),
      categoryIds: selectedCategories,
      tagIds: selectedTags,
      translations: cleanedTranslations,
      workflowLogs: baseBlog?.workflowLogs || [
        {
          id: `wl-${Date.now()}`,
          blogId: id,
          fromStatus: 'Draft',
          toStatus: status,
          changedBy: currentUser?.name || 'Current User',
          role: activeRole,
          notes: 'Blog created and saved in admin workspace.',
          timestamp: new Date().toISOString(),
        },
      ],
      createdAt: baseBlog?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setIsSaving(true);
    try {
      const saved = await saveBlog(newBlog);
      const savedBlogResult = (saved && (saved as Blog).id) ? (saved as Blog) : newBlog;
      initialBlogRef.current = savedBlogResult;
      try {
        sessionStorage.setItem(`jupsoft_editing_blog_${savedBlogResult.id}`, JSON.stringify(savedBlogResult));
      } catch {}
      setHasUnsavedChanges(false);
      try {
        localStorage.removeItem(draftStorageKey);
        sessionStorage.removeItem('blogary_is_editing');
      } catch {}
      showNotification(status === 'Published' ? 'Blog published successfully!' : 'Blog saved successfully!', 'success');
      router.push(resolveReturnBlogsUrl(targetSiteId));
    } catch (err: unknown) {
      console.warn('saveBlog error:', err);
      showNotification(err instanceof Error ? err.message : 'Error saving blog to database.', 'warning');
    } finally {
      setIsSaving(false);
    }
  };

  const resolveReturnBlogsUrl = useCallback((fallbackSiteId: string) => {
    const defaultUrl = `/blogs?site=${fallbackSiteId}`;
    try {
      const savedQs = sessionStorage.getItem('blogary_blogs_list_query');
      if (!savedQs) return defaultUrl;
      const params = new URLSearchParams(savedQs.startsWith('?') ? savedQs.slice(1) : savedQs);
      const savedSite = params.get('site');
      if (savedSite && savedSite !== 'all' && fallbackSiteId && savedSite !== fallbackSiteId) {
        return defaultUrl;
      }
      if (!savedSite && fallbackSiteId) {
        params.set('site', fallbackSiteId);
      }
      const nextQs = params.toString();
      return nextQs ? `/blogs?${nextQs}` : defaultUrl;
    } catch {
      return defaultUrl;
    }
  }, []);

  const [exitBlogsHref, setExitBlogsHref] = useState<string>(() => `/blogs?site=${selectedWebsiteId}`);

  useEffect(() => {
    setExitBlogsHref(resolveReturnBlogsUrl(selectedWebsiteId));
  }, [selectedWebsiteId, resolveReturnBlogsUrl]);

  const isRTL = currentLang === 'ar';

  // Instant Skeleton Feedback on cold direct URL navigation while backend payload is in-flight
  if (targetBlogId && isLoadingFullBlog && !existingBlog && !translations[currentLang]?.title) {
    return <BlogEditorSkeleton />;
  }

  return (
    <div className="h-full w-full flex flex-col bg-white dark:bg-[#070b14] relative overflow-hidden">
      {/* Studio Header Bar (48px) */}
      <header className="h-12 bg-white dark:bg-[#0c1322] border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 flex items-center justify-between shrink-0 gap-2 z-30">
        {/* Left: Back to blogs & website scope */}
        <div className="flex items-center gap-2 min-w-0 shrink">
          <Link
            href={exitBlogsHref}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
            title="Exit editor and return to blogs list"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Exit</span>
          </Link>
          <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 shrink-0" />
          <div
            className="flex items-center gap-1.5 bg-slate-100/90 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700/80 rounded-lg px-2.5 py-1 select-none"
            title={`Target Website: ${activeSite.name} (${activeSite.domain})`}
          >
            <Globe className="w-3.5 h-3.5 text-blue-500 shrink-0" />
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[130px] sm:max-w-[170px]">
              {activeSite.name}
            </span>
          </div>
        </div>

        {/* Center: Language Switcher Tabs & Autosave status */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center bg-slate-100 dark:bg-slate-800/90 p-0.5 rounded-lg border border-slate-200/80 dark:border-slate-700/60">
            {(['en', 'hi', 'fr', 'ar'] as LanguageCode[]).map((lang) => {
              const hasTitle = Boolean(translations[lang]?.title);
              const isActive = currentLang === lang;
              return (
                <button
                  key={lang}
                  onClick={() => handleLanguageTabClick(lang)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                    isActive
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs font-bold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>{lang.toUpperCase()}</span>
                  {hasTitle && (
                    <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-emerald-400'}`} />
                  )}
                </button>
              );
            })}
          </div>

          {currentLang !== 'en' && (
            <button
              type="button"
              onClick={handleAiTranslate}
              disabled={isTranslating}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900 transition-colors disabled:opacity-50 cursor-pointer shadow-2xs"
              title={`Translate English title and content to ${currentLang.toUpperCase()} with AI`}
            >
              <span className="hidden sm:inline">{isTranslating ? 'Translating...' : `Translate from EN`}</span>
            </button>
          )}

          <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400 font-mono pl-1">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isSaving
                  ? 'bg-amber-400 animate-pulse'
                  : hasUnsavedChanges
                  ? 'bg-amber-400'
                  : 'bg-emerald-500'
              }`}
            />
            {isSaving
              ? 'Saving...'
              : hasUnsavedChanges
              ? 'Unsaved changes'
              : lastSavedTime
              ? `Saved ${lastSavedTime}`
              : 'Saved'}
          </span>
        </div>

        {/* Right: Schedule, Status, Preview, Inspector toggle, Save/Publish */}
        <div className="flex items-center space-x-1.5 sm:space-x-2 shrink-0">
          {status === 'Scheduled' && (
            <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 text-xs text-purple-800 dark:text-purple-300">
              <Clock className="w-3 h-3 text-purple-600 dark:text-purple-400 shrink-0" />
              <input
                type="datetime-local"
                value={scheduledAt ? scheduledAt.substring(0, 16) : ''}
                onChange={(e) => setScheduledAt(e.target.value ? new Date(e.target.value).toISOString() : '')}
                className="bg-transparent text-[10px] font-mono focus:outline-none max-w-[125px]"
                title="Scheduled publication timestamp"
              />
            </div>
          )}

          {(status === 'Published' || publishDate) && (
            <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300" title="Publication / Backdate Date">
              <Calendar className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <input
                type="date"
                value={formattedPublishDate.inputVal}
                onClick={(e) => {
                  try {
                    (e.target as HTMLInputElement).showPicker?.();
                  } catch {}
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val) {
                    const [y, m, d] = val.split('-').map(Number);
                    const dateObj = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
                    setPublishDate(dateObj.toISOString());
                  } else {
                    setPublishDate('');
                  }
                  e.target.blur();
                }}
                className="bg-transparent text-[10px] font-mono font-medium focus:outline-none max-w-[105px] cursor-pointer"
              />
            </div>
          )}

          <select
            value={status}
            onChange={(e) => handleStatusChange(e.target.value as BlogStatus)}
            className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none cursor-pointer shrink-0"
          >
            {allowedStatuses.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer shadow-2xs shrink-0"
            title="Live Consumer Preview"
          >
            <Eye className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden sm:inline">Preview</span>
          </button>

          <button
            type="button"
            onClick={() => setInspectorOpen(!inspectorOpen)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer shadow-2xs shrink-0 ${
              inspectorOpen
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 border-slate-900 dark:border-white'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
            title="Toggle Settings & SEO Auditor Drawer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Settings &amp; SEO</span>
            <span className={`px-1.5 py-[1px] rounded-full text-[9px] font-bold ${
              seoResult.score >= 80 ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
            }`}>
              {seoResult.score}
            </span>
          </button>

          <button
            onClick={handleSave}
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Save className={`w-3.5 h-3.5 ${isSaving ? 'animate-spin' : ''}`} />
            <span>{isSaving ? 'Saving...' : status === 'Published' ? 'Publish Article' : 'Save Draft'}</span>
          </button>
        </div>
      </header>

      {/* Recoverable Unsaved Draft Banner */}
      {recoverableDraft && (
        <div className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800/80 px-4 py-2.5 flex items-center justify-between gap-3 text-xs z-20 shrink-0">
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              <strong>Unsaved local draft found</strong> from {new Date(recoverableDraft.savedAt).toLocaleString()}. Would you like to restore your work?
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRestoreDraft}
              className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white font-medium shadow-2xs transition-colors cursor-pointer"
            >
              Restore Draft
            </button>
            <button
              type="button"
              onClick={handleDiscardDraft}
              className="px-2.5 py-1 rounded bg-amber-100 hover:bg-amber-200 dark:bg-amber-900/40 dark:hover:bg-amber-900/80 text-amber-900 dark:text-amber-100 transition-colors cursor-pointer"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {/* Soft Session Expiry Banner (Protects Writer Content) */}
      {sessionExpiredWarning && (
        <div className="bg-rose-50 dark:bg-rose-950/70 border-b border-rose-200 dark:border-rose-800 px-4 py-2.5 flex items-center justify-between gap-3 text-xs z-20 shrink-0">
          <div className="flex items-center gap-2 text-rose-800 dark:text-rose-200">
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <span>
              <strong>Session expired or connection lost.</strong> Your draft has been secured safely in your local browser storage. Please authenticate in a new tab, then return here to save.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href="/login"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white font-medium shadow-2xs transition-colors cursor-pointer"
            >
              Open Login <ExternalLink className="w-3 h-3" />
            </a>
            <button
              type="button"
              onClick={() => setSessionExpiredWarning(false)}
              className="p-1 text-rose-600 dark:text-rose-400 hover:text-rose-900 dark:hover:text-white"
              title="Dismiss warning"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Studio Area — flex-col so toolbar is on top, content scrolls below */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">

        {/* ===== TRUE STICKY TOOLBAR — lives OUTSIDE scrollable main, never scrolls away ===== */}
        {editor && (
          <div className="shrink-0 z-30 bg-white dark:bg-[#0f172a] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 shadow-sm">
                {/* Left: Complete Professional Toolbar Controls */}
                <div className="flex flex-wrap items-center gap-1">
                  {/* Style / Heading Group */}
                  <div className="flex items-center bg-slate-100 dark:bg-slate-800/80 p-0.5 rounded-lg border border-slate-200/60 dark:border-slate-700/60">
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={handleFormatParagraph}
                      className={`px-2 py-1 rounded text-xs font-semibold transition-colors cursor-pointer ${
                        editor.isActive('paragraph') ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs font-bold' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                      title="Paragraph"
                    >
                      Paragraph
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleFormatHeading(1)}
                      className={`px-2 py-1 rounded text-xs font-semibold transition-colors cursor-pointer ${
                        editor.isActive('heading', { level: 1 }) ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs font-bold' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                      title="Heading 1"
                    >
                      H1
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleFormatHeading(2)}
                      className={`px-2 py-1 rounded text-xs font-semibold transition-colors cursor-pointer ${
                        editor.isActive('heading', { level: 2 }) ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs font-bold' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                      title="Heading 2"
                    >
                      H2
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleFormatHeading(3)}
                      className={`px-2 py-1 rounded text-xs font-semibold transition-colors cursor-pointer ${
                        editor.isActive('heading', { level: 3 }) ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs font-bold' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                      title="Heading 3"
                    >
                      H3
                    </button>
                  </div>

                  <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-1 hidden sm:block" />

                  {/* Inline Text Marks Group */}
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => editor.chain().focus().toggleBold().run()}
                      className={`p-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                        editor.isActive('bold') ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Bold (Ctrl+B)"
                    >
                      <Bold className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => editor.chain().focus().toggleItalic().run()}
                      className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                        editor.isActive('italic') ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Italic (Ctrl+I)"
                    >
                      <Italic className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => editor.chain().focus().toggleUnderline().run()}
                      className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                        editor.isActive('underline') ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Underline (Ctrl+U)"
                    >
                      <UnderlineIcon className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => editor.chain().focus().toggleStrike().run()}
                      className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                        editor.isActive('strike') ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Strikethrough"
                    >
                      <Strikethrough className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => editor.chain().focus().toggleHighlight({ color: '#fef08a' }).run()}
                      className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                        editor.isActive('highlight') ? 'bg-amber-300 text-slate-900 shadow-2xs font-semibold' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Highlight Marker"
                    >
                      <Highlighter className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => editor.chain().focus().toggleCode().run()}
                      className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                        editor.isActive('code') ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Inline Code"
                    >
                      <Code className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-1 hidden sm:block" />

                  {/* Text Alignment Group */}
                  <div className="hidden sm:flex items-center gap-0.5">
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleSplitHardBreaksBeforeBlock(() => editor.chain().focus().setTextAlign('left').run())}
                      className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                        editor.isActive({ textAlign: 'left' }) ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Align Left"
                    >
                      <AlignLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleSplitHardBreaksBeforeBlock(() => editor.chain().focus().setTextAlign('center').run())}
                      className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                        editor.isActive({ textAlign: 'center' }) ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Align Center"
                    >
                      <AlignCenter className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleSplitHardBreaksBeforeBlock(() => editor.chain().focus().setTextAlign('right').run())}
                      className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                        editor.isActive({ textAlign: 'right' }) ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Align Right"
                    >
                      <AlignRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleSplitHardBreaksBeforeBlock(() => editor.chain().focus().setTextAlign('justify').run())}
                      className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                        editor.isActive({ textAlign: 'justify' }) ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Justify"
                    >
                      <AlignJustify className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-1 hidden sm:block" />

                  {/* Lists & Blocks Group */}
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleSplitHardBreaksBeforeBlock(() => editor.chain().focus().toggleBulletList().run())}
                      className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                        editor.isActive('bulletList') ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Bullet List"
                    >
                      <List className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleSplitHardBreaksBeforeBlock(() => editor.chain().focus().toggleOrderedList().run())}
                      className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                        editor.isActive('orderedList') ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Numbered List"
                    >
                      <ListOrdered className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleSplitHardBreaksBeforeBlock(() => editor.chain().focus().toggleBlockquote().run())}
                      className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                        editor.isActive('blockquote') ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Blockquote"
                    >
                      <Quote className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleSplitHardBreaksBeforeBlock(() => editor.chain().focus().toggleCodeBlock().run())}
                      className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                        editor.isActive('codeBlock') ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Preformatted Code Block"
                    >
                      <FileCode className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => editor.chain().focus().setHorizontalRule().run()}
                      className="p-1.5 rounded-md text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title="Horizontal Divider"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-1" />

                  {/* Premium Link, Media, Table & Box Actions */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={handleOpenLinkModal}
                      title={editor.isActive('link') ? 'Edit Link (Ctrl+K)' : 'Insert Link (Ctrl+K)'}
                      className={`px-2 py-1 rounded-md text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs ${
                        editor.isActive('link')
                          ? 'bg-blue-600 text-white shadow-blue-500/20'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span className="hidden md:inline">{editor.isActive('link') ? 'Edit Link' : 'Link'}</span>
                    </button>

                    {editor.isActive('link') && (
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={handleRemoveLink}
                        title="Unlink"
                        className="p-1.5 rounded-md text-xs text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleOpenMediaPicker('editor')}
                      className="px-2.5 py-1 rounded-md text-xs font-semibold bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/80 transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
                      title="Insert WebP Image (Upload or Media Library)"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>Image</span>
                      <span className="text-[10px] px-1 py-[1px] rounded bg-blue-200/60 dark:bg-blue-800/60 font-mono">WebP</span>
                    </button>

                    {/* Table Button & Dropdown */}
                    <div className="relative">
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          if (!editor.isActive('table')) {
                            editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
                          } else {
                            setTableDropdownOpen((prev) => !prev);
                          }
                        }}
                        className={`table-menu-trigger px-2 py-1 rounded-md text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs ${
                          editor.isActive('table')
                            ? 'bg-blue-600 text-white shadow-blue-500/20'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700'
                        }`}
                        title={editor.isActive('table') ? 'Table Controls' : 'Insert 3x3 Table'}
                      >
                        <TableIcon className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Table</span>
                        {editor.isActive('table') && <ChevronDown className="w-3 h-3 opacity-70" />}
                      </button>

                      {/* Table Context Dropdown */}
                      {editor.isActive('table') && tableDropdownOpen && (
                        <div
                          className="table-menu-dropdown absolute top-full left-0 mt-1.5 w-52 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl py-1 z-50 text-xs text-slate-700 dark:text-slate-200"
                          onMouseDown={(e) => e.preventDefault()}
                        >
                          <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Rows</div>
                          <button
                            type="button"
                            onClick={() => { editor.chain().focus().addRowBefore().run(); setTableDropdownOpen(false); }}
                            className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                          >
                            <Plus className="w-3 h-3 text-emerald-500" /> Insert Row Above
                          </button>
                          <button
                            type="button"
                            onClick={() => { editor.chain().focus().addRowAfter().run(); setTableDropdownOpen(false); }}
                            className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                          >
                            <Plus className="w-3 h-3 text-emerald-500" /> Insert Row Below
                          </button>
                          <button
                            type="button"
                            onClick={() => { editor.chain().focus().deleteRow().run(); setTableDropdownOpen(false); }}
                            className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" /> Delete Row
                          </button>

                          <div className="border-t border-slate-100 dark:border-slate-800 my-1" />
                          <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Columns</div>
                          <button
                            type="button"
                            onClick={() => { editor.chain().focus().addColumnBefore().run(); setTableDropdownOpen(false); }}
                            className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                          >
                            <Plus className="w-3 h-3 text-emerald-500" /> Insert Col Left
                          </button>
                          <button
                            type="button"
                            onClick={() => { editor.chain().focus().addColumnAfter().run(); setTableDropdownOpen(false); }}
                            className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                          >
                            <Plus className="w-3 h-3 text-emerald-500" /> Insert Col Right
                          </button>
                          <button
                            type="button"
                            onClick={() => { editor.chain().focus().deleteColumn().run(); setTableDropdownOpen(false); }}
                            className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" /> Delete Col
                          </button>

                          <div className="border-t border-slate-100 dark:border-slate-800 my-1" />
                          <button
                            type="button"
                            onClick={() => { editor.chain().focus().mergeOrSplit().run(); setTableDropdownOpen(false); }}
                            className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                          >
                            <Columns className="w-3 h-3 text-blue-500" /> Merge / Split Cell
                          </button>

                          <div className="border-t border-slate-100 dark:border-slate-800 my-1" />
                          <button
                            type="button"
                            onClick={() => { editor.chain().focus().deleteTable().run(); setTableDropdownOpen(false); }}
                            className="w-full text-left px-3 py-1.5 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 text-rose-600 font-semibold cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" /> Delete Entire Table
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Quick Row/Col Adders when inside Table */}
                    {editor.isActive('table') && (
                      <div className="hidden lg:flex items-center gap-0.5">
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => editor.chain().focus().addRowAfter().run()}
                          className="px-1.5 py-1 rounded text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                          title="Add Row Below"
                        >
                          + Row
                        </button>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => editor.chain().focus().addColumnAfter().run()}
                          className="px-1.5 py-1 rounded text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                          title="Add Column Right"
                        >
                          + Col
                        </button>
                      </div>
                    )}

                    {/* Callout / Box Dropdown */}
                    <div className="relative">
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setBoxDropdownOpen((prev) => !prev)}
                        className={`box-menu-trigger px-2 py-1 rounded-md text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs ${
                          editor.isActive('calloutBox')
                            ? 'bg-blue-600 text-white shadow-blue-500/20'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700'
                        }`}
                        title="Insert or Convert Callout Box"
                      >
                        <BoxIcon className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Box</span>
                        <ChevronDown className="w-3 h-3 opacity-70" />
                      </button>

                      {boxDropdownOpen && (
                        <div
                          className="box-menu-dropdown absolute top-full left-0 mt-1.5 w-48 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl py-1 z-50 text-xs text-slate-700 dark:text-slate-200"
                          onMouseDown={(e) => e.preventDefault()}
                        >
                          <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Callout Styles</div>
                          <button
                            type="button"
                            onClick={() => {
                              editor.chain().focus().toggleCalloutBox({ type: 'info' }).run();
                              setBoxDropdownOpen(false);
                            }}
                            className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                          >
                            <span className="w-2.5 h-2.5 rounded-full bg-blue-500 shrink-0" />
                            <span>Info Box (Blue)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              editor.chain().focus().toggleCalloutBox({ type: 'warning' }).run();
                              setBoxDropdownOpen(false);
                            }}
                            className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                          >
                            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
                            <span>Warning (Amber)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              editor.chain().focus().toggleCalloutBox({ type: 'success' }).run();
                              setBoxDropdownOpen(false);
                            }}
                            className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                          >
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                            <span>Success (Green)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              editor.chain().focus().toggleCalloutBox({ type: 'neutral' }).run();
                              setBoxDropdownOpen(false);
                            }}
                            className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                          >
                            <span className="w-2.5 h-2.5 rounded-full bg-slate-500 shrink-0" />
                            <span>Neutral Card</span>
                          </button>

                          {editor.isActive('calloutBox') && (
                            <>
                              <div className="border-t border-slate-100 dark:border-slate-800 my-1" />
                              <button
                                type="button"
                                onClick={() => {
                                  editor.chain().focus().unsetCalloutBox().run();
                                  setBoxDropdownOpen(false);
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 text-rose-600 font-semibold cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" /> Remove Box Wrapper
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-1 hidden md:block" />

                  {/* Clear Format & History */}
                  <div className="hidden md:flex items-center gap-0.5">
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => editor.chain().focus().clearNodes().unsetAllMarks().run()}
                      className="p-1.5 rounded-md text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title="Clear Formatting"
                    >
                      <RemoveFormatting className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => editor.chain().focus().undo().run()}
                      className="p-1.5 rounded-md text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title="Undo (Ctrl+Z)"
                    >
                      <Undo className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => editor.chain().focus().redo().run()}
                      className="p-1.5 rounded-md text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title="Redo (Ctrl+Y)"
                    >
                      <Redo className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Right: Real-time Word & Reading Time Counter */}
                <div className="hidden lg:flex items-center gap-2.5 text-xs text-slate-400 font-medium select-none shrink-0">
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3 text-slate-400" />
                    {docStats.readTime} min read
                  </span>
                  <span>·</span>
                  <span>{docStats.words} words</span>
                </div>
              </div>
            )}

        {/* Content Row: scrollable canvas + inspector side by side */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Modern Elevated Document Studio Canvas */}
          <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-slate-100/75 dark:bg-[#070b14] py-6 sm:py-10 px-3 sm:px-8 flex justify-center items-start focus:outline-none" tabIndex={-1}>
            {/* Elevated Document Sheet (Paper Canvas) */}
            <div className="w-full max-w-6xl xl:max-w-7xl bg-white dark:bg-[#0f172a] border border-slate-200/90 dark:border-slate-800 rounded-2xl shadow-sm min-h-[88vh] flex flex-col transition-all mb-12">

              {/* Document Sheet Body */}
            <div className="p-6 sm:p-12 space-y-6 flex-1 flex flex-col">
              {/* Published Slug 301 Warning Notice (TRD Section 7) */}
              {status === 'Published' && (
                <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl p-3 flex items-center space-x-3 text-xs text-amber-800 dark:text-amber-300 shadow-2xs">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    <strong>SEO Continuity:</strong> Blog is published. Modifying the slug will automatically establish a 301 Permanent Redirect.
                  </span>
                </div>
              )}

              {/* Featured Cover Photo */}
              {featuredImage ? (
                <div className="relative group rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 aspect-21/9 max-h-[380px] shadow-xs">
                  <img
                    src={resolveMediaUrl(featuredImage)}
                    alt={featuredImageAlt || 'Cover'}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute bottom-3 right-3 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity z-10 bg-slate-900/70 p-1.5 rounded-xl backdrop-blur-xs shadow-lg">
                    <button
                      type="button"
                      onClick={() => handleOpenMediaPicker('cover')}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-900 text-xs font-semibold shadow-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <ImageIcon className="w-3.5 h-3.5" /> Change Cover
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFeaturedImage('');
                        setFeaturedImageAlt('');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <X className="w-3.5 h-3.5" /> Remove
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => handleOpenMediaPicker('cover')}
                    className="group inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-400 bg-white dark:bg-slate-850 hover:bg-blue-50/40 dark:hover:bg-blue-950/20 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-blue-600 transition-all cursor-pointer shadow-2xs"
                  >
                    <div className="w-5 h-5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                      <ImageIcon className="w-3 h-3" />
                    </div>
                    <span>Add Cover Photo</span>
                    <span className="text-[10px] text-slate-400 font-mono font-normal hidden sm:inline">• 1200×630 WebP (SEO &amp; Discover)</span>
                  </button>

                  <div className="text-[11px] text-slate-400 select-none font-medium flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-slate-400" />
                    <span className="font-semibold text-slate-500 dark:text-slate-400">{activeSite.name}</span>
                  </div>
                </div>
              )}

              {/* Title & Live Metadata Byline */}
              <div className="space-y-3">
                <input
                  type="text"
                  placeholder={
                    currentLang === 'hi' ? 'यहाँ लेख का मुख्य शीर्षक लिखें...' :
                    currentLang === 'fr' ? 'Titre principal de l\'article...' :
                    currentLang === 'ar' ? 'عنوان المقال الرئيسي...' :
                    'Enter article title...'
                  }
                  value={activeTrans.title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  dir={isRTL ? 'rtl' : 'ltr'}
                  className="w-full bg-transparent text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight text-slate-900 dark:text-white placeholder:text-slate-300 dark:placeholder:text-slate-600 focus:outline-none border-none leading-[1.18] font-sans py-1"
                />

                {/* Editorial Byline Strip: Permalink + Category + Tags */}
                <div className="flex flex-wrap items-center gap-y-2 gap-x-3 text-xs text-slate-500 dark:text-slate-400 py-2.5 px-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 shadow-2xs">
                  {/* Permalink section */}
                  <div className="flex items-center gap-1.5 shrink-0 bg-white dark:bg-slate-800/90 px-2.5 py-1 rounded-lg border border-slate-200/80 dark:border-slate-700/80">
                    <Globe className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                    <span className="text-slate-400 font-mono text-[11px] select-none">/blog/</span>
                    <input
                      type="text"
                      value={activeTrans.slug}
                      onChange={(e) => updateActiveTransField('slug', slugify(e.target.value))}
                      placeholder="url-ending-slug"
                      className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400 bg-transparent focus:outline-none max-w-[140px] sm:max-w-[180px]"
                      title="Custom URL ending (slug)"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(`https://${activeSite.domain}/blog/${activeTrans.slug}`);
                        showNotification('Live permalink copied to clipboard!', 'success');
                      }}
                      className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer ml-0.5"
                      title="Copy full article URL"
                      aria-label="Copy full article URL"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                  </div>

                  <span className="hidden sm:inline text-slate-300 dark:text-slate-700 select-none">•</span>

                  {/* Category Pills */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <TagIcon className="w-3 h-3 text-slate-400 shrink-0" />
                    {selectedCategories.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          handleInspectorTabClick('metadata');
                          setInspectorOpen(true);
                        }}
                        className="text-[11px] font-medium text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 bg-white dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-200/80 dark:border-slate-700/80 hover:border-blue-300 transition-colors cursor-pointer shadow-2xs"
                      >
                        + Category
                      </button>
                    ) : (
                      selectedCategories.map((catId) => {
                        const cat = siteCategories.find((c) => c.id === catId);
                        if (!cat) return null;
                        return (
                          <span
                            key={cat.id}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 px-2.5 py-1 rounded-lg border border-blue-200/80 dark:border-blue-900/60 shadow-2xs"
                          >
                            <span>{cat.name}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedCategories((prev) =>
                                  toggleCategorySelection(prev, cat, false, siteCategories)
                                )
                              }
                              className="text-blue-400 hover:text-rose-500 cursor-pointer ml-0.5"
                              title="Remove category"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </span>
                        );
                      })
                    )}
                    {selectedCategories.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          handleInspectorTabClick('metadata');
                          setInspectorOpen(true);
                        }}
                        className="p-1 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                        title="Add more categories"
                      >
                        +
                      </button>
                    )}
                  </div>

                  <span className="hidden sm:inline text-slate-300 dark:text-slate-700 select-none">•</span>

                  {/* Tag Pills */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {selectedTags.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          handleInspectorTabClick('metadata');
                          setInspectorOpen(true);
                        }}
                        className="text-[11px] font-medium text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer hover:underline px-1"
                      >
                        + Add tags
                      </button>
                    ) : (
                      selectedTags.map((tagId) => {
                        const tag = siteTags.find((t) => t.id === tagId);
                        if (!tag) return null;
                        return (
                          <span
                            key={tag.id}
                            className="inline-flex items-center gap-1 text-[10px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700"
                          >
                            <span>#{tag.name}</span>
                            <button
                              type="button"
                              onClick={() => setSelectedTags(selectedTags.filter((id) => id !== tag.id))}
                              className="text-slate-400 hover:text-rose-500 cursor-pointer ml-0.5"
                              title="Remove tag"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </span>
                        );
                      })
                    )}
                    {selectedTags.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          handleInspectorTabClick('metadata');
                          setInspectorOpen(true);
                        }}
                        className="p-1 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                        title="Manage tags"
                      >
                        +
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Lead Summary / Abstract (Article Subtitle & SERP Deck) */}
              <div className="relative pl-4 border-l-2 border-slate-200 dark:border-slate-700 focus-within:border-blue-500 transition-colors">
                <textarea
                  placeholder="Write a short subtitle or excerpt for search previews and social shares..."
                  value={activeTrans.excerpt}
                  onChange={(e) => updateActiveTransField('excerpt', e.target.value)}
                  rows={2}
                  dir={isRTL ? 'rtl' : 'ltr'}
                  className="w-full bg-transparent text-sm sm:text-base text-slate-600 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none leading-relaxed resize-none italic transition-colors border-none p-0"
                />
                <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
                  <span className="font-mono text-[10px] text-slate-400">Subtitle &amp; Google Search Preview</span>
                  <span className={`font-mono text-[10px] ${activeTrans.excerpt.length > 160 ? 'text-amber-500 font-semibold' : 'text-slate-400'}`}>
                    {activeTrans.excerpt.length}/160 chars {activeTrans.excerpt.length > 160 ? '(Optimal: ≤160)' : ''}
                  </span>
                </div>
              </div>

              {/* Tiptap Rich-Text Writing Canvas */}
              <div dir={isRTL ? 'rtl' : 'ltr'} className="flex-1 min-h-[450px] text-slate-900 dark:text-slate-100 pt-2">
                {isLoadingFullBlog && (!translations[currentLang]?.content || translations[currentLang]?.content === '<p></p>') ? (
                  <div className="space-y-4 pt-2 animate-pulse min-h-[420px] select-none pointer-events-none">
                    <div className="h-4 w-full rounded bg-slate-200/90 dark:bg-slate-800/90" />
                    <div className="h-4 w-11/12 rounded bg-slate-200/90 dark:bg-slate-800/90" />
                    <div className="h-4 w-5/6 rounded bg-slate-200/90 dark:bg-slate-800/90" />
                    <div className="h-4 w-3/4 rounded bg-slate-200/90 dark:bg-slate-800/90" />
                    <div className="pt-6 pb-2">
                      <div className="h-7 w-2/5 rounded-lg bg-slate-200 dark:bg-slate-800" />
                    </div>
                    <div className="h-4 w-full rounded bg-slate-200/90 dark:bg-slate-800/90" />
                    <div className="h-4 w-10/12 rounded bg-slate-200/90 dark:bg-slate-800/90" />
                    <div className="h-4 w-4/5 rounded bg-slate-200/90 dark:bg-slate-800/90" />
                    <div className="h-4 w-2/3 rounded bg-slate-200/90 dark:bg-slate-800/90" />
                  </div>
                ) : (
                  <EditorContent
                    editor={editor}
                    className="tiptap prose prose-slate dark:prose-invert max-w-none text-base sm:text-lg leading-relaxed focus:outline-none min-h-[420px] [&_.ProseMirror]:outline-none [&_.ProseMirror]:focus:outline-none [&_.ProseMirror]:ring-0 [&_.ProseMirror]:border-none [&_.ProseMirror-focused]:outline-none [&_*]:outline-none"
                  />
                )}
              </div>
            </div>

            {/* Document Bottom Status & Health Bar */}
            <div className="px-6 sm:px-12 py-3 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/60 dark:bg-[#0b1120] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 shrink-0 rounded-b-2xl">
              <div className="flex items-center gap-4">
                <span className="flex items-center gap-1.5 font-medium">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  {docStats.readTime} min read
                </span>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <span className="flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-slate-400" />
                  {docStats.words} words ({docStats.chars} characters)
                </span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    handleInspectorTabClick('seo');
                    setInspectorOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-blue-400 shadow-2xs"
                  title="Open SEO & Settings Audit"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  <span>SEO Score:</span>
                  <span className={seoResult.score >= 80 ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-amber-600 dark:text-amber-400 font-bold'}>
                    {seoResult.score}/100
                  </span>
                </button>
              </div>
            </div>
            </div>
          </main>
        </div>{/* end Content Row */}

        {/* Right: Slide-Over Inspector Drawer */}
        <aside
          className={`fixed top-[92px] bottom-0 right-0 w-96 bg-white dark:bg-[#0c1322] border-l border-slate-200 dark:border-slate-800 z-40 shadow-2xl flex flex-col transition-transform duration-300 ease-in-out text-xs ${
            inspectorOpen ? 'translate-x-0' : 'translate-x-full pointer-events-none'
          }`}
        >
          {/* Drawer Top Header */}
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0 bg-slate-50 dark:bg-[#0a0f1d]">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
              <span className="font-bold text-xs text-slate-900 dark:text-white">Settings &amp; SEO Auditor</span>
            </div>
            <button
              type="button"
              onClick={() => setInspectorOpen(false)}
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              title="Close Panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {/* Tabs header - URL bound */}
          <div className="flex border-b border-slate-200 dark:border-slate-800 p-1 gap-1 bg-slate-50 dark:bg-[#0a0f1d]">
            <button
              onClick={() => handleInspectorTabClick('seo')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                activeInspectorTab === 'seo'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs border border-slate-200 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <CheckCircle2 className="w-3 h-3" />
              <span>SEO</span>
              <span className={`px-1.5 py-[1px] rounded-full text-[9px] font-bold ${
                seoResult.score >= 80 ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
              }`}>
                {seoResult.score}
              </span>
            </button>
            <button
              onClick={() => handleInspectorTabClick('social')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                activeInspectorTab === 'social'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs border border-slate-200 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Share2 className="w-3 h-3" />
              <span>Social</span>
            </button>
            <button
              onClick={() => handleInspectorTabClick('metadata')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                activeInspectorTab === 'metadata'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs border border-slate-200 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <TagIcon className="w-3 h-3" />
              <span>Meta</span>
            </button>
            <button
              onClick={() => handleInspectorTabClick('media')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                activeInspectorTab === 'media'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs border border-slate-200 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ImageIcon className="w-3 h-3" />
              <span>Cover</span>
            </button>
          </div>

          {/* Inspector Content */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3.5">
            {/* TAB 1: SEO AUDITOR & SCHEMA */}
            {activeInspectorTab === 'seo' && (
              <div className="space-y-3.5">
                {/* Score Gauge Card */}
                <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-slate-700 dark:text-slate-300">SEO Health Score</span>
                    <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                      seoResult.score >= 80 ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800' :
                      seoResult.score >= 50 ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800' :
                      'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                    }`}>
                      {seoResult.score}/100 · {seoResult.status === 'good' ? 'Optimized' : seoResult.status === 'average' ? 'Moderate' : 'Needs Work'}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${seoResult.score}%` }}
                      className={`h-full rounded-full transition-all duration-300 ${
                        seoResult.score >= 80 ? 'bg-emerald-500' :
                        seoResult.score >= 50 ? 'bg-amber-500' : 'bg-rose-500'
                      }`}
                    />
                  </div>
                </div>

                {/* Focus Keyword Input */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Target Focus Keyword
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. technology, enterprise"
                    value={activeTrans.seo.focusKeyword}
                    onChange={(e) => updateActiveSeoField('focusKeyword', e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-slate-400"
                  />
                </div>

                {/* Robots Directive Selector (TRD Sec 11) */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Robots Directive (Crawler Control)
                  </label>
                  <select
                    value={activeTrans.seo.robots || 'index, follow'}
                    onChange={(e) => updateActiveSeoField('robots', e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-mono focus:outline-none cursor-pointer"
                  >
                    <option value="index, follow">index, follow (Default - Live Production)</option>
                    <option value="noindex, follow">noindex, follow (Staging / Duplicate)</option>
                    <option value="noindex, nofollow">noindex, nofollow (Private Draft)</option>
                    <option value="index, nofollow">index, nofollow (Do Not Pass Equity)</option>
                  </select>
                </div>

                {/* Meta Keywords Input (TRD Sec 11) */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Meta Keywords (Comma separated)
                  </label>
                  <input
                    type="text"
                    placeholder="insights, guide, trends, news, technology"
                    value={activeTrans.seo.metaKeywords || ''}
                    onChange={(e) => updateActiveSeoField('metaKeywords', e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:border-slate-400"
                  />
                </div>

                {/* Canonical URL */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Canonical URL
                  </label>
                  <input
                    type="text"
                    value={activeTrans.seo.canonicalUrl}
                    onChange={(e) => {
                      const { cleaned, strippedLinkTag } = sanitizeCanonicalUrlInput(e.target.value);
                      updateActiveSeoField('canonicalUrl', cleaned);
                      if (strippedLinkTag) {
                        showNotification('Extracted canonical URL from <link> tag.', 'info');
                      }
                    }}
                    onBlur={(e) => {
                      const trimmed = e.target.value.trim();
                      if (trimmed !== e.target.value) {
                        updateActiveSeoField('canonicalUrl', trimmed);
                      }
                    }}
                    placeholder="https://..."
                    className={`w-full bg-slate-50 dark:bg-slate-900 border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-mono focus:outline-none ${
                      !isValidCanonicalUrl(activeTrans.seo.canonicalUrl)
                        ? 'border-rose-400 dark:border-rose-700 focus:border-rose-500'
                        : 'border-slate-200 dark:border-slate-800 focus:border-slate-400'
                    }`}
                  />
                  {!isValidCanonicalUrl(activeTrans.seo.canonicalUrl) && (
                    <p className="text-[10px] text-rose-500">
                      Canonical URL must be a valid http:// or https:// URL.
                    </p>
                  )}
                </div>

                {/* Schema Type Selector & Custom JSON-LD */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Schema.org Type
                  </label>
                  <select
                    value={activeTrans.seo.schemaType || 'BlogPosting'}
                    onChange={(e) => updateActiveSeoField('schemaType', e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-400 cursor-pointer"
                  >
                    <option value="BlogPosting">BlogPosting (Default)</option>
                    <option value="Article">Article</option>
                    <option value="NewsArticle">NewsArticle</option>
                    <option value="TechArticle">TechArticle</option>
                    <option value="HowTo">HowTo (Guide/Tutorial)</option>
                    <option value="FAQPage">FAQPage (Q&A)</option>
                    <option value="Course">Course (Educational)</option>
                    <option value="Review">Review</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Custom Schema JSON-LD (Optional Override)
                    </label>
                    {!customSchemaValidation.isEmpty && customSchemaValidation.isValid && customSchemaValidation.formatted && (
                      <button
                        type="button"
                        onClick={() => updateActiveSeoField('customSchema', customSchemaValidation.formatted || '')}
                        className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        Format JSON
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={3}
                    value={activeTrans.seo.customSchema || ''}
                    onChange={(e) => {
                      const { cleaned, strippedScriptTags } = sanitizeCustomSchemaInput(e.target.value);
                      updateActiveSeoField('customSchema', cleaned);
                      if (strippedScriptTags) {
                        showNotification('Removed <script> wrapper tags — pure JSON-LD kept.', 'info');
                      }
                    }}
                    placeholder='{"@context":"https://schema.org","@type":"FAQPage",...}'
                    className={`w-full bg-slate-50 dark:bg-slate-900 border rounded-lg p-2 text-[11px] text-slate-900 dark:text-slate-100 font-mono focus:outline-none resize-y ${
                      !customSchemaValidation.isEmpty && !customSchemaValidation.isValid
                        ? 'border-rose-400 dark:border-rose-700 focus:border-rose-500'
                        : 'border-slate-200 dark:border-slate-800 focus:border-slate-400'
                    }`}
                  />
                  {customSchemaValidation.isEmpty ? (
                    <p className="text-[10px] text-slate-400 dark:text-slate-500">
                      Paste raw JSON only (no &lt;script&gt; tags). Leave blank to auto-generate schema.
                    </p>
                  ) : customSchemaValidation.isValid ? (
                    <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      <span>Valid JSON-LD — ready for search engines.</span>
                    </p>
                  ) : (
                    <p className="text-[10px] text-rose-600 dark:text-rose-400 font-medium flex items-start gap-1">
                      <AlertCircle className="w-3 h-3 shrink-0 mt-0.5" />
                      <span>Invalid JSON ({customSchemaValidation.error}). Auto-schema will be served until fixed.</span>
                    </p>
                  )}
                </div>

                {/* JSON-LD Schema Collapsible Accordion (TRD Sec 11 & 12) */}
                <details className="group border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <summary className="px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 select-none">
                    <div className="flex items-center gap-1.5">
                      <Code2 className="w-3.5 h-3.5 text-slate-400" />
                      <span>Structured Data (JSON-LD)</span>
                    </div>
                    <ChevronRight className="w-3 h-3 text-slate-400 group-open:rotate-90 transition-transform" />
                  </summary>
                  <div className="p-2.5 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={copySchemaJson}
                        className="text-[10px] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer font-medium"
                      >
                        {copiedSchema ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedSchema ? 'Copied' : 'Copy JSON'}</span>
                      </button>
                    </div>
                    <pre className="p-2 rounded bg-slate-100 dark:bg-slate-950 text-[10px] font-mono text-slate-700 dark:text-slate-300 max-h-36 overflow-y-auto whitespace-pre-wrap border border-slate-200 dark:border-slate-800">
                      {jsonLdSchema}
                    </pre>
                  </div>
                </details>

                {/* Automated Checks List */}
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1">
                    SEO Verification ({seoResult.checks.filter(c => c.status === 'pass').length}/{seoResult.checks.length} Passed)
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-[#0c1322]">
                    {seoResult.checks.map((check) => (
                      <div
                        key={check.id}
                        className="p-2 flex items-start gap-2 text-xs"
                      >
                        {check.status === 'pass' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />}
                        {check.status === 'warning' && <AlertCircle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />}
                        {check.status === 'fail' && <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />}
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-slate-800 dark:text-slate-200 text-xs">{check.label}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">{check.message}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: SOCIAL & OPEN GRAPH SHARING (TRD Sec 7 & 11) */}
            {activeInspectorTab === 'social' && (
              <div className="space-y-4">
                {/* Google SERP Preview */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                    <Search className="w-3 h-3 text-slate-400" /> Google Search Preview
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-lg p-3 text-left space-y-1 font-sans">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono">
                      https://{activeSite.domain} › blog › {activeTrans.slug || 'draft'}
                    </div>
                    <div className="text-xs font-semibold text-blue-600 dark:text-blue-400 truncate">
                      {activeTrans.seo.metaTitle || activeTrans.title || 'Untitled Post'} | {activeSite.name}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                      {activeTrans.seo.metaDescription || activeTrans.excerpt || 'Add a meta description to preview how this article will appear in search results.'}
                    </div>
                  </div>
                </div>

                {/* Facebook / LinkedIn Open Graph Card */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                    <Share2 className="w-3 h-3 text-blue-500" /> Social Card (OG Preview)
                  </div>
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-slate-50 dark:bg-slate-900">
                    <div className="aspect-video bg-slate-200 dark:bg-slate-800 relative">
                      {featuredImage ? (
                        <img src={resolveMediaUrl(featuredImage)} alt="OG Preview" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[11px] text-slate-400">
                          Featured Image will render here
                        </div>
                      )}
                    </div>
                    <div className="p-2.5 space-y-1">
                      <div className="text-[9px] uppercase font-mono text-slate-400 dark:text-slate-500">{activeSite.domain}</div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">
                        {activeTrans.seo.ogTitle || activeTrans.title || 'Untitled Post'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                        {activeTrans.seo.ogDescription || activeTrans.excerpt || 'Blog summary description.'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Twitter / X Large Summary Card */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                    <Share2 className="w-3 h-3 text-slate-600 dark:text-slate-400" /> Twitter / X Card
                  </div>
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-[#0c1322]">
                    <div className="aspect-video bg-slate-200 dark:bg-slate-800 relative">
                      {featuredImage ? (
                        <img src={resolveMediaUrl(featuredImage)} alt="Twitter Preview" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[11px] text-slate-400">
                          Featured Image
                        </div>
                      )}
                    </div>
                    <div className="p-2.5 space-y-1">
                      <div className="text-[9px] font-mono text-slate-400">{activeSite.domain}</div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">
                        {activeTrans.seo.twitterTitle || activeTrans.title || 'Untitled Post'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                        {activeTrans.seo.twitterDescription || activeTrans.excerpt || 'Short summary for Twitter.'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* OG Overrides */}
                <div className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Social (OG) Title Override
                    </label>
                    <input
                      type="text"
                      placeholder={activeTrans.title || 'Leave blank to use article title'}
                      value={activeTrans.seo.ogTitle}
                      onChange={(e) => updateActiveSeoField('ogTitle', e.target.value)}
                      className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-slate-400"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Social (OG) Description Override
                    </label>
                    <textarea
                      rows={2}
                      placeholder={activeTrans.excerpt || 'Leave blank to use excerpt'}
                      value={activeTrans.seo.ogDescription}
                      onChange={(e) => updateActiveSeoField('ogDescription', e.target.value)}
                      className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-slate-400 resize-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: SEO, CATEGORIES & TAGS */}
            {activeInspectorTab === 'metadata' && (
              <div className="space-y-3.5">
                {/* Meta Title with Sync button */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Google Search Title
                    </label>
                    <button
                      type="button"
                      onClick={() => updateActiveSeoField('metaTitle', activeTrans.title)}
                      className="text-[10px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer font-medium"
                    >
                      <RefreshCw className="w-2.5 h-2.5" /> Sync Title
                    </button>
                  </div>
                  <input
                    type="text"
                    value={activeTrans.seo.metaTitle}
                    onChange={(e) => updateActiveSeoField('metaTitle', e.target.value)}
                    placeholder="50-60 chars title"
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-slate-400"
                  />
                  <div className="text-[10px] text-right text-slate-400 font-mono">
                    {activeTrans.seo.metaTitle.length}/60 chars
                  </div>
                </div>

                {/* Meta Description */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Google Search Description
                    </label>
                    <span className="text-[10px] text-slate-400 font-mono">
                      {activeTrans.seo.metaDescription.length}/160 chars
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    value={activeTrans.seo.metaDescription}
                    onChange={(e) => updateActiveSeoField('metaDescription', e.target.value)}
                    placeholder="140-160 chars description"
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-slate-400 resize-none"
                  />
                </div>

                {/* Author & Byline Governance */}
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                      <UserCheck className="w-3 h-3 text-blue-500" /> Author / Byline
                    </label>
                    <div className="flex items-center gap-1 text-[10px]">
                      <button
                        type="button"
                        onClick={() => {
                          setAuthorMode('user');
                          const targetId = selectedAuthorId && selectedAuthorId !== 'usr-custom' ? selectedAuthorId : (currentUser?.id || 'usr-superadmin');
                          setSelectedAuthorId(targetId);
                          const matchedUser = users.find((u) => u.id === targetId) || (currentUser?.id === targetId ? currentUser : null) || currentUser;
                          if (matchedUser) {
                            const cName = (matchedUser.name || matchedUser.email || 'Author').replace(/\s*\([^)]*Admin[^)]*\)/gi, '').trim();
                            setAuthorName(cName);
                            const isMatchedSachin = cName.toLowerCase().includes('sachin');
                            if (matchedUser.avatar && (!matchedUser.avatar.includes('usr-superadmin') || isMatchedSachin)) {
                              setAuthorAvatar(matchedUser.avatar);
                            } else {
                              setAuthorAvatar('');
                            }
                          }
                          setHasUnsavedChanges(true);
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer transition-colors ${
                          authorMode === 'user'
                            ? 'bg-blue-600 text-white font-semibold'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900'
                        }`}
                      >
                        Team
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthorMode('custom');
                          if (authorAvatar.includes('usr-superadmin')) {
                            setAuthorAvatar('');
                          }
                          setHasUnsavedChanges(true);
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer transition-colors ${
                          authorMode === 'custom'
                            ? 'bg-blue-600 text-white font-semibold'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900'
                        }`}
                      >
                        Custom
                      </button>
                    </div>
                  </div>

                  {authorMode === 'user' ? (
                    <div className="space-y-1">
                      <select
                        value={selectedAuthorId}
                        onChange={(e) => {
                          const uId = e.target.value;
                          setSelectedAuthorId(uId);
                          const found = users.find((u) => u.id === uId) || (currentUser?.id === uId ? currentUser : null);
                          if (found) {
                            const cName = (found.name || found.email || 'Author').replace(/\s*\([^)]*Admin[^)]*\)/gi, '').trim();
                            setAuthorName(cName);
                            const isFoundSachin = cName.toLowerCase().includes('sachin');
                            if (found.avatar && (!found.avatar.includes('usr-superadmin') || isFoundSachin)) {
                              setAuthorAvatar(found.avatar);
                            } else {
                              setAuthorAvatar('');
                            }
                          }
                          setHasUnsavedChanges(true);
                        }}
                        className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-400 cursor-pointer"
                      >
                        {currentUser && (
                          <option value={currentUser.id}>
                            {(currentUser.name || currentUser.email || 'You').replace(/\s*\([^)]*Admin[^)]*\)/gi, '').trim()} (You)
                          </option>
                        )}
                        {users
                          .filter((u) => u.id !== currentUser?.id)
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {(u.name || u.email || 'Author').replace(/\s*\([^)]*Admin[^)]*\)/gi, '').trim()} ({u.role || Object.values(u.roleAssignments || {})[0] || 'Contributor'})
                            </option>
                          ))}
                      </select>
                      <p className="text-[10px] text-slate-400 dark:text-slate-500">
                        Public byline: <strong className="text-slate-700 dark:text-slate-300">{effectiveAuthorName}</strong>
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <input
                        type="text"
                        value={authorName}
                        onChange={(e) => {
                          setAuthorName(e.target.value);
                          setHasUnsavedChanges(true);
                        }}
                        placeholder="e.g. Editorial Desk, Guest Author, Staff Writer"
                        className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-slate-400"
                      />
                      <p className="text-[10px] text-slate-400 dark:text-slate-500">
                        Enter any custom team desk or guest writer byline.
                      </p>
                    </div>
                  )}

                  {/* Author Avatar Upload & Media Selector */}
                  <div className="pt-2 border-t border-dashed border-slate-200 dark:border-slate-800/80 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        Author Photo / Avatar
                      </span>
                      {effectiveAuthorAvatar ? (
                        <button
                          type="button"
                          onClick={() => {
                            setAuthorAvatar('');
                            setHasUnsavedChanges(true);
                            showNotification('Author avatar removed.', 'info');
                          }}
                          className="text-[10px] text-red-500 hover:text-red-600 dark:hover:text-red-400 flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-2.5 h-2.5" /> Remove
                        </button>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-2.5 p-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      {/* Avatar preview */}
                      <div className="relative shrink-0">
                        {effectiveAuthorAvatar ? (
                          <img
                            src={resolveMediaUrl(effectiveAuthorAvatar)}
                            alt={effectiveAuthorName}
                            className="w-10 h-10 rounded-full object-cover border-2 border-white dark:border-slate-800 shadow-xs ring-1 ring-slate-200 dark:ring-slate-700"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-slate-200/70 dark:bg-slate-800 border-2 border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center text-slate-400">
                            <User className="w-4 h-4" />
                          </div>
                        )}
                        {uploadingAuthorAvatar && (
                          <div className="absolute inset-0 rounded-full bg-black/60 flex items-center justify-center">
                            <RefreshCw className="w-3.5 h-3.5 text-white animate-spin" />
                          </div>
                        )}
                      </div>

                      {/* Action buttons */}
                      <div className="flex-1 min-w-0 flex items-center gap-1.5">
                        {/* Hidden file input */}
                        <input
                          ref={authorAvatarFileInputRef}
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              setUploadingAuthorAvatar(true);
                              try {
                                await handleUploadWebpImage(file, 'avatar');
                              } finally {
                                setUploadingAuthorAvatar(false);
                                if (authorAvatarFileInputRef.current) {
                                  authorAvatarFileInputRef.current.value = '';
                                }
                              }
                            }
                          }}
                        />

                        {/* Upload Button */}
                        <button
                          type="button"
                          disabled={uploadingAuthorAvatar}
                          onClick={() => authorAvatarFileInputRef.current?.click()}
                          className="flex-1 px-2 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 text-slate-700 dark:text-slate-300 text-[11px] font-medium flex items-center justify-center gap-1 shadow-2xs transition-all cursor-pointer"
                        >
                          <Upload className="w-3 h-3 text-blue-500" />
                          <span>{uploadingAuthorAvatar ? 'Uploading...' : 'Upload'}</span>
                        </button>

                        {/* Select from Media Button */}
                        <button
                          type="button"
                          onClick={() => handleOpenMediaPicker('avatar')}
                          className="flex-1 px-2 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 text-[11px] font-medium flex items-center justify-center gap-1 shadow-2xs transition-all cursor-pointer"
                        >
                          <ImageIcon className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                          <span>From Media</span>
                        </button>
                      </div>
                    </div>

                    <p className="text-[10px] text-slate-400 dark:text-slate-500 leading-tight">
                      {effectiveAuthorAvatar 
                        ? 'Custom author photo active. Displays on byline card.' 
                        : 'Upload photo or choose from Media library (auto-converted to WebP).'}
                    </p>
                  </div>
                  {/* Author Bio (Real-Time Live Site Sync) */}
                  <div className="pt-2 border-t border-dashed border-slate-200 dark:border-slate-800/80 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        Author Bio (Real-Time Live Sync)
                      </span>
                      <div className="flex items-center gap-1.5">
                        {editorBioSyncStatus === 'syncing' && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                            <RefreshCw className="w-2.5 h-2.5 animate-spin" /> Syncing...
                          </span>
                        )}
                        {editorBioSyncStatus === 'synced' && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> Live Synced
                          </span>
                        )}
                        {editorBioSyncStatus === 'error' && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-rose-600 dark:text-rose-400 font-medium">
                            Sync error
                          </span>
                        )}
                      </div>
                    </div>
                    {authorMode === 'user' ? (
                      <>
                        <textarea
                          rows={3}
                          value={editorBio}
                          onChange={handleEditorBioChange}
                          onBlur={handleEditorBioBlur}
                          placeholder="Write author bio (propagates in real-time to published blogs and live ISR pages)..."
                          className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-slate-400 leading-relaxed font-sans resize-none"
                        />
                        <p className="text-[9px] text-slate-400 dark:text-slate-500 leading-tight">
                          Live website caches automatically purge and revalidate whenever you type.
                        </p>
                      </>
                    ) : (
                      <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        Custom author byline uses the official editorial desk profile. Switch to <strong>Team</strong> to customize individual author bio.
                      </div>
                    )}
                  </div>
                </div>

                {/* Categories */}
                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Categories ({activeSite.name})
                  </label>
                  <div className="space-y-1 max-h-52 overflow-y-auto pr-1">
                    {orderedCategories.map(({ category: cat, parent, isChild, childCount }) => {
                      const hasSelectedChild =
                        !isChild &&
                        childCount > 0 &&
                        siteCategories.some(
                          (c) => c.parentId === cat.id && selectedCategories.includes(c.id)
                        );
                      const isExpanded = (pid: string, defaultOpen: boolean) =>
                        expandedCategoryParents[pid] ?? defaultOpen;

                      if (showCategoryHierarchy && isChild && parent) {
                        const parentHasSelectedChild = siteCategories.some(
                          (c) => c.parentId === parent.id && selectedCategories.includes(c.id)
                        );
                        if (!isExpanded(parent.id, parentHasSelectedChild)) {
                          return null;
                        }
                      }

                      const hasChildren = showCategoryHierarchy && !isChild && childCount > 0;
                      const expandedNow = hasChildren ? isExpanded(cat.id, hasSelectedChild) : false;

                      return (
                        <div
                          key={cat.id}
                          className={`flex items-center justify-between gap-1 py-0.5 ${
                            showCategoryHierarchy && isChild ? 'pl-5' : ''
                          }`}
                        >
                          <label className="flex items-center space-x-2 text-xs text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer flex-1 min-w-0">
                            {showCategoryHierarchy && isChild && (
                              <CornerDownRight className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                            )}
                            <input
                              type="checkbox"
                              checked={selectedCategories.includes(cat.id)}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setSelectedCategories((prev) =>
                                  toggleCategorySelection(prev, cat, checked, siteCategories)
                                );
                                if (hasChildren && checked) {
                                  setExpandedCategoryParents((prev) => ({ ...prev, [cat.id]: true }));
                                }
                              }}
                              className="rounded border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:ring-0 cursor-pointer"
                            />
                            <span
                              className={`truncate ${
                                showCategoryHierarchy && isChild ? 'text-slate-600 dark:text-slate-400' : ''
                              }`}
                            >
                              {cat.name}
                            </span>
                          </label>
                          {hasChildren && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedCategoryParents((prev) => ({
                                  ...prev,
                                  [cat.id]: !expandedNow,
                                }))
                              }
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                              title={expandedNow ? `Collapse ${cat.name}` : `Show ${childCount} subcategories`}
                            >
                              <span>{childCount}</span>
                              {expandedNow ? (
                                <ChevronDown className="w-3 h-3" />
                              ) : (
                                <ChevronRight className="w-3 h-3" />
                              )}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Tags */}
                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Tags
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {siteTags.map((tag) => {
                      const selected = selectedTags.includes(tag.id);
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() => {
                            if (selected) {
                              setSelectedTags(selectedTags.filter((t) => t !== tag.id));
                            } else {
                              setSelectedTags([...selectedTags, tag.id]);
                            }
                          }}
                          className={`text-[11px] px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
                            selected
                              ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 border-slate-900 dark:border-white font-medium'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          #{tag.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Schedule Picker */}
                <div className="space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                    <Calendar className="w-3 h-3 text-slate-400" /> Schedule Publishing
                  </label>
                  <input
                    type="datetime-local"
                    value={scheduledAt ? scheduledAt.substring(0, 16) : ''}
                    onChange={(e) => setScheduledAt(e.target.value ? new Date(e.target.value).toISOString() : '')}
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-400"
                  />
                </div>

                {/* Publication Date / Historical Backdate Picker */}
                <div className="space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                      <Calendar className="w-3 h-3 text-slate-400" /> Publication Date / Backdate
                    </label>
                    {publishDate && (
                      <button
                        type="button"
                        onClick={() => setPublishDate('')}
                        className="text-[10px] text-blue-500 hover:underline font-normal normal-case cursor-pointer"
                      >
                        Reset to Auto
                      </button>
                    )}
                  </div>
                  <input
                    type="date"
                    value={formattedPublishDate.inputVal}
                    onClick={(e) => {
                      try {
                        (e.target as HTMLInputElement).showPicker?.();
                      } catch {}
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val) {
                        const [y, m, d] = val.split('-').map(Number);
                        const dateObj = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
                        setPublishDate(dateObj.toISOString());
                      } else {
                        setPublishDate('');
                      }
                      e.target.blur();
                    }}
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-400 cursor-pointer"
                  />
                  {formattedPublishDate.displayVal ? (
                    <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                      <Check className="w-3 h-3 inline mr-1" />Displays as: {formattedPublishDate.displayVal}
                    </p>
                  ) : (
                    <p className="text-[10px] text-slate-400 dark:text-slate-500">Pick any date to authentically backdate this article.</p>
                  )}
                </div>
              </div>
            )}

            {/* TAB 4: FEATURED COVER MEDIA */}
            {activeInspectorTab === 'media' && (
              <div className="space-y-3.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Featured Cover Image
                    </label>
                    {featuredImage && (
                      <button
                        type="button"
                        onClick={() => {
                          setFeaturedImage('');
                          setFeaturedImageAlt('');
                        }}
                        className="text-[10px] text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  {featuredImage ? (
                    <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 relative group aspect-video bg-slate-100 dark:bg-slate-900 shadow-2xs">
                      <img
                        src={resolveMediaUrl(featuredImage)}
                        alt={featuredImageAlt || 'Cover'}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[9px] text-white font-mono">
                        Cover
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 p-5 text-center text-xs text-slate-400 space-y-1 bg-slate-50/50 dark:bg-slate-900/30">
                      <div>No featured image assigned.</div>
                      <div className="text-[11px] text-slate-400">Select from library below or enter URL.</div>
                    </div>
                  )}
                </div>

                {/* Quick select from uploaded media */}
                {siteMedia.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Select from Uploaded Media
                    </label>
                    <div className="grid grid-cols-3 gap-1.5 max-h-40 overflow-y-auto pr-1">
                      {siteMedia.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setFeaturedImage(m.cdnUrl);
                            setFeaturedImageAlt(m.altText);
                          }}
                          className={`aspect-video rounded-md overflow-hidden border transition-all cursor-pointer ${
                            featuredImage === m.cdnUrl
                              ? 'border-slate-900 dark:border-white ring-2 ring-slate-400'
                              : 'border-slate-200 dark:border-slate-800 hover:border-slate-400'
                          }`}
                        >
                          <img src={resolveMediaUrl(m.cdnUrl)} alt={m.altText} className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* CDN Image URL */}
                <div className="space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Or Paste Image URL
                  </label>
                  <input
                    type="text"
                    value={featuredImage}
                    onChange={(e) => setFeaturedImage(e.target.value)}
                    placeholder="https://..."
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-mono placeholder-slate-400 focus:outline-none focus:border-slate-400"
                  />
                </div>

                {/* Alt text */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Image Alt Text
                    </label>
                    <span className="text-[10px] text-slate-400 font-mono">SEO Factor</span>
                  </div>
                  <input
                    type="text"
                    value={featuredImageAlt}
                    onChange={(e) => setFeaturedImageAlt(e.target.value)}
                    placeholder="Descriptive text for accessibility & SEO"
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-slate-400"
                  />
                </div>
              </div>
            )}

          </div>
        </aside>
      </div>

      {/* Media Picker & Auto-WebP Upload Modal */}
      {mediaPickerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-900/50">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-100 dark:border-blue-900/60 flex items-center justify-center text-blue-600 dark:text-blue-400">
                  {mediaPickerTarget === 'avatar' ? (
                    <UserCheck className="w-5 h-5" />
                  ) : mediaPickerTarget === 'cover' ? (
                    <ImageIcon className="w-5 h-5" />
                  ) : (
                    <UploadCloud className="w-5 h-5" />
                  )}
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    {mediaPickerTarget === 'cover'
                      ? 'Set Featured Cover Image'
                      : mediaPickerTarget === 'avatar'
                      ? 'Set Author Photo / Avatar'
                      : 'Insert Article Image'}
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-100 text-blue-700 dark:bg-blue-950/80 dark:text-blue-300">
                      Auto-WebP
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    Target site: <span className="font-medium text-slate-600 dark:text-slate-300">{activeSite.name}</span>
                  </p>
                </div>
              </div>
              <button
                onClick={() => setMediaPickerOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Navigation Tabs */}
            <div className="flex items-center gap-1 px-6 pt-3 border-b border-slate-100 dark:border-slate-800/80 bg-white dark:bg-[#0f172a]">
              <button
                type="button"
                onClick={() => setMediaModalTab('upload')}
                className={`flex items-center gap-2 px-3 py-2 text-xs font-semibold border-b-2 transition-all cursor-pointer ${
                  mediaModalTab === 'upload'
                    ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
                }`}
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>Upload & Convert (WebP)</span>
              </button>
              <button
                type="button"
                onClick={() => setMediaModalTab('library')}
                className={`flex items-center gap-2 px-3 py-2 text-xs font-semibold border-b-2 transition-all cursor-pointer ${
                  mediaModalTab === 'library'
                    ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>Media Library</span>
                <span className="px-1.5 py-[1px] rounded-full text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono">
                  {mediaSiteScope === 'all' ? media.length : siteMedia.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMediaModalTab('url')}
                className={`flex items-center gap-2 px-3 py-2 text-xs font-semibold border-b-2 transition-all cursor-pointer ${
                  mediaModalTab === 'url'
                    ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
                }`}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>External URL</span>
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto max-h-[60vh]">
              {/* TAB 1: UPLOAD & AUTO-CONVERT */}
              {mediaModalTab === 'upload' && (
                <div className="space-y-4">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        await handleUploadWebpImage(file);
                      }
                      if (e.target) e.target.value = '';
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                  />

                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingMedia(true);
                    }}
                    onDragLeave={() => setIsDraggingMedia(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingMedia(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) handleUploadWebpImage(file);
                    }}
                    onClick={() => !uploadingImage && fileInputRef.current?.click()}
                    className={`border-2 border-dashed rounded-2xl p-8 text-center transition-all cursor-pointer flex flex-col items-center justify-center space-y-3 ${
                      isDraggingMedia
                        ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/20'
                        : 'border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 bg-slate-50/60 dark:bg-slate-900/40'
                    }`}
                  >
                    {uploadingImage ? (
                      <div className="py-4 flex flex-col items-center space-y-3">
                        <RefreshCw className="w-10 h-10 text-blue-600 animate-spin" />
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">
                          Optimizing & Converting to WebP...
                        </div>
                        <p className="text-xs text-slate-400 max-w-sm">
                          Applying 88% lossless compression, generating CDN key, and updating library
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="w-14 h-14 rounded-2xl bg-blue-100/70 dark:bg-blue-950/80 text-blue-600 dark:text-blue-400 flex items-center justify-center shadow-xs">
                          <UploadCloud className="w-7 h-7" />
                        </div>
                        <div>
                          <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                            Click to browse or drag and drop image here
                          </div>
                          <p className="text-xs text-slate-400 mt-1">
                            PNG, JPG, JPEG, GIF, SVG or WebP (up to 10MB)
                          </p>
                        </div>
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Automated WebP Conversion Included
                        </span>
                      </>
                    )}
                  </div>

                  {/* Informational Callout */}
                  <div className="bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 text-xs text-slate-500 dark:text-slate-400 space-y-1">
                    <div className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <span>Why WebP?</span>
                    </div>
                    <p>
                      WebP delivers 30%–80% smaller file sizes than PNG/JPEG with superior visual fidelity, ensuring 100/100 Google Lighthouse Core Web Vitals and rapid LCP load times.
                    </p>
                  </div>
                </div>
              )}

              {/* TAB 2: MEDIA LIBRARY */}
              {mediaModalTab === 'library' && (
                <div className="space-y-4">
                  {/* Scope Selector: This Site vs Global Library */}
                  <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-100 dark:border-slate-800">
                    <div className="inline-flex rounded-lg p-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs">
                      <button
                        type="button"
                        onClick={() => setMediaSiteScope('site')}
                        className={`px-3 py-1 rounded-md font-semibold text-xs transition-all cursor-pointer ${
                          mediaSiteScope === 'site'
                            ? 'bg-white dark:bg-[#0f172a] text-blue-600 dark:text-blue-400 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        This Site ({media.filter((m) => m.websiteId === selectedWebsiteId).length})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMediaSiteScope('all');
                          if (fetchMedia) fetchMedia('all');
                        }}
                        className={`px-3 py-1 rounded-md font-semibold text-xs transition-all cursor-pointer ${
                          mediaSiteScope === 'all'
                            ? 'bg-white dark:bg-[#0f172a] text-blue-600 dark:text-blue-400 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        All Sites Library ({media.length})
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (fetchMedia) {
                          fetchMedia(selectedWebsiteId);
                          fetchMedia('all');
                        }
                      }}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 transition-colors cursor-pointer"
                      title="Sync Media Library from Server"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Search bar within library */}
                  {siteMedia.length > 0 && (
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={mediaSearchQuery}
                        onChange={(e) => setMediaSearchQuery(e.target.value)}
                        placeholder="Search assets by file name or alt text..."
                        className="w-full pl-9 pr-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  )}

                  {siteMedia.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400 space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800/80 mx-auto flex items-center justify-center text-slate-400">
                        <ImageIcon className="w-6 h-6" />
                      </div>
                      <div className="text-slate-700 dark:text-slate-300 font-semibold text-sm">
                        {mediaSiteScope === 'site'
                          ? `No media assets uploaded for ${activeSite.name} yet.`
                          : 'No media assets found in library.'}
                      </div>
                      {mediaSiteScope === 'site' && media.length > 0 ? (
                        <>
                          <p className="text-xs text-slate-400 max-w-sm mx-auto">
                            {media.length} media assets exist across other sites in your centralized platform. You can use any of them here!
                          </p>
                          <div className="flex items-center justify-center gap-2 pt-2">
                            <button
                              type="button"
                              onClick={() => {
                                setMediaSiteScope('all');
                                if (fetchMedia) fetchMedia('all');
                              }}
                              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer inline-flex items-center gap-1.5"
                            >
                              <Globe className="w-3.5 h-3.5" />
                              View All Sites Library ({media.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => setMediaModalTab('upload')}
                              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5"
                            >
                              <UploadCloud className="w-3.5 h-3.5" />
                              Upload New Image
                            </button>
                          </div>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setMediaModalTab('upload')}
                          className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <UploadCloud className="w-3.5 h-3.5" />
                          Upload & Convert First Image
                        </button>
                      )}
                    </div>
                  ) : filteredSiteMedia.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                      No media items match &quot;{mediaSearchQuery}&quot;.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[380px] overflow-y-auto pr-1">
                      {filteredSiteMedia.map((item) => (
                        <div
                          key={item.id}
                          onClick={() => handleApplySelectedMedia(item)}
                          className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden group cursor-pointer hover:border-blue-500 hover:shadow-md transition-all bg-slate-50 dark:bg-slate-900 flex flex-col"
                        >
                          <div className="aspect-video relative overflow-hidden bg-slate-100 dark:bg-slate-800">
                            <img
                              src={resolveMediaUrl(item.cdnUrl)}
                              alt={item.altText || item.fileName}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                            />
                            <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-black/60 text-white backdrop-blur-xs font-mono">
                              {item.fileType?.replace('image/', '') || 'webp'}
                            </span>
                            <div className="absolute inset-0 bg-blue-600/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                              <span className="px-2.5 py-1 rounded-lg bg-white text-slate-900 text-[11px] font-bold shadow-sm">
                                Use Image
                              </span>
                            </div>
                          </div>
                          <div className="p-2 flex-1 flex flex-col justify-between">
                            <div className="text-[11px] font-semibold text-slate-900 dark:text-white truncate" title={item.fileName}>
                              {item.fileName}
                            </div>
                            <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono mt-1">
                              <span>{(item.fileSizeBytes / 1024).toFixed(0)} KB</span>
                              {item.dimensions && (
                                <span>{item.dimensions.width}×{item.dimensions.height}</span>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: DIRECT EXTERNAL URL */}
              {mediaModalTab === 'url' && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Direct Image / WebP CDN URL
                    </label>
                    <input
                      type="url"
                      value={customImageUrl}
                      onChange={(e) => setCustomImageUrl(e.target.value)}
                      placeholder="https://images.unsplash.com/... or https://example.com/..."
                      className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Alt Text (Accessibility & Image SEO)
                    </label>
                    <input
                      type="text"
                      value={customImageAlt}
                      onChange={(e) => setCustomImageAlt(e.target.value)}
                      placeholder="Concise description of the image"
                      className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  {customImageUrl.trim() && (
                    <div className="mt-3 p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                      <div className="text-[11px] font-semibold text-slate-500 mb-2">Image Preview:</div>
                      <div className="aspect-video max-h-48 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800">
                        <img
                          src={resolveMediaUrl(customImageUrl)}
                          alt={customImageAlt || 'Preview'}
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).src = '';
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleApplyCustomUrl}
                      disabled={!customImageUrl.trim()}
                      className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                    >
                      {mediaPickerTarget === 'cover' ? 'Set as Cover Image' : mediaPickerTarget === 'avatar' ? 'Set as Author Avatar' : 'Insert into Article'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between px-6 py-3.5 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-900/50">
              <Link
                href={`/media?site=${activeWebsiteId}`}
                target="_blank"
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 font-medium"
              >
                <span>Open Media Manager</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
              <button
                type="button"
                onClick={() => setMediaPickerOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold cursor-pointer transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Consumer Blog Preview Modal */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex flex-col items-center p-3 sm:p-6 overflow-hidden animate-in fade-in">
          {/* Top Control Bar */}
          <div className="w-full max-w-4xl flex items-center justify-between pb-3 text-white">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5 bg-slate-900/90 border border-slate-700 px-3 py-1.5 rounded-lg text-xs font-mono text-slate-300">
                <Globe className="w-3.5 h-3.5 text-emerald-400" />
                <span className="truncate max-w-[240px] sm:max-w-md">
                  https://{activeSite.domain}/blog/{activeTrans.slug || 'untitled-slug'}
                </span>
              </div>
              <span className="hidden sm:inline-block text-[11px] text-slate-400">
                {status} ({currentLang.toUpperCase()})
              </span>
            </div>

            {/* Close Modal */}
            <button
              onClick={() => setPreviewOpen(false)}
              className="p-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Clean Article Preview Container */}
          <div className="flex-1 w-full max-w-4xl flex justify-center overflow-hidden">
            <div className="w-full h-full bg-white dark:bg-[#0b0f19] rounded-xl border border-slate-700/60 shadow-2xl overflow-y-auto p-6 sm:p-10 space-y-6">
              {/* Categories & Title */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  {selectedCategories.map((catId) => {
                    const cat = siteCategories.find((c) => c.id === catId);
                    return (
                      <span
                        key={catId}
                        className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                      >
                        {cat?.name || catId}
                      </span>
                    );
                  })}
                </div>

                <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight leading-tight">
                  {activeTrans.title || 'Untitled Blog Post'}
                </h1>

                {activeTrans.excerpt && (
                  <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed font-normal">
                    {activeTrans.excerpt}
                  </p>
                )}

                {/* Author Card & Meta */}
                <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex items-center gap-2.5">
                    {effectiveAuthorAvatar ? (
                      <img
                        src={resolveMediaUrl(effectiveAuthorAvatar)}
                        alt="Author"
                        className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-blue-100 dark:bg-blue-950/60 border border-slate-200 dark:border-slate-700 flex items-center justify-center font-bold text-blue-600 dark:text-blue-400 text-xs shrink-0">
                        {(effectiveAuthorName || 'A').charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {effectiveAuthorName || 'Staff Writer'}
                      </div>
                      <div className="text-[11px]">
                        {status === 'Published' ? 'Published' : status === 'Scheduled' ? 'Scheduled for' : 'Updated'}{' '}
                        {scheduledAt ? new Date(scheduledAt).toLocaleDateString() : new Date().toLocaleDateString()} · {Math.max(2, Math.round((editor?.getText().split(/\s+/).length || 200) / 180))} min read
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        const url = `https://${activeSite?.domain || 'company.com'}/blog/${activeTrans.slug || 'article'}`;
                        navigator.clipboard?.writeText(url);
                        showNotification(`Blog link copied to clipboard: ${url}`, 'success');
                      }}
                      title="Copy Public Blog URL"
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-slate-600 dark:text-slate-300"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Hero Featured Image */}
              {featuredImage && (
                <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-sm">
                  <img
                    src={resolveMediaUrl(featuredImage)}
                    alt={featuredImageAlt || activeTrans.title}
                    className="w-full h-auto object-cover max-h-[440px]"
                  />
                  {featuredImageAlt && (
                    <div className="p-2 text-center text-[11px] text-slate-400 italic bg-slate-50 dark:bg-slate-900">
                      {featuredImageAlt}
                    </div>
                  )}
                </div>
              )}

              {/* Rendered HTML Content */}
              <div
                className="prose prose-slate dark:prose-invert max-w-none text-sm sm:text-base leading-relaxed blog-preview-content"
                dangerouslySetInnerHTML={{ __html: activeTrans.content }}
              />

              {/* Tag Cloud */}
              {selectedTags.length > 0 && (
                <div className="pt-6 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">Related Tags</div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedTags.map((tagId) => {
                      const tag = siteTags.find((t) => t.id === tagId);
                      return (
                        <span
                          key={tagId}
                          className="px-2.5 py-1 rounded-md text-xs bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono"
                        >
                          #{tag?.name || tagId}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* About the Author Card */}
              <div className="pt-8 border-t border-slate-100 dark:border-slate-800">
                <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-start gap-4">
                  {effectiveAuthorAvatar ? (
                    <img
                      src={resolveMediaUrl(effectiveAuthorAvatar)}
                      alt={effectiveAuthorName || 'Author'}
                      className="w-14 h-14 rounded-2xl object-cover border-2 border-white dark:border-slate-800 shadow-sm shrink-0"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-2xl bg-blue-100 dark:bg-blue-950/60 border-2 border-white dark:border-slate-800 shadow-sm shrink-0 flex items-center justify-center font-bold text-blue-600 dark:text-blue-400 text-lg">
                      {(effectiveAuthorName || 'A').charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="space-y-2 flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white text-sm">
                          About {effectiveAuthorName || 'the Author'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Content Contributor &amp; Author
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {currentAuthorLinkedin && (
                          <a
                            href={currentAuthorLinkedin}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 hover:bg-blue-100 border border-blue-200 dark:border-blue-900/50 transition-colors shadow-2xs"
                          >
                            <span>LinkedIn</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {currentAuthorTwitter && (
                          <a
                            href={currentAuthorTwitter}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 hover:bg-sky-100 border border-sky-200 dark:border-sky-900/50 transition-colors shadow-2xs"
                          >
                            <span>Twitter / X</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-sans">
                      {currentAuthorBio}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Premium Interactive Link Editor Modal */}
      {linkModalOpen && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => setLinkModalOpen(false)}
        >
          <div 
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-4 text-slate-900 dark:text-slate-100 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center border border-blue-100 dark:border-blue-900/50">
                  <Link2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {editor?.isActive('link') ? 'Edit Hyperlink' : 'Insert Hyperlink'}
                  </h3>
                  <p className="text-[11px] text-slate-400">Configure target URL, display text, and SEO flags</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLinkModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              {/* Destination URL */}
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Destination URL <span className="text-rose-500">*</span>
                </label>
                <div className="relative flex items-center">
                  <input
                    type="url"
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder="https://example.com/guide"
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSaveLink();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setLinkModalOpen(false);
                      }
                    }}
                    className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 font-mono"
                  />
                  {linkUrl && (
                    <a
                      href={linkUrl.startsWith('http') ? linkUrl : `https://${linkUrl}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="absolute right-2.5 p-1 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400"
                      title="Test URL in new tab"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>

              {/* Anchor Text */}
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Display Anchor Text (Optional)
                </label>
                <input
                  type="text"
                  value={linkText}
                  onChange={(e) => setLinkText(e.target.value)}
                  placeholder="e.g. Read the complete documentation"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveLink();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setLinkModalOpen(false);
                    }
                  }}
                  className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              {/* Attributes Checklist */}
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-2">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={linkOpenNewTab}
                    onChange={(e) => setLinkOpenNewTab(e.target.checked)}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-slate-700 cursor-pointer"
                  />
                  <span className="text-slate-700 dark:text-slate-300 font-medium">Open in new tab (<code className="text-[10px] text-blue-600 dark:text-blue-400 font-mono">target=&quot;_blank&quot;</code>)</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={linkNoFollow}
                    onChange={(e) => setLinkNoFollow(e.target.checked)}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-slate-700 cursor-pointer"
                  />
                  <span className="text-slate-700 dark:text-slate-300 font-medium">SEO: Add NoFollow (<code className="text-[10px] text-blue-600 dark:text-blue-400 font-mono">rel=&quot;nofollow&quot;</code>)</span>
                </label>
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
              <div>
                {editor?.isActive('link') ? (
                  <button
                    type="button"
                    onClick={handleRemoveLink}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                  >
                    <Unlink className="w-3.5 h-3.5" /> Remove Link
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-400">Ctrl+K shortcut</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLinkModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveLink}
                  disabled={!linkUrl.trim()}
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 disabled:cursor-not-allowed shadow-sm transition-all cursor-pointer"
                >
                  {editor?.isActive('link') ? 'Update Link' : 'Insert Link'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
