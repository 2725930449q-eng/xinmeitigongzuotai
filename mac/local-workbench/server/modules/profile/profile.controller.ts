import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ProfileService } from './profile.service';

@Controller('api/profile')
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get('pending-diffs')
  async list(
    @Query('accountId') accountId?: string,
    @Query('clientId') clientId?: string,
    @Query('status') status?: string,
  ) {
    return this.profile.list({ accountId, clientId, status });
  }

  @Post('pending-diffs/:id/resolve')
  async resolve(
    @Param('id') id: string,
    @Body() body: { action: 'adopt' | 'keep' | 'ignore'; note?: string },
  ) {
    return this.profile.resolve(id, body?.action, body?.note);
  }
}
