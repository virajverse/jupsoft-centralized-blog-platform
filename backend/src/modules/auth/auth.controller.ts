import {
  Controller,
  Post,
  Body,
  Get,
  Put,
  Param,
  UseGuards,
  Ip,
  UseInterceptors,
  UploadedFile,
  ParseFilePipe,
  MaxFileSizeValidator,
  FileTypeValidator,
  Res,
  HttpCode,
  HttpStatus,
  Query,
  Req,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiConsumes } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import {
  LoginDto,
  RefreshTokenDto,
  ChangePasswordDto,
  LogoutDto,
  GoogleLoginDto,
  ForgotPasswordDto,
  ResetPasswordDto,
} from './dto/login.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@ApiTags('Admin / Authentication')
@Controller('admin/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private setAuthCookies(res: Response, accessToken: string, refreshToken?: string, req?: Request) {
    const isHttps = req
      ? (req.secure || req.headers['x-forwarded-proto'] === 'https' || req.headers['x-forwarded-ssl'] === 'on')
      : process.env.NODE_ENV === 'production';

    // jupsoft_auth_token: SameSite=Lax, Path=/, Max-Age=3650d (10-year persistent session)
    // httpOnly: false so client-side document.cookie & Next.js proxy middleware both have access
    res.cookie('jupsoft_auth_token', accessToken, {
      httpOnly: false,
      secure: isHttps,
      sameSite: 'lax',
      path: '/',
      maxAge: 3650 * 24 * 60 * 60 * 1000,
    });

    if (refreshToken) {
      // jupsoft_refresh_token: httpOnly=true for security
      res.cookie('jupsoft_refresh_token', refreshToken, {
        httpOnly: true,
        secure: isHttps,
        sameSite: 'lax',
        path: '/',
        maxAge: 3650 * 24 * 60 * 60 * 1000,
      });
    }
  }

  private clearAuthCookies(res: Response, req?: Request) {
    const isHttps = req ? (req.secure || req.headers['x-forwarded-proto'] === 'https') : false;
    const clearOpts = {
      path: '/',
      sameSite: 'lax' as const,
      secure: isHttps,
    };
    res.clearCookie('jupsoft_auth_token', clearOpts);
    res.clearCookie('jupsoft_refresh_token', { ...clearOpts, httpOnly: true });
  }

  private extractClientIp(req: Request, fallbackIp?: string, _bodyPublicIp?: string): string {
    // Only trust verified proxy and network headers to prevent IP spoofing in audit trails
    const forwarded = ((req.headers['x-forwarded-for'] as string) || '').split(',')[0].trim();
    const realIp = (req.headers['x-real-ip'] as string) || '';
    const cfIp = (req.headers['cf-connecting-ip'] as string) || '';
    const chosen = cfIp || realIp || forwarded || fallbackIp || req.ip || '';
    return chosen.replace(/^::ffff:/, '').trim();
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Authenticate user — returns access + refresh token pair and sets secure cookies' })
  @ApiResponse({ status: 200, description: 'Authentication successful' })
  @ApiResponse({ status: 401, description: 'Invalid credentials' })
  @ApiResponse({ status: 403, description: 'Account locked (too many attempts)' })
  async login(
    @Body() dto: LoginDto,
    @Ip() ip: string,
    @Res({ passthrough: true }) res: Response,
    @Req() req: Request,
  ) {
    const effectiveIp = this.extractClientIp(req, ip, dto.clientPublicIp);
    const userAgent = req.headers['user-agent'] || '';
    const result = await this.authService.login(dto, effectiveIp, userAgent);
    this.setAuthCookies(res, result.accessToken, result.refreshToken, req);
    return result;
  }

  @Post('google')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Authenticate via Google OAuth — only permits pre-registered active users' })
  @ApiResponse({ status: 200, description: 'Google authentication successful' })
  @ApiResponse({ status: 401, description: 'Invalid Google token or unverified email' })
  @ApiResponse({ status: 403, description: 'User not registered or account suspended' })
  async googleLogin(
    @Body() dto: GoogleLoginDto,
    @Ip() ip: string,
    @Res({ passthrough: true }) res: Response,
    @Req() req: Request,
  ) {
    const effectiveIp = this.extractClientIp(req, ip, dto.clientPublicIp);
    const userAgent = req.headers['user-agent'] || '';
    const result = await this.authService.googleLogin(dto, effectiveIp, userAgent);
    this.setAuthCookies(res, result.accessToken, result.refreshToken, req);
    return result;
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate refresh token — returns new access + refresh token pair' })
  @ApiResponse({ status: 200, description: 'Tokens rotated successfully' })
  @ApiResponse({ status: 401, description: 'Invalid or expired refresh token' })
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Res({ passthrough: true }) res: Response,
    @Req() req: Request,
  ) {
    const effectiveIp = this.extractClientIp(req);
    const userAgent = req.headers['user-agent'] || '';
    const result = await this.authService.refreshToken(dto, effectiveIp, userAgent);
    this.setAuthCookies(res, result.accessToken, result.refreshToken, req);
    return result;
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Logout — revoke refresh token, access token, and session in Redis' })
  @ApiResponse({ status: 200, description: 'Logged out — tokens and session revoked' })
  @ApiResponse({ status: 401, description: 'Invalid or already-revoked refresh token' })
  async logout(
    @Body() dto: LogoutDto,
    @CurrentUser('id') userId: string,
    @CurrentUser('sessionId') sessionId: string,
    @Res({ passthrough: true }) res: Response,
    @Req() req: Request,
  ) {
    const authHeader = req.headers?.authorization || req.headers?.Authorization;
    let rawAccessToken: string | undefined;
    if (authHeader && typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      rawAccessToken = authHeader.substring(7).trim();
    } else if ((req as any).cookies?.jupsoft_auth_token) {
      rawAccessToken = (req as any).cookies.jupsoft_auth_token;
    }
    const result = await this.authService.logout(dto, userId, sessionId, rawAccessToken);
    this.clearAuthCookies(res, req);
    return result;
  }

  @Get('sessions')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get all active login sessions / devices for current authenticated user' })
  async getActiveSessions(
    @CurrentUser('id') userId: string,
    @CurrentUser('sessionId') currentSessionId: string,
    @Ip() ip: string,
    @Req() req: Request,
  ) {
    const effectiveIp = this.extractClientIp(req, ip);
    const userAgent = req.headers['user-agent'] || '';
    return this.authService.getActiveSessions(userId, currentSessionId, effectiveIp, userAgent);
  }

  @Post('sessions/revoke-all')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Sign out of all other active sessions / devices (or all sessions)' })
  async revokeAllSessions(
    @CurrentUser('id') userId: string,
    @CurrentUser('sessionId') currentSessionId: string,
    @Body() body: { includeCurrent?: boolean },
    @Res({ passthrough: true }) res: Response,
    @Req() req: Request,
  ) {
    const effectiveIp = this.extractClientIp(req);
    const userAgent = req.headers['user-agent'] || '';
    const result = await this.authService.revokeAllSessions(
      userId,
      currentSessionId,
      body?.includeCurrent === true,
      effectiveIp,
      userAgent,
    );
    if (body?.includeCurrent === true) {
      this.clearAuthCookies(res, req);
    }
    return result;
  }

  @Post('sessions/revoke/:sessionId')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Revoke a specific active session / device' })
  async revokeSession(
    @CurrentUser('id') userId: string,
    @CurrentUser('sessionId') currentSessionId: string,
    @Param('sessionId') sessionId: string,
    @Res({ passthrough: true }) res: Response,
    @Req() req: Request,
  ) {
    const result = await this.authService.revokeSession(userId, sessionId);
    if (sessionId === currentSessionId) {
      this.clearAuthCookies(res, req);
    }
    return result;
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current authenticated user profile' })
  async getProfile(@CurrentUser('id') userId: string) {
    return this.authService.getProfile(userId);
  }

  @Put('profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update current authenticated user profile (name, avatar, bio, linkedinUrl, twitterUrl)' })
  async updateProfile(
    @CurrentUser('id') userId: string,
    @Body() dto: { name?: string; avatar?: string; bio?: string; linkedinUrl?: string; twitterUrl?: string },
  ) {
    return this.authService.updateProfile(userId, dto);
  }

  @Put('sync-ip')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Sync client public IP to user account' })
  async syncClientIp(
    @CurrentUser('id') userId: string,
    @Body() body: { ip: string },
  ) {
    return this.authService.syncClientIp(userId, body.ip);
  }

  @Post('avatar')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Upload user profile avatar with automatic WebP conversion' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file'))
  async uploadAvatar(
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new MaxFileSizeValidator({ maxSize: 8 * 1024 * 1024 }),
          new FileTypeValidator({ fileType: /^image\/(jpeg|jpg|png|webp|gif|svg\+xml)$/ }),
        ],
      }),
    )
    file: Express.Multer.File,
    @CurrentUser('id') userId: string,
    @Ip() ip: string,
  ) {
    return this.authService.uploadAvatar(userId, file, ip);
  }

  @Put('change-password')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Change authenticated user password (requires current password)' })
  @ApiResponse({ status: 200, description: 'Password changed successfully' })
  @ApiResponse({ status: 400, description: 'Current password incorrect or same as new' })
  async changePassword(
    @Body() dto: ChangePasswordDto,
    @CurrentUser('id') userId: string,
    @Ip() ip: string,
  ) {
    return this.authService.changePassword(userId, dto, ip);
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request password reset token link sent to user email (enumeration protected)' })
  @ApiResponse({ status: 200, description: 'Reset instructions dispatched if account exists' })
  @ApiResponse({ status: 400, description: 'Rate limit exceeded or invalid email' })
  async forgotPassword(
    @Body() dto: ForgotPasswordDto,
    @Ip() ip: string,
  ) {
    const effectiveIp = (dto.clientPublicIp || ip || '').replace(/^::ffff:/, '').trim();
    return this.authService.forgotPassword(dto, effectiveIp);
  }

  @Get('validate-reset-token')
  @ApiOperation({ summary: 'Validate that a password reset token is active and unexpired' })
  @ApiResponse({ status: 200, description: 'Token validity check result' })
  async validateResetToken(@Query('token') token: string) {
    return this.authService.validateResetToken({ token });
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reset account password using valid cryptographic reset token' })
  @ApiResponse({ status: 200, description: 'Password reset successfully' })
  @ApiResponse({ status: 400, description: 'Invalid/expired token or password policy violation' })
  async resetPassword(
    @Body() dto: ResetPasswordDto,
    @Ip() ip: string,
  ) {
    const effectiveIp = (dto.clientPublicIp || ip || '').replace(/^::ffff:/, '').trim();
    return this.authService.resetPassword(dto, effectiveIp);
  }
}

