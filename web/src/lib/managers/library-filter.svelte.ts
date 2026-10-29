import { SvelteURL } from 'svelte/reactivity';
import { browser } from '$app/environment';
import { authManager } from '$lib/managers/auth-manager.svelte';

class LibraryFilterManager {
  #selection = $state<{ userId: string; excluded: string[] }>();

  #read() {
    if (!browser || !authManager.authenticated) return [];
    const userId = authManager.user.id;
    if (this.#selection?.userId === userId) return this.#selection.excluded;
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(`immich.timeline.excluded-libraries.${userId}`) || '[]');
      if (Array.isArray(saved)) {
        return saved.filter(
          (id): id is string =>
            typeof id === 'string' &&
            (id === 'immich' || /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(id)),
        );
      }
    } catch {
      /* The picker reports unavailable browser storage. */
    }
    return [];
  }

  get options() {
    const excluded = this.#read();
    return {
      excludedLibraryIds: excluded.filter((id) => id !== 'immich').join(',') || undefined,
      excludeUploads: excluded.includes('immich') || undefined,
    };
  }

  get active() {
    const options = this.options;
    return !!options.excludedLibraryIds || !!options.excludeUploads;
  }

  set(excluded: string[]) {
    this.#selection = { userId: authManager.authenticated ? authManager.user.id : '', excluded: [...excluded] };
  }

  matches(asset: { libraryId?: string | null }) {
    const { excludedLibraryIds, excludeUploads } = this.options;
    return (
      !(excludeUploads && asset.libraryId === null) &&
      !(asset.libraryId && excludedLibraryIds?.split(',').includes(asset.libraryId))
    );
  }
}

export const libraryFilterManager = new LibraryFilterManager();
export const isLibraryFilterPage = (path: string) =>
  /^\/(photos|explore|map|favorites|albums|folders|trash|people|places|memories|recently-added|search)(\/|$)/.test(
    path,
  );

// Only read requests used by filtered views are modified. Mutations remain explicit.
export function withLibraryFilter(fetcher: typeof fetch): typeof fetch {
  return (input, init) => {
    if (
      browser &&
      !(input instanceof Request) &&
      init?.method?.toUpperCase() === 'POST' &&
      typeof init.body === 'string'
    ) {
      const url = new SvelteURL(String(input), location.origin);
      if (url.origin === location.origin && /^\/api\/search\/(metadata|smart|statistics)$/.test(url.pathname)) {
        const body = JSON.parse(init.body);
        delete body.excludedLibraryIds;
        delete body.excludeUploads;
        return fetcher(input, { ...init, body: JSON.stringify({ ...body, ...libraryFilterManager.options }) });
      }
    }
    if (!browser || input instanceof Request || (init?.method ?? 'GET').toUpperCase() !== 'GET') {
      return fetcher(input, init);
    }
    const url = new SvelteURL(String(input), location.origin);
    const path = url.pathname.split('/api/', 2)[1];
    if (
      url.origin === location.origin &&
      path &&
      /^(map\/markers|search\/(explore|cities|person)|memories(\/statistics)?|view\/folder(\/unique-paths)?|albums(\/[\da-f-]+\/map-markers)?|people)$/.test(
        path,
      )
    ) {
      for (const [key, value] of Object.entries(libraryFilterManager.options)) {
        if (value === undefined) {
          url.searchParams.delete(key);
        } else {
          url.searchParams.set(key, String(value));
        }
      }
      return fetcher(url.href, init);
    }
    return fetcher(input, init);
  };
}
