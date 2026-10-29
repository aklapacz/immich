import { expect, test } from '@playwright/test';
import { createDefaultTimelineConfig, generateTimelineData, getAlbum, getAsset, toColumnarFormat } from '../generators/timeline';
import { setupBaseMockApiRoutes } from '../mock-network/base-network';
import { setupTimelineMockApiRoutes, TimelineTestContext } from '../mock-network/timeline-network';

test('creates, opens and dissolves a stack inside an album', async ({ context, page }) => {
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const stackId = '55555555-5555-4555-8555-555555555555';
  await setupBaseMockApiRoutes(context, ownerId);
  const data = generateTimelineData({ ownerId, months: [{ year: 2024, month: 12, distribution: 'sparse', pattern: 'single-day' }] });
  const assets = [...data.buckets.values()].flat().slice(0, 2);
  data.album.assetIds = assets.map((asset) => asset.id);
  const state = new TimelineTestContext();
  state.adminId = ownerId;
  await setupTimelineMockApiRoutes(context, data, { albumAdditions: [], assetDeletions: [], assetArchivals: [], assetFavorites: [] }, state);
  await context.route('**/api/timeline/libraries', (route) => route.fulfill({ json: [] }));
  await context.route('**/api/albums/*/map-markers*', (route) => route.fulfill({ json: [] }));
  let stacked = false;
  let stackRequests = 0;
  let unstackRequests = 0;
  const stack = () => ({ id: stackId, primaryAssetId: assets[0].id, assets: assets.map((asset) => getAsset(data, asset.id)!) });
  await context.route('**/api/stacks', async (route) => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON().assetIds.toSorted()).toEqual(assets.map((asset) => asset.id).toSorted());
      stackRequests++;
      stacked = true;
      await route.fulfill({ json: stack() });
    } else {
      unstackRequests++;
      stacked = false;
      await route.fulfill({ status: 204 });
    }
  });
  await context.route(`**/api/stacks/${stackId}*`, (route) => route.fulfill({ json: stack() }));
  await context.route('**/api/timeline/buckets?*', (route) => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get('withStacked')).toBe('true');
    return route.fulfill({ json: [{ timeBucket: '2024-12-01', count: stacked ? 1 : 2 }] });
  });
  await context.route('**/api/timeline/bucket?*', (route) => {
    const response = toColumnarFormat(stacked ? [assets[0]] : assets);
    if (stacked) response.stack = [[stackId, '2']];
    return route.fulfill({ json: response });
  });
  for (const asset of assets) {
    await context.route(`**/api/assets/${asset.id}`, (route) => route.fulfill({ json: {
      ...getAsset(data, asset.id), stack: stacked ? { id: stackId, primaryAssetId: assets[0].id, assetCount: 2 } : null,
    } }));
  }
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`/albums/${data.album.id}`);
  await expect(page.locator('[data-thumbnail-focus-container]')).toHaveCount(2);
  for (let index = 0; index < 2; index++) {
    const thumbnail = page.locator('[data-thumbnail-focus-container]').nth(index);
    await thumbnail.hover();
    await thumbnail.getByRole('checkbox').click();
  }
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByText('Stack', { exact: true }).click();
  await expect.poll(() => stackRequests).toBe(1);
  await expect(page.locator('[data-thumbnail-focus-container]')).toHaveCount(1);
  const viewRequest = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname === `/api/stacks/${stackId}` && url.searchParams.get('albumId') === data.album.id;
  });
  await page.locator('[data-thumbnail-focus-container]').first().click();
  await viewRequest;
  await expect(page.locator('#stack-slideshow [data-thumbnail-focus-container]')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(page.locator('#stack-slideshow')).toHaveCount(0);
  await page.locator('[data-thumbnail-focus-container]').first().hover();
  await page.locator('[data-thumbnail-focus-container]').first().getByRole('checkbox').click();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Un-stack', exact: true }).click();
  await expect.poll(() => unstackRequests).toBe(1);
  await expect(page.locator('[data-thumbnail-focus-container]')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('shows photos after the asynchronous library filter loads and after reloading', async ({ context, page }) => {
  const ownerId = '11111111-1111-4111-8111-111111111111';
  await setupBaseMockApiRoutes(context, ownerId);
  const data = generateTimelineData({ ...createDefaultTimelineConfig(), ownerId });
  const state = new TimelineTestContext();
  state.adminId = ownerId;
  await setupTimelineMockApiRoutes(context, data, {
    albumAdditions: [], assetDeletions: [], assetArchivals: [], assetFavorites: [],
  }, state);
  await context.route('**/api/memories/statistics*', (route) => route.fulfill({ json: { total: 0 } }));
  await context.route('**/api/timeline/libraries', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.fulfill({ json: [{ id: '22222222-2222-4222-8222-222222222222', name: 'Fotos Touren', ownerId }] });
  });
  page.on('pageerror', (error) => console.log('BROWSER ERROR:', error.message));
  await page.goto('/photos');
  await expect(page.locator('#asset-grid')).toBeVisible();
  await expect(page.locator('[data-thumbnail-focus-container]').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#virtual-timeline')).not.toHaveClass(/invisible/);
  await page.getByText('Bibliotheken · alle').click();
  await expect(page.locator('details > div').filter({ hasText: 'Angezeigte Bibliotheken' }))
    .toHaveCSS('background-color', 'rgb(255, 255, 255)');
  const filteredRequest = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname === '/api/timeline/buckets' &&
      url.searchParams.get('excludedLibraryIds') === '22222222-2222-4222-8222-222222222222';
  });
  await page.getByRole('checkbox', { name: 'Fotos Touren' }).uncheck();
  await filteredRequest;
  await expect(page.locator('[data-thumbnail-focus-container]').first()).toBeVisible();
  const uploadsRequest = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname === '/api/timeline/buckets' && url.searchParams.get('excludeUploads') === 'true';
  });
  await page.getByRole('checkbox', { name: 'Immich-Bibliothek' }).uncheck();
  await uploadsRequest;
  await page.reload();
  await expect(page.locator('[data-thumbnail-focus-container]').first()).toBeVisible({ timeout: 15_000 });
  await page.getByText('Bibliotheken · 2 ausgeblendet').click();
  await expect(page.getByRole('checkbox', { name: 'Fotos Touren' })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Immich-Bibliothek' })).not.toBeChecked();
  await page.locator('#asset-grid').hover({ position: { x: 10, y: 200 } });
  await expect(page.locator('details').filter({ hasText: 'Angezeigte Bibliotheken' })).not.toHaveAttribute('open', '');
  const favoriteRequest = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname === '/api/timeline/buckets' && url.searchParams.get('isFavorite') === 'true' &&
      url.searchParams.get('excludeUploads') === 'true' && !!url.searchParams.get('excludedLibraryIds');
  });
  await page.goto('/favorites');
  await favoriteRequest;
  await expect(page.getByText('Bibliotheken · 2 ausgeblendet')).toBeVisible();
  await expect(page.locator('[data-thumbnail-focus-container]').first()).toBeVisible();
});

for (const [path, endpoint] of [
  ['/explore', '/api/search/explore'],
  ['/people', '/api/people'],
  ['/places', '/api/search/cities'],
  ['/memories', '/api/memories'],
  ['/recently-added', '/api/timeline/buckets'],
  ['/map', '/api/map/markers'],
  ['/favorites', '/api/timeline/buckets'],
  ['/albums', '/api/albums'],
  ['/trash', '/api/timeline/buckets'],
  ['/folders', '/api/view/folder/unique-paths'],
  ['album-details', '/api/timeline/buckets'],
  ['person-details', '/api/timeline/buckets'],
]) {
  test(`library filter is available and applied on ${path}`, async ({ context, page }) => {
    const ownerId = '11111111-1111-4111-8111-111111111111';
    await setupBaseMockApiRoutes(context, ownerId);
    const data = generateTimelineData({ ...createDefaultTimelineConfig(), ownerId });
    for (const assets of data.buckets.values()) {
      for (const asset of assets) { asset.isFavorite = true; asset.isTrashed = path === '/trash'; }
    }
    const state = new TimelineTestContext();
    state.adminId = ownerId;
    await setupTimelineMockApiRoutes(context, data, { albumAdditions: [], assetDeletions: [], assetArchivals: [], assetFavorites: [] }, state);
    await context.route('**/api/timeline/libraries', (route) => route.fulfill({ json: [
      { id: '22222222-2222-4222-8222-222222222222', name: 'Fotos Touren', ownerId },
    ] }));
    await context.route('**/api/memories/statistics*', (route) => route.fulfill({ json: { total: 0 } }));
    await context.route('**/api/search/cities*', (route) => route.fulfill({ json: [] }));
    await context.route('**/api/cluster-groups/*/users', (route) => route.fulfill({ json: [] }));
    await context.route('**/api/search/explore*', (route) => route.fulfill({ json: [] }));
    await context.route('**/api/people?*', (route) => route.fulfill({ json: { people: [], total: 0, hidden: 0, hasNextPage: false } }));
    await context.route('**/api/albums?*', (route) => route.fulfill({ json: [] }));
    await context.route('**/api/view/folder/unique-paths*', (route) => route.fulfill({ json: [] }));
    await context.route('**/api/map/markers*', (route) => route.fulfill({ json: [] }));
    await context.route('https://tiles.immich.cloud/**', (route) => route.fulfill({ json: { version: 8, sources: {}, layers: [] } }));
    const errors: string[] = [];
    page.on('pageerror', (error) => { errors.push(error.message); console.log('BROWSER ERROR:', path, error.message); });
    await context.route('**/api/albums/*/map-markers*', (route) => route.fulfill({ json: [] }));
    const personId = '44444444-4444-4444-8444-444444444444';
    await context.route(`**/api/people/${personId}`, (route) => route.fulfill({ json: { id: personId, name: 'Test Person', birthDate: null, isHidden: false, thumbnailPath: '', otherPeople: [], sharedBy: [], sharedWith: [] } }));
    await context.route(`**/api/people/${personId}/statistics`, (route) => route.fulfill({ json: { assets: 5 } }));
    await page.goto(path === 'album-details' ? `/albums/${data.album.id}` : path === 'person-details' ? `/people/${personId}` : path);
    const menu = page.locator('summary').filter({ hasText: 'Bibliotheken · alle' });
    await expect(menu).toBeVisible();
    if (path === '/favorites' || path === '/trash') {
      await expect(page.locator('[data-thumbnail-focus-container]').first()).toBeVisible({ timeout: 15_000 });
    }
    await menu.click();
    const request = page.waitForRequest((request) => {
      const url = new URL(request.url());
      return url.pathname === endpoint && url.searchParams.get('excludeUploads') === 'true';
    });
    const albumMapRequest = path === 'album-details' ? page.waitForRequest((request) => {
      const url = new URL(request.url());
      return url.pathname.endsWith('/map-markers') && url.searchParams.get('excludeUploads') === 'true';
    }) : undefined;
    await page.getByRole('checkbox', { name: 'Immich-Bibliothek' }).uncheck();
    await request;
    if (albumMapRequest) await albumMapRequest;
    await expect(page.getByLabel('Immich-Bibliothek')).not.toBeChecked();
    if (path === '/trash') {
      await expect(page.getByRole('button', { name: 'Empty trash', exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Restore all', exact: true })).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  });
}

test('does not delete unnamed albums that only appear empty because of the filter', async ({ context, page }) => {
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const libraryId = '22222222-2222-4222-8222-222222222222';
  await setupBaseMockApiRoutes(context, ownerId);
  await page.addInitScript(({ ownerId, libraryId }) => {
    localStorage.setItem(`immich.timeline.excluded-libraries.${ownerId}`, JSON.stringify([libraryId]));
  }, { ownerId, libraryId });
  const data = generateTimelineData({ ...createDefaultTimelineConfig(), ownerId });
  const album = { ...getAlbum(data, ownerId, data.album.id, { albumAdditions: [], assetDeletions: [], assetArchivals: [], assetFavorites: [] }), albumName: '', assetCount: 0, albumThumbnailAssetId: null };
  await context.route('**/api/albums?*', (route) => route.fulfill({ json: new URL(route.request().url()).searchParams.get('isOwned') === 'true' ? [album] : [] }));
  await context.route('**/api/timeline/libraries', (route) => route.fulfill({ json: [{ id: libraryId, name: 'Fotos Touren', ownerId }] }));
  const deleted: string[] = [];
  await context.route('**/api/albums/*', (route) => {
    if (route.request().method() === 'DELETE') deleted.push(route.request().url());
    return route.fulfill({ status: 204 });
  });
  await page.goto('/albums');
  await expect(page.getByText('Bibliotheken · 1 ausgeblendet')).toBeVisible();
  await page.waitForTimeout(200);
  expect(deleted).toEqual([]);
});


test('refreshes memories when hiding and restoring a library without changing the saved memory', async ({ context, page }) => {
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const libraryId = '22222222-2222-4222-8222-222222222222';
  const memoryId = '33333333-3333-4333-8333-333333333333';
  await setupBaseMockApiRoutes(context, ownerId);
  const data = generateTimelineData({ ...createDefaultTimelineConfig(), ownerId });
  const first = data.buckets.values().next().value![0];
  const asset = { ...getAsset(data, first.id)!, libraryId };
  const memory = { id: memoryId, createdAt: '2026-10-29T00:00:00Z', updatedAt: '2026-10-29T00:00:00Z',
    memoryAt: '2026-10-29T00:00:00Z', type: 'on_this_day', data: { year: 2025 }, isSaved: false,
    ownerId, assets: [asset] };
  await context.route('**/api/timeline/libraries', (route) => route.fulfill({ json: [{ id: libraryId, name: 'Fotos Touren', ownerId }] }));
  const mutations: string[] = [];
  await context.route(/\/api\/memories(?:\/statistics)?(?:\?|$)/, (route) => {
    const request = route.request();
    if (request.method() !== 'GET') mutations.push(request.method());
    const url = new URL(request.url());
    const hidden = url.searchParams.get('excludedLibraryIds') === libraryId;
    return route.fulfill({ json: url.pathname.endsWith('/statistics') ? { total: hidden ? 0 : 1 } : hidden ? [] : [memory] });
  });
  await page.goto('/memories');
  const card = page.locator(`a[href*="${memoryId}"]`).first();
  await expect(card).toBeVisible();
  await page.locator('summary').filter({ hasText: /Bibliotheken.*alle/ }).click();
  await page.getByRole('checkbox', { name: 'Fotos Touren' }).uncheck();
  await expect(card).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Fotos Touren' }).check();
  await expect(card).toBeVisible();
  expect(mutations).toEqual([]);
});


test('administrators can grant and revoke access to a library belonging to another user', async ({ context, page }) => {
  const adminId = '11111111-1111-4111-8111-111111111111';
  const libraryId = '22222222-2222-4222-8222-222222222222';
  const ownerId = '33333333-3333-4333-8333-333333333333';
  const readerId = '44444444-4444-4444-8444-444444444444';
  await setupBaseMockApiRoutes(context, adminId);
  await context.route(/\/api\/system-config(?:\/[^?]*)?(?:\?|$)/, (route) => route.fulfill({ json: {} }));
  await context.route(`**/api/libraries/${libraryId}`, (route) => route.fulfill({ json: {
    id: libraryId, ownerId, name: 'Private Library', importPaths: [], exclusionPatterns: [],
    createdAt: '2026-10-29T00:00:00Z', updatedAt: '2026-10-29T00:00:00Z', assetCount: 1,
  } }));
  await context.route(`**/api/libraries/${libraryId}/statistics`, (route) => route.fulfill({ json: { photos: 1, videos: 0, total: 1, usage: 100 } }));
  const selections: string[][] = [];
  const users = [
    { userId: ownerId, name: 'Library Owner', email: 'owner@example.test', isOwner: true, hasAccess: true },
    { userId: readerId, name: 'Library Reader', email: 'reader@example.test', isOwner: false, hasAccess: false },
  ];
  await context.route(`**/api/libraries/${libraryId}/access`, (route) => {
    if (route.request().method() === 'PUT') {
      const ids = route.request().postDataJSON().userIds as string[];
      selections.push(ids); users[1].hasAccess = ids.includes(readerId);
    }
    return route.fulfill({ json: users });
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`/admin/library-management/${libraryId}`);
  const section = page.getByRole('region', { name: 'Benutzerzugriff' });
  await expect(section).toBeVisible();
  const owner = section.getByRole('checkbox', { name: /Library Owner/ });
  const reader = section.getByRole('checkbox', { name: /Library Reader/ });
  await expect(owner).toBeChecked(); await expect(owner).toBeDisabled();
  await expect(reader).not.toBeChecked();
  await reader.check(); await section.getByRole('button').click();
  await expect(section.getByRole('status')).toBeVisible();
  expect(selections).toEqual([[readerId]]);
  await reader.uncheck(); await section.getByRole('button').click();
  await expect.poll(() => selections.length).toBe(2);
  expect(selections[1]).toEqual([]);
  expect(errors).toEqual([]);
});


test('the library picker discards a revoked library when the window regains focus', async ({ context, page }) => {
  const ownerId = '11111111-1111-4111-8111-111111111111';
  await setupBaseMockApiRoutes(context, ownerId);
  const data = generateTimelineData({ ...createDefaultTimelineConfig(), ownerId });
  const state = new TimelineTestContext(); state.adminId = ownerId;
  await setupTimelineMockApiRoutes(context, data, { albumAdditions: [], assetDeletions: [], assetArchivals: [], assetFavorites: [] }, state);
  await context.route('**/api/memories/statistics*', (route) => route.fulfill({ json: { total: 0 } }));
  let revoked = false;
  const allowed = { id: '22222222-2222-4222-8222-222222222222', name: 'Allowed library', ownerId };
  const removed = { id: '33333333-3333-4333-8333-333333333333', name: 'Revoked library', ownerId };
  await context.route('**/api/timeline/libraries', (route) => route.fulfill({ json: revoked ? [allowed] : [allowed, removed] }));
  await page.goto('/photos');
  await page.locator('summary').filter({ hasText: /Bibliotheken.*alle/ }).click();
  await expect(page.getByText('Revoked library', { exact: true })).toBeVisible();
  revoked = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('Revoked library', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Allowed library', { exact: true })).toHaveCount(1);
});
