import { schemaDiff, schemaFromCode, schemaFromDatabase } from '@immich/sql-tools';
import { Reflector } from '@nestjs/core';
import { Kysely } from 'kysely';
import { LibraryController } from 'src/controllers/library.controller.js';
import { AssetVisibility, Permission, SharedLinkType, UserStatus } from 'src/enum.js';
import { getAuthenticatedOptions } from 'src/middleware/auth.guard.js';
import { AccessRepository } from 'src/repositories/access.repository.js';
import { AlbumRepository } from 'src/repositories/album.repository.js';
import { AssetRepository } from 'src/repositories/asset.repository.js';
import { DownloadRepository } from 'src/repositories/download.repository.js';
import { LibraryRepository } from 'src/repositories/library.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { PersonRepository } from 'src/repositories/person.repository.js';
import { SearchRepository } from 'src/repositories/search.repository.js';
import { SyncRepository } from 'src/repositories/sync.repository.js';
import { ViewRepository } from 'src/repositories/view-repository.js';
import { DB } from 'src/schema/index.js';
import { BaseService } from 'src/services/base.service.js';
import { checkAccess } from 'src/utils/access.js';
import { libraryAccessContext } from 'src/utils/library-access.js';
import { newMediumService } from 'test/medium.factory.js';
import { getKyselyDB } from 'test/utils.js';

let database: Kysely<DB>;
beforeAll(async () => {
  database = await getKyselyDB();
});
async function setup() {
  const { ctx } = newMediumService(BaseService, { database, real: [], mock: [LoggingRepository] });
  const owner = await ctx.newSyncAuthUser();
  const reader = await ctx.newSyncAuthUser();
  const { user: third } = await ctx.newUser();
  const libraries = ctx.get(LibraryRepository);
  const library = await libraries.create({
    ownerId: owner.user.id,
    name: 'Private Library',
    importPaths: [],
    exclusionPatterns: [],
  });
  const { asset } = await ctx.newAsset({
    ownerId: owner.user.id,
    libraryId: library.id,
    originalPath: '/private/photo.jpg',
    visibility: AssetVisibility.Timeline,
  });
  await ctx.newExif({ assetId: asset.id, city: 'Private City', latitude: 48, longitude: 11 });
  const { asset: upload } = await ctx.newAsset({
    ownerId: owner.user.id,
    libraryId: null,
    visibility: AssetVisibility.Timeline,
  });
  await ctx.newExif({ assetId: upload.id, city: 'Upload City' });
  return { ctx, owner, reader, third, library, asset, upload, libraries };
}

it('keeps access administration restricted to administrators', () => {
  const reflector = new Reflector();
  for (const method of [
    LibraryController.prototype.getLibraryAccess,
    LibraryController.prototype.updateLibraryAccess,
  ]) {
    expect(getAuthenticatedOptions(reflector, method)).toMatchObject({ admin: true, sharedLink: false });
  }
});

it('defaults to owner-only, grants only selected active users, and rolls back invalid updates', async () => {
  const { ctx, owner, reader, third, library, libraries } = await setup();
  const initial = await libraries.getAccess(library.id);
  expect(initial.find((u) => u.userId === owner.user.id)).toMatchObject({ isOwner: true, hasAccess: true });
  expect(initial.find((u) => u.userId === reader.user.id)).toMatchObject({ isOwner: false, hasAccess: false });
  await libraries.setAccess(library.id, [reader.user.id]);
  expect(await libraries.getVisible(reader.user.id)).toEqual([expect.objectContaining({ id: library.id })]);
  expect(await libraries.getVisible(third.id)).toEqual([]);
  const { user: removed } = await ctx.newUser({ status: UserStatus.Deleted });
  await expect(libraries.setAccess(library.id, [removed.id])).rejects.toThrow('Only active users');
  expect(await libraries.getVisible(reader.user.id)).toHaveLength(1);
  await libraries.setAccess(library.id, []);
  expect(await libraries.getVisible(owner.user.id)).toHaveLength(1);
});

it('blocks partner, album and direct file reads until granted; revocation is immediate and grants do not permit edits', async () => {
  const { ctx, owner, reader, third, library, asset, upload, libraries } = await setup();
  await ctx.newPartner({ sharedById: owner.user.id, sharedWithId: reader.user.id });
  const { album } = await ctx.newAlbum({ ownerId: owner.user.id, albumThumbnailAssetId: asset.id }, [
    asset.id,
    upload.id,
  ]);
  await ctx.newAlbumUser({ albumId: album.id, userId: reader.user.id });
  const access = ctx.get(AccessRepository);
  const assets = ctx.get(AssetRepository);
  const albums = ctx.get(AlbumRepository);
  const search = ctx.get(SearchRepository);
  const folders = new ViewRepository(database);
  const sync = new SyncRepository(database);
  const { result: person } = await ctx.newPerson({ ownerId: reader.user.id, name: 'Private Person' });
  const { assetFace } = await ctx.newAssetFace({ assetId: asset.id, personGroupId: person.personGroupId });
  await database
    .updateTable('person')
    .set({ faceAssetId: assetFace.id })
    .where('ownerId', '=', reader.user.id)
    .where('personGroupId', '=', person.personGroupId)
    .execute();
  const read = () =>
    libraryAccessContext.run(reader.auth, async () => {
      const allowed = await checkAccess(access, {
        auth: reader.auth,
        permission: Permission.AssetView,
        ids: [asset.id],
      });
      const rows = await assets.getByIds([asset.id]);
      const cover = await albums.getFilteredPreviews([album.id], {});
      const results = await search.searchMetadata({ page: 1, size: 100 }, { userIds: [reader.user.id] });
      const paths = await folders.getUniqueOriginalPaths(reader.user.id);
      const buckets = await assets.getTimeBuckets(
        { userIds: [reader.user.id], visibility: AssetVisibility.Timeline },
        reader.auth,
      );
      const synced = [];
      for await (const row of sync.partnerAsset.getBackfill(
        { nowId: 'ffffffff-ffff-ffff-ffff-ffffffffffff', beforeUpdateId: 'ffffffff-ffff-ffff-ffff-ffffffffffff' },
        owner.user.id,
      ))
        synced.push(row.id);
      const thumbnail = await ctx
        .get(PersonRepository)
        .getForThumbnail({ ownerId: reader.user.id, personGroupId: person.personGroupId });
      return { allowed, rows, cover, results, paths, buckets, synced, thumbnail };
    });
  const denied = await read();
  expect(denied.allowed.size).toBe(0);
  expect(denied.rows).toEqual([]);
  expect(denied.cover[0]).toMatchObject({ thumbnailId: upload.id, assetCount: 1 });
  expect(denied.synced).not.toContain(asset.id);
  expect(denied.thumbnail?.thumbnailPath).toBeFalsy();
  expect(denied.results.items).toEqual([]);
  expect(denied.paths).not.toContain('/private');
  await libraries.setAccess(library.id, [reader.user.id]);
  const granted = await read();
  expect(granted.synced).toContain(asset.id);
  expect(granted.allowed.has(asset.id)).toBe(true);
  expect(granted.rows).toHaveLength(1);
  expect(granted.cover[0]).toMatchObject({ thumbnailId: asset.id, assetCount: 2 });
  expect(granted.results.items.map((a) => a.id)).toEqual([asset.id]);
  expect(granted.paths).toContain('/private');
  expect(granted.buckets.reduce((sum, b) => sum + Number(b.count), 0)).toBe(1);
  await libraryAccessContext.run(reader.auth, async () => {
    expect(
      await checkAccess(access, { auth: reader.auth, permission: Permission.AssetUpdate, ids: [asset.id] }),
    ).toEqual(new Set());
  });
  await libraries.setAccess(library.id, []);
  reader.auth.user.isAdmin = true;
  expect(await read().then((result) => result.allowed.size)).toBe(0);
  const parallel = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      libraryAccessContext.run(i % 2 ? owner.auth : reader.auth, () => assets.getByIds([asset.id])),
    ),
  );
  expect(parallel.map((rows) => rows.length)).toEqual(Array.from({ length: 12 }, (_, i) => (i % 2 ? 1 : 0)));
  expect(await libraries.getVisible(third.id)).toEqual([]);
});

it('public links never reveal external photos, even when the link owner owns or granted the library', async () => {
  const { ctx, owner, reader, library, asset, upload, libraries } = await setup();
  const { album } = await ctx.newAlbum({ ownerId: owner.user.id }, [asset.id, upload.id]);
  const sharedLink = await database
    .insertInto('shared_link')
    .values({
      userId: owner.user.id,
      key: Buffer.from(crypto.randomUUID()),
      type: SharedLinkType.Album,
      albumId: album.id,
      allowUpload: false,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  const auth = { ...owner.auth, sharedLink };
  await libraries.setAccess(library.id, [reader.user.id]);
  await libraryAccessContext.run(auth, async () => {
    const ids = await checkAccess(ctx.get(AccessRepository), {
      auth,
      permission: Permission.AssetDownload,
      ids: [asset.id, upload.id],
    });
    expect(ids).toEqual(new Set([upload.id]));
    expect(await ctx.get(AssetRepository).getByIds([asset.id])).toEqual([]);
    const preview = await ctx.get(AlbumRepository).getFilteredPreviews([album.id], {});
    expect(preview[0]).toMatchObject({ assetCount: 1, thumbnailId: upload.id });
  });
});

it('migrates the access table with the constraints and indexes expected by the application', async () => {
  const source = schemaFromCode({ namingStrategy: 'default', overrides: true });
  const target = await schemaFromDatabase({
    connection: { connectionType: 'url', url: process.env.IMMICH_TEST_POSTGRES_URL! },
  });
  const drift = schemaDiff(source, target, { tables: { ignoreExtra: true }, indexes: { ignoreExtra: true } });
  expect([...drift.asHuman()].filter((line) => line.includes('library_user'))).toEqual([]);
});

it('automatically lists readable albums without membership and never exposes unrelated photos or write rights', async () => {
  const { ctx, owner, reader, library, asset, upload, libraries } = await setup();
  const forbiddenLibrary = await libraries.create({
    ownerId: owner.user.id,
    name: 'Forbidden library',
    importPaths: [],
    exclusionPatterns: [],
  });
  const { asset: forbidden } = await ctx.newAsset({
    ownerId: owner.user.id,
    libraryId: forbiddenLibrary.id,
    visibility: AssetVisibility.Timeline,
  });
  const { album } = await ctx.newAlbum(
    { ownerId: owner.user.id, albumName: 'Automatic mixed album', albumThumbnailAssetId: upload.id },
    [asset.id, upload.id, forbidden.id],
  );
  const { album: hiddenAlbum } = await ctx.newAlbum({ ownerId: owner.user.id, albumName: 'Must stay hidden' }, [
    upload.id,
    forbidden.id,
  ]);
  const { asset: ownPhoto } = await ctx.newAsset({
    ownerId: reader.user.id,
    libraryId: null,
    visibility: AssetVisibility.Timeline,
  });
  const { album: ownPhotoAlbum } = await ctx.newAlbum(
    { ownerId: owner.user.id, albumName: 'Readable through own photo' },
    [ownPhoto.id],
  );
  const albums = ctx.get(AlbumRepository);
  const assets = ctx.get(AssetRepository);
  const access = ctx.get(AccessRepository);
  await libraries.setAccess(library.id, [reader.user.id]);
  await libraryAccessContext.run(reader.auth, async () => {
    const listed = await albums.getAll(reader.user.id, { isShared: true });
    expect(listed.map((item) => item.id).sort()).toEqual([album.id, ownPhotoAlbum.id].sort());
    expect(await albums.getAll(reader.user.id, { isOwned: true })).toEqual([]);
    expect(listed.some((item) => item.id === hiddenAlbum.id)).toBe(false);
    for (const permission of [Permission.AlbumRead, Permission.AlbumDownload]) {
      expect(await checkAccess(access, { auth: reader.auth, permission, ids: [album.id] })).toEqual(
        new Set([album.id]),
      );
    }
    for (const permission of [
      Permission.AlbumUpdate,
      Permission.AlbumDelete,
      Permission.AlbumShare,
      Permission.AlbumAssetCreate,
      Permission.AlbumAssetDelete,
    ]) {
      expect(await checkAccess(access, { auth: reader.auth, permission, ids: [album.id] })).toEqual(new Set());
    }
    const detail = await albums.getById(album.id, { withAssets: true }, reader.user.id);
    expect(detail?.assets?.map((item) => item.id)).toEqual([asset.id]);
    const [preview] = await albums.getFilteredPreviews([album.id], {});
    expect(preview).toMatchObject({ assetCount: 1, thumbnailId: asset.id });
    const buckets = await assets.getTimeBuckets(
      { albumId: album.id, visibility: AssetVisibility.Timeline },
      reader.auth,
    );
    expect(buckets.reduce((count, bucket) => count + Number(bucket.count), 0)).toBe(1);
    const downloads = [];
    for await (const item of new DownloadRepository(database).downloadAlbumId(album.id)) downloads.push(item.id);
    expect(downloads).toEqual([asset.id]);
    const synced = [];
    const sync = new SyncRepository(database);
    for await (const item of sync.albumAsset.getBackfill(
      { nowId: 'ffffffff-ffff-ffff-ffff-ffffffffffff', beforeUpdateId: 'ffffffff-ffff-ffff-ffff-ffffffffffff' },
      album.id,
      reader.user.id,
    ))
      synced.push(item.id);
    expect(synced).toEqual([asset.id]);
    const byPhoto = await albums.getByAssetId(reader.user.id, asset.id);
    expect(byPhoto.map((item) => item.id)).toEqual([album.id]);
    const visibleLibraries = await libraries.getVisible(reader.user.id);
    expect(visibleLibraries.map((item) => item.id)).toEqual([library.id]);
  });
  await libraries.setAccess(library.id, []);
  await libraryAccessContext.run(reader.auth, async () => {
    expect(await checkAccess(access, { auth: reader.auth, permission: Permission.AlbumRead, ids: [album.id] })).toEqual(
      new Set(),
    );
    expect(
      await albums.getAll(reader.user.id, { isShared: true }).then((items) => items.map((item) => item.id)),
    ).toEqual([ownPhotoAlbum.id]);
    expect(await libraries.getVisible(reader.user.id)).toEqual([]);
  });
});

it('does not derive album visibility from a partner whose account has been deleted', async () => {
  const { ctx, owner, reader, upload } = await setup();
  await ctx.newPartner({ sharedById: owner.user.id, sharedWithId: reader.user.id });
  const { album } = await ctx.newAlbum({ ownerId: owner.user.id }, [upload.id]);
  const albums = ctx.get(AlbumRepository);
  await libraryAccessContext.run(reader.auth, async () => {
    expect(
      await albums.getAll(reader.user.id, { isShared: true }).then((items) => items.map((item) => item.id)),
    ).toEqual([album.id]);
  });
  await database.updateTable('user').set({ deletedAt: new Date() }).where('id', '=', owner.user.id).execute();
  await libraryAccessContext.run(reader.auth, async () => {
    expect(await albums.getAll(reader.user.id, { isShared: true })).toEqual([]);
    expect(
      await checkAccess(ctx.get(AccessRepository), {
        auth: reader.auth,
        permission: Permission.AlbumRead,
        ids: [album.id],
      }),
    ).toEqual(new Set());
  });
});
