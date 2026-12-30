import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  ServiceUnavailableException,
  UploadedFile,
  UseGuards, UseInterceptors, UsePipes, ValidationPipe,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { diskStorage } from 'multer';

/** 允许的视频扩展名。平台只接受视频文件，其他类型一律拒绝。 */
const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.m4v', '.avi', '.mkv', '.flv', '.wmv']);
/** 单个视频上限 2GB，本地单机场景足够。 */
const MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024;

/** 视频统一落在 data/uploads/videos，由 /local-files 静态目录对外提供预览。 */
function videoUploadRoot(): string {
  const base = process.env.LOCAL_STORAGE_DIR || join('data', 'uploads');
  return resolve(process.cwd(), base, 'videos');
}
import { PublishTaskQueueService } from './publish-task-queue.service';
import {
  ClaimPublishTaskDto,
  CreatePublishTaskBatchDto,
  CreatePublishTaskDto,
  LoginStatusQueryDto,
  PublishTaskQueueQueryDto,
} from './publish-task-queue.dto';

import { LocalAgentGuard } from './local-agent.guard';
import { inspectAgentEnvironment } from './agent-runtime';
import {
  ensureAgentRunning,
  getAgentStatus as getAgentStatusSnapshot,
  openAccountDashboard,
  probeLogin,
  startAccountLogin,
} from './agent-launcher';

@UseGuards(LocalAgentGuard)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidUnknownValues: true }))
@Controller('api/publish-task-queue')
export class PublishTaskQueueController {
  constructor(
    private readonly publishTaskQueueService: PublishTaskQueueService,
  ) {}

  // ========== 任务队列（网页端）==========

  @Get()
  async getList(@Query() query: PublishTaskQueueQueryDto) {
    return this.publishTaskQueueService.getList(query);
  }

  // ========== 登录态（网页端查询）==========

  @Get('login-status')
  async getLoginStatus(@Query() query: LoginStatusQueryDto) {
    return this.publishTaskQueueService.getLoginStatusList(query);
  }

  // ========== 发布代理状态（必须放在 :id 之前，否则会被当成 id）==========

  @Get('agent-status')
  getAgentStatus() {
    return getAgentStatusSnapshot();
  }

  /** 环境自检：Python / Chrome / 代理是否就绪，部署到新电脑排查用 */
  @Get('agent-env')
  getAgentEnv() {
    return inspectAgentEnvironment();
  }

  @Post('start-agent')
  startAgent() {
    return ensureAgentRunning();
  }

  @Get('login-matrix')
  async getLoginMatrix() {
    return { items: await this.publishTaskQueueService.getLoginMatrix() };
  }

  private loginTarget(body: { accountId?: string; platform?: string }) {
    if (typeof body?.accountId !== 'string' || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(body.accountId)
      || (body.platform !== 'douyin' && body.platform !== 'shipinhao')) {
      throw new BadRequestException('请指定有效的账号 ID 与平台');
    }
    return { accountId: body.accountId.toLowerCase(), platform: body.platform };
  }

  @Post('login-refresh')
  async refreshLogin(@Body() body: { accountId?: string; platform?: string }) {
    const { accountId, platform } = this.loginTarget(body);
    return this.publishTaskQueueService.refreshLogin(accountId, platform);
  }

  @Post('login-session')
  async startLoginSession(
    @Body() body: { accountId?: string; platform?: string },
  ) {
    if (!body?.accountId || !body?.platform) {
      throw new BadRequestException('请指定账号和平台');
    }
    const { accountId, platform } = this.loginTarget(body);
    const check = await probeLogin(accountId, platform, '', 'check');
    if (check.status !== 'available') throw new ServiceUnavailableException(check.remark);
    const result = startAccountLogin(accountId, platform);
    if (!result.running) {
      // 拉起失败必须让前端看到原因，不能返回 200 让用户干等
      throw new ServiceUnavailableException(
        result.error ||
          '未能启动登录浏览器：发布代理不可用，请在「账号登录态」页点「环境自检」查看详情。',
      );
    }
    return result;
  }

  @Post('login-session/clear')
  async clearLoginSession(
    @Body() body: { accountId?: string; platform?: string },
  ) {
    if (!body?.accountId || !body?.platform) {
      throw new BadRequestException('请指定账号和平台');
    }
    const { accountId, platform } = this.loginTarget(body);
    return this.publishTaskQueueService.clearLoginSession(accountId, platform);
  }

  @Post('dashboard-session')
  async startDashboardSession(
    @Body() body: { accountId?: string; platform?: string },
  ) {
    const { accountId, platform } = this.loginTarget(body);
    const check = await probeLogin(accountId, platform, '', 'check');
    if (check.status !== 'available') throw new ServiceUnavailableException(check.remark);
    const result = openAccountDashboard(accountId, platform);
    if (!result.running) {
      throw new ServiceUnavailableException(
        result.error ||
          '未能打开平台后台浏览器：发布代理不可用，请在「账号登录态」页点「环境自检」查看详情。',
      );
    }
    return result;
  }

  @Get(':id')
  async getById(@Param('id') id: string) {
    return this.publishTaskQueueService.getById(id);
  }

  /** 上传视频到本机媒体目录，返回可直接交给本地发布代理的绝对路径。 */
  @Post('upload-video')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_req, _file, cb) => {
          const dir = videoUploadRoot();
          mkdirSync(dir, { recursive: true });
          cb(null, dir);
        },
        filename: (_req, file, cb) => {
          const ext = extname(file.originalname).toLowerCase();
          if (!VIDEO_EXTENSIONS.has(ext)) {
            cb(new BadRequestException(`不支持的视频格式：${ext || '未知'}`), '');
            return;
          }
          cb(null, `${randomUUID()}${ext}`);
        },
      }),
      limits: { fileSize: MAX_VIDEO_BYTES },
      fileFilter: (_req, file, cb) => {
        const ext = extname(file.originalname).toLowerCase();
        if (!VIDEO_EXTENSIONS.has(ext)) {
          cb(new BadRequestException('仅支持 mp4/mov/m4v/avi/mkv/flv/wmv 视频文件'), false);
          return;
        }
        cb(null, true);
      },
    }),
  )
  async uploadVideo(
    @UploadedFile()
    file?: {
      filename: string;
      originalname: string;
      size: number;
      path: string;
    },
  ) {
    if (!file) {
      throw new BadRequestException('未收到视频文件，请选择视频后重试');
    }
    const relativePath = `videos/${file.filename}`;
    return {
      filePath: relativePath,
      absolutePath: file.path,
      url: `/local-files/${relativePath}`,
      originalName: file.originalname,
      size: file.size,
    };
  }

  @Post('batch')
  async createBatch(@Body() dto: CreatePublishTaskBatchDto) {
    const task = await this.publishTaskQueueService.createBatch(dto);
    // 建完任务自动拉起本地代理，无需用户再手动启动。
    try {
      ensureAgentRunning();
    } catch {
      // 启动失败不影响任务创建，前端可通过 agent-status 查看
    }
    return task;
  }

  @Post('login-check')
  async requestLoginCheck(@Body() dto: { accountId?: string; platform?: string }) {
    if (!dto.accountId || !dto.platform) {
      throw new BadRequestException('请指定账号和平台');
    }
    return this.publishTaskQueueService.requestLoginCheck(dto.accountId, dto.platform);
  }

  @Post(':id/retry')
  async retry(@Param('id') id: string) {
    return this.publishTaskQueueService.retry(id);
  }

  @Post(':id/cancel')
  async cancel(@Param('id') id: string) {
    return this.publishTaskQueueService.cancel(id);
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    return this.publishTaskQueueService.remove(id);
  }

  @Get(':id/logs')
  async getLogs(@Param('id') id: string, @Query('after') after?: string) {
    return { items: await this.publishTaskQueueService.getLogs(id, after) };
  }

  @Post(':id/log')
  async appendLog(
    @Param('id') id: string,
    @Body() body: { level?: string; message?: string },
  ) {
    if (!body?.message) throw new BadRequestException('日志内容为空');
    await this.publishTaskQueueService.appendLog(id, body.level ?? 'info', body.message);
    return { ok: true };
  }

  @Post()
  async create(@Body() dto: CreatePublishTaskDto) {
    return this.publishTaskQueueService.create(dto);
  }
}
