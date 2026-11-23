import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { and, count, desc, eq } from 'drizzle-orm';
import { materials } from '@server/database/schema';
import type { Material, MaterialListResponse } from '@shared/api.interface';
import type { CreateMaterialDto, MaterialQueryDto, UpdateMaterialDto } from './materials.dto';

@Injectable()
export class MaterialsService {
  private readonly logger = new Logger(MaterialsService.name);

  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase) {}

  async findAll(query: MaterialQueryDto): Promise<MaterialListResponse> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 10;
    const offset = (page - 1) * pageSize;

    const conditions = [];
    if (query.scriptId) conditions.push(eq(materials.scriptId, query.scriptId));
    if (query.accountId) conditions.push(eq(materials.accountId, query.accountId));
    if (query.status) conditions.push(eq(materials.status, query.status));
    if (query.type) conditions.push(eq(materials.type, query.type));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalResult, rows] = await Promise.all([
      this.db.select({ count: count() }).from(materials).where(whereClause),
      this.db
        .select()
        .from(materials)
        .where(whereClause)
        .orderBy(desc(materials.createdAt))
        .limit(pageSize)
        .offset(offset),
    ]);

    const total = totalResult[0]?.count ?? 0;

    const items: Material[] = rows.map((row) => ({
      id: row.id,
      scriptId: row.scriptId ?? undefined,
      topicId: row.topicId ?? undefined,
      accountId: row.accountId,
      name: row.name,
      type: row.type as Material['type'],
      url: row.url ?? undefined,
      description: row.description ?? undefined,
      status: row.status as Material['status'],
      createdAt: row.createdAt.toISOString(),
    }));

    return { items, total, page, pageSize };
  }

  async findOne(id: string): Promise<Material> {
    const rows = await this.db
      .select()
      .from(materials)
      .where(eq(materials.id, id))
      .limit(1);

    if (rows.length === 0) {
      throw new NotFoundException('素材不存在');
    }

    const row = rows[0];
    return {
      id: row.id,
      scriptId: row.scriptId ?? undefined,
      topicId: row.topicId ?? undefined,
      accountId: row.accountId,
      name: row.name,
      type: row.type as Material['type'],
      url: row.url ?? undefined,
      description: row.description ?? undefined,
      status: row.status as Material['status'],
      createdAt: row.createdAt.toISOString(),
    };
  }

  async create(dto: CreateMaterialDto): Promise<Material> {
    const inserted = await this.db
      .insert(materials)
      .values({
        scriptId: dto.scriptId,
        topicId: dto.topicId,
        accountId: dto.accountId,
        name: dto.name,
        type: dto.type ?? 'image',
        url: dto.url,
        description: dto.description,
        status: dto.status ?? 'pending',
      })
      .returning({ id: materials.id });

    return this.findOne(inserted[0].id);
  }

  async update(id: string, dto: UpdateMaterialDto): Promise<Material> {
    const patch: Partial<typeof materials.$inferInsert> = {};
    if (dto.scriptId !== undefined) patch.scriptId = dto.scriptId;
    if (dto.topicId !== undefined) patch.topicId = dto.topicId;
    if (dto.accountId !== undefined) patch.accountId = dto.accountId;
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.type !== undefined) patch.type = dto.type;
    if (dto.url !== undefined) patch.url = dto.url;
    if (dto.description !== undefined) patch.description = dto.description;
    if (dto.status !== undefined) patch.status = dto.status;

    if (Object.keys(patch).length === 0) {
      return this.findOne(id);
    }

    const updated = await this.db
      .update(materials)
      .set(patch)
      .where(eq(materials.id, id))
      .returning({ id: materials.id });

    if (updated.length === 0) {
      throw new NotFoundException('素材不存在');
    }

    return this.findOne(updated[0].id);
  }

  async remove(id: string): Promise<void> {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(id)) {
      throw new BadRequestException('无效的素材ID');
    }
    const deleted = await this.db
      .delete(materials)
      .where(eq(materials.id, id))
      .returning({ id: materials.id });

    if (deleted.length === 0) {
      throw new NotFoundException('素材不存在');
    }
  }
}
