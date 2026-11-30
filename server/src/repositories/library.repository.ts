import { BadRequestException, Injectable } from '@nestjs/common';
import { type Insertable, type Kysely, type Updateable, sql } from 'kysely';
import { InjectKysely } from 'nestjs-kysely';
import { DummyValue, GenerateSql } from 'src/decorators.js';
import { LibraryStatsResponseDto } from 'src/dtos/library.dto.js';
import { AssetType, AssetVisibility, UserStatus } from 'src/enum.js';
import { DB } from 'src/schema/index.js';
import { LibraryTable } from 'src/schema/tables/library.table.js';
import { requestLibraryAccess } from 'src/utils/library-access.js';

export enum AssetSyncResult {
  DO_NOTHING,
  UPDATE,
  OFFLINE,
  CHECK_OFFLINE,
}

@Injectable()
export class LibraryRepository {
  async getSharedLibraryIds(userId: string) {
    const rows = await this.db
      .selectFrom('asset')
      .where(requestLibraryAccess('asset'))
      .innerJoin('album_asset', 'album_asset.assetId', 'asset.id')
      .innerJoin('album_user', 'album_user.albumId', 'album_asset.albumId')
      .innerJoin('album', 'album.id', 'album_asset.albumId')
      .where('album_user.userId', '=', userId)
      .where('album.deletedAt', 'is', null)
      .where('asset.deletedAt', 'is', null)
      .where('asset.visibility', 'in', [AssetVisibility.Timeline, AssetVisibility.Archive])
      .where('asset.libraryId', 'is not', null)
      .select('asset.libraryId')
      .distinct()
      .execute();
    return rows.map((row) => row.libraryId!);
  }
  constructor(@InjectKysely() private db: Kysely<DB>) {}

  migrationTransaction<T>(work: (tx: import('kysely').Transaction<DB>) => Promise<T>) {
    return this.db.transaction().execute(work);
  }

  async getMigrationSourceLibraries(ownerId: string, ids: string[]) {
    const selected = this.db.selectFrom('asset')
      .where('ownerId', '=', ownerId).where('deletedAt', 'is', null).where('id', 'in', ids);
    const members = this.db.selectFrom('asset')
      .where('ownerId', '=', ownerId).where('deletedAt', 'is', null)
      .where((eb) => eb.or([
        eb('id', 'in', ids),
        eb('stackId', 'in', selected.select('stackId')),
      ]));
    const rows = await this.db.selectFrom('asset').select('libraryId').distinct()
      .where('ownerId', '=', ownerId).where('deletedAt', 'is', null)
      .where((eb) => eb.or([
        eb('id', 'in', members.select('id')),
        eb('id', 'in', members.select('livePhotoVideoId')),
      ])).execute();
    return rows.map((row) => row.libraryId);
  }

  getVisible(userId: string) {
    return this.db
      .selectFrom('library')
      .selectAll('library')
      .where('library.deletedAt', 'is', null)
      .where((eb) =>
        eb.or([
          eb('library.ownerId', '=', userId),
          eb.exists(
            eb
              .selectFrom('library_user')
              .innerJoin('user', 'user.id', 'library_user.userId')
              .where('user.deletedAt', 'is', null)
              .where('user.status', '=', UserStatus.Active)
              .select('library_user.userId')
              .whereRef('library_user.libraryId', '=', 'library.id')
              .where('library_user.userId', '=', userId),
          ),
        ]),
      )
      .orderBy('library.name')
      .execute();
  }

  getAccess(id: string) {
    return this.db
      .selectFrom('user')
      .innerJoin('library', (join) => join.on('library.id', '=', id))
      .leftJoin('library_user', (join) =>
        join.onRef('library_user.userId', '=', 'user.id').on('library_user.libraryId', '=', id),
      )
      .where('user.deletedAt', 'is', null)
      .where('user.status', '=', UserStatus.Active)
      .where('library.deletedAt', 'is', null)
      .select(['user.id as userId', 'user.name', 'user.email'])
      .select((eb) => [
        eb('user.id', '=', eb.ref('library.ownerId')).$castTo<boolean>().as('isOwner'),
        eb
          .or([eb('user.id', '=', eb.ref('library.ownerId')), eb('library_user.userId', 'is not', null)])
          .$castTo<boolean>()
          .as('hasAccess'),
      ])
      .orderBy('user.name')
      .orderBy('user.id')
      .execute();
  }

  async setAccess(id: string, userIds: string[]) {
    await this.db.transaction().execute(async (tx) => {
      const library = await tx
        .selectFrom('library')
        .select('id')
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirstOrThrow();
      const active = await tx
        .selectFrom('user')
        .select('id')
        .where('deletedAt', 'is', null)
        .where('status', '=', UserStatus.Active)
        .execute();
      const valid = new Set(active.map((u) => u.id));
      if (userIds.some((userId) => !valid.has(userId)))
        throw new BadRequestException('Only active users can be granted access');
      await tx.deleteFrom('library_user').where('libraryId', '=', library.id).execute();
      if (userIds.length > 0)
        await tx
          .insertInto('library_user')
          .values([...new Set(userIds)].map((userId) => ({ libraryId: id, userId })))
          .execute();
    });
    return this.getAccess(id);
  }

  @GenerateSql({ params: [DummyValue.UUID] })
  get(id: string, withDeleted = false) {
    return this.db
      .selectFrom('library')
      .selectAll('library')
      .where('library.id', '=', id)
      .$if(!withDeleted, (qb) => qb.where('library.deletedAt', 'is', null))
      .executeTakeFirst();
  }

  @GenerateSql({ params: [] })
  getAll(withDeleted = false) {
    return this.db
      .selectFrom('library')
      .selectAll('library')
      .orderBy('createdAt', 'asc')
      .$if(!withDeleted, (qb) => qb.where('library.deletedAt', 'is', null))
      .execute();
  }

  @GenerateSql()
  getAllDeleted() {
    return this.db
      .selectFrom('library')
      .selectAll('library')
      .where('library.deletedAt', 'is not', null)
      .orderBy('createdAt', 'asc')
      .execute();
  }

  create(library: Insertable<LibraryTable>) {
    return this.db.insertInto('library').values(library).returningAll().executeTakeFirstOrThrow();
  }

  async delete(id: string) {
    await this.db.deleteFrom('library').where('library.id', '=', id).execute();
  }

  async softDelete(id: string) {
    await this.db.updateTable('library').set({ deletedAt: new Date() }).where('library.id', '=', id).execute();
  }

  update(id: string, library: Updateable<LibraryTable>) {
    return this.db
      .updateTable('library')
      .set(library)
      .where('library.id', '=', id)
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  @GenerateSql({ params: [DummyValue.UUID] })
  async getStatistics(id: string): Promise<LibraryStatsResponseDto | undefined> {
    const stats = await this.db
      .selectFrom('library')
      .innerJoin('asset', (join) => join.onRef('asset.libraryId', '=', 'library.id'))
      .leftJoin('asset_exif', 'asset_exif.assetId', 'asset.id')
      .select((eb) =>
        eb.fn
          .countAll<number>()
          .filterWhere((eb) =>
            eb.and([eb('asset.type', '=', AssetType.Image), eb('asset.visibility', '!=', AssetVisibility.Hidden)]),
          )
          .as('photos'),
      )
      .select((eb) =>
        eb.fn
          .countAll<number>()
          .filterWhere((eb) =>
            eb.and([eb('asset.type', '=', AssetType.Video), eb('asset.visibility', '!=', AssetVisibility.Hidden)]),
          )
          .as('videos'),
      )
      .select((eb) => eb.fn.coalesce((eb) => eb.fn.sum('asset_exif.fileSizeInByte'), eb.val(0)).as('usage'))
      .where('asset.deletedAt', 'is', null)
      .groupBy('library.id')
      .where('library.id', '=', id)
      .executeTakeFirst();

    // possibly a new library with 0 assets
    if (!stats) {
      const zero = sql<number>`0::int`;
      return this.db
        .selectFrom('library')
        .select(zero.as('photos'))
        .select(zero.as('videos'))
        .select(zero.as('usage'))
        .select(zero.as('total'))
        .where('library.id', '=', id)
        .executeTakeFirst();
    }

    return {
      photos: stats.photos,
      videos: stats.videos,
      usage: stats.usage,
      total: stats.photos + stats.videos,
    };
  }

  streamAssetIds(libraryId: string) {
    return this.db
      .selectFrom('asset')
      .where(requestLibraryAccess('asset'))
      .select(['id'])
      .where('libraryId', '=', libraryId)
      .stream();
  }
}
