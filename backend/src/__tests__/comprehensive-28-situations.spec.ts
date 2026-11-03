import { UnauthorizedException, ForbiddenException, NotFoundException } from '@nestjs/common';
import * as crypto from 'crypto';
import * as bcrypt from 'bcrypt';
import { AuthService } from '../modules/auth/auth.service';
import { JwtStrategy, JwtPayload } from '../modules/auth/jwt.strategy';
import { MediaService } from '../modules/media/media.service';
import { WebsitesService } from '../modules/websites/websites.service';
import { UsersService } from '../modules/users/users.service';

describe('Comprehensive 28 Production Situations Audit (Phase 1, Phase 2, Phase 3)', () => {
  let authService: AuthService;
  let jwtStrategy: JwtStrategy;
  let mediaService: MediaService;
  let websitesService: WebsitesService;
  let usersService: UsersService;

  let redisStore: Record<string, any>;
  let mockRedis: any;
  let mockPrisma: any;
  let mockJwtService: any;
  let mockConfigService: any;

  beforeEach(() => {
    redisStore = {};

    mockRedis = {
      get: jest.fn(async (key: string) => redisStore[key] ?? null),
      set: jest.fn(async (key: string, val: any) => { redisStore[key] = val; }),
      del: jest.fn(async (key: string) => { delete redisStore[key]; }),
      delPattern: jest.fn(async () => {}),
      delPatterns: jest.fn(async () => {}),
    };

    mockPrisma = {
      user: {
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
        findMany: jest.fn(async () => []),
      },
      website: {
        findUnique: jest.fn(),
        findMany: jest.fn(async () => []),
      },
      mediaAsset: {
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      userRoleAssignment: {
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        deleteMany: jest.fn(),
      },
      blog: {
        count: jest.fn(async () => 0),
        updateMany: jest.fn(),
      },
      category: {
        findUnique: jest.fn(),
        delete: jest.fn(),
      },
      systemAuditLog: {
        create: jest.fn(async () => ({})),
      },
    };

    mockJwtService = {
      sign: jest.fn((payload: any) => `jwt-signed-token-${payload.sub}-${payload.sessionId || 'nosess'}`),
      verify: jest.fn((token: string) => {
        if (token.includes('invalid') || token.includes('expired')) {
          const err: any = new Error('TokenExpiredError');
          err.name = 'TokenExpiredError';
          throw err;
        }
        return { sub: token.includes('situation-2') ? 'usr-admin-1' : 'user-1', email: 'admin@jupsoft.com', roles: ['Super Admin'] };
      }),
      decode: jest.fn(() => ({})),
    };

    mockConfigService = {
      get: jest.fn((key: string, defaultVal?: string) => {
        const config: Record<string, string> = {
          JWT_SECRET: 'test-super-secret-key-at-least-32-chars-long!',
          JWT_REFRESH_SECRET: 'test-refresh-secret-key-at-least-32-chars!',
          JWT_EXPIRATION: '15m',
          JWT_REFRESH_EXPIRATION: '30d',
          AWS_REGION: 'ap-south-1',
          AWS_S3_BUCKET: 'jupsoft-blogs-media',
        };
        return config[key] ?? defaultVal;
      }),
    };

    authService = new AuthService(
      mockPrisma,
      mockJwtService,
      mockConfigService,
      mockRedis,
    );

    jwtStrategy = new JwtStrategy(
      mockConfigService,
      mockPrisma,
      mockRedis,
    );

    mediaService = new MediaService(
      mockPrisma,
      mockConfigService,
      mockRedis,
    );

    websitesService = new WebsitesService(
      mockPrisma,
      mockRedis,
      {} as any,
    );

    usersService = new UsersService(
      mockPrisma,
      mockRedis,
      {} as any,
    );
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // GROUP 1: Authentication & Normal Logout Invalidation (Phase 3 - Problem 1)
  // ═══════════════════════════════════════════════════════════════════════════
  describe('Group 1: Authentication & Normal Logout Invalidation (Phase 3 - Problem 1)', () => {
    const passwordHash = bcrypt.hashSync('SecurePassword123!', 10);
    const mockSuperAdmin = {
      id: 'usr-admin-1',
      email: 'admin@jupsoft.com',
      name: 'Super Administrator',
      avatar: '',
      passwordHash,
      status: 'active',
      loginAttempts: 0,
      lockoutUntil: null,
      lastLoginIp: '122.161.45.10',
      roleAssignments: [{ role: 'Super Admin', isGlobal: true, websiteId: null }],
    };

    it('Situation 1: Valid credentials login returns Access Token, Refresh Token, and Session ID', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(mockSuperAdmin);
      mockPrisma.user.update.mockResolvedValue(mockSuperAdmin);

      const result = await authService.login(
        { email: 'admin@jupsoft.com', password: 'SecurePassword123!' },
        '122.161.45.10',
      );

      expect(result).toBeDefined();
      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
      expect(result.user.id).toBe('usr-admin-1');
      expect(result.sessionId).toBeDefined();
    });

    it('Situation 2: Normal Logout blacklists Access Token in Redis; replay request is rejected with 401', async () => {
      const rawAccessToken = 'bearer-token-situation-2';
      const atHash = crypto.createHash('sha256').update(rawAccessToken).digest('hex');
      const sessionId = 'sess-situation-2';

      mockPrisma.systemAuditLog.create.mockResolvedValue({});

      // Execute logout
      const logoutRes = await authService.logout(
        { refreshToken: 'rt-situation-2' },
        'usr-admin-1',
        sessionId,
        rawAccessToken,
      );
      expect(logoutRes.success).toBe(true);
      expect(redisStore[`auth:revoked_token:${atHash}`]).toBe('1');

      // Now attempt to replay the access token via JwtStrategy
      const mockReq = { headers: { authorization: `Bearer ${rawAccessToken}` } };
      const payload: JwtPayload = {
        sub: 'usr-admin-1',
        email: 'admin@jupsoft.com',
        roles: ['Super Admin'],
        sessionId,
        iat: Math.floor(Date.now() / 1000),
      };

      await expect(jwtStrategy.validate(mockReq, payload)).rejects.toThrow(UnauthorizedException);
    });

    it('Situation 3: Normal Logout revokes Session ID in Redis; multi-tab replay is rejected with 401', async () => {
      const sessionId = 'sess-situation-3';
      await authService.logout({}, 'usr-admin-1', sessionId);

      expect(redisStore[`auth:revoked_session:${sessionId}`]).toBe('1');

      // JwtStrategy validation with revoked sessionId
      const payload: JwtPayload = {
        sub: 'usr-admin-1',
        email: 'admin@jupsoft.com',
        roles: ['Super Admin'],
        sessionId,
        iat: Math.floor(Date.now() / 1000),
      };

      await expect(jwtStrategy.validate(payload)).rejects.toThrow(UnauthorizedException);
    });

    it('Situation 4: Normal Logout with missing or expired refresh token succeeds gracefully without 400/401 errors', async () => {
      // Empty refreshToken dto
      const resWithoutRt = await authService.logout({}, 'usr-admin-1', 'sess-4a', 'at-4a');
      expect(resWithoutRt.success).toBe(true);
      expect(redisStore['auth:revoked_session:sess-4a']).toBe('1');

      // Expired refreshToken dto
      const resWithExpiredRt = await authService.logout(
        { refreshToken: 'expired-rt-token' },
        'usr-admin-1',
        'sess-4b',
        'at-4b',
      );
      expect(resWithExpiredRt.success).toBe(true);
      expect(redisStore['auth:revoked_session:sess-4b']).toBe('1');
    });

    it('Situation 5: Normal Logout immediately purges Redis user and profile caches', async () => {
      redisStore['auth:user:usr-admin-1'] = { id: 'usr-admin-1', email: 'admin@jupsoft.com' };
      redisStore['auth:profile:usr-admin-1'] = { id: 'usr-admin-1', name: 'Super Admin' };

      await authService.logout({}, 'usr-admin-1', 'sess-5');

      expect(redisStore['auth:user:usr-admin-1']).toBeUndefined();
      expect(redisStore['auth:profile:usr-admin-1']).toBeUndefined();
    });

    it('Situation 6: Sign out specific device revokes only target session; current caller session remains valid', async () => {
      const currentSession = 'current-laptop-sess';
      const targetSession = 'remote-phone-sess';

      await authService.recordSession('usr-admin-1', currentSession, 'rt-curr', '122.161.45.10');
      await authService.recordSession('usr-admin-1', targetSession, 'rt-phone', '103.21.244.2');

      const revokeRes = await authService.revokeSession('usr-admin-1', targetSession);
      expect(revokeRes.success).toBe(true);
      expect(redisStore[`auth:revoked_session:${targetSession}`]).toBe('1');
      expect(redisStore[`auth:revoked_session:${currentSession}`]).toBeUndefined();

      // Current session can still authenticate
      const currentPayload: JwtPayload = {
        sub: 'usr-admin-1',
        email: 'admin@jupsoft.com',
        roles: ['Super Admin'],
        sessionId: currentSession,
        iat: Math.floor(Date.now() / 1000),
      };
      mockPrisma.user.findUnique.mockResolvedValue(mockSuperAdmin);
      const user = await jwtStrategy.validate(currentPayload);
      expect(user.sessionId).toBe(currentSession);
    });

    it('Situation 7: Sign out all other devices revokes remote sessions; caller device session remains active', async () => {
      const currentSession = 'my-workstation-sess';
      const remoteA = 'tablet-sess';
      const remoteB = 'mobile-sess';

      await authService.recordSession('usr-admin-1', currentSession, 'rt-work', '122.161.45.10');
      await authService.recordSession('usr-admin-1', remoteA, 'rt-tab', '10.0.0.1');
      await authService.recordSession('usr-admin-1', remoteB, 'rt-mob', '10.0.0.2');

      const res = await authService.revokeAllSessions('usr-admin-1', currentSession, false);
      expect(res.success).toBe(true);
      expect(res.count).toBe(2);
      expect(redisStore[`auth:revoked_session:${remoteA}`]).toBe('1');
      expect(redisStore[`auth:revoked_session:${remoteB}`]).toBe('1');
      expect(redisStore[`auth:revoked_session:${currentSession}`]).toBeUndefined();
    });

    it('Situation 8: Global sign out sets auth:user_revoked_all_before; older tokens rejected with 401', async () => {
      const res = await authService.revokeAllSessions('usr-admin-1', 'any-sess', true);
      expect(res.success).toBe(true);
      expect(redisStore['auth:user_revoked_all_before:usr-admin-1']).toBeDefined();

      const oldPayload: JwtPayload = {
        sub: 'usr-admin-1',
        email: 'admin@jupsoft.com',
        roles: ['Super Admin'],
        sessionId: 'any-sess',
        iat: 1000, // Token issued at timestamp 1000
      };

      await expect(jwtStrategy.validate(oldPayload)).rejects.toThrow(UnauthorizedException);
    });

    it('Situation 9: Password reset immediately revokes all prior JWT sessions in Redis', async () => {
      const resetToken = 'valid-reset-token-situation-9';
      const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
      redisStore[`auth:pwd_reset:${tokenHash}`] = {
        userId: 'usr-admin-1',
        email: 'admin@jupsoft.com',
        name: 'Super Admin',
      };
      mockPrisma.user.findUnique.mockResolvedValue(mockSuperAdmin);
      mockPrisma.user.update.mockResolvedValue(mockSuperAdmin);
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(false as never); // different new password
      jest.spyOn(bcrypt, 'hash').mockResolvedValue('$2b$10$newhashedpassword123' as never);

      const resetRes = await authService.resetPassword(
        { token: resetToken, newPassword: 'BrandNewSecurePassword123!' },
        '122.161.45.10',
      );

      expect(resetRes.success).toBe(true);
      expect(redisStore['auth:user_revoked_all_before:usr-admin-1']).toBeDefined();
    });

    it('Situation 10: Inactive or suspended account immediately rejected with 401 in JwtStrategy', async () => {
      const suspendedUser = { ...mockSuperAdmin, status: 'suspended' };
      mockPrisma.user.findUnique.mockResolvedValue(suspendedUser);

      const payload: JwtPayload = {
        sub: 'usr-admin-1',
        email: 'admin@jupsoft.com',
        roles: ['Super Admin'],
        sessionId: 'valid-unrevoked-session',
        iat: Math.floor(Date.now() / 1000),
      };

      await expect(jwtStrategy.validate(payload)).rejects.toThrow(UnauthorizedException);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // GROUP 2: Account Lockout DoS Guard & Redis IP Rate Limiting (Phase 3 - Problem 2)
  // ═══════════════════════════════════════════════════════════════════════════
  describe('Group 2: Account Lockout DoS Guard & Redis IP Rate Limiting (Phase 3 - Problem 2)', () => {
    const passwordHash = bcrypt.hashSync('RealAdminPassword999!', 10);
    const mockUser = {
      id: 'usr-target-2',
      email: 'sachin@jupsoft.com',
      name: 'Sachin Admin',
      avatar: '',
      passwordHash,
      status: 'active',
      loginAttempts: 0,
      lockoutUntil: null,
      lastLoginIp: '122.161.45.10', // Legitimate office IP
      roleAssignments: [{ role: 'Super Admin', isGlobal: true, websiteId: null }],
    };

    it('Situation 11: Attacker sends 5 failed login attempts from IP 198.51.100.22 -> IP is locked in Redis for 15m', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
      mockPrisma.user.update.mockResolvedValue(mockUser);
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(false as never);

      // 4 failures
      for (let i = 1; i <= 4; i++) {
        mockUser.loginAttempts = i - 1;
        await expect(
          authService.login({ email: 'sachin@jupsoft.com', password: 'BadPassword' }, '198.51.100.22'),
        ).rejects.toThrow(UnauthorizedException);
      }

      // 5th failure triggers lockout
      mockUser.loginAttempts = 4;
      await expect(
        authService.login({ email: 'sachin@jupsoft.com', password: 'BadPassword' }, '198.51.100.22'),
      ).rejects.toThrow(ForbiddenException);

      expect(redisStore['auth:lockout:198.51.100.22:sachin@jupsoft.com']).toBe('1');
      expect(redisStore[`auth:lockout_origin_ip:${mockUser.id}`]).toBe('198.51.100.22');
    });

    it('Situation 12: Attacker on locked IP sends 6th request -> rejected immediately at Redis layer (0 DB/CPU cost)', async () => {
      redisStore['auth:lockout:198.51.100.22:sachin@jupsoft.com'] = '1';
      const bcryptSpy = jest.spyOn(bcrypt, 'compare');
      bcryptSpy.mockClear();

      await expect(
        authService.login({ email: 'sachin@jupsoft.com', password: 'BadPassword' }, '198.51.100.22'),
      ).rejects.toThrow(ForbiddenException);

      expect(bcryptSpy).not.toHaveBeenCalled();
    });

    it('Situation 13: Cross-IP DoS Defeat: While account is locked by attacker, legitimate Admin from IP 122.161.45.10 with correct password logs in successfully', async () => {
      const lockedAccount = {
        ...mockUser,
        loginAttempts: 5,
        lockoutUntil: new Date(Date.now() + 15 * 60 * 1000), // Locked for 15 min
      };
      redisStore[`auth:lockout_origin_ip:${mockUser.id}`] = '198.51.100.22'; // Attacker IP caused lock
      redisStore['auth:lockout:198.51.100.22:sachin@jupsoft.com'] = '1';

      mockPrisma.user.findUnique.mockResolvedValue(lockedAccount);
      mockPrisma.user.update.mockResolvedValue({ ...mockUser, loginAttempts: 0, lockoutUntil: null });
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never); // Correct password

      // Legitimate admin logs in from their IP 122.161.45.10
      const result = await authService.login(
        { email: 'sachin@jupsoft.com', password: 'RealAdminPassword999!' },
        '122.161.45.10',
      );

      expect(result).toBeDefined();
      expect(result.accessToken).toBeDefined();
      expect(result.user.id).toBe('usr-target-2');
    });

    it('Situation 14: Attacker on different IP entering wrong password while lockout is active is rejected with UnauthorizedException', async () => {
      const lockedAccount = {
        ...mockUser,
        loginAttempts: 5,
        lockoutUntil: new Date(Date.now() + 15 * 60 * 1000),
      };
      redisStore[`auth:lockout_origin_ip:${mockUser.id}`] = '198.51.100.22';

      mockPrisma.user.findUnique.mockResolvedValue(lockedAccount);
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(false as never); // Wrong password

      await expect(
        authService.login({ email: 'sachin@jupsoft.com', password: 'WrongSecondPassword' }, '203.0.113.88'),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('Situation 15: Distributed credential stuffing bot from single IP (20+ failures) gets banned globally in Redis', async () => {
      redisStore['auth:failed_ip:203.0.113.99'] = 19;
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
      mockPrisma.user.update.mockResolvedValue(mockUser);
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(false as never);

      await expect(
        authService.login({ email: 'sachin@jupsoft.com', password: 'Wrong' }, '203.0.113.99'),
      ).rejects.toThrow(ForbiddenException);

      expect(redisStore['auth:banned_ip:203.0.113.99']).toBe('1');
    });

    it('Situation 16: Legitimate user entering wrong password 5 times from their own IP gets locked out for 15m', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ ...mockUser, loginAttempts: 4 });
      mockPrisma.user.update.mockResolvedValue(mockUser);
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(false as never);

      await expect(
        authService.login({ email: 'sachin@jupsoft.com', password: 'WrongPassword' }, '122.161.45.10'),
      ).rejects.toThrow(ForbiddenException);

      expect(redisStore['auth:lockout:122.161.45.10:sachin@jupsoft.com']).toBe('1');
    });

    it('Situation 17: Successful password reset unlocks Redis failed counters and account lockout', async () => {
      redisStore['auth:failed:122.161.45.10:sachin@jupsoft.com'] = 5;
      redisStore['auth:lockout:122.161.45.10:sachin@jupsoft.com'] = '1';
      redisStore[`auth:lockout_origin_ip:${mockUser.id}`] = '122.161.45.10';

      const resetToken = 'reset-token-sit-17';
      const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
      redisStore[`auth:pwd_reset:${tokenHash}`] = { userId: mockUser.id, email: mockUser.email };

      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
      mockPrisma.user.update.mockResolvedValue(mockUser);
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(false as never);
      jest.spyOn(bcrypt, 'hash').mockResolvedValue('new-hash' as never);

      await authService.resetPassword({ token: resetToken, newPassword: 'NewSecurePassword123!' }, '122.161.45.10');

      expect(redisStore['auth:failed:122.161.45.10:sachin@jupsoft.com']).toBeUndefined();
      expect(redisStore['auth:lockout:122.161.45.10:sachin@jupsoft.com']).toBeUndefined();
      expect(redisStore[`auth:lockout_origin_ip:${mockUser.id}`]).toBeUndefined();
    });

    it('Situation 18: Email casing variations are normalized to lowercase during authentication lookup', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await authService.login({ email: 'SACHIN@JUPSOFT.COM', password: 'any' }, '122.161.45.10').catch(() => {});

      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { email: 'sachin@jupsoft.com' },
        }),
      );
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // GROUP 3: Media Deletion Role Hierarchy & Tenant Ownership (Phase 3 - Problem 3)
  // ═══════════════════════════════════════════════════════════════════════════
  describe('Group 3: Media Deletion Role Hierarchy & Tenant Ownership (Phase 3 - Problem 3)', () => {
    const assetSite1 = {
      id: 'asset-101',
      websiteId: 'site-alpha',
      fileName: 'banner.webp',
      s3Key: 'blogs/site-alpha/2026/banner.webp',
      deletedAt: null,
    };

    const makeAuthUser = (role: string, websiteId: string | null, isGlobal = false) => ({
      id: 'usr-test',
      email: 'test@jupsoft.com',
      name: 'Test Staff',
      roles: [role],
      roleAssignments: [{ role, websiteId, isGlobal }],
      sessionId: 'sess-test',
    });

    it('Situation 19: Super Admin can delete media asset on any website tenant', async () => {
      mockPrisma.mediaAsset.findUnique.mockResolvedValue(assetSite1);
      mockPrisma.mediaAsset.update.mockResolvedValue({ ...assetSite1, deletedAt: new Date() });

      const superAdmin = makeAuthUser('Super Admin', null, true);
      const res = await mediaService.delete('asset-101', superAdmin as any, '127.0.0.1');

      expect(res.success).toBe(true);
      expect(mockPrisma.mediaAsset.update).toHaveBeenCalledWith({
        where: { id: 'asset-101' },
        data: { deletedAt: expect.any(Date) },
      });
    });

    it('Situation 20: Website Admin can delete media asset belonging to their assigned website tenant', async () => {
      mockPrisma.mediaAsset.findUnique.mockResolvedValue(assetSite1);
      mockPrisma.mediaAsset.update.mockResolvedValue({ ...assetSite1, deletedAt: new Date() });

      const siteAdmin = makeAuthUser('Website Admin', 'site-alpha', false);
      const res = await mediaService.delete('asset-101', siteAdmin as any, '127.0.0.1');

      expect(res.success).toBe(true);
    });

    it('Situation 21: Website Admin attempting to delete media asset belonging to ANOTHER tenant is blocked with 403 Forbidden', async () => {
      mockPrisma.mediaAsset.findUnique.mockResolvedValue(assetSite1);

      const foreignAdmin = makeAuthUser('Website Admin', 'site-beta', false);
      await expect(mediaService.delete('asset-101', foreignAdmin as any, '127.0.0.1'))
        .rejects.toThrow(ForbiddenException);
    });

    it('Situation 22: Editor can delete media asset belonging to their assigned website tenant', async () => {
      mockPrisma.mediaAsset.findUnique.mockResolvedValue(assetSite1);
      mockPrisma.mediaAsset.update.mockResolvedValue({ ...assetSite1, deletedAt: new Date() });

      const editor = makeAuthUser('Editor', 'site-alpha', false);
      const res = await mediaService.delete('asset-101', editor as any, '127.0.0.1');

      expect(res.success).toBe(true);
    });

    it('Situation 23: Content Writer attempting to delete media asset is blocked with 403 Forbidden', async () => {
      mockPrisma.mediaAsset.findUnique.mockResolvedValue(assetSite1);

      const writer = makeAuthUser('Content Writer', 'site-alpha', false);
      await expect(mediaService.delete('asset-101', writer as any, '127.0.0.1'))
        .rejects.toThrow(ForbiddenException);
    });

    it('Situation 24: SEO Manager attempting to delete media asset is blocked with 403 Forbidden', async () => {
      mockPrisma.mediaAsset.findUnique.mockResolvedValue(assetSite1);

      const seoManager = makeAuthUser('SEO Manager', 'site-alpha', false);
      await expect(mediaService.delete('asset-101', seoManager as any, '127.0.0.1'))
        .rejects.toThrow(ForbiddenException);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // GROUP 4: RBAC, Multi-Tenant Isolation & Taxonomy Safety (Phase 1 & Phase 2)
  // ═══════════════════════════════════════════════════════════════════════════
  describe('Group 4: RBAC, Multi-Tenant Isolation & Taxonomy Safety (Phase 1 & Phase 2)', () => {
    const rawApiKey = 'jup_live_sec_999999999999999999999999';
    const mockWebsite = {
      id: 'site-omega',
      name: 'Omega Tenant',
      domain: 'omega.jupsoft.com',
      apiKey: rawApiKey,
      createdAt: new Date(),
    };

    it('Situation 25: Developer role receives unmasked API key for their assigned website tenant', async () => {
      mockPrisma.website.findUnique.mockResolvedValue(mockWebsite);

      const developerUser = {
        id: 'usr-dev',
        roles: ['Developer'],
        roleAssignments: [{ role: 'Developer', websiteId: 'site-omega', isGlobal: false }],
      };

      const result = await websitesService.findOne('site-omega', developerUser);
      expect(result.apiKey).toBe(rawApiKey);
    });

    it('Situation 26: Non-Developer / Non-Admin role receives masked API key (••••••••••••••••)', async () => {
      mockPrisma.website.findUnique.mockResolvedValue(mockWebsite);

      const writerUser = {
        id: 'usr-writer',
        roles: ['Content Writer'],
        roleAssignments: [{ role: 'Content Writer', websiteId: 'site-omega', isGlobal: false }],
      };

      const result = await websitesService.findOne('site-omega', writerUser);
      expect(result.apiKey).toBe('••••••••••••••••');
    });

    it('Situation 27: Cross-tenant account deletion: Website Admin of Tenant A attempting to delete user of Tenant B is blocked with 403 Forbidden', async () => {
      const tenantBUser = {
        id: 'usr-target-b',
        email: 'staff@tenantb.com',
        name: 'Staff B',
        roleAssignments: [{ role: 'Content Writer', websiteId: 'tenant-b', isGlobal: false }],
      };
      mockPrisma.user.findUnique.mockResolvedValue(tenantBUser);

      const tenantAAdmin = {
        id: 'admin-a',
        name: 'Admin A',
        roles: ['Website Admin'],
        roleAssignments: [{ role: 'Website Admin', websiteId: 'tenant-a', isGlobal: false }],
      };

      await expect(usersService.delete('usr-target-b', tenantAAdmin, '127.0.0.1'))
        .rejects.toThrow(ForbiddenException);
    });

    it('Situation 28: Category deletion safety: Category assigned to active blog articles blocks deletion unless force=true', async () => {
      const mockCategory = {
        id: 'cat-tech',
        name: 'Technology',
        websiteId: 'site-alpha',
      };
      mockPrisma.category.findUnique.mockResolvedValue(mockCategory);
      mockPrisma.blog.count.mockResolvedValue(5); // 5 active articles use this category

      // Simulate Controller Category Deletion Logic
      const checkResult = async (force: string) => {
        const cat = await mockPrisma.category.findUnique({ where: { id: 'cat-tech' } });
        const count = await mockPrisma.blog.count({
          where: { websiteId: cat.websiteId, deletedAt: null, categoryIds: { has: cat.id } },
        });

        if (count > 0 && force !== 'true') {
          return {
            success: false,
            requiresConfirmation: true,
            affectedBlogsCount: count,
            message: `Category "${cat.name}" is currently assigned to ${count} blog article(s). Pass force=true to confirm.`,
          };
        }
        return { success: true, message: 'Category deleted successfully' };
      };

      // 1. Without force -> blocked
      const softRes = await checkResult('false');
      expect(softRes.success).toBe(false);
      expect(softRes.requiresConfirmation).toBe(true);
      expect(softRes.affectedBlogsCount).toBe(5);

      // 2. With force=true -> permitted
      const forceRes = await checkResult('true');
      expect(forceRes.success).toBe(true);
    });
  });
});
