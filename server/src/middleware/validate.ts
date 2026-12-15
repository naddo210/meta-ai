import { z } from 'zod';

export const formBoolean = z.preprocess((val) => {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const low = val.trim().toLowerCase();
    if (low === 'true' || low === '1') return true;
    if (low === 'false' || low === '0') return false;
  }
  return val;
}, z.boolean().optional());

export const formNumber = (min?: number, max?: number) =>
  z.preprocess(
    (val) => {
      if (val === undefined || val === null || val === '') return undefined;
      const n = Number(val);
      return Number.isNaN(n) ? val : n;
    },
    (() => {
      let schema = z.number().finite();
      if (min !== undefined) schema = schema.min(min);
      if (max !== undefined) schema = schema.max(max);
      return schema.optional();
    })(),
  );

export function parseJsonField<T>(val: unknown, fallback: T): T {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'string') {
    return JSON.parse(val) as T;
  }
  return val as T;
}
