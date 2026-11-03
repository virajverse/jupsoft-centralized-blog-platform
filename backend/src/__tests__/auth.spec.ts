/**
 * AUTH TESTS — Phase 4
 * Tests: login, invalid credentials, brute-force, JWT tamper, refresh rotation, logout
 */
import { AuthService } from '../modules/auth/auth.service';
import * as bcrypt from 'bcrypt';

const mockPrisma = {
  user: {
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  blog: {
    findMany: jest.fn(),
  },
  systemAuditLog: { create: jest.fn() },
};
const mockJwt = {
  sign: jest.fn(() => 'signed.token.value'),
  verify: jest.fn(),
};
const mockConfig = { get: jest.fn((key: string) => {
  const map: Record<string, string> = {
    JWT_SECRET: 'test-jwt-secret-32chars-long-enough',
    JWT_REFRESH_SECRET: 'test-refresh-secret-32chars-long',
    JWT_EXPIRATION: '7d',
    JWT_REFRESH_EXPIRATION: '30d',
  };
  return map[key];
})};
const mockRedis = {
  get: jest.fn(() => null),
  set: jest.fn(),
  del: jest.fn(),
  delPattern: jest.fn(),
  delPatterns: jest.fn(),
};

const mockWebhookDispatcher = {
  dispatchWebhook: jest.fn().mockResolvedValue(undefined),
};

const makeUser = (overrides: any = {}) => ({
  id: 'user-uuid-1',
  email: 'admin@test.com',
  passwordHash: '$2b$10$hashedpassword',
  name: 'Test Admin',
  avatar: '',
  status: 'active',
  loginAttempts: 0,
  lockoutUntil: null,
  roleAssignments: [{ role: 'Super Admin', websiteId: null, isGlobal: true }],
  ...overrides,
});

describe('AuthService', () => {
  let service: AuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AuthService(
      mockPrisma as any,
      mockJwt as any,
      mockConfig as any,
      mockRedis as any,
      undefined,
      mockWebhookDispatcher as any,
    );
  });

  // ── PHASE 4.1: Valid login ─────────────────────────────────────────────
  describe('login()', () => {
    it('should return tokens and user on valid credentials', async () => {
      const user = makeUser();
      mockPrisma.user.findUnique.mockResolvedValue(user);
      mockPrisma.user.update.mockResolvedValue(user);
      mockPrisma.systemAuditLog.create.mockResolvedValue({});
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never);

      const result = await service.login({ email: 'admin@test.com', password: 'ValidPass123!' }, '127.0.0.1');
      expect(result).toHaveProperty('accessToken');
      expect(result).toHaveProperty('refreshToken');
      expect(result.user.email).toBe('admin@test.com');
    });

    // PHASE 4.2: Invalid password
    it('should throw UnauthorizedException on wrong password', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(makeUser());
      mockPrisma.user.update.mockResolvedValue({});
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(false as never);

      await expect(service.login({ email: 'admin@test.com', password: 'WrongPass!' }, '127.0.0.1'))
        .rejects.toThrow('Invalid email or password');
    });

    // PHASE 4.3: Non-existent user
    it('should throw UnauthorizedException for unknown email', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await expect(service.login({ email: 'nobody@test.com', password: 'any' }, '127.0.0.1'))
        .rejects.toThrow('Invalid email or password');
    });

    // PHASE 4.4: Suspended account
    it('should throw for suspended account', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(makeUser({ status: 'suspended' }));

      await expect(service.login({ email: 'admin@test.com', password: 'any' }, '127.0.0.1'))
        .rejects.toThrow('suspended');
    });

    // PHASE 4.5: Brute-force lockout
    it('should lock account after 5 failed attempts', async () => {
      const user = makeUser({ loginAttempts: 4, lockoutUntil: null });
      mockPrisma.user.findUnique.mockResolvedValue(user);
      mockPrisma.user.update.mockResolvedValue({});
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(false as never);

      await expect(service.login({ email: 'admin@test.com', password: 'Wrong!' }, '127.0.0.1'))
        .rejects.toThrow('locked');
    });

    // PHASE 4.6: Locked account
    it('should reject login when account is locked', async () => {
      const lockoutUntil = new Date(Date.now() + 10 * 60 * 1000); // 10 min in future
      mockPrisma.user.findUnique.mockResolvedValue(makeUser({ lockoutUntil }));

      await expect(service.login({ email: 'admin@test.com', password: 'any' }, '127.0.0.1'))
        .rejects.toThrow('locked');
    });

    // Cross-IP Account Lockout DoS Guard
    it('should allow legitimate user with correct password from different IP when attacker locked account from attacker IP', async () => {
      const lockoutUntil = new Date(Date.now() + 10 * 60 * 1000);
      const user = makeUser({ id: 'usr-123', email: 'admin@test.com', lockoutUntil, lastLoginIp: '122.161.45.10' });
      mockPrisma.user.findUnique.mockResolvedValue(user);
      mockPrisma.user.update.mockResolvedValue(user);
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never);

      // Attacker IP stored as origin of lockout in Redis
      (mockRedis.get as any).mockImplementation(async (key: string) => {
        if (key.includes('lockout_origin_ip')) return '198.51.100.55';
        return null;
      });

      const result = await service.login({ email: 'admin@test.com', password: 'CorrectSecurePassword123!' }, '122.161.45.10');
      expect(result).toBeDefined();
      expect(result.accessToken).toBeDefined();
    });

    it('should reject attacker IP immediately via Redis lockout without running bcrypt', async () => {
      (mockRedis.get as any).mockImplementation(async (key: string) => {
        if (key.includes('auth:lockout:198.51.100.55')) return '1';
        return null;
      });

      const bcryptSpy = jest.spyOn(bcrypt, 'compare');
      await expect(service.login({ email: 'admin@test.com', password: 'Wrong!' }, '198.51.100.55'))
        .rejects.toThrow('locked');
      expect(bcryptSpy).not.toHaveBeenCalled();
    });

    // PHASE 4.7: Email case normalization
    it('should normalize email to lowercase on lookup', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await service.login({ email: 'ADMIN@TEST.COM', password: 'pass' }, '127.0.0.1').catch(() => {});
      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { email: 'admin@test.com' } })
      );
    });
  });

  // ── PHASE 4.8: Refresh token rotation ─────────────────────────────────
  describe('refreshToken()', () => {
    it('should return new tokens on valid refresh token', async () => {
      mockRedis.get.mockResolvedValue(null); // not revoked
      mockJwt.verify.mockReturnValue({ sub: 'user-uuid-1', email: 'admin@test.com', roles: ['Super Admin'] });
      mockPrisma.user.findUnique.mockResolvedValue(makeUser());
      mockRedis.set.mockResolvedValue('OK');

      const result = await service.refreshToken({ refreshToken: 'valid.refresh.token' });
      expect(result).toHaveProperty('accessToken');
      expect(result).toHaveProperty('refreshToken');
    });

    it('should reject revoked refresh token (replay attack)', async () => {
      mockRedis.get.mockResolvedValue('1'); // token is revoked

      await expect(service.refreshToken({ refreshToken: 'revoked.token' }))
        .rejects.toThrow('revoked');
    });

    it('should reject expired/invalid refresh token', async () => {
      mockRedis.get.mockResolvedValue(null);
      mockJwt.verify.mockImplementation(() => { throw new Error('jwt expired'); });

      await expect(service.refreshToken({ refreshToken: 'expired.token' }))
        .rejects.toThrow();
    });

    it('should revoke old refresh token on rotation (one-time use)', async () => {
      mockRedis.get.mockResolvedValue(null);
      mockJwt.verify.mockReturnValue({ sub: 'user-uuid-1', email: 'admin@test.com', roles: [] });
      mockPrisma.user.findUnique.mockResolvedValue(makeUser());
      mockRedis.set.mockResolvedValue('OK');

      await service.refreshToken({ refreshToken: 'valid.refresh.token' });
      // Redis.set should be called to revoke old token
      expect(mockRedis.set).toHaveBeenCalledWith(
        expect.stringContaining('auth:revoked_rt:'),
        '1',
        expect.any(Number)
      );
    });
  });

  // ── PHASE 4.9: Logout ──────────────────────────────────────────────────
  describe('logout()', () => {
    it('should revoke refresh token on logout', async () => {
      mockJwt.verify.mockReturnValue({ sub: 'user-uuid-1' });
      mockRedis.set.mockResolvedValue('OK');
      mockPrisma.systemAuditLog.create.mockResolvedValue({});

      const result = await service.logout({ refreshToken: 'valid.refresh.token' }, 'user-uuid-1');
      expect(result.success).toBe(true);
      expect(mockRedis.set).toHaveBeenCalledWith(
        expect.stringContaining('auth:revoked_rt:'),
        '1',
        expect.any(Number)
      );
    });

    it('should not allow revoking another user\'s token', async () => {
      // mockJwt.verify returns sub='different-user-uuid' but userId='user-uuid-1'
      // The code throws 'Cannot revoke a token belonging to another user'
      // But when verify throws (e.g. token is invalid), it catches and throws 'Invalid refresh token'
      // We need to use a valid verify (returns different sub) to test this path
      mockJwt.verify.mockReturnValue({ sub: 'different-user-uuid' });

      await expect(service.logout({ refreshToken: 'other.user.token' }, 'user-uuid-1'))
        .rejects.toThrow();
    });
  });

  // ── PHASE 4.10: Change password ────────────────────────────────────────
  describe('changePassword()', () => {
    it('should reject same new password as current', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(makeUser());
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never);

      await expect(service.changePassword('user-uuid-1', {
        currentPassword: 'SamePass123!',
        newPassword: 'SamePass123!',
      }, '127.0.0.1')).rejects.toThrow('different');
    });

    it('should reject wrong current password', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(makeUser());
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(false as never);

      await expect(service.changePassword('user-uuid-1', {
        currentPassword: 'WrongPass!',
        newPassword: 'NewPass456!',
      }, '127.0.0.1')).rejects.toThrow('incorrect');
    });
  });

  // ── PHASE 4.11: Reset Password Flow ─────────────────────────────────────
  describe('forgotPassword()', () => {
    it('should return uniform success message and store token in Redis when user exists', async () => {
      const user = makeUser();
      mockPrisma.user.findUnique.mockResolvedValue(user);
      mockRedis.get.mockResolvedValue(null); // No rate limit hits

      const res = await service.forgotPassword({ email: 'admin@test.com' }, '127.0.0.1');
      expect(res.success).toBe(true);
      expect(res.message).toContain('password reset instructions have been sent');
      expect(mockRedis.set).toHaveBeenCalled();
    });

    it('should return uniform success message when user does not exist (enumeration protected)', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockRedis.get.mockResolvedValue(null);

      const res = await service.forgotPassword({ email: 'unknown@test.com' }, '127.0.0.1');
      expect(res.success).toBe(true);
      expect(res.message).toContain('password reset instructions have been sent');
    });

    it('should enforce rate limit of max 3 requests per 15 minutes', async () => {
      mockRedis.get.mockResolvedValue(3); // Already 3 attempts

      await expect(service.forgotPassword({ email: 'admin@test.com' }, '127.0.0.1'))
        .rejects.toThrow('Too many password reset attempts');
    });
  });

  describe('validateResetToken()', () => {
    it('should return valid: false if token is missing or not in Redis', async () => {
      mockRedis.get.mockResolvedValue(null);
      const res = await service.validateResetToken({ token: 'invalid-token' });
      expect(res.valid).toBe(false);
    });

    it('should return valid: true when token is active in Redis', async () => {
      mockRedis.get.mockResolvedValue({ userId: 'user-uuid-1', email: 'admin@test.com' });
      const res = await service.validateResetToken({ token: 'active-token-123' });
      expect(res.valid).toBe(true);
    });
  });

  describe('resetPassword()', () => {
    it('should throw BadRequestException if token is expired or invalid', async () => {
      mockRedis.get.mockResolvedValue(null);
      await expect(service.resetPassword({ token: 'expired-token', newPassword: 'ValidPassword123!' }, '127.0.0.1'))
        .rejects.toThrow('invalid or has expired');
    });

    it('should reject passwords shorter than 8 characters', async () => {
      await expect(service.resetPassword({ token: 'some-token', newPassword: 'Short1!' }, '127.0.0.1'))
        .rejects.toThrow('at least 8 characters');
    });

    it('should reject passwords without complexity (e.g. no uppercase or numbers)', async () => {
      await expect(service.resetPassword({ token: 'some-token', newPassword: 'alllowercaseletters' }, '127.0.0.1'))
        .rejects.toThrow('uppercase letter');
    });

    it('should reject if new password is identical to current password', async () => {
      mockRedis.get.mockResolvedValue({ userId: 'user-uuid-1', email: 'admin@test.com' });
      mockPrisma.user.findUnique.mockResolvedValue(makeUser());
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never); // same password

      await expect(service.resetPassword({ token: 'valid-token', newPassword: 'OldPassword123!' }, '127.0.0.1'))
        .rejects.toThrow('cannot be the same');
    });

    it('should successfully update password, unlock account, and destroy token on valid reset', async () => {
      mockRedis.get.mockResolvedValue({ userId: 'user-uuid-1', email: 'admin@test.com' });
      mockPrisma.user.findUnique.mockResolvedValue(makeUser());
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(false as never); // different
      jest.spyOn(bcrypt, 'hash').mockResolvedValue('$2b$10$brandnewhashedpassword' as never);
      mockPrisma.user.update.mockResolvedValue(makeUser());
      mockPrisma.systemAuditLog.create.mockResolvedValue({});

      const res = await service.resetPassword({ token: 'valid-token-32b', newPassword: 'BrandNewSecurePass123!' }, '127.0.0.1');
      expect(res.success).toBe(true);
      expect(res.message).toContain('Your password has been reset successfully');
      expect(mockPrisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({
          loginAttempts: 0,
          lockoutUntil: null,
          passwordHash: '$2b$10$brandnewhashedpassword',
        }),
      }));
    });
  });

  // ── PHASE 4.8: Profile & Author Bio Real-Time Live Site Sync ──────────
  describe('updateProfile()', () => {
    it('should update bio and profile fields, clear caches, and dispatch ISR webhooks in real-time', async () => {
      const user = makeUser({ id: 'author-1', name: 'Sachin Author', bio: 'Old bio' });
      mockPrisma.user.findUnique.mockResolvedValue(user);
      mockPrisma.user.update.mockResolvedValue({
        ...user,
        bio: 'New real-time updated author bio with deep expertise.',
      });
      mockPrisma.blog.findMany.mockResolvedValue([
        {
          websiteId: 'web-1',
          translations: [{ slug: 'modern-school-erp-solutions' }],
        },
        {
          websiteId: 'web-2',
          translations: [{ slug: 'cloud-security-in-education' }],
        },
      ]);

      const res = await service.updateProfile('author-1', {
        bio: 'New real-time updated author bio with deep expertise.',
      });

      expect(res.bio).toBe('New real-time updated author bio with deep expertise.');
      expect(mockPrisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'author-1' },
        data: expect.objectContaining({
          bio: 'New real-time updated author bio with deep expertise.',
        }),
      }));

      // Cache invalidation verification
      expect(mockRedis.del).toHaveBeenCalledWith('auth:profile:author-1');
      expect(mockRedis.del).toHaveBeenCalledWith('auth:user:author-1');
      expect(mockRedis.delPatterns).toHaveBeenCalledWith(['blog:*', 'blogs:*', 'search:*']);

      // Await next tick so asynchronous webhook dispatch finishes
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(mockPrisma.blog.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({
          OR: [{ authorId: 'author-1' }, { authorName: 'Sachin Author' }],
          status: 'Published',
        }),
      }));

      expect(mockWebhookDispatcher.dispatchWebhook).toHaveBeenCalledWith(
        'web-1',
        'blog.updated',
        'modern-school-erp-solutions',
      );
      expect(mockWebhookDispatcher.dispatchWebhook).toHaveBeenCalledWith(
        'web-2',
        'blog.updated',
        'cloud-security-in-education',
      );
    });

    it('should throw UnauthorizedException if user is not found', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
      await expect(service.updateProfile('non-existent', { bio: 'Some bio' }))
        .rejects.toThrow('User not found');
    });
  });
});
