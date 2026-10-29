import { Kysely } from 'kysely';
import { AssetVisibility } from 'src/enum.js';
import { AlbumRepository } from 'src/repositories/album.repository.js';
import { AssetRepository } from 'src/repositories/asset.repository.js';
import { ConfigRepository } from 'src/repositories/config.repository.js';
import { LibraryRepository } from 'src/repositories/library.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { MapRepository } from 'src/repositories/map.repository.js';
import { MemoryRepository } from 'src/repositories/memory.repository.js';
import { PersonRepository } from 'src/repositories/person.repository.js';
import { SearchRepository } from 'src/repositories/search.repository.js';
import { SystemMetadataRepository } from 'src/repositories/system-metadata.repository.js';
import { ViewRepository } from 'src/repositories/view-repository.js';
import { DB } from 'src/schema/index.js';
import { BaseService } from 'src/services/base.service.js';
import { newMediumService } from 'test/medium.factory.js';
import { getKyselyDB } from 'test/utils.js';

let database: Kysely<DB>;
beforeAll(async () => {
  database = await getKyselyDB();
});

it('filters map markers, folders, explore representatives and album previews without changing stored albums', async () => {
  const { ctx } = newMediumService(BaseService, { database, real: [], mock: [LoggingRepository] });
  const { user } = await ctx.newUser();
  const { user: stranger } = await ctx.newUser();
  const library = await database
    .insertInto('library')
    .values({ ownerId: user.id, name: 'External', importPaths: [], exclusionPatterns: [] })
    .returningAll()
    .executeTakeFirstOrThrow();
  const fixtures = [
    { ownerId: user.id, libraryId: library.id, originalPath: '/external/a.jpg' },
    { ownerId: user.id, libraryId: null, originalPath: '/uploads/b.jpg' },
    { ownerId: stranger.id, libraryId: null, originalPath: '/other/c.jpg' },
  ];
  const assets = [];
  for (const fixture of fixtures) {
    const { asset } = await ctx.newAsset({ ...fixture, visibility: AssetVisibility.Timeline });
    await ctx.newExif({
      assetId: asset.id,
      city: fixture.libraryId ? 'ExternalCity' : 'UploadCity',
      latitude: 48,
      longitude: 11,
    });
    assets.push(asset);
  }
  const external = { excludeUploads: true };
  const internal = { excludedLibraryIds: library.id };
  const none = { ...external, ...internal };
  const map = new MapRepository(
    new ConfigRepository(),
    new SystemMetadataRepository(database),
    LoggingRepository.create(),
    database as ConstructorParameters<typeof MapRepository>[3],
  );
  await expect(
    map.getMapMarkers(user.id, [user.id], [], external).then((rows) => rows.map((a) => a.id)),
  ).resolves.toEqual([assets[0].id]);
  await expect(
    map.getMapMarkers(user.id, [user.id], [], internal).then((rows) => rows.map((a) => a.id)),
  ).resolves.toEqual([assets[1].id]);
  expect(await map.getMapMarkers(user.id, [user.id], [], none)).toEqual([]);
  const view = new ViewRepository(database);
  expect(await view.getUniqueOriginalPaths(user.id, external)).toEqual(['/external']);
  expect(await view.getAssetsByOriginalPath(user.id, '/uploads', external)).toEqual([]);
  await expect(
    view.getAssetsByOriginalPath(user.id, '/external', external).then((rows) => rows.map((a) => a.id)),
  ).resolves.toEqual([assets[0].id]);
  const repository = ctx.get(AssetRepository);
  await expect(
    repository.getRecentlyCreatedAssetIds(user.id, 12, external).then((result) => result.items.map((a) => a.data)),
  ).resolves.toEqual([assets[0].id]);
  await expect(
    repository
      .getAssetIdByCity(user.id, { minAssetsPerField: 1, maxFields: 12, ...internal })
      .then((result) => result.items.map((a) => a.value)),
  ).resolves.toEqual(['UploadCity']);
  const { album } = await ctx.newAlbum({ ownerId: user.id }, [assets[0].id, assets[1].id]);
  const albums = ctx.get(AlbumRepository);
  const [preview] = await albums.getFilteredPreviews([album.id], external);
  expect(preview.assetCount).toBe(1);
  expect(preview.thumbnailId).toBe(assets[0].id);
  await expect(
    map.getAlbumMapMarkers(album.id, external).then((rows) => rows.map((asset) => asset.id)),
  ).resolves.toEqual([assets[0].id]);
  expect(await albums.getFilteredPreviews([album.id], none)).toEqual([]);
  await expect(albums.getMetadataForIds([album.id])).resolves.toEqual([expect.objectContaining({ assetCount: 2 })]);
  const { result: person } = await ctx.newPerson({ ownerId: user.id, name: 'External Person' });
  const { assetFace: face } = await ctx.newAssetFace({ assetId: assets[0].id, personGroupId: person.personGroupId });
  await database
    .updateTable('person')
    .set({ faceAssetId: face.id })
    .where('ownerId', '=', user.id)
    .where('personGroupId', '=', person.personGroupId)
    .execute();
  const people = ctx.get(PersonRepository);
  await expect(
    people.getAllForUser({ take: 100, skip: 0 }, user.id, { withHidden: false, partnerIds: [], ...external }),
  ).resolves.toMatchObject({ total: 1 });
  await expect(
    people.getAllForUser({ take: 100, skip: 0 }, user.id, { withHidden: false, partnerIds: [], ...internal }),
  ).resolves.toMatchObject({ total: 0 });
  const search = ctx.get(SearchRepository);
  await expect(search.getAssetsByCity([user.id], internal).then((rows) => rows.map((a) => a.id))).resolves.toEqual([
    assets[1].id,
  ]);
  expect(await search.getAssetsByCity([user.id], none)).toEqual([]);
  expect(
    await search
      .searchMetadata({ page: 1, size: 100 }, { userIds: [user.id], ...external })
      .then((r) => r.items.map((a) => a.id)),
  ).toEqual([assets[0].id]);
  await database.updateTable('album').set({ albumThumbnailAssetId: assets[1].id }).where('id', '=', album.id).execute();
  const [kept] = await albums.getFilteredPreviews([album.id], { excludedLibraryIds: crypto.randomUUID() });
  expect(kept.thumbnailId).toBe(assets[1].id);
  const [fallback] = await albums.getFilteredPreviews([album.id], external);
  expect(fallback.thumbnailId).toBe(assets[0].id);
  expect(
    await database
      .selectFrom('album')
      .select('albumThumbnailAssetId')
      .where('id', '=', album.id)
      .executeTakeFirstOrThrow()
      .then((row) => row.albumThumbnailAssetId),
  ).toBe(assets[1].id);
  const { memory } = await ctx.newMemory({ ownerId: user.id });
  await ctx.newMemoryAsset({ memoryId: memory.id, assetId: assets[0].id });
  await ctx.newMemoryAsset({ memoryId: memory.id, assetId: assets[1].id });
  const memories = ctx.get(MemoryRepository);
  expect(await memories.search(user.id, external).then((rows) => rows[0].assets.map((a) => a.id))).toEqual([
    assets[0].id,
  ]);
  expect(await memories.search(user.id, none)).toEqual([]);
  expect(await memories.statistics(user.id, none).then((row) => Number(row.total))).toBe(0);
  expect(await memories.search(user.id, {}).then((rows) => rows[0].assets.length)).toBe(2);
  expect(await ctx.get(LibraryRepository).getSharedLibraryIds(stranger.id)).toEqual([]);
  await ctx.newAlbumUser({ albumId: album.id, userId: stranger.id });
  expect(await ctx.get(LibraryRepository).getSharedLibraryIds(stranger.id)).toEqual([library.id]);
});
