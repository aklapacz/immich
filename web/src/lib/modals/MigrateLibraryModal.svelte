<script lang="ts">
  import { FormModal } from '@immich/ui';
  import { mdiFolderMove } from '@mdi/js';
  import { onMount } from 'svelte';

  type Destination = { libraryId: string | null; importPath: string | null; name: string; unavailable?: string };
  type Result = { ids: string[]; moved: boolean; skipped?: boolean; message?: string };
  let { ids, onClose }: { ids: string[]; onClose: (changed: boolean) => void } = $props();
  let destinations = $state<Destination[]>([]);
  let destination = $state<Destination>();
  let customName = $state('');
  let busy = $state(false);
  let error = $state('');
  let results = $state<Result[]>();

  onMount(() => {
    async function load() {
      try {
        const response = await fetch('/api/libraries/migration-destinations', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assetIds: ids }),
        });
        if (!response.ok) throw new Error(await response.text());
        destinations = await response.json();
      } catch (cause) {
        error = String(cause);
      }
    }
    void load();
  });

  function close() {
    if (!busy) onClose(results?.some((group) => group.moved) ?? false);
  }

  async function submit() {
    if (results) return close();
    if (!destination || busy) return;
    busy = true;
    error = '';
    try {
      const response = await fetch('/api/libraries/migrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetIds: ids, libraryId: destination.libraryId,
          importPath: destination.importPath, customName: destination.libraryId ? customName : '' }),
      });
      if (!response.ok) throw new Error(await response.text());
      results = await response.json();
    } catch (cause) {
      error = String(cause);
    } finally {
      busy = false;
    }
  }
</script>

<FormModal title="Migrate to Library" icon={mdiFolderMove} onClose={close} onSubmit={submit}
  submitText={results ? 'Close' : 'Move'} disabled={busy || !destination} size="small">
  {#if results}
    <p>{results.filter((r) => r.moved).reduce((count, r) => count + r.ids.length, 0)} assets moved.</p>
    {@const skipped = results.filter((r) => r.skipped).reduce((count, r) => count + r.ids.length, 0)}
    {#if skipped}<p>{skipped} already in the destination library.</p>{/if}
    {#each results.filter((r) => r.message) as group}
      <p>{group.ids.join(', ')} — {group.message}</p>
    {/each}
  {:else}
    <label>Destination library
      <select class="immich-form-input w-full" bind:value={destination} disabled={busy}>
        <option value={undefined}>Select a library</option>
        {#each destinations as entry}
          <option value={entry} disabled={!!entry.unavailable}>{entry.name}{entry.importPath ? ' — ' + entry.importPath : ''}{entry.unavailable ? ' (' + entry.unavailable + ')' : ''}</option>
        {/each}
      </select>
    </label>
    {#if destination?.libraryId}
      <label>Custom folder name (optional)
        <input class="immich-form-input w-full" bind:value={customName} disabled={busy} placeholder="Use photo month" />
      </label>
    {/if}
    <p>{ids.length} selected. Stack members and associated files move together.</p>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
</FormModal>
