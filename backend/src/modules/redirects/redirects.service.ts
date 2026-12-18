import { Injectable, NotFoundException, BadRequestException, ForbiddenException, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisProvider } from '../../common/providers/redis.provider';
import { CreateRedirectDto } from './dto/redirect.dto';
import { SupabaseSyncService } from '../supabase-sync/supabase-sync.service';

@Injectable()
export class RedirectsService {
  constructor(
    private prisma: PrismaService,
    private redis: RedisProvider,
    @Optional() private supabaseSync?: SupabaseSyncService,
  ) {}

  private isGlobalUser(user?: any): boolean {
    if (!user) return true;
    return Boolean(
      user.roles?.includes('Super Admin') ||
      user.roleAssignments?.some((ra: any) => ra.isGlobal && ra.role === 'Website Admin'),
    );
  }

  private assertWebsiteAccess(websiteId: string, user?: any): void {
    if (!user || this.isGlobalUser(user)) return;
    const allowed = (user.roleAssignments || []).filter((ra: any) => ra.websiteId).map((ra: any) => ra.websiteId);
    if (!allowed.includes(websiteId)) {
      throw new ForbiddenException(`Access denied: you do not have permission for website "${websiteId}".`);
    }
  }

  async findAll(websiteId?: string, user?: any) {
    const isGlobal = this.isGlobalUser(user);
    const userScope = !isGlobal && user ? `user:${user.id}` : 'global';
    const cacheKey = `admin:redirects:${userScope}:${websiteId || 'all'}`;
    const cached = await this.redis.get<any>(cacheKey);
    if (cached) return cached;

    const where: any = {};
    if (!isGlobal && user) {
      const allowed = (user.roleAssignments || []).filter((ra: any) => ra.websiteId).map((ra: any) => ra.websiteId);
      if (websiteId && websiteId !== 'all') {
        this.assertWebsiteAccess(websiteId, user);
        where.websiteId = websiteId;
      } else {
        where.websiteId = { in: allowed };
      }
    } else if (websiteId && websiteId !== 'all') {
      where.websiteId = websiteId;
    }

    const redirects = await this.prisma.redirect.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        website: { select: { name: true, domain: true } },
      },
    });

    await this.redis.set(cacheKey, redirects, 120);
    return redirects;
  }

  async create(dto: CreateRedirectDto, user: any, ipAddress?: string) {
    this.assertWebsiteAccess(dto.websiteId, user);
    const cleanFrom = dto.fromSlug.trim().replace(/^\/+|\/+$/g, '');
    const cleanTo = dto.toSlug.trim().replace(/^\/+|\/+$/g, '');

    if (cleanFrom.toLowerCase() === cleanTo.toLowerCase()) {
      throw new BadRequestException('A redirect cannot point to itself (self-referential loop).');
    }

    const circular = await this.prisma.redirect.findFirst({
      where: {
        websiteId: dto.websiteId,
        fromSlug: cleanTo,
        toSlug: cleanFrom,
      },
    });
    if (circular) {
      throw new BadRequestException(`Circular redirect loop detected: "${cleanTo}" already redirects back to "${cleanFrom}".`);
    }

    const redirect = await this.prisma.redirect.upsert({
      where: {
        websiteId_fromSlug: {
          websiteId: dto.websiteId,
          fromSlug: cleanFrom,
        },
      },
      update: {
        toSlug: cleanTo,
        statusCode: dto.statusCode || 301,
      },
      create: {
        websiteId: dto.websiteId,
        fromSlug: cleanFrom,
        toSlug: cleanTo,
        statusCode: dto.statusCode || 301,
      },
    });

    // Invalidate Redis caches
    await this.redis.del(`redirects:${dto.websiteId}`);
    await this.redis.delPattern(`blog:${dto.websiteId}:${cleanFrom}:*`);
    await this.redis.delPattern('admin:redirects:*');

    // Record in audit log
    await this.prisma.systemAuditLog.create({
      data: {
        userName: user.name,
        role: user.roles[0] || 'User',
        websiteId: dto.websiteId,
        event: 'redirect.created',
        ipAddress: ipAddress || '',
        details: `Created 301 rule: /${cleanFrom} → /${cleanTo}`,
      },
    });

    this.supabaseSync?.syncRedirect(redirect.id).catch(() => {});
    return redirect;
  }

  async delete(id: string, user: any, ipAddress?: string) {
    const redirect = await this.prisma.redirect.findUnique({ where: { id } });
    if (!redirect) {
      throw new NotFoundException(`Redirect rule with ID "${id}" not found`);
    }
    this.assertWebsiteAccess(redirect.websiteId, user);

    await this.prisma.redirect.delete({ where: { id } });

    // Invalidate Redis caches
    await this.redis.del(`redirects:${redirect.websiteId}`);
    await this.redis.delPattern(`blog:${redirect.websiteId}:${redirect.fromSlug}:*`);
    await this.redis.delPattern('admin:redirects:*');

    await this.prisma.systemAuditLog.create({
      data: {
        userName: user.name,
        role: user.roles[0] || 'User',
        websiteId: redirect.websiteId,
        event: 'redirect.deleted',
        ipAddress: ipAddress || '',
        details: `Deleted 301 redirect: /${redirect.fromSlug}`,
      },
    });

    this.supabaseSync?.deleteRedirect(id).catch(() => {});
    return { success: true, message: 'Redirect rule deleted' };
  }
}
