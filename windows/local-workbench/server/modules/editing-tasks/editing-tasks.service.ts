import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { and, asc, count, eq } from 'drizzle-orm';
import { editingTasks, scripts } from '@server/database/schema';
import type { EditingTask, EditingTaskListResponse } from '@shared/api.interface';
import type {
  CreateEditingTaskDto,
  EditingTaskQueryDto,
  UpdateEditingTaskDto,
} from './editing-tasks.dto';

@Injectable()
export class EditingTasksService {
  private readonly logger = new Logger(EditingTasksService.name);

  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase) {}

  async findAll(query: EditingTaskQueryDto): Promise<EditingTaskListResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 10;
    const offset = (page - 1) * pageSize;

    const conditions = [];
    if (query.scriptId) conditions.push(eq(editingTasks.scriptId, query.scriptId));
    if (query.accountId) conditions.push(eq(editingTasks.accountId, query.accountId));
    if (query.status) conditions.push(eq(editingTasks.status, query.status));
    if (query.assignee) conditions.push(eq(editingTasks.assignee, query.assignee));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalResult, rows] = await Promise.all([
      this.db.select({ count: count() }).from(editingTasks).where(whereClause),
      this.db
        .select()
        .from(editingTasks)
        .leftJoin(scripts, eq(editingTasks.scriptId, scripts.id))
        .where(whereClause)
        .orderBy(asc(editingTasks.deadline))
        .limit(pageSize)
        .offset(offset),
    ]);

    const total = totalResult[0]?.count ?? 0;

    const items: EditingTask[] = rows.map((row) => ({
      id: row.editing_tasks.id,
      scriptId: row.editing_tasks.scriptId,
      scriptTitle: row.scripts?.title ?? '',
      accountId: row.editing_tasks.accountId,
      taskName: row.editing_tasks.taskName,
      assignee: row.editing_tasks.assignee ?? undefined,
      deadline: row.editing_tasks.deadline
        ? row.editing_tasks.deadline.toISOString()
        : undefined,
      status: row.editing_tasks.status as EditingTask['status'],
      remark: row.editing_tasks.remark ?? undefined,
      createdAt: row.editing_tasks.createdAt.toISOString(),
      updatedAt: row.editing_tasks.updatedAt.toISOString(),
    }));

    return { items, total, page, pageSize };
  }

  async findOne(id: string): Promise<EditingTask> {
    const rows = await this.db
      .select()
      .from(editingTasks)
      .leftJoin(scripts, eq(editingTasks.scriptId, scripts.id))
      .where(eq(editingTasks.id, id))
      .limit(1);

    if (rows.length === 0) {
      throw new NotFoundException('剪辑任务不存在');
    }

    const row = rows[0];
    return {
      id: row.editing_tasks.id,
      scriptId: row.editing_tasks.scriptId,
      scriptTitle: row.scripts?.title ?? '',
      accountId: row.editing_tasks.accountId,
      taskName: row.editing_tasks.taskName,
      assignee: row.editing_tasks.assignee ?? undefined,
      deadline: row.editing_tasks.deadline
        ? row.editing_tasks.deadline.toISOString()
        : undefined,
      status: row.editing_tasks.status as EditingTask['status'],
      remark: row.editing_tasks.remark ?? undefined,
      createdAt: row.editing_tasks.createdAt.toISOString(),
      updatedAt: row.editing_tasks.updatedAt.toISOString(),
    };
  }

  async create(dto: CreateEditingTaskDto): Promise<EditingTask> {
    const inserted = await this.db
      .insert(editingTasks)
      .values({
        scriptId: dto.scriptId,
        accountId: dto.accountId,
        taskName: dto.taskName,
        assignee: dto.assignee,
        deadline: dto.deadline ? new Date(dto.deadline) : null,
        status: dto.status ?? 'pending',
        remark: dto.remark,
      })
      .returning({ id: editingTasks.id });

    return this.findOne(inserted[0].id);
  }

  async update(id: string, dto: UpdateEditingTaskDto): Promise<EditingTask> {
    const patch: Partial<typeof editingTasks.$inferInsert> = {};
    if (dto.scriptId !== undefined) patch.scriptId = dto.scriptId;
    if (dto.accountId !== undefined) patch.accountId = dto.accountId;
    if (dto.taskName !== undefined) patch.taskName = dto.taskName;
    if (dto.assignee !== undefined) patch.assignee = dto.assignee;
    if (dto.deadline !== undefined) {
      patch.deadline = dto.deadline ? new Date(dto.deadline) : null;
    }
    if (dto.status !== undefined) patch.status = dto.status;
    if (dto.remark !== undefined) patch.remark = dto.remark;

    if (Object.keys(patch).length === 0) {
      return this.findOne(id);
    }

    const updated = await this.db
      .update(editingTasks)
      .set(patch)
      .where(eq(editingTasks.id, id))
      .returning({ id: editingTasks.id });

    if (updated.length === 0) {
      throw new NotFoundException('剪辑任务不存在');
    }

    return this.findOne(updated[0].id);
  }

  async remove(id: string): Promise<void> {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(id)) {
      throw new BadRequestException('无效的剪辑任务ID');
    }
    const deleted = await this.db
      .delete(editingTasks)
      .where(eq(editingTasks.id, id))
      .returning({ id: editingTasks.id });

    if (deleted.length === 0) {
      throw new NotFoundException('剪辑任务不存在');
    }
  }
}
