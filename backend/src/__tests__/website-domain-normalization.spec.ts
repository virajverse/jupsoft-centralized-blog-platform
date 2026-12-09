import { BadRequestException } from '@nestjs/common';
import { WebsitesService } from '../modules/websites/websites.service';

describe('WebsitesService - Domain Normalization', () => {
  let service: WebsitesService;
  const mockPrisma: any = {
    website: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    mediaAsset: { createMany: jest.fn() },
    systemAuditLog: { create: jest.fn() },
  };
  const mockRedis: any = {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new WebsitesService(mockPrisma, mockRedis);
  });

  it('strips https://, double protocols, https// typos, and paths on create()', async () => {
    mockPrisma.website.findFirst.mockResolvedValueOnce(null);
    mockPrisma.website.create.mockImplementation(async ({ data }: any) => ({
      id: data.id,
      name: data.name,
      domain: data.domain,
    }));

    const created = await service.create({
      name: 'EzyAdmission',
      domain: '  https://https//EzyAdmission.com/blog/test?x=1  ',
    } as any);

    expect(mockPrisma.website.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          domain: 'ezyadmission.com',
        }),
      }),
    );
    expect(created.domain).toBe('ezyadmission.com');
  });

  it('normalizes domain on update() even when protocol or trailing slash is provided', async () => {
    mockPrisma.website.findUnique.mockResolvedValueOnce({
      id: 'site-ezy',
      name: 'EzyAdmission',
      domain: 'ezyadmission.com',
      apiKey: 'secret',
    });
    mockPrisma.website.findFirst.mockResolvedValueOnce(null);
    mockPrisma.website.update.mockImplementation(async ({ data }: any) => ({
      id: 'site-ezy',
      domain: data.domain,
    }));

    const updated = await service.update('site-ezy', {
      domain: 'https://ezyadmission.com/',
    } as any);

    expect(mockPrisma.website.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'site-ezy' },
        data: expect.objectContaining({
          domain: 'ezyadmission.com',
        }),
      }),
    );
    expect(updated.domain).toBe('ezyadmission.com');
  });

  it('rejects empty domain after stripping protocol', async () => {
    await expect(
      service.create({ name: 'Bad', domain: 'https:///' } as any),
    ).rejects.toThrow(BadRequestException);
  });
});
