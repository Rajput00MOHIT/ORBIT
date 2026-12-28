import type {
  Category,
  CreateCategoryInput,
  EffectiveCategorySettings,
  UpdateCategoryInput,
} from '@ops/contracts';
import type { DbPool, SqlQueryable } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';
import { CategoriesRepository } from './categories.repository.js';

function slugifyCategory(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

export interface CategoryTreeNode extends Category {
  effective: EffectiveCategorySettings;
  children: CategoryTreeNode[];
}

export class CategoriesService {
  private readonly repo = new CategoriesRepository();

  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured.',
      });
    }
    return this.pool;
  }

  public async listCategories(includeInactive = true): Promise<Category[]> {
    return this.repo.listAll(this.requirePool(), includeInactive);
  }

  public async listTree(includeInactive = true): Promise<CategoryTreeNode[]> {
    const rows = await this.listCategories(includeInactive);
    const byId = new Map<string, Category>(rows.map((r) => [r.id, r]));

    const buildEffective = (cat: Category): EffectiveCategorySettings => {
      const chain: Category[] = [];
      let cur: Category | undefined = cat;
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        chain.push(cur);
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
      return this.repo.resolveInheritance(chain)!;
    };

    const nodeMap = new Map<string, CategoryTreeNode>();
    for (const c of rows) {
      nodeMap.set(c.id, { ...c, effective: buildEffective(c), children: [] });
    }

    const roots: CategoryTreeNode[] = [];
    for (const node of nodeMap.values()) {
      if (node.parentId && nodeMap.has(node.parentId)) {
        nodeMap.get(node.parentId)!.children.push(node);
      } else {
        roots.push(node);
      }
    }
    return roots;
  }

  public async getEffectiveSettings(
    categoryId: string,
    db?: SqlQueryable,
  ): Promise<EffectiveCategorySettings> {
    const queryable = db ?? this.requirePool();
    const chain = await this.repo.findAncestryChain(queryable, categoryId);
    const effective = this.repo.resolveInheritance(chain);
    if (!effective) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Category not found.',
      });
    }
    return effective;
  }

  public async createCategory(input: CreateCategoryInput): Promise<Category> {
    const pool = this.requirePool();
    let level: 1 | 2 | 3 = 1;
    if (input.parentId) {
      const parent = await this.repo.findById(pool, input.parentId);
      if (!parent) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Parent category not found.',
        });
      }
      if (parent.level >= 3) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Categories support at most 3 levels (Category -> Subcategory -> Leaf Category).',
        });
      }
      level = (parent.level + 1) as 2 | 3;
    }

    if (input.defaultZoneType) {
      const zt = await pool.query<{ code: string }>(
        `SELECT code FROM zone_types WHERE code = $1 AND is_active = true`,
        [input.defaultZoneType],
      );
      if (zt.rows.length === 0) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Unknown or inactive defaultZoneType "${input.defaultZoneType}".`,
        });
      }
    }

    const slug = input.slug?.trim() || slugifyCategory(input.name);
    if (!slug) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Unable to derive valid slug from category name.',
      });
    }

    try {
      return await this.repo.insert(pool, {
        parentId: input.parentId ?? null,
        level,
        name: input.name.trim(),
        slug,
        defaultZoneType: input.defaultZoneType ?? null,
        storageConditionText: input.storageConditionText ?? null,
        trackExpiry: input.trackExpiry ?? null,
        minRemainingShelfLifePct: input.minRemainingShelfLifePct ?? null,
        minRemainingShelfLifeDays: input.minRemainingShelfLifeDays ?? null,
        nearExpiryDays: input.nearExpiryDays ?? null,
        returnable: input.returnable ?? null,
        returnWindowHours: input.returnWindowHours ?? null,
        ageRestricted: input.ageRestricted ?? null,
        hsnCode: input.hsnCode ?? null,
        gstRate: input.gstRate ?? null,
        stickerMode: input.stickerMode ?? null,
        imageUrl: input.imageUrl ?? null,
        sortOrder: input.sortOrder ?? 0,
      });
    } catch (err) {
      const pgCode = (err as { code?: string })?.code;
      if (pgCode === '23505') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Category slug "${slug}" already exists.`,
        });
      }
      throw err;
    }
  }

  public async updateCategory(id: string, input: UpdateCategoryInput): Promise<Category> {
    const pool = this.requirePool();
    const existing = await this.repo.findById(pool, id);
    if (!existing) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Category not found.' });
    }

    if (input.defaultZoneType) {
      const zt = await pool.query<{ code: string }>(
        `SELECT code FROM zone_types WHERE code = $1 AND is_active = true`,
        [input.defaultZoneType],
      );
      if (zt.rows.length === 0) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Unknown or inactive defaultZoneType "${input.defaultZoneType}".`,
        });
      }
    }

    try {
      const updated = await this.repo.update(pool, id, input as Record<string, unknown>);
      if (!updated) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Category not found.' });
      }
      return updated;
    } catch (err) {
      const pgCode = (err as { code?: string })?.code;
      if (pgCode === '23505') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Category slug already exists.',
        });
      }
      throw err;
    }
  }

  public async deleteCategory(id: string): Promise<{ deleted: true; id: string }> {
    const pool = this.requirePool();
    const existing = await this.repo.findById(pool, id);
    if (!existing) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Category not found.' });
    }

    const childCount = await this.repo.countChildren(pool, id);
    if (childCount > 0) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Cannot delete a category that still has child subcategories.',
      });
    }

    const activeProducts = await this.repo.countActiveReferencingProducts(pool, existing);
    if (activeProducts > 0) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot delete category "${existing.name}" because ${activeProducts} active SKU(s) reference it. Deactivate the category instead.`,
      });
    }

    await this.repo.deleteById(pool, id);
    return { deleted: true, id };
  }
}
