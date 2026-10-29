import { Kysely } from 'kysely';
import { AlbumUserRole, AssetVisibility, Permission } from 'src/enum.js';
import { AccessRepository } from 'src/repositories/access.repository.js';
import { AssetRepository } from 'src/repositories/asset.repository.js';
import { LibraryRepository } from 'src/repositories/library.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { StackRepository } from 'src/repositories/stack.repository.js';
import { DB } from 'src/schema/index.js';
import { StackService } from 'src/services/stack.service.js';
import { checkAccess } from 'src/utils/access.js';
import { libraryAccessContext } from 'src/utils/library-access.js';
import { newMediumService } from 'test/medium.factory.js';
import { getKyselyDB } from 'test/utils.js';

let database: Kysely<DB>;
beforeAll(async () => {
  database = await getKyselyDB();
});

async function setup() {
  const { sut, ctx } = newMediumService(StackService, {
    database,
    real: [AccessRepository, StackRepository],
    mock: [LoggingRepository],
  });
  const { auth: owner } = await ctx.newSyncAuthUser();
  const { auth: reader } = await ctx.newSyncAuthUser();
  const libraries = ctx.get(LibraryRepository);
  const library = await libraries.create({
    ownerId: owner.user.id,
    name: 'Stack library',
    importPaths: [],
    exclusionPatterns: [],
  });
  const assets = [];
  for (let index = 0; index < 3; index++) {
    const { asset } = await ctx.newAsset({
      ownerId: owner.user.id,
      libraryId: index === 0 ? library.id : null,
      visibility: AssetVisibility.Timeline,
      localDateTime: new Date(`2025-0${index + 1}-15`),
      fileCreatedAt: new Date(`2025-0${index + 1}-15`),
    });
    await ctx.newExif({ assetId: asset.id, make: 'Stack test' });
    assets.push(asset);
  }
  const stack = await ctx.get(StackRepository).create(
    { ownerId: owner.user.id },
    assets.map((asset) => asset.id),
  );
  const { album } = await ctx.newAlbum(
    { ownerId: owner.user.id },
    assets.map((asset) => asset.id),
  );
  const repository = ctx.get(AssetRepository);
  return { sut, ctx, owner, reader, libraries, library, assets, stack, album, repository };
}

it('groups across months and keeps both bucket counts and visible stack count consistent', async () => {
  const { owner, album, repository, assets } = await setup();
  await libraryAccessContext.run(owner, async () => {
    const options = { albumId: album.id, withStacked: true };
    expect(await repository.getTimeBuckets(options, owner)).toEqual([{ count: 1, timeBucket: '2025-01-01' }]);
    const response = await repository.getTimeBucket('2025-01-01', options, owner);
    const bucket = JSON.parse(response.assets);
    expect(bucket.id).toEqual([assets[0].id]);
    expect(bucket.stack[0][1]).toBe('3');
    expect(await repository.getTimeBuckets({ ...options, withStacked: false }, owner)).toHaveLength(3);
  });
});

it('uses a visible representative if the primary is outside the album or excluded by a filter', async () => {
  const { sut, owner, album, repository, assets, library, stack } = await setup();
  await libraryAccessContext.run(owner, async () => {
    const options = { albumId: album.id, withStacked: true, excludedLibraryIds: library.id };
    const buckets = await repository.getTimeBuckets(options, owner);
    expect(buckets).toHaveLength(1);
    expect(buckets[0].count).toBe(1);
    const response = await repository.getTimeBucket(buckets[0].timeBucket, options, owner);
    const bucket = JSON.parse(response.assets);
    const fallback = assets
      .slice(1)
      .map((asset) => asset.id)
      .toSorted()[0];
    expect(bucket.id).toEqual([fallback]);
    expect(bucket.stack[0][1]).toBe('2');
    const view = await sut.get(owner, stack.id, options);
    expect(view.primaryAssetId).toBe(fallback);
    expect(view.assets.map((asset) => asset.id).toSorted()).toEqual(
      assets
        .slice(1)
        .map((asset) => asset.id)
        .toSorted(),
    );
    await database
      .deleteFrom('album_asset')
      .where('albumId', '=', album.id)
      .where('assetId', '=', assets[0].id)
      .execute();
    expect(await repository.getTimeBuckets({ albumId: album.id, withStacked: true }, owner)).toEqual(buckets);
    const unfilteredView = await sut.get(owner, stack.id, { albumId: album.id });
    expect(unfilteredView.primaryAssetId).toBe(fallback);
    await database
      .deleteFrom('album_asset')
      .where('albumId', '=', album.id)
      .where('assetId', '=', assets[2].id)
      .execute();
    const singleBuckets = await repository.getTimeBuckets({ albumId: album.id, withStacked: true }, owner);
    const singleResponse = await repository.getTimeBucket(
      singleBuckets[0].timeBucket,
      { albumId: album.id, withStacked: true },
      owner,
    );
    const single = JSON.parse(singleResponse.assets);
    expect(single.id).toEqual([assets[1].id]);
    expect(single.stack).toEqual([null]);
  });
});

it('lets album readers view only readable stack members without obtaining stack modification rights', async () => {
  const { sut, ctx, reader, album, repository, assets, library, libraries, stack } = await setup();
  await libraries.setAccess(library.id, [reader.user.id]);
  await libraryAccessContext.run(reader, async () => {
    const options = { albumId: album.id, withStacked: true };
    const buckets = await repository.getTimeBuckets(options, reader);
    expect(buckets).toEqual([{ count: 1, timeBucket: '2025-01-01' }]);
    const view = await sut.get(reader, stack.id, { albumId: album.id });
    expect(view.assets.map((asset) => asset.id)).toEqual([assets[0].id]);
    expect(view.primaryAssetId).toBe(assets[0].id);
    const access = ctx.get(AccessRepository);
    expect(await checkAccess(access, { auth: reader, permission: Permission.StackUpdate, ids: [stack.id] })).toEqual(
      new Set(),
    );
    expect(await checkAccess(access, { auth: reader, permission: Permission.StackDelete, ids: [stack.id] })).toEqual(
      new Set(),
    );
    await libraries.setAccess(library.id, []);
    expect(await repository.getTimeBuckets(options, reader)).toEqual([]);
    await expect(sut.get(reader, stack.id, { albumId: album.id })).rejects.toThrow();
  });
});

it('does not expose a forbidden primary when only a child was explicitly added to a shared album', async () => {
  const { sut, ctx, reader, album, repository, assets, stack } = await setup();
  await database
    .insertInto('album_user')
    .values({ albumId: album.id, userId: reader.user.id, role: AlbumUserRole.Viewer })
    .execute();
  await database
    .deleteFrom('album_asset')
    .where('albumId', '=', album.id)
    .where('assetId', 'in', [assets[0].id, assets[2].id])
    .execute();
  await libraryAccessContext.run(reader, async () => {
    expect(await repository.getTimeBuckets({ albumId: album.id, withStacked: true }, reader)).toEqual([
      { count: 1, timeBucket: '2025-02-01' },
    ]);
    const view = await sut.get(reader, stack.id, { albumId: album.id });
    expect(view.primaryAssetId).toBe(assets[1].id);
    expect(view.assets.map((asset) => asset.id)).toEqual([assets[1].id]);
    expect(await ctx.get(AccessRepository).stack.checkReadAccess(reader, new Set([stack.id]))).toEqual(
      new Set([stack.id]),
    );
  });
});
