import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { AiAssistantService } from './ai-assistant.service';
import {
  ChatDto,
  ConfirmProposalDto,
  CreateConversationDto,
  GrantDto,
  UndoProposalDto,
  UpdateConversationDto,
} from './ai-assistant.dto';
import type {
  AiChangeProposal,
  AiChangeProposalListResponse,
  AiConversation,
  AiConversationListResponse,
  AiMessageListResponse,
  AiUploadResult,
} from '@shared/api.interface';

interface UploadedFileLike {
  path?: string;
  buffer?: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

/**
 * busboy 默认按 latin1 解析 multipart 文件名，浏览器实际上传的是 UTF-8 字节，
 * 直接使用会得到「æµè¯èµæ」之类的乱码。这里按 latin1→UTF-8 还原，
 * 仅当还原后是合法 UTF-8 时才采用（纯 ASCII 或已是正确中文名时保持不变）。
 */
function decodeMultipartFileName(name: string): string {
  if (!name) return name;
  // 纯 ASCII 文件名无需处理
  if (!/[\u0080-\u00ff]/.test(name)) return name;
  try {
    const decoded = Buffer.from(name, 'latin1').toString('utf8');
    // 还原后不应包含替换字符 U+FFFD
    if (decoded && !decoded.includes('\uFFFD')) return decoded;
    return name;
  } catch {
    return name;
  }
}

@Controller('api/ai-assistant')
export class AiAssistantController {
  constructor(private readonly aiAssistant: AiAssistantService) {}

  @Get('audio-options')
  audioOptions() { return this.aiAssistant.audioOptions(); }

  @Post('transcribe')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 500*1024*1024, files: 1 } }))
  async audio(@Req() req:Request,@UploadedFile() file:UploadedFileLike,@Body() dto:{destination:string; retry?:string}) {
    const origin=req.headers.origin;
    if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress||'') || req.headers['x-local-workbench']!=='1' || (origin && new URL(origin).host!==req.headers.host) || !dto?.destination) throw new BadRequestException('请在本机确认转写通道');
    if(!file?.buffer?.length) throw new BadRequestException('未收到录音');
    return this.aiAssistant.transcribeUpload(file.buffer,file.originalname,dto.destination,dto.retry==='yes');
  }

  /* -------------------- 会话 -------------------- */

  @Get('conversations')
  async listConversations(): Promise<AiConversationListResponse> {
    return this.aiAssistant.listConversations();
  }

  @Post('conversations')
  async createConversation(@Body() dto: CreateConversationDto): Promise<AiConversation> {
    return this.aiAssistant.createConversation(dto ?? {});
  }

  @Get('conversations/:id')
  async getConversation(@Param('id', new ParseUUIDPipe()) id: string): Promise<AiConversation> {
    return this.aiAssistant.getConversation(id);
  }

  @Patch('conversations/:id')
  async updateConversation(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateConversationDto,
  ): Promise<AiConversation> {
    return this.aiAssistant.updateConversation(id, dto ?? {});
  }

  @Delete('conversations/:id')
  async deleteConversation(@Param('id', new ParseUUIDPipe()) id: string): Promise<{ id: string }> {
    return this.aiAssistant.deleteConversation(id);
  }

  @Get('conversations/:id/messages')
  async listMessages(@Param('id', new ParseUUIDPipe()) id: string): Promise<AiMessageListResponse> {
    return this.aiAssistant.listMessages(id);
  }

  /* -------------------- 授权 -------------------- */

  @Post('conversations/:id/grants')
  async grant(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: GrantDto) {
    return this.aiAssistant.grant(id, dto);
  }

  /* -------------------- 流式对话（SSE） -------------------- */

  @Post('conversations/:id/chat')
  async chat(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ChatDto,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    let closed = false;
    const emit = (event: Record<string, unknown>) => {
      if (closed || res.writableEnded) return;
      try {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      } catch {
        closed = true;
      }
    };
    const abort = new AbortController();
    res.on('close', () => {
      closed = true;
      // 客户端主动断开（如停止生成、关闭页面）：中止上游生成，保存已生成内容
      if (!res.writableEnded) abort.abort();
    });
    try {
      await this.aiAssistant.chat(id, dto, emit, abort.signal);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      emit({ type: 'error', message });
      emit({ type: 'done', stopped: false, error: message });
    } finally {
      if (!res.writableEnded) {
        try {
          res.end();
        } catch {
          /* ignore */
        }
      }
    }
  }

  @Post('conversations/:id/stop')
  stop(@Param('id', new ParseUUIDPipe()) id: string): { stopped: boolean } {
    return this.aiAssistant.stop(id);
  }

  /* -------------------- 上传附件 -------------------- */

  @Get('conversations/:conversationId/images/:id')
  async picture(@Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Param('id', new ParseUUIDPipe()) id: string, @Res() res: Response) {
    const {mime, bytes} = await this.aiAssistant.conversationPicture(conversationId, id);
    res.set({'Content-Type': mime, 'Cache-Control': 'private, no-store', 'Cross-Origin-Resource-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff'}).send(bytes);
  }

  @Post('uploads')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024, files: 1 } }))
  async upload(
    @UploadedFile() file: UploadedFileLike | undefined,
    @Query('conversationId') conversationId?: string,
  ): Promise<AiUploadResult> {
    if (!file || !file.originalname || (!Buffer.isBuffer(file.buffer) && !file.path)) {
      throw new BadRequestException('缺少上传文件');
    }
    const buffer = Buffer.isBuffer(file.buffer) ? file.buffer : await import('node:fs/promises').then((fs) => fs.readFile(file.path!));
    try {
      return await this.aiAssistant.uploadFile(
        {
          buffer,
          originalName: decodeMultipartFileName(file.originalname),
          mimeType: file.mimetype || '',
          size: file.size || buffer.length,
        },
        conversationId || undefined,
      );
    } finally {
      if (file.path) {
        await import('node:fs/promises').then((fs) => fs.unlink(file.path!).catch(() => undefined));
      }
    }
  }

  /* -------------------- 修改建议：确认 / 取消 / 撤销 / 记录 -------------------- */

  @Get('proposals')
  async listProposals(
    @Query('conversationId') conversationId?: string,
    @Query('status') status?: string,
  ): Promise<AiChangeProposalListResponse> {
    return this.aiAssistant.listProposals(conversationId, status);
  }

  @Get('proposals/:id')
  async getProposal(@Param('id', new ParseUUIDPipe()) id: string): Promise<AiChangeProposal> {
    return this.aiAssistant.getProposal(id);
  }

  @Post('proposals/:id/confirm')
  async confirmProposal(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ConfirmProposalDto,
  ): Promise<AiChangeProposal> {
    return this.aiAssistant.confirmProposal(id, dto ?? {});
  }

  @Post('proposals/:id/cancel')
  async cancelProposal(@Param('id', new ParseUUIDPipe()) id: string): Promise<AiChangeProposal> {
    return this.aiAssistant.cancelProposal(id);
  }

  @Post('proposals/:id/undo')
  async undoProposal(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UndoProposalDto,
  ): Promise<AiChangeProposal> {
    return this.aiAssistant.undoProposal(id, dto ?? {});
  }

  @Get('conversations/:id/change-logs')
  async listChangeLogs(@Param('id', new ParseUUIDPipe()) id: string, @Query('limit') limit?: string) {
    return this.aiAssistant.listChangeLogs(id, Number(limit || 100));
  }
}
