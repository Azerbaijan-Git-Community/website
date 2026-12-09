#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/0cc44938ec7cdc35ba30399a2db3832586946a74ef999f4f0cf2fcdee8a323e8/contract';
import endContract from '../../snapshots/0cc44938ec7cdc35ba30399a2db3832586946a74ef999f4f0cf2fcdee8a323e8/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/d1f91073017ef4d4bf106b6a9d87bf79aad6491e71abb392fa879bc9b630d6c4/contract';
import startContract from '../../snapshots/d1f91073017ef4d4bf106b6a9d87bf79aad6491e71abb392fa879bc9b630d6c4/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [this.dropNotNull({ schema: 'public', table: 'user', column: 'image' })];
  }
}

MigrationCLI.run(import.meta.url, M);
