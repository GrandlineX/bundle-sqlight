import type { SQLDialect } from '@grandlinex/core';
import resolveDBType from './resolveDBType.js';

const sqliteDialect: SQLDialect = {
  name: 'sqlite',

  crossSchema: false,

  forwardReferences: true,

  placeholder: () => '?',

  type: resolveDBType,

  toDb: (meta, value) => {
    if (value === null) {
      return null;
    }
    switch (meta.dataType) {
      case 'date':
        return new Date(value as Date | string).toISOString();
      case 'json':
        return JSON.stringify(value);
      case 'boolean':
        return value ? 1 : 0;
      default:
        return value;
    }
  },

  fromDb: (meta, value) => {
    if (value === null) {
      return null;
    }
    switch (meta.dataType) {
      case 'json':
        return JSON.parse(value as string);
      case 'date':
        return new Date(value as string);
      case 'boolean':
        return !!value;
      case 'int':
      case 'long':
      case 'serial':
        if (
          typeof value === 'number' &&
          Math.abs(value) > Number.MAX_SAFE_INTEGER
        ) {
          throw new Error(`${value} is too large for a number`);
        }
        return value;
      default:
        return value;
    }
  },

  toParam: (value) => {
    if (value instanceof Date) {
      return value.toISOString();
    }
    return typeof value === 'boolean' ? Number(value) : value;
  },

  // A single statement has the database for itself, so no number is used twice
  nextSerial: (table, column) =>
    `(SELECT COALESCE(MAX(${column}), 0) + 1 FROM ${table})`,

  oneOf: (column, values, add) =>
    `${column} IN (${values.map(add).join(', ')})`,

  sortBy: (column, order, canBeNull) => {
    if (!canBeNull) {
      return `${column} ${order}`;
    }
    return `${column} ${order} NULLS ${order === 'ASC' ? 'LAST' : 'FIRST'}`;
  },

  range: (limit, offset) => {
    if (offset !== undefined) {
      return `LIMIT ${limit ?? -1} OFFSET ${offset}`;
    }
    return limit !== undefined ? `LIMIT ${limit}` : '';
  },

  createIndex: (schema, table, name, columns) =>
    `CREATE INDEX ${schema}.${name} ON ${table} (${columns.join(', ')});`,

  dropIndex: (schema, _, name) => `DROP INDEX ${schema}.${name};`,
};

export default sqliteDialect;
