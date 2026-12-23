import {
  buildSearch,
  type CoreEntity,
  type EntityConfig,
  type QInterfaceSearch,
} from '@grandlinex/core';
import sqliteDialect from './dialect.js';

export default function buildSearchQ<E extends CoreEntity>(
  config: EntityConfig<E>,
  search: QInterfaceSearch<E>,
  param: any[],
  searchQ: string,
) {
  return buildSearch(sqliteDialect, config, search, param) || searchQ;
}
