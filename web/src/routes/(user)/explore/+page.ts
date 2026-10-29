import { getAllPeople, getExploreData, MemorySearchOrder } from '@immich/sdk';
import { libraryFilterManager } from '$lib/managers/library-filter.svelte';
import { memoryManager } from '$lib/managers/memory-manager.svelte';
import { authenticate } from '$lib/utils/auth';
import { getFormatter } from '$lib/utils/i18n';
import type { PageLoad } from './$types';

export const load = (async ({ url }) => {
  await authenticate(url);
  memoryManager.setFilters({ size: 12, order: MemorySearchOrder.Desc });
  await memoryManager.applyPreferences();

  const [explore, people] = await Promise.all([
    getExploreData(),
    getAllPeople({ withHidden: false }),
    memoryManager.refresh(),
  ]);
  const $t = await getFormatter();

  return {
    explore,
    people,
    memories: memoryManager.memories
      .map((memory) => ({ ...memory, assets: memory.assets.filter((asset) => libraryFilterManager.matches(asset)) }))
      .filter((memory) => memory.assets.length > 0),
    meta: {
      title: $t('explore'),
    },
  };
}) satisfies PageLoad;
