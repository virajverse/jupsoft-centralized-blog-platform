/**
 * TAXONOMY CONTROLLER TESTS
 * Covers: child category guard, requiresConfirmation guard, force delete + cache busting, and live count mapping.
 */
import { TaxonomyController } from '../modules/taxonomy/taxonomy.controller';

describe('TaxonomyController - Category Deletion & Cache Synchronization', () => {
  let controller: TaxonomyController;
  let mockPrisma: any;
  let mockSupabaseSync: any;
  let mockRedis: any;
  const superAdmin = {
    id: 'usr-superadmin',
    name: 'Super Admin',
    roles: ['Super Admin'],
    roleAssignments: [{ isGlobal: true, role: 'Website Admin' }],
  };

  beforeEach(() => {
    mockPrisma = {
      category: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        count: jest.fn(),
        delete: jest.fn(),
      },
      blog: {
        count: jest.fn(),
      },
      systemAuditLog: {
        create: jest.fn().mockResolvedValue({}),
      },
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
    };
    mockSupabaseSync = {
      syncCategory: jest.fn().mockResolvedValue(undefined),
      deleteCategory: jest.fn().mockResolvedValue(undefined),
    };
    mockRedis = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
      delPattern: jest.fn().mockResolvedValue(undefined),
    };
    controller = new TaxonomyController(mockPrisma, mockSupabaseSync, mockRedis);
  });

  it('uses authoritative _count.blogCategories (even 0) instead of stale category.count', async () => {
    mockPrisma.category.findMany.mockResolvedValue([
      {
        id: 'cat-sub',
        websiteId: 'site-popwave',
        name: 'Drinks',
        slug: 'drinks',
        parentId: 'cat-parent',
        description: '',
        count: 5, // stale legacy column value
        _count: { blogCategories: 0 },
      },
    ]);

    const list = await controller.listCategories('site-popwave', superAdmin);
    expect(list).toHaveLength(1);
    expect(list[0].count).toBe(0);
  });

  it('blocks deleting a parent category that still has child subcategories', async () => {
    mockPrisma.category.findUnique.mockResolvedValue({
      id: 'cat-food',
      websiteId: 'site-popwave',
      name: 'Food',
    });
    mockPrisma.category.count.mockResolvedValue(2);

    const res = await controller.deleteCategory('cat-food', '', superAdmin, '127.0.0.1');
    expect(res.success).toBe(false);
    expect((res as any).hasChildren).toBe(true);
    expect((res as any).childCount).toBe(2);
    expect(mockPrisma.category.delete).not.toHaveBeenCalled();
  });

  it('returns requiresConfirmation when category is still assigned to blogs without force=true', async () => {
    mockPrisma.category.findUnique.mockResolvedValue({
      id: 'cat-drinks',
      websiteId: 'site-popwave',
      name: 'Drinks',
    });
    mockPrisma.category.count.mockResolvedValue(0);
    mockPrisma.blog.count.mockResolvedValue(1);

    const res = await controller.deleteCategory('cat-drinks', '', superAdmin, '127.0.0.1');
    expect(res.success).toBe(false);
    expect((res as any).requiresConfirmation).toBe(true);
    expect((res as any).affectedBlogsCount).toBe(1);
    expect(mockPrisma.category.delete).not.toHaveBeenCalled();
  });

  it('force-deletes category when force=true, cleans array refs, and clears both taxonomy & blog caches', async () => {
    mockPrisma.category.findUnique.mockResolvedValue({
      id: 'cat-drinks',
      websiteId: 'site-popwave',
      name: 'Drinks',
    });
    mockPrisma.category.count.mockResolvedValue(0);
    mockPrisma.blog.count.mockResolvedValue(1);
    mockPrisma.category.delete.mockResolvedValue({ id: 'cat-drinks' });

    const res = await controller.deleteCategory('cat-drinks', 'true', superAdmin, '127.0.0.1');
    expect(res.success).toBe(true);
    expect(mockPrisma.category.delete).toHaveBeenCalledWith({ where: { id: 'cat-drinks' } });
    expect(mockPrisma.$executeRawUnsafe).toHaveBeenCalled();
    expect(mockRedis.delPattern).toHaveBeenCalledWith('admin:categories:*');
    expect(mockRedis.delPattern).toHaveBeenCalledWith('admin:blogs:*');
    expect(mockRedis.delPattern).toHaveBeenCalledWith('cats:site-popwave*');
    expect(mockRedis.delPattern).toHaveBeenCalledWith('blogs:site-popwave:*');
  });
});
