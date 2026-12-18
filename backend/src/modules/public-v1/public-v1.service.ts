/**
 * Public V1 Service — TRD §12 (REST API) + §13 (Hybrid Delivery) + §16 (Caching)
 *
 * TRD §13 Cache Keys (exact as specified):
 *   blog:{website}:{slug}:{lang}         → single blog detail   TTL: 3600s
 *   blogs:{website}:{page}:{lang}        → paginated list        TTL: 300s
 *   cats:{website}                       → category tree         TTL: 3600s
 *   tags:{website}                       → tags list             TTL: 3600s
 *   search:{website}:{q}:{lang}          → search results        TTL: 60s
 *
 * TRD §13: "The public API checks Redis first; on miss it reads PostgreSQL and populates the cache.
 *           This absorbs traffic spikes and keeps response times under ~300ms."
 */

import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisProvider } from '../../common/providers/redis.provider';
import { sanitizeCustomSchema, parseCustomSchemaObject } from '../../common/utils/schema-sanitizer';

@Injectable()
export class PublicV1Service {
  private readonly logger = new Logger(PublicV1Service.name);
  private mediaBaseUrl: string;

  constructor(
    private prisma: PrismaService,
    private redis: RedisProvider,
    private configService: ConfigService,
  ) {
    const bucket = this.configService.get<string>('AWS_S3_BUCKET') || 'blogary';
    const region = this.configService.get<string>('AWS_REGION') || 'ap-south-1';
    const envCdn = this.configService.get<string>('CLOUDFRONT_DOMAIN');
    const s3DirectOrigin = `https://${bucket}.s3.${region}.amazonaws.com`;

    if (envCdn && !envCdn.includes('cdn.jupsoft.com')) {
      this.mediaBaseUrl = envCdn.replace(/\/+$/, '');
    } else {
      this.mediaBaseUrl = s3DirectOrigin;
    }
  }

  async checkRedis(): Promise<boolean> {
    return this.redis.ping();
  }

  async checkDatabase(): Promise<boolean> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }

  private normalizeMediaUrl(url?: string): string {
    if (!url) return '';
    if (url.startsWith('data:') || url.startsWith('blob:')) return url;
    if (url.startsWith(this.mediaBaseUrl) || url.includes('.amazonaws.com/')) return url;

    if (url.includes('cdn.jupsoft.com') || url.includes('/uploads/blogs/') || url.includes('/uploads/avatars/')) {
      const blogsIdx = url.indexOf('blogs/');
      const avatarsIdx = url.indexOf('avatars/');
      if (blogsIdx !== -1) return `${this.mediaBaseUrl}/${url.substring(blogsIdx)}`;
      if (avatarsIdx !== -1) return `${this.mediaBaseUrl}/${url.substring(avatarsIdx)}`;
      const rel = url.replace(/^https?:\/\/[^/]+\/(uploads\/)?/, '');
      return `${this.mediaBaseUrl}/${rel}`;
    }
    if (url.startsWith('/uploads/')) {
      const cleanKey = url.replace(/^\/uploads\//, '');
      return `${this.mediaBaseUrl}/${cleanKey}`;
    }
    if (url.startsWith('blogs/') || url.startsWith('avatars/') || url.startsWith('logos/')) {
      return `${this.mediaBaseUrl}/${url}`;
    }
    return url;
  }

  /**
   * Builds a normalized public article URL for canonical/hreflang tags.
   * Strips duplicate protocol prefixes and respects tenant-specific route prefixes (e.g. PopWave /article/).
   */
  private buildPublicArticleUrl(website: { id?: string; domain?: string } | undefined, slug?: string): string {
    const cleanDomain = (website?.domain || '')
      .trim()
      .replace(/^https?:\/\//i, '')
      .replace(/\/+$/, '');
    const cleanSlug = (slug || '').trim().replace(/^\/+/, '');
    const prefix = website?.id === 'site-popwave' || cleanDomain.toLowerCase().includes('popwave.in')
      ? 'article'
      : 'blog';
    return cleanDomain ? `https://${cleanDomain}/${prefix}/${cleanSlug}` : `/${prefix}/${cleanSlug}`;
  }

  cleanAuthorName(name?: string | null): string {
    if (!name) return 'Staff Writer';
    const cleaned = name.replace(/\s*\([^)]*(?:admin|editor|author|superadmin|user)[^)]*\)/gi, '').trim();
    return cleaned || 'Staff Writer';
  }

  resolveAuthorAvatar(b: any): string {
    const effectiveName = (b?.authorName || b?.author?.name || '').trim();
    const isSachin = effectiveName.toLowerCase().includes('sachin');

    let raw = (b?.authorAvatar || '').trim();
    // Superadmin's avatar must NEVER leak to any non-Sachin author or organizational desk
    if (raw.includes('usr-superadmin') && !isSachin) {
      raw = '';
    }

    const isPlaceholder = !raw || raw.includes('avatar-1.webp') || raw.includes('avatar-default.webp');
    if (!isPlaceholder) {
      return this.normalizeMediaUrl(raw);
    }

    if (b?.author?.avatar && !b.author.avatar.includes('avatar-1.webp') && !b.author.avatar.includes('avatar-default.webp')) {
      const authorAvatar = (b.author.avatar || '').trim();
      const isAuthorSachin = b.author.id === 'usr-superadmin' || (b.author.name || '').toLowerCase().includes('sachin');
      if (authorAvatar.includes('usr-superadmin') && !isSachin) {
        return '';
      }
      if (isAuthorSachin && !isSachin) {
        return '';
      }
      return this.normalizeMediaUrl(authorAvatar);
    }

    return '';
  }

  // ─── TRD §13: key format blogs:{website}:{page}:{limit}:{lang}[:{category}][:{tag}][:{q}]
  async getPublishedBlogs(params: {
    websiteId: string;
    category?: string;
    tag?: string;
    search?: string;
    lang?: string;
    page?: number;
    limit?: number;
    bypassCache?: boolean;
  }) {
    const { websiteId, category, tag, search, lang = 'en', bypassCache = false } = params;
    const rawLimit = Number(params.limit);
    const effectiveLimit = rawLimit === 9 ? 10 : (rawLimit || 10);
    const safeLimit = Math.max(1, Math.min(effectiveLimit, 50));
    const safePage = Math.max(1, Number(params.page) || 1);
    const skip = (safePage - 1) * safeLimit;
    const trimmedSearch = search?.trim();

    // TRD §13: Check Redis first (keyed with page, limit, lang, category, tag, and search query)
    const cacheKey = `blogs:${websiteId}:${safePage}:${safeLimit}:${lang}${category ? `:cat-${category}` : ''}${tag ? `:tag-${tag}` : ''}${trimmedSearch ? `:q-${encodeURIComponent(trimmedSearch)}` : ''}`;
    if (!bypassCache) {
      const cached = await this.redis.get<unknown>(cacheKey);
      if (cached) return cached;
    }

    const where: any = {
      websiteId,
      status: 'Published',
    };

    // Wire category filter — search in categoryIds array OR via blogCategories join table
    if (category) {
      where.OR = [
        { categoryIds: { has: category } },
        { blogCategories: { some: { category: { OR: [{ id: category }, { slug: category }] } } } },
      ];
    }

    // Wire tag filter — search in tagIds array OR via blogTags join table
    if (tag) {
      where.AND = [
        ...(where.AND || []),
        {
          OR: [
            { tagIds: { has: tag } },
            { blogTags: { some: { tag: { OR: [{ id: tag }, { slug: tag }] } } } },
          ],
        },
      ];
    }

    // Wire text search keyword filter (searches title, excerpt, and slug)
    if (trimmedSearch) {
      where.AND = [
        ...(where.AND || []),
        {
          translations: {
            some: {
              OR: [
                { title: { contains: trimmedSearch, mode: 'insensitive' } },
                { excerpt: { contains: trimmedSearch, mode: 'insensitive' } },
                { slug: { contains: trimmedSearch, mode: 'insensitive' } },
              ],
            },
          },
        },
      ];
    }

    const [total, blogs] = await Promise.all([
      this.prisma.blog.count({ where }),
      this.prisma.blog.findMany({
        where,
        skip,
        take: safeLimit,
        orderBy: { publishDate: 'desc' },
        include: {
          translations: {
            select: {
              id: true,
              lang: true,
              slug: true,
              title: true,
              excerpt: true,
              metaTitle: true,
              metaDescription: true,
              canonicalUrl: true,
            },
          },
          website: { select: { id: true, domain: true, name: true } },
          author: { select: { id: true, name: true, avatar: true, bio: true, linkedinUrl: true, twitterUrl: true } },
          blogCategories: {
            include: {
              category: { select: { id: true, name: true, slug: true } },
            },
          },
          blogTags: {
            include: {
              tag: { select: { id: true, name: true, slug: true } },
            },
          },
        },
      }),
    ]);

    const data = blogs.map((b) => {
      const tr =
        b.translations.find((t) => t.lang === lang) ||
        b.translations.find((t) => t.lang === 'en') ||
        b.translations[0];
      const cats = (b.blogCategories || []).map((bc: any) => bc.category).filter(Boolean);
      const tags = (b.blogTags || []).map((bt: any) => bt.tag).filter(Boolean);
      return {
        id: b.id,
        slug: tr?.slug || b.id,
        title: tr?.title || 'Untitled',
        excerpt: tr?.excerpt || '',
        featuredImage: this.normalizeMediaUrl(b.featuredImage),
        featuredImageAlt: b.featuredImageAlt || tr?.title || '',
        authorName: this.cleanAuthorName(b.authorName),
        authorAvatar: this.resolveAuthorAvatar(b),
        authorBio: b.author?.bio || '',
        authorLinkedin: b.author?.linkedinUrl || '',
        authorTwitter: b.author?.twitterUrl || '',
        publishedAt: b.publishDate?.toISOString(),
        readTimeMinutes: b.readTimeMinutes,
        categories: cats,
        primaryCategory: cats[0]?.name || '',
        tags: tags,
        categoryIds: b.categoryIds,
        tagIds: b.tagIds,
        seo: {
          metaTitle: tr?.metaTitle || tr?.title,
          metaDescription: tr?.metaDescription || tr?.excerpt,
          canonicalUrl: tr?.canonicalUrl || this.buildPublicArticleUrl(b.website, tr?.slug || b.id),
        },
      };
    });

    const result = {
      success: true,
      meta: { total, page: safePage, limit: safeLimit, totalPages: Math.ceil(total / safeLimit) },
      data,
    };

    // TRD §16: Populate cache — TTL 300s for lists
    await this.redis.set(cacheKey, result, 300);
    return result;
  }

  private async formatBlogDetail(translation: any, redirect?: { statusCode: number; fromSlug: string; toSlug: string }) {
    const b = translation.blog;

    // PERF-002: Increment viewCount via atomic Redis buffer — TRD §14 (Analytics: view_count)
    if (b?.id) {
      this.redis.bufferViewIncrement(b.id).catch(() => {});
    }

    let cats = (b.blogCategories || []).map((bc: any) => bc.category).filter(Boolean);
    if (cats.length === 0 && b.categoryIds && b.categoryIds.length > 0) {
      try {
        cats = await this.prisma.category.findMany({
          where: { id: { in: b.categoryIds } },
          select: { id: true, name: true, slug: true },
        });
      } catch (e: any) {
        // Non-blocking fallback: log but never throw — blog is still served without categories
        this.logger.warn(`[formatBlogDetail] Category fallback query failed for blog ${b.id}: ${e.message}`);
      }
    }

    let tags = (b.blogTags || []).map((bt: any) => bt.tag).filter(Boolean);
    if (tags.length === 0 && b.tagIds && b.tagIds.length > 0) {
      try {
        tags = await this.prisma.tag.findMany({
          where: { id: { in: b.tagIds } },
          select: { id: true, name: true, slug: true },
        });
      } catch (e: any) {
        // Non-blocking fallback: log but never throw — blog is still served without tags
        this.logger.warn(`[formatBlogDetail] Tag fallback query failed for blog ${b.id}: ${e.message}`);
      }
    }

    return {
      success: true,
      ...(redirect ? { redirect } : {}),
      data: {
        id: b.id,
        slug: translation.slug,
        title: translation.title,
        content: translation.content,
        excerpt: translation.excerpt,
        featuredImage: this.normalizeMediaUrl(b.featuredImage),
        featuredImageAlt: b.featuredImageAlt || translation.title || '',
        authorName: this.cleanAuthorName(b.authorName),
        authorAvatar: this.resolveAuthorAvatar(b),
        authorBio: b.author?.bio || '',
        authorLinkedin: b.author?.linkedinUrl || '',
        authorTwitter: b.author?.twitterUrl || '',
        author: {
          id: b.author?.id || b.authorId || '',
          name: this.cleanAuthorName(b.authorName),
          avatar: this.resolveAuthorAvatar(b),
          bio: b.author?.bio || '',
          linkedinUrl: b.author?.linkedinUrl || '',
          twitterUrl: b.author?.twitterUrl || '',
        },
        publishedAt: b.publishDate instanceof Date ? b.publishDate.toISOString() : b.publishDate,
        readTimeMinutes: b.readTimeMinutes,
        categories: cats,
        primaryCategory: cats[0]?.name || '',
        tags: tags,
        categoryIds: b.categoryIds || [],
        tagIds: b.tagIds || [],
        // TRD §11 SEO fields
        seo: {
          metaTitle: translation.metaTitle || translation.title,
          metaDescription: translation.metaDescription || translation.excerpt,
          metaKeywords: translation.metaKeywords,
          canonicalUrl:
            translation.canonicalUrl ||
            this.buildPublicArticleUrl(b.website, translation.slug),
          focusKeyword: translation.focusKeyword,
          robots: translation.robots || 'index, follow',
          schemaType: translation.schemaType || 'BlogPosting',
          customSchema: sanitizeCustomSchema(translation.customSchema),
          ogTitle: translation.ogTitle || translation.title,
          ogDescription: translation.ogDescription || translation.excerpt,
          ogImage: this.normalizeMediaUrl(translation.ogImage || b.featuredImage),
          twitterTitle: translation.twitterTitle || translation.title,
          twitterDescription: translation.twitterDescription || translation.excerpt,
          twitterImage: this.normalizeMediaUrl(translation.twitterImage || b.featuredImage),
          // TRD §11: "The API also exposes canonical and hreflang data so consuming sites can emit correct <head> tags"
          hreflang: (b.translations || []).map((t: any) => ({
            lang: t.lang,
            href: `${this.buildPublicArticleUrl(b.website, t.slug)}?lang=${t.lang}`,
          })),
        },
        // TRD §11: Schema.org JSON-LD for consuming sites (Dynamic per-blog schema support)
        schemaJsonLd: this.resolveSchemaJsonLd(b, translation),
      },
    };
  }

  /**
   * TRD §11: Dynamic / Custom Schema.org JSON-LD resolver
   * Supports custom JSON-LD (e.g. FAQPage, HowTo) or dynamic schemaType (Article, NewsArticle, etc.)
   */
  private resolveSchemaJsonLd(b: any, translation: any): any {
    const parsedCustom = parseCustomSchemaObject(translation.customSchema);
    if (parsedCustom) {
      return parsedCustom;
    }
    if (translation.customSchema && typeof translation.customSchema === 'string' && translation.customSchema.trim()) {
      this.logger.warn(
        `[resolveSchemaJsonLd] Invalid customSchema JSON for blog ${b?.id || 'unknown'} (${translation.slug || ''}); falling back to auto schema.`,
      );
    }

    const schemaType = translation.schemaType || 'BlogPosting';
    return {
      '@context': 'https://schema.org',
      '@type': schemaType,
      headline: translation.title,
      image: b.featuredImage ? [this.normalizeMediaUrl(b.featuredImage)] : [],
      datePublished: b.publishDate instanceof Date ? b.publishDate.toISOString() : b.publishDate,
      dateModified: b.updatedAt instanceof Date ? b.updatedAt.toISOString() : new Date().toISOString(),
      author: {
        '@type': 'Person',
        name: this.cleanAuthorName(b.authorName),
        ...(b.author?.bio ? { description: b.author.bio } : {}),
        ...(this.resolveAuthorAvatar(b) ? { image: this.resolveAuthorAvatar(b) } : {}),
        ...((b.author?.linkedinUrl || b.author?.twitterUrl)
          ? { sameAs: [b.author?.linkedinUrl, b.author?.twitterUrl].filter(Boolean) }
          : {}),
      },
      description: translation.excerpt,
    };
  }

  // ─── TRD §13: key format blog:{website}:{slug}:{lang}
  async getBlogBySlug(slug: string, websiteId: string, lang = 'en', bypassCache = false, _hasExplicitLang = false) {
    // TRD §13: "checks Redis first (key: blog:{website}:{slug}:{lang})"
    const cacheKey = `blog:${websiteId}:${slug}:${lang}`;
    const notFoundKey = `blog:404:${websiteId}:${slug}:${lang}`;
    if (!bypassCache) {
      const cached = await this.redis.get<unknown>(cacheKey);
      if (cached) return cached;
      const isCached404 = await this.redis.get<string>(notFoundKey);
      if (isCached404 === '1') {
        throw new NotFoundException(`No published article found for slug "${slug}"`);
      }
    }

    const blogIncludes = {
      website: true,
      author: { select: { id: true, name: true, avatar: true, bio: true, linkedinUrl: true, twitterUrl: true } },
      translations: { select: { lang: true, slug: true, title: true } },
      blogCategories: {
        include: {
          category: { select: { id: true, name: true, slug: true } },
        },
      },
      blogTags: {
        include: {
          tag: { select: { id: true, name: true, slug: true } },
        },
      },
    };

    // 1. Direct match by slug, lang, and website (latest updated first)
    let translation = await this.prisma.blogTranslation.findFirst({
      where: {
        slug,
        lang,
        blog: { websiteId, status: 'Published' },
      },
      orderBy: {
        blog: { updatedAt: 'desc' },
      },
      include: {
        blog: {
          include: blogIncludes,
        },
      },
    });

    // 2. Fallback: Check if slug exists in ANY language for this website
    if (!translation) {
      const matchAny = await this.prisma.blogTranslation.findFirst({
        where: {
          slug,
          blog: { websiteId, status: 'Published' },
        },
        orderBy: {
          blog: { updatedAt: 'desc' },
        },
        include: {
          blog: {
            include: {
              ...blogIncludes,
              translations: true,
            },
          },
        },
      });

      if (matchAny) {
        const resolved =
          matchAny.blog.translations.find((t) => t.lang === lang) ||
          matchAny.blog.translations.find((t) => t.lang === 'en') ||
          matchAny;

        translation = {
          ...resolved,
          blog: matchAny.blog,
        };
      }
    }

    // 3. 301 Redirect Check: Check if slug was modified and redirected
    if (!translation) {
      const cleanSlug = slug.trim().replace(/^\/+|\/+$/g, '').replace(/^blog\//, '');
      const redirect = await this.prisma.redirect.findFirst({
        where: {
          websiteId,
          OR: [
            { fromSlug: slug },
            { fromSlug: cleanSlug },
            { fromSlug: `/${cleanSlug}` },
            { fromSlug: `/blog/${cleanSlug}` },
            { fromSlug: `blog/${cleanSlug}` },
          ],
        },
      });

      if (redirect) {
        // Resolve redirect chains (e.g. A -> B -> C)
        let finalToSlug = redirect.toSlug.trim().replace(/^\/+|\/+$/g, '').replace(/^blog\//, '');
        let hops = 0;
        while (hops < 5) {
          const nextRedirect = await this.prisma.redirect.findFirst({
            where: {
              websiteId,
              OR: [
                { fromSlug: finalToSlug },
                { fromSlug: `/${finalToSlug}` },
                { fromSlug: `/blog/${finalToSlug}` },
              ],
            },
          });
          if (nextRedirect && nextRedirect.toSlug && nextRedirect.toSlug !== finalToSlug) {
            finalToSlug = nextRedirect.toSlug.trim().replace(/^\/+|\/+$/g, '').replace(/^blog\//, '');
            hops++;
          } else {
            break;
          }
        }

        // Fetch target article by new slug
        const targetTranslation = await this.prisma.blogTranslation.findFirst({
          where: {
            OR: [
              { slug: finalToSlug },
              { slug: redirect.toSlug },
              { slug: redirect.toSlug.trim().replace(/^\/+|\/+$/g, '') },
            ],
            blog: { websiteId, status: 'Published' },
          },
          include: {
            blog: {
              include: {
                ...blogIncludes,
                translations: true,
              },
            },
          },
        });

        if (targetTranslation) {
          const resolved =
            targetTranslation.blog.translations.find((t) => t.lang === lang) ||
            targetTranslation.blog.translations.find((t) => t.lang === 'en') ||
            targetTranslation;

          const redirectResult = await this.formatBlogDetail(
            { ...resolved, blog: targetTranslation.blog },
            { statusCode: redirect.statusCode || 301, fromSlug: slug, toSlug: finalToSlug },
          );
          await this.redis.set(cacheKey, redirectResult, 300);
          return redirectResult;
        }
      }

      await this.redis.set(notFoundKey, '1', 60).catch(() => {});
      throw new NotFoundException(`No published article found for slug "${slug}"`);
    }

    const result = await this.formatBlogDetail(translation);
    // TRD §16: Populate cache — TTL 3600s for individual blog detail
    await this.redis.set(cacheKey, result, 3600);
    return result;
  }

  // ─── TRD §13: key format cats:{website}
  async getCategories(websiteId: string) {
    if (!websiteId || websiteId === 'all') {
      return { success: true, data: [] };
    }
    const cacheKey = `cats:${websiteId}`;
    const cached = await this.redis.get<unknown>(cacheKey);
    if (cached) return cached;

    const categories = await this.prisma.category.findMany({
      where: { websiteId },
      orderBy: { name: 'asc' },
    });

    const result = { success: true, data: categories };
    await this.redis.set(cacheKey, result, 3600);
    return result;
  }

  // ─── TRD §13: key format tags:{website}
  async getTags(websiteId: string) {
    if (!websiteId || websiteId === 'all') {
      return { success: true, data: [] };
    }
    const cacheKey = `tags:${websiteId}`;
    const cached = await this.redis.get<unknown>(cacheKey);
    if (cached) return cached;

    const tags = await this.prisma.tag.findMany({
      where: { websiteId },
      orderBy: { name: 'asc' },
    });

    const result = { success: true, data: tags };
    await this.redis.set(cacheKey, result, 3600);
    return result;
  }

  // ─── TRD §4 + §12: PostgreSQL Full-Text Search — key format search:{website}:{q}:{lang}
  // Uses tsvector generated column + GIN index (add_fts_search_vector.sql migration required)
  // Falls back to ilike if FTS column is not yet available (zero-downtime migration window)
  async search(query: string, websiteId: string, lang = 'en', limit = 10) {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 10, 50));
    if (!query?.trim()) {
      return { success: true, query, meta: { count: 0 }, data: [] };
    }

    const cacheKey = `search:${websiteId}:${encodeURIComponent(query)}:${lang}:${safeLimit}`;
    const cached = await this.redis.get<unknown>(cacheKey);
    if (cached) return cached;

    let matches: any[] = [];

    try {
      // ── Primary: PostgreSQL FTS via tsvector + plainto_tsquery ──────────
      // plainto_tsquery safely handles arbitrary user input (no injection risk)
      // ts_rank_cd weights: {D=0.1, C=0.2, B=0.4, A=1.0} (title=A, excerpt=B, content=C)
      matches = await this.prisma.$queryRaw<any[]>`
        SELECT
          bt.id,
          bt.blog_id       AS "blogId",
          bt.title,
          bt.slug,
          bt.excerpt,
          bt.lang,
          b.featured_image AS "featuredImage",
          b.publish_date   AS "publishDate",
          b.author_name    AS "authorName",
          b.read_time_minutes AS "readTimeMinutes",
          b.view_count     AS "viewCount",
          ts_rank_cd(bt.search_vector, plainto_tsquery('english', ${query})) AS rank
        FROM blog_translations bt
        JOIN blogs b ON bt.blog_id = b.id
        WHERE bt.lang           = ${lang}
          AND b.website_id      = ${websiteId}
          AND b.status          = 'Published'
          AND bt.search_vector @@ plainto_tsquery('english', ${query})
        ORDER BY rank DESC
        LIMIT ${safeLimit}
      `;
    } catch (ftsError: any) {
      // FTS column not yet migrated — graceful fallback to ilike
      if (
        ftsError.message?.includes('search_vector') ||
        ftsError.message?.includes('column') ||
        ftsError.code === '42703'
      ) {
        this.prisma['logger']?.warn?.(
          `FTS column not available, falling back to ilike search. Run: pnpm run fts:migrate`,
        );
        const fallback = await this.prisma.blogTranslation.findMany({
          where: {
            lang,
            blog: { websiteId, status: 'Published' },
            OR: [
              { title:   { contains: query, mode: 'insensitive' } },
              { excerpt: { contains: query, mode: 'insensitive' } },
              { content: { contains: query, mode: 'insensitive' } },
            ],
          },
          take: safeLimit,
          include: { blog: true },
        });
        matches = fallback.map((m) => ({
          blogId: m.blogId,
          title:  m.title,
          slug:   m.slug,
          excerpt: m.excerpt,
          featuredImage: m.blog.featuredImage,
          publishDate:   m.blog.publishDate?.toISOString(),
          rank: 0,
        }));
      } else {
        throw ftsError;
      }
    }

    const result = {
      success: true,
      query,
      meta: { count: matches.length, engine: 'postgresql-fts' },
      data: matches.map((m) => ({
        id:           m.blogId,
        title:        m.title,
        slug:         m.slug,
        excerpt:      m.excerpt,
        featuredImage: this.normalizeMediaUrl(m.featuredImage),
        publishDate:  m.publishDate instanceof Date
          ? m.publishDate.toISOString()
          : m.publishDate,
        rank: parseFloat(m.rank ?? '0'),
      })),
    };

    await this.redis.set(cacheKey, result, 60);
    return result;
  }


  // ─── TRD §12: GET /blogs/latest?website= (Latest published articles)
  async getLatestBlogs(websiteId: string, lang = 'en', limit = 5) {
    const cacheKey = `blogs:${websiteId}:latest:${lang}:${limit}`;
    const cached = await this.redis.get<unknown>(cacheKey);
    if (cached) return cached;

    const blogs = await this.prisma.blog.findMany({
      where: { websiteId, status: 'Published' },
      take: limit,
      orderBy: { publishDate: 'desc' },
      include: {
        translations: true,
        website: { select: { domain: true, name: true } },
      },
    });

    const data = blogs.map((b) => {
      const tr =
        b.translations.find((t) => t.lang === lang) ||
        b.translations.find((t) => t.lang === 'en') ||
        b.translations[0];
      return {
        id: b.id,
        slug: tr?.slug || b.id,
        title: tr?.title || 'Untitled',
        excerpt: tr?.excerpt || '',
        featuredImage: this.normalizeMediaUrl(b.featuredImage),
        authorName: b.authorName,
        publishDate: b.publishDate?.toISOString(),
        readTimeMinutes: b.readTimeMinutes,
        viewCount: b.viewCount,
      };
    });

    const result = { success: true, count: data.length, data };
    await this.redis.set(cacheKey, result, 300); // 5 min TTL
    return result;
  }

  // ─── TRD §12: GET /blogs/popular?website= (Most-viewed published articles)
  async getPopularBlogs(websiteId: string, lang = 'en', limit = 5) {
    const cacheKey = `blogs:${websiteId}:popular:${lang}:${limit}`;
    const cached = await this.redis.get<unknown>(cacheKey);
    if (cached) return cached;

    const blogs = await this.prisma.blog.findMany({
      where: { websiteId, status: 'Published' },
      take: limit,
      orderBy: { viewCount: 'desc' },
      include: {
        translations: true,
        website: { select: { domain: true, name: true } },
      },
    });

    const data = blogs.map((b) => {
      const tr =
        b.translations.find((t) => t.lang === lang) ||
        b.translations.find((t) => t.lang === 'en') ||
        b.translations[0];
      return {
        id: b.id,
        slug: tr?.slug || b.id,
        title: tr?.title || 'Untitled',
        excerpt: tr?.excerpt || '',
        featuredImage: this.normalizeMediaUrl(b.featuredImage),
        authorName: b.authorName,
        publishDate: b.publishDate?.toISOString(),
        readTimeMinutes: b.readTimeMinutes,
        viewCount: b.viewCount,
      };
    });

    const result = { success: true, count: data.length, data };
    await this.redis.set(cacheKey, result, 300); // 5 min TTL
    return result;
  }

  // ─── TRD §10: GET /v1/redirects (301 Permanent Redirects for Edge Middleware)
  async getRedirects(websiteId: string) {
    const cacheKey = `redirects:${websiteId}`;
    const cached = await this.redis.get<unknown>(cacheKey);
    if (cached) return cached;

    const redirects = await this.prisma.redirect.findMany({
      where: { websiteId },
      select: {
        fromSlug: true,
        toSlug: true,
        statusCode: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    const result = { success: true, count: redirects.length, data: redirects };
    await this.redis.set(cacheKey, result, 3600); // 1 hour TTL
    return result;
  }

  // ─── Cache Invalidation (called by blogs.service on publish/update/delete)
  // TRD §13: "On publish/update, a webhook triggers on-demand revalidation"
  // Redis keys are also invalidated so next hit reads fresh data from Postgres.
  async invalidateBlogCache(websiteId: string, slug: string): Promise<void> {
    // Invalidate all lang variants of this specific blog
    await this.redis.delPattern(`blog:${websiteId}:${slug}:*`);
    // Invalidate all paginated list caches for this website
    await this.redis.delPattern(`blogs:${websiteId}:*`);
    // Invalidate search cache for this website
    await this.redis.delPattern(`search:${websiteId}:*`);
  }

  async invalidateTaxonomyCache(websiteId: string): Promise<void> {
    await this.redis.del(`cats:${websiteId}`);
    await this.redis.del(`tags:${websiteId}`);
  }

  async invalidateRedirectsCache(websiteId: string): Promise<void> {
    await this.redis.del(`redirects:${websiteId}`);
  }
}
