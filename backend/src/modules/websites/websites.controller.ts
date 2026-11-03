import { Controller, Get, Post, Put, Delete, Body, Param, UseGuards, Ip } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { WebsitesService } from './websites.service';
import { CreateWebsiteDto, UpdateWebsiteDto } from './dto/create-website.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@ApiTags('Admin / Websites')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('admin/websites')
export class WebsitesController {
  constructor(private readonly websitesService: WebsitesService) {}

  @Get()
  @ApiOperation({ summary: 'Retrieve all website tenants with article counts' })
  async findAll(@CurrentUser() user: any) {
    return this.websitesService.findAll(user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Retrieve single website tenant details' })
  async findOne(@Param('id') id: string, @CurrentUser() user: any) {
    return this.websitesService.findOne(id, user);
  }

  @Post()
  @Roles('Super Admin')
  @ApiOperation({ summary: 'Onboard a new website tenant (Super Admin only)' })
  @ApiResponse({ status: 201, description: 'Website tenant onboarded' })
  async create(
    @Body() dto: CreateWebsiteDto,
    @CurrentUser() user: any,
    @Ip() ip: string,
  ) {
    return this.websitesService.create(dto, user, ip);
  }

  @Put(':id')
  @Roles('Super Admin')
  @ApiOperation({ summary: 'Update website domain, webhook URL, or active status (Super Admin strictly)' })
  async update(@Param('id') id: string, @Body() dto: UpdateWebsiteDto) {
    return this.websitesService.update(id, dto);
  }

  @Delete(':id')
  @Roles('Super Admin')
  @ApiOperation({ summary: 'Remove a website tenant and all associated data (Super Admin only)' })
  async delete(
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Ip() ip: string,
  ) {
    return this.websitesService.delete(id, user, ip);
  }

  @Get('email-suppressions/list')
  @Roles('Super Admin', 'Website Admin')
  @ApiOperation({ summary: 'List all suppressed and bounced emails' })
  async listSuppressions() {
    return this.websitesService.listSuppressedEmails();
  }

  @Post('email-suppressions')
  @Roles('Super Admin', 'Website Admin')
  @ApiOperation({ summary: 'Add an email to permanent bounce/suppression list' })
  async addSuppression(@Body() body: { email: string; reason?: string; details?: string }) {
    return this.websitesService.addSuppressedEmail(body.email, body.reason, body.details);
  }

  @Delete('email-suppressions/:email')
  @Roles('Super Admin', 'Website Admin')
  @ApiOperation({ summary: 'Remove an email from suppression list' })
  async deleteSuppression(@Param('email') email: string) {
    return this.websitesService.deleteSuppressedEmail(email);
  }
}
