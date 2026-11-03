import { CadenceAlertService } from '../modules/blogs/cadence-alert.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisProvider } from '../common/providers/redis.provider';
import { EmailService } from '../modules/email/email.service';

describe('CadenceAlertService - Audience Filtration & Anti-Spam Architecture', () => {
  let service: CadenceAlertService;
  let mockPrisma: any;
  let mockRedis: any;
  let mockEmail: any;

  beforeEach(() => {
    mockRedis = {
      acquireLock: jest.fn().mockResolvedValue(true),
    };

    mockEmail = {
      sendConsolidatedWeeklyDigest: jest.fn().mockResolvedValue(true),
      sendTargetCadenceAlert: jest.fn().mockResolvedValue(true),
    };

    mockPrisma = {
      website: {
        findMany: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
      },
      user: {
        findMany: jest.fn(),
      },
      userRoleAssignment: {
        findMany: jest.fn(),
      },
      blog: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      systemNotification: {
        create: jest.fn().mockResolvedValue({}),
      },
      suppressedEmail: {
        findMany: jest.fn().mockResolvedValue([
          { email: 'queennmarry@jupsoft.com', reason: 'bounced' },
          { email: 'pinegrove@jupsoft.com', reason: 'bounced' },
        ]),
      },
    };

    service = new CadenceAlertService(
      mockPrisma as PrismaService,
      mockRedis as RedisProvider,
      mockEmail as EmailService,
    );
  });

  it('Rule 1 & 3: Super Admins receive exactly ONE consolidated digest; DevOps and Developers are strictly excluded', async () => {
    // 2 active websites behind target
    mockPrisma.website.findMany.mockResolvedValue([
      {
        id: 'site-1',
        name: 'Jupsoft Cloud',
        domain: 'jupsoft.com',
        monthlyBlogTarget: 15,
        targetAlertEnabled: true,
      },
      {
        id: 'site-2',
        name: 'DigifyNext Marketing',
        domain: 'digifynext.com',
        monthlyBlogTarget: 20,
        targetAlertEnabled: true,
      },
    ]);

    // Super Admin list includes legitimate admins and devops
    mockPrisma.user.findMany.mockResolvedValue([
      { id: 'usr-1', email: 'virajverse016@gmail.com', name: 'Viraj' },
      { id: 'usr-2', email: 'sachin@jupsoft.com', name: 'Sachin' },
      { id: 'usr-devops', email: 'devops@jupsoft.com', name: 'DevOps Team' },
      { id: 'usr-dev', email: 'developer@jupsoft.com', name: 'Developer User' },
    ]);

    // Assignments
    mockPrisma.userRoleAssignment.findMany.mockResolvedValue([]);

    await service.handleWeeklyCadenceAlert();

    // Consolidated digest called for Viraj and Sachin only
    expect(mockEmail.sendConsolidatedWeeklyDigest).toHaveBeenCalledTimes(2);

    const sentEmails = mockEmail.sendConsolidatedWeeklyDigest.mock.calls.map((c: any) => c[0].toEmail);
    expect(sentEmails).toContain('virajverse016@gmail.com');
    expect(sentEmails).toContain('sachin@jupsoft.com');
    expect(sentEmails).not.toContain('devops@jupsoft.com');
    expect(sentEmails).not.toContain('developer@jupsoft.com');

    // Both websites summarized in the digest payload
    const virajPayload = mockEmail.sendConsolidatedWeeklyDigest.mock.calls[0][0];
    expect(virajPayload.websites.length).toBe(2);
    expect(virajPayload.websites[0].websiteName).toBe('Jupsoft Cloud');
    expect(virajPayload.websites[1].websiteName).toBe('DigifyNext Marketing');
  });

  it('Rule 1: Suspended users and known bouncing addresses are excluded from individual alerts', async () => {
    mockPrisma.website.findMany.mockResolvedValue([
      {
        id: 'site-1',
        name: 'GDGoenka_Sector10AGurugram',
        domain: 'gdgoenkagurgaon.org',
        monthlyBlogTarget: 20,
        targetAlertEnabled: true,
      },
    ]);

    // Super Admins empty for this test
    mockPrisma.user.findMany.mockResolvedValue([]);

    mockPrisma.userRoleAssignment.findMany.mockResolvedValue([
      {
        role: 'Content Writer',
        user: {
          id: 'usr-suspended',
          email: 'gdgoenkagurgaon@jupsoft.com',
          name: 'GDgoenka Suspended',
          status: 'suspended', // Suspended!
        },
      },
      {
        role: 'Publisher',
        user: {
          id: 'usr-bounce',
          email: 'queennmarry@jupsoft.com',
          name: 'Queen Mary Desk',
          status: 'active',
        },
      },
      {
        role: 'Content Writer',
        user: {
          id: 'usr-writer',
          email: 'surendra@indiainternets.com',
          name: 'Surendra',
          status: 'active',
        },
      },
    ]);

    await service.handleWeeklyCadenceAlert();

    // Only active, non-bouncing writer receives alert
    expect(mockEmail.sendTargetCadenceAlert).toHaveBeenCalledTimes(1);
    expect(mockEmail.sendTargetCadenceAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        toEmail: 'surendra@indiainternets.com',
        websiteName: 'GDGoenka_Sector10AGurugram',
      }),
    );
  });

  it('Rule 2: External school client office emails never receive negative target deficit alerts', async () => {
    mockPrisma.website.findMany.mockResolvedValue([
      {
        id: 'site-gd',
        name: 'GDGoenka_Sector10AGurugram',
        domain: 'gdgoenkagurgaon.org',
        ownerEmail: 'office@gdgoenkagurugram.in', // External school office
        monthlyBlogTarget: 20,
        targetAlertEnabled: true,
      },
    ]);

    mockPrisma.user.findMany.mockResolvedValue([]);

    mockPrisma.userRoleAssignment.findMany.mockResolvedValue([
      {
        role: 'Content Writer',
        user: {
          id: 'usr-writer',
          email: 'office@gdgoenkagurugram.in',
          name: 'School Office',
          status: 'active',
        },
      },
      {
        role: 'Website Admin',
        user: {
          id: 'usr-admin',
          email: 'digifynextnoida@gmail.com',
          name: 'DigifyNext Admin',
          status: 'active',
        },
      },
    ]);

    await service.handleWeeklyCadenceAlert();

    // School office is filtered out; internal admin receives the alert
    const sentEmails = mockEmail.sendTargetCadenceAlert.mock.calls.map((c: any) => c[0].toEmail);
    expect(sentEmails).not.toContain('office@gdgoenkagurugram.in');
    expect(sentEmails).toContain('digifynextnoida@gmail.com');
  });

  it('Rule 4: Super Admins who already received consolidated digest do NOT get duplicate individual site alerts', async () => {
    mockPrisma.website.findMany.mockResolvedValue([
      {
        id: 'site-1',
        name: 'Jupsoft Cloud',
        domain: 'jupsoft.com',
        monthlyBlogTarget: 15,
        targetAlertEnabled: true,
      },
    ]);

    // Viraj is Super Admin
    mockPrisma.user.findMany.mockResolvedValue([
      { id: 'usr-viraj', email: 'virajverse016@gmail.com', name: 'Viraj' },
    ]);

    // Viraj is also assigned to site-1
    mockPrisma.userRoleAssignment.findMany.mockResolvedValue([
      {
        role: 'Super Admin',
        user: {
          id: 'usr-viraj',
          email: 'virajverse016@gmail.com',
          name: 'Viraj',
          status: 'active',
        },
      },
      {
        role: 'Content Writer',
        user: {
          id: 'usr-umesh',
          email: 'umesh@indiainternets.com',
          name: 'Umesh',
          status: 'active',
        },
      },
    ]);

    await service.handleWeeklyCadenceAlert();

    // Consolidated digest sent to Viraj once
    expect(mockEmail.sendConsolidatedWeeklyDigest).toHaveBeenCalledTimes(1);

    // Individual site alert ONLY sent to Umesh; Viraj is not spammed with duplicate
    const cadenceSent = mockEmail.sendTargetCadenceAlert.mock.calls.map((c: any) => c[0].toEmail);
    expect(cadenceSent).toContain('umesh@indiainternets.com');
    expect(cadenceSent).not.toContain('virajverse016@gmail.com');
  });
});
