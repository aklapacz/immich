import { libraryFilterManager, withLibraryFilter } from './library-filter.svelte';

const auth = vi.hoisted(() => ({ authenticated: true, user: { id: 'initial' } }));
vi.mock('$lib/managers/auth-manager.svelte', () => ({ authManager: auth }));
vi.mock('$app/environment', () => ({ browser: true }));

describe('shared library filter', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  beforeEach(() => {
    localStorage.clear();
    auth.user.id = crypto.randomUUID();
  });

  it('restores selections per user and keeps internal/external photos separate', () => {
    localStorage.setItem(
      `immich.timeline.excluded-libraries.${auth.user.id}`,
      JSON.stringify([id, 'immich', 'invalid']),
    );
    expect(libraryFilterManager.options).toEqual({ excludedLibraryIds: id, excludeUploads: true });
    expect(libraryFilterManager.matches({ libraryId: null })).toBe(false);
    expect(libraryFilterManager.matches({ libraryId: id })).toBe(false);
    auth.user.id = crypto.randomUUID();
    expect(libraryFilterManager.active).toBe(false);
  });

  it('adds filters to view reads without modifying thumbnails, API calls to other origins or mutations', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
    const request = withLibraryFilter(fetcher);
    libraryFilterManager.set([id, 'immich']);
    for (const path of [
      'map/markers',
      'search/explore',
      'search/cities',
      'search/person',
      'memories',
      'memories/statistics',
      'view/folder',
      'view/folder/unique-paths',
      'albums',
      `albums/${id}/map-markers`,
      'people',
    ]) {
      await request(`/api/${path}?existing=value`);
      const url = new URL(String(fetcher.mock.lastCall![0]));
      expect(url.searchParams.get('excludedLibraryIds')).toBe(id);
      expect(url.searchParams.get('excludeUploads')).toBe('true');
      expect(url.searchParams.get('existing')).toBe('value');
    }
    await request('/api/albums', { method: 'POST' });
    expect(fetcher.mock.lastCall![0]).toBe('/api/albums');
    await request('/api/assets/id/thumbnail');
    expect(fetcher.mock.lastCall![0]).toBe('/api/assets/id/thumbnail');
    await request('https://elsewhere.invalid/api/albums');
    expect(fetcher.mock.lastCall![0]).toBe('https://elsewhere.invalid/api/albums');
  });
  it('filters place searches before pagination and keeps the search terms and request options', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
    libraryFilterManager.set([id, 'immich']);
    await withLibraryFilter(fetcher)('/api/search/metadata', {
      method: 'POST',
      body: JSON.stringify({ city: 'Munich', page: 2 }),
      credentials: 'include',
    });
    expect(JSON.parse(String(fetcher.mock.lastCall![1]?.body))).toEqual({
      city: 'Munich',
      page: 2,
      excludedLibraryIds: id,
      excludeUploads: true,
    });
    expect(fetcher.mock.lastCall![1]?.credentials).toBe('include');
  });
});
