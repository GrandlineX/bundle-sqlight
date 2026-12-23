import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, expect, test } from 'vitest';
import {
  Column,
  CoreDBUpdate,
  CoreEntity,
  CoreKernelModule,
  Entity,
  type ICoreKernel,
} from '@grandlinex/core';
import { TestKernel } from '@grandlinex/core/dev';
import Database from 'better-sqlite3';
import { SQLCon } from '../index.js';

@Entity('Board')
class Board extends CoreEntity {
  @Column({ dataType: 'string', unique: true })
  name: string;

  @Column({ dataType: 'date' })
  created: Date;

  @Column({ dataType: 'boolean' })
  active: boolean;

  constructor(name = '') {
    super();
    this.name = name;
    this.created = new Date();
    this.active = false;
  }
}

@Entity('Card')
class Card extends CoreEntity {
  @Column({
    dataType: 'string',
    foreignKey: { key: 'e_id', relation: 'board' },
  })
  board: string;

  @Column({ dataType: 'long' })
  num: number;

  @Column({ dataType: 'json', canBeNull: true })
  note: any;

  constructor(board = '') {
    super();
    this.board = board;
    this.num = 1;
    this.note = null;
  }
}

@Entity('Member')
class Member extends CoreEntity {
  @Column({ dataType: 'string', unique: true })
  name: string;

  constructor(name = '') {
    super();
    this.name = name;
  }
}

class Mod extends CoreKernelModule<ICoreKernel<any>, any, null, null, null> {
  async initModule(): Promise<void> {
    this.debug('init');
  }
}

const temp = mkdtempSync(path.join(tmpdir(), 'glx-move-'));
let folder: string;

afterAll(() => {
  rmSync(temp, { recursive: true, force: true });
});

beforeEach(() => {
  folder = mkdtempSync(path.join(temp, 'db-'));
  for (const name of ['task', 'shop']) {
    const db = new Database(path.join(folder, `${name}.db`));
    db.exec(
      readFileSync(
        path.join(__dirname, 'fixtures', `version-3-${name}.sql`),
        'utf8',
      ),
    );
    db.close();
  }
});

/** The app has the name of a module */
const createKernel = (move: boolean, appCode = 'shop') => {
  const kernel = new TestKernel('TestKernel', appCode, __dirname);
  kernel.getConfigStore().set('GLOBAL_PATH_DB', folder);
  if (move) {
    kernel.getConfigStore().set('DB_MOVE_TO_PREFIX', 'true');
  }
  return kernel;
};

const createTasks = (kernel: TestKernel, version = '1') => {
  const db = new SQLCon(new Mod('task', kernel), version);
  db.registerEntity(new Board());
  db.registerEntity(new Card());
  return db;
};

const createMembers = (kernel: TestKernel) => {
  const db = new SQLCon(new Mod('shop', kernel), '1');
  db.registerEntity(new Member());
  return db;
};

test('without the setting the start fails and nothing changes', async () => {
  const kernel = createKernel(false);
  for (const db of [createTasks(kernel), createMembers(kernel)]) {
    await expect(db.start()).rejects.toThrow('DB_MOVE_TO_PREFIX=true');
  }
  expect(readdirSync(folder).sort()).toEqual(['shop.db', 'task.db']);

  const other = createKernel(false, 'other');
  await expect(createTasks(other).start()).rejects.toThrow(
    'DB_MOVE_TO_PREFIX=true',
  );
});

test.each([
  ['shop', ['shop.db', 'shop.v3.db', 'task.db'], false],
  ['shop', ['shop.db', 'shop.v3.db', 'task.db'], true],
  ['My-App', ['my_app.db', 'shop.db', 'task.db'], false],
])('moves everything to %s', async (appCode, names, reverse) => {
  class AddColor extends CoreDBUpdate<any> {
    constructor(db: any) {
      super('1', '2', db);
    }

    async perform(): Promise<boolean> {
      await this.addColumn('Board', 'color', {
        column: { dataType: 'string', canBeNull: true },
      });
      return true;
    }
  }
  const oldTask = readFileSync(path.join(folder, 'task.db'));
  const kernel = createKernel(true, appCode);
  const tasks = createTasks(kernel, '2');
  tasks.setUpdateChain(new AddColor(tasks));
  const members = createMembers(kernel);
  await Promise.all(
    (reverse ? [members, tasks] : [tasks, members]).map((el) => el.start()),
  );

  expect(readdirSync(folder).sort()).toEqual(names);
  // The old files stay as a backup
  expect(readFileSync(path.join(folder, 'task.db')).equals(oldTask)).toBe(true);
  expect(tasks.getNew()).toBe(false);
  expect(await tasks.getCurrenDBVersion()).toBe('2');
  expect((await tasks.getConfig('own'))?.c_value).toBe('yes');
  expect(await tasks.getSchema().compare()).toEqual([]);
  expect(await members.getSchema().compare()).toEqual([]);

  const boards = tasks.getEntityWrapper<Board>('Board');
  const cards = tasks.getEntityWrapper<Card>('Card');
  expect(await boards.getObjById('b1')).toMatchObject({
    name: 'first',
    created: new Date('2026-07-01T10:00:00.000Z'),
    active: true,
  });
  expect(await cards.getObjById('c1')).toMatchObject({ board: 'b1', num: 5 });
  await expect(boards.delete('b1')).rejects.toThrow('FOREIGN KEY');
  await expect(cards.createObject(new Card('missing'))).rejects.toThrow(
    'FOREIGN KEY',
  );
  expect(
    await members.getEntityWrapper<Member>('Member').getObjById('m1'),
  ).toMatchObject({ name: 'ann' });

  // Trigger with a counter, and a view on a view
  const schema = tasks.getSchema();
  await boards.createObject(new Board('second'));
  const log =
    await schema.sql`SELECT * FROM ${schema.tableName('log')} ORDER BY id;`;
  expect(log).toHaveLength(3);
  expect(log[2]).toEqual({ id: 3, x: 'second!' });
  expect(
    await schema.sql`SELECT * FROM ${schema.tableName('upper_names')} ORDER BY 1;`,
  ).toEqual([{ name: 'FIRST' }, { name: 'SECOND' }]);
  const { rows } = await tasks.queryScript<{ name: string }>({
    exec: `SELECT name FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
           AND name NOT LIKE 'task_%' AND name NOT LIKE 'shop_%';`,
    param: [],
  });
  expect(rows).toEqual([]);
  await tasks.disconnect();
  await members.disconnect();

  const next = createTasks(createKernel(false, appCode), '2');
  await next.start();
  expect(await next.getEntityWrapper('Board').count()).toBe(2);
  await next.disconnect();
});

test('an error in between leaves no half database', async () => {
  const old = new Database(path.join(folder, 'task.db'));
  old.exec('CREATE VIEW broken AS SELECT upper(1) FROM names, missing_table;');
  old.close();
  const tasks = createTasks(createKernel(true, 'other'));
  await expect(tasks.start()).rejects.toThrow();
  const db = new Database(path.join(folder, 'other.db'));
  expect(db.prepare('SELECT * FROM sqlite_master').all()).toEqual([]);
  db.close();
  expect(existsSync(path.join(folder, 'task.db.moving'))).toBe(false);

  // Repaired and started again
  const repair = new Database(path.join(folder, 'task.db'));
  repair.exec('DROP VIEW broken;');
  repair.close();
  const again = createTasks(createKernel(true, 'other'));
  await again.start();
  expect(await again.getEntityWrapper('Board').count()).toBe(1);
  await again.disconnect();
});

test('modules share a file, and the last one closes it', async () => {
  const kernel = createKernel(false, 'fresh');
  const a = new SQLCon(new Mod('a', kernel), '0');
  const b = new SQLCon(new Mod('b', kernel), '0', { prefix: 'bee' });
  await Promise.all([a.start(), b.start()]);
  expect(a.getRawDBObject()).toBe(b.getRawDBObject());
  await expect(
    a.transaction(async () => {
      await a.setConfig('x', '1');
      await b.setConfig('x', '1');
      throw new Error('stop');
    }),
  ).rejects.toThrow('stop');
  expect(await b.configExist('x')).toBe(false);
  expect(`${b.getSchema().tableName('Card')}`).toBe('main.bee_card');
  const c = new SQLCon(new Mod('c', kernel), '0', { prefix: 'bee' });
  await expect(c.start()).rejects.toThrow('b and c both use bee');
  await a.disconnect();
  await b.setConfig('y', '1');
  const raw = b.getRawDBObject();
  await b.disconnect();
  expect(raw?.open).toBe(false);
});
