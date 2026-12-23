# GrandLineX SQLite Bundle

> SQLite for the entities of GrandLineX, based on better-sqlite3

[![npm](https://img.shields.io/npm/v/@grandlinex/bundle-sqlight?logo=npm)](https://www.npmjs.com/package/@grandlinex/bundle-sqlight)
[![GitHub](https://img.shields.io/badge/GitHub-bundle--sqlight-181717?logo=github)](https://github.com/GrandlineX/bundle-sqlight)
[![License](https://img.shields.io/npm/l/@grandlinex/bundle-sqlight)](LICENSE)

[![Quality Gate](https://sonarcloud.io/api/project_badges/measure?project=GrandlineX_bundle-sqlight&metric=alert_status)](https://sonarcloud.io/summary/overall?id=GrandlineX_bundle-sqlight)
[![Coverage](https://sonarcloud.io/api/project_badges/measure?project=GrandlineX_bundle-sqlight&metric=coverage)](https://sonarcloud.io/summary/overall?id=GrandlineX_bundle-sqlight)
[![Reliability](https://sonarcloud.io/api/project_badges/measure?project=GrandlineX_bundle-sqlight&metric=reliability_rating)](https://sonarcloud.io/summary/overall?id=GrandlineX_bundle-sqlight)
[![Security](https://sonarcloud.io/api/project_badges/measure?project=GrandlineX_bundle-sqlight&metric=security_rating)](https://sonarcloud.io/summary/overall?id=GrandlineX_bundle-sqlight)
[![Maintainability](https://sonarcloud.io/api/project_badges/measure?project=GrandlineX_bundle-sqlight&metric=sqale_rating)](https://sonarcloud.io/summary/overall?id=GrandlineX_bundle-sqlight)

**[Documentation](https://www.grandlinex.com/docs/packages/bundle-sqlight/)** · [API reference](https://www.grandlinex.com/bundle-sqlight/) · [Changelog](CHANGELOG.md) · [Migration](MIGRATION.md)

Part of [GrandLineX](https://www.grandlinex.com/), a modular TypeScript framework for servers and desktop apps.

> **Version 4 is an alpha version.** Install it with the tag `alpha`, without it npm installs
> the latest stable version. All GrandLineX packages need the same major and minor version.

## Install

```sh
npm install @grandlinex/core@alpha @grandlinex/bundle-sqlight@alpha
```

## Usage

```ts
import { SQLCon } from '@grandlinex/bundle-sqlight';
import { Visit, VisitModule } from './VisitModule';

const module = new VisitModule(kernel, (mod) => new SQLCon(mod, '0'));
kernel.addModule(module);
await kernel.start();

const { visits } = module.getDb();
await visits.createObject(new Visit('Ada'));
console.log(await visits.count());
```

`VisitModule` creates its database with the connection it gets. Entities are classes:

```ts
import {
  Column,
  CoreDBPrefab,
  type CoreDBCon,
  CoreEntity,
  type CoreEntityWrapper,
  CoreKernelModule,
  Entity,
  type ICoreKernel,
} from '@grandlinex/core';

@Entity('Visit')
export class Visit extends CoreEntity {
  @Column({ dataType: 'text' })
  name: string;

  constructor(name = '') {
    super();
    this.name = name;
  }
}

class VisitDb extends CoreDBPrefab<CoreDBCon<any>> {
  visits: CoreEntityWrapper<Visit>;

  constructor(connection: CoreDBCon<any>) {
    super(connection);
    this.visits = this.registerEntity(new Visit());
  }

  async initPrefabDB() {}
}

export class VisitModule extends CoreKernelModule<any, VisitDb, null, null, null> {
  constructor(
    kernel: ICoreKernel<any>,
    connect: (module: VisitModule) => CoreDBCon<any>,
  ) {
    super('visits', kernel);
    this.setDb(new VisitDb(connect(this)));
  }

  async initModule() {}
}
```


All modules share the file `<appCode>.db` in the data folder of the app. Set `DB_SCHEMA` for
another name.

## License

[BSD-3-Clause](LICENSE)
