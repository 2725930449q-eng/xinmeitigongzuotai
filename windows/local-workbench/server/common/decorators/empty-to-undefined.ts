import { Transform } from 'class-transformer';

/**
 * 把前端传来的空字符串当作"未提供"处理。
 *
 * 背景：表单里没填的日期、UUID、数字，前端常常传 `''`。
 * 直接写库会报 `invalid input syntax for type timestamp/uuid`，
 * 或者被校验器判成「格式非法」。
 *
 * 用法：只加在「日期 / UUID / 数字」这类空串一定非法的字段上，
 * 不要加在允许清空的文本字段（description、remark 之类）。
 */
export const EmptyToUndefined = (): PropertyDecorator =>
  Transform(({ value }) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  );
