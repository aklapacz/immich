<script lang="ts">
  import { authManager } from '$lib/managers/auth-manager.svelte';
  import { assetMultiSelectManager } from '$lib/managers/asset-multi-select-manager.svelte';
  import { getTimelineLibraries } from '@immich/sdk';
  import { onMount } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import { libraryFilterManager } from '$lib/managers/library-filter.svelte';
  import { foldersStore } from '$lib/stores/folders.svelte';

  let { onChange = () => {} }: { onChange?: (excludedIds: string[]) => void } = $props();
  let libraries = $state<{ id: string; name: string; ownerId: string }[]>([]);
  let excluded = $state<string[]>([]);
  let error = $state('');
  let storageWarning = $state('');
  let loading = $state(true);
  const storageKey = $derived(
    authManager.authenticated ? `immich.timeline.excluded-libraries.${authManager.user.id}` : '',
  );
  let currentController: AbortController | undefined;
  let lastLibrarySignature = '';

  function loadLibraries(userId: string) {
    currentController?.abort();
    const controller = new AbortController();
    currentController = controller;
    const key = `immich.timeline.excluded-libraries.${userId}`;
    libraries = [];
    excluded = [];
    loading = true;
    error = '';
    storageWarning = '';
    void (async () => {
      let permissionsChanged = false;
      try {
        const allowedLibraries = await getTimelineLibraries({ signal: controller.signal });
        if (controller.signal.aborted) return;
        const signature = JSON.stringify(allowedLibraries.map(({ id }) => id).sort());
        permissionsChanged = !!lastLibrarySignature && lastLibrarySignature !== signature;
        lastLibrarySignature = signature;
        libraries = allowedLibraries;
        try {
          const saved: unknown = JSON.parse(localStorage.getItem(key) || '[]');
          excluded = Array.isArray(saved)
            ? ['immich', ...libraries.map((library) => library.id)].filter((id) => saved.includes(id))
            : [];
        } catch {
          storageWarning = 'Die Auswahl kann in diesem Browser nicht gespeichert werden.';
        }
      } catch {
        if (controller.signal.aborted) return;
        error = 'Bibliotheken konnten nicht geladen werden. Bitte die Seite neu laden.';
      }
      if (!controller.signal.aborted) {
        loading = false;
        libraryFilterManager.set(excluded);
        onChange(excluded);
        if (permissionsChanged) void invalidateAll();
      }
    })();
    return () => controller.abort();
  }

  $effect(() => {
    if (!authManager.authenticated) {
      currentController?.abort();
      libraries = [];
      return;
    }
    return loadLibraries(authManager.user.id);
  });
  onMount(() => {
    const refresh = () => {
      if (authManager.authenticated) loadLibraries(authManager.user.id);
    };
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      currentController?.abort();
    };
  });

  function toggle(id: string, checked: boolean) {
    excluded = checked ? excluded.filter((value) => value !== id) : [...excluded, id];
    assetMultiSelectManager.clear();
    libraryFilterManager.set(excluded);
    onChange(excluded);
    try {
      localStorage.setItem(storageKey, JSON.stringify(excluded));
    } catch {
      storageWarning = 'Die Auswahl gilt nur bis zum nächsten Neuladen.';
    }
    foldersStore.clearCache(true);
    void invalidateAll();
  }
</script>

<details class="relative z-30" onmouseleave={(event) => (event.currentTarget.open = false)}>
  <summary class="bg-surface cursor-pointer rounded-full border px-4 py-2 text-sm text-dark">
    Bibliotheken · {loading ? '…' : excluded.length > 0 ? `${excluded.length} ausgeblendet` : 'alle'}
  </summary>
  <div
    class="absolute inset-e-0 top-full w-72 max-w-[calc(100vw-2rem)] rounded-xl border p-4 shadow-lg"
    style="background-color: #fff; color: #202124;"
  >
    <p class="mb-2 font-medium">Angezeigte Bibliotheken</p>
    {#if !loading}
      <label class="flex min-h-11 cursor-pointer items-center gap-3 py-2">
        <input
          type="checkbox"
          checked={!excluded.includes('immich')}
          onchange={(event) => toggle('immich', event.currentTarget.checked)}
          class="size-5 accent-primary"
        />
        <span class="min-w-0 text-sm wrap-break-word">Immich-Bibliothek</span>
      </label>
    {/if}
    {#if error}
      <p role="alert" class="text-sm">{error}</p>
    {:else if loading}
      <p class="text-sm">Bibliotheken werden geladen …</p>
    {:else if libraries.length === 0}
      <p class="text-sm">Keine externen Bibliotheken verfügbar.</p>
    {:else}
      {#each libraries as library (library.id)}
        <label class="flex min-h-11 cursor-pointer items-center gap-3 py-2">
          <input
            type="checkbox"
            checked={!excluded.includes(library.id)}
            onchange={(event) => toggle(library.id, event.currentTarget.checked)}
            class="size-5 accent-primary"
          />
          <span class="min-w-0 text-sm wrap-break-word">{library.name}</span>
        </label>
      {/each}
      <p class="mt-3 text-xs">Die Auswahl gilt auf allen Fotoseiten.</p>
    {/if}
    {#if storageWarning}<p role="status" class="mt-2 text-xs">{storageWarning}</p>{/if}
  </div>
</details>
