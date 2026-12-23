import {
  type ColumnProps,
  CoreEntity,
  type EntityConfig,
  entityToRow,
  type EUpDateProperties,
  rowToEntity,
} from '@grandlinex/core';
import sqliteDialect from './dialect.js';

export function convertSpecialFields(
  meta: ColumnProps,
  value: any,
  params: any[],
) {
  params.push(sqliteDialect.toDb(meta, value));
}

export function objToTable<E extends CoreEntity>(
  entity: E | EUpDateProperties<E>,
  config: EntityConfig<E>,
  update?: boolean,
): [(keyof E)[], string[], unknown[]] {
  return entityToRow(sqliteDialect, config, entity, update);
}

export function rowToObj<E extends CoreEntity>(
  config: EntityConfig<E>,
  row: any,
): E {
  return rowToEntity(sqliteDialect, config, row);
}

export function tableToObj<E extends CoreEntity>(
  config: EntityConfig<E>,
  table: any[],
): E[] {
  return table.map((row) => rowToObj(config, row));
}
