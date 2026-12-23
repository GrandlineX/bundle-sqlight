import type { SQLDialect } from '@grandlinex/core';

const sqliteDialect: SQLDialect = {
  name: 'sqlite',

  placeholder: () => '?',

  toDb: (meta, value) => {
    switch (meta.dataType) {
      case 'date':
        return value === null ? null : (value as Date).toISOString();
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
      default:
        return value;
    }
  },

  oneOf: (column, values, add) =>
    `${column} IN (${values.map(add).join(', ')})`,

  range: (limit, offset) => {
    if (offset !== undefined) {
      return `LIMIT ${limit ?? -1} OFFSET ${offset}`;
    }
    return limit !== undefined ? `LIMIT ${limit}` : '';
  },
};

export default sqliteDialect;
