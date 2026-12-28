import { randomUUID } from 'node:crypto';
import type { Category, EffectiveCategorySettings, StickerMode } from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

export interface CategoryRow {
  id: string;
  parent_id: string | null;
  level: number;
  name: string;
  slug: string;
  default_zone_type: string | null;
  storage_condition_text: string | null;
  track_expiry: boolean | null;
  min_remaining_shelf_life_pct: string | number | null;
  min_remaining_shelf_life_days: number | null;
  near_expiry_days: number | null;
  returnable: boolean | null;
  return_window_hours: number | null;
  age_restricted: boolean | null;
  hsn_code: string | null;
  gst_rate: string | number | null;
  sticker_mode: StickerMode | null;
  image_url: string | null;
  sort_order: number;
  status: 'active' | 'inactive';
  created_at: Date | string;
  updated_at: Date | string;
}

function toNum(v: string | number | null): number | null {
  return v === null || v === undefined ? null : Number(v);
}

export function mapCategoryRow(row: CategoryRow): Category {
  return {
    id: row.id,
    parentId: row.parent_id,
    level: row.level as 1 | 2 | 3,
    name: row.name,
    slug: row.slug,
    defaultZoneType: row.default_zone_type,
    storageConditionText: row.storage_condition_text,
    trackExpiry: row.track_expiry,
    minRemainingShelfLifePct: toNum(row.min_remaining_shelf_life_pct),
    minRemainingShelfLifeDays: row.min_remaining_shelf_life_days,
    nearExpiryDays: row.near_expiry_days,
    returnable: row.returnable,
    returnWindowHours: row.return_window_hours,
    ageRestricted: row.age_restricted,
    hsnCode: row.hsn_code,
    gstRate: toNum(row.gst_rate),
    stickerMode: row.sticker_mode,
    imageUrl: row.image_url,
    sortOrder: Number(row.sort_order),
    status: row.status,
  };
}

export class CategoriesRepository {
  public async listAll(db: SqlQueryable, includeInactive = true): Promise<Category[]> {
    const res = await db.query<CategoryRow>(
      `SELECT *
       FROM categories
       ${includeInactive ? '' : `WHERE status = 'active'`}
       ORDER BY level ASC, sort_order ASC, name ASC`,
    );
    return res.rows.map(mapCategoryRow);
  }

  public async findById(db: SqlQueryable, id: string): Promise<Category | null> {
    const res = await db.query<CategoryRow>(`SELECT * FROM categories WHERE id = $1`, [id]);
    return res.rows[0] ? mapCategoryRow(res.rows[0]) : null;
  }

  public async findAncestryChain(db: SqlQueryable, categoryId: string): Promise<Category[]> {
    // Returns [leaf, ..., root]
    const res = await db.query<CategoryRow>(
      `WITH RECURSIVE tree AS (
         SELECT *, 0 AS depth FROM categories WHERE id = $1
         UNION ALL
         SELECT c.*, tree.depth + 1
         FROM categories c
         JOIN tree ON c.id = tree.parent_id
       )
       SELECT * FROM tree ORDER BY depth ASC`,
      [categoryId],
    );
    return res.rows.map(mapCategoryRow);
  }

  public resolveInheritance(chain: Category[]): EffectiveCategorySettings | null {
    const leaf = chain[0];
    if (!leaf) return null;

    const firstDefined = <T>(getter: (c: Category) => T | null | undefined, fallback: T): T => {
      for (const node of chain) {
        const val = getter(node);
        if (val !== null && val !== undefined) return val;
      }
      return fallback;
    };

    return {
      categoryId: leaf.id,
      defaultZoneType: firstDefined((c) => c.defaultZoneType, 'ambient'),
      storageConditionText: firstDefined((c) => c.storageConditionText, null),
      trackExpiry: firstDefined((c) => c.trackExpiry, false),
      minRemainingShelfLifePct: firstDefined((c) => c.minRemainingShelfLifePct, null),
      minRemainingShelfLifeDays: firstDefined((c) => c.minRemainingShelfLifeDays, null),
      nearExpiryDays: firstDefined((c) => c.nearExpiryDays, 7),
      returnable: firstDefined((c) => c.returnable, true),
      returnWindowHours: firstDefined((c) => c.returnWindowHours, 24),
      ageRestricted: firstDefined((c) => c.ageRestricted, false),
      hsnCode: firstDefined((c) => c.hsnCode, null),
      gstRate: firstDefined((c) => c.gstRate, 0),
      stickerMode: firstDefined((c) => c.stickerMode, 'per_unit'),
    };
  }

  public async insert(
    db: SqlQueryable,
    data: {
      parentId: string | null;
      level: 1 | 2 | 3;
      name: string;
      slug: string;
      defaultZoneType: string | null;
      storageConditionText: string | null;
      trackExpiry: boolean | null;
      minRemainingShelfLifePct: number | null;
      minRemainingShelfLifeDays: number | null;
      nearExpiryDays: number | null;
      returnable: boolean | null;
      returnWindowHours: number | null;
      ageRestricted: boolean | null;
      hsnCode: string | null;
      gstRate: number | null;
      stickerMode: StickerMode | null;
      imageUrl: string | null;
      sortOrder: number;
    },
  ): Promise<Category> {
    const id = randomUUID();
    const res = await db.query<CategoryRow>(
      `INSERT INTO categories (
         id, parent_id, level, name, slug, default_zone_type, storage_condition_text,
         track_expiry, min_remaining_shelf_life_pct, min_remaining_shelf_life_days,
         near_expiry_days, returnable, return_window_hours, age_restricted,
         hsn_code, gst_rate, sticker_mode, image_url, sort_order, status
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'active'
       )
       RETURNING *`,
      [
        id,
        data.parentId,
        data.level,
        data.name,
        data.slug,
        data.defaultZoneType,
        data.storageConditionText,
        data.trackExpiry,
        data.minRemainingShelfLifePct,
        data.minRemainingShelfLifeDays,
        data.nearExpiryDays,
        data.returnable,
        data.returnWindowHours,
        data.ageRestricted,
        data.hsnCode,
        data.gstRate,
        data.stickerMode,
        data.imageUrl,
        data.sortOrder,
      ],
    );
    return mapCategoryRow(res.rows[0]!);
  }

  public async update(
    db: SqlQueryable,
    id: string,
    patch: Record<string, unknown>,
  ): Promise<Category | null> {
    const columnMap: Record<string, string> = {
      name: 'name',
      slug: 'slug',
      defaultZoneType: 'default_zone_type',
      storageConditionText: 'storage_condition_text',
      trackExpiry: 'track_expiry',
      minRemainingShelfLifePct: 'min_remaining_shelf_life_pct',
      minRemainingShelfLifeDays: 'min_remaining_shelf_life_days',
      nearExpiryDays: 'near_expiry_days',
      returnable: 'returnable',
      returnWindowHours: 'return_window_hours',
      ageRestricted: 'age_restricted',
      hsnCode: 'hsn_code',
      gstRate: 'gst_rate',
      stickerMode: 'sticker_mode',
      imageUrl: 'image_url',
      sortOrder: 'sort_order',
      status: 'status',
    };

    const setClauses: string[] = [];
    const params: unknown[] = [id];
    for (const [key, val] of Object.entries(patch)) {
      const col = columnMap[key];
      if (!col || val === undefined) continue;
      params.push(val);
      setClauses.push(`${col} = $${params.length}`);
    }

    if (setClauses.length === 0) {
      return this.findById(db, id);
    }

    setClauses.push(`updated_at = NOW()`);
    const res = await db.query<CategoryRow>(
      `UPDATE categories SET ${setClauses.join(', ')} WHERE id = $1 RETURNING *`,
      params,
    );
    return res.rows[0] ? mapCategoryRow(res.rows[0]) : null;
  }

  public async countChildren(db: SqlQueryable, id: string): Promise<number> {
    const res = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM categories WHERE parent_id = $1`,
      [id],
    );
    return Number(res.rows[0]?.cnt ?? 0);
  }

  public async countActiveReferencingProducts(
    db: SqlQueryable,
    cat: Pick<Category, 'id' | 'slug' | 'name'>,
  ): Promise<number> {
    const hasCategoryIdCol = await db.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'category_id'
       ) AS exists`,
    );
    if (hasCategoryIdCol.rows[0]?.exists) {
      const res = await db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM products
         WHERE status <> 'discontinued'
           AND (category_id = $1 OR category = $1::text OR LOWER(category) = LOWER($2) OR LOWER(category) = LOWER($3))`,
        [cat.id, cat.slug, cat.name],
      );
      return Number(res.rows[0]?.cnt ?? 0);
    }

    const res = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM products
       WHERE status <> 'discontinued'
         AND (category = $1 OR LOWER(category) = LOWER($2) OR LOWER(category) = LOWER($3))`,
      [cat.id, cat.slug, cat.name],
    );
    return Number(res.rows[0]?.cnt ?? 0);
  }

  public async deleteById(db: SqlQueryable, id: string): Promise<boolean> {
    const res = await db.query(`DELETE FROM categories WHERE id = $1`, [id]);
    return (res.rowCount ?? 0) > 0;
  }
}
