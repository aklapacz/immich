<script lang="ts">
  import { onMount } from 'svelte';
  import { Button } from '@immich/ui';

  type UserAccess = { userId: string; name: string; email: string; isOwner: boolean; hasAccess: boolean };
  let { libraryId }: { libraryId: string } = $props();
  let users = $state<UserAccess[]>([]);
  let loading = $state(true);
  let saving = $state(false);
  let error = $state('');
  let message = $state('');

  async function request(method: 'GET' | 'PUT', signal?: AbortSignal) {
    const response = await fetch(`/api/libraries/${libraryId}/access`, {
      method,
      signal,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      ...(method === 'PUT' && {
        body: JSON.stringify({
          userIds: users.filter((user) => user.hasAccess && !user.isOwner).map((user) => user.userId),
        }),
      }),
    });
    if (!response.ok) throw new Error('Die Zugriffsverwaltung konnte nicht geladen oder gespeichert werden.');
    return (await response.json()) as UserAccess[];
  }

  onMount(() => {
    const controller = new AbortController();
    void request('GET', controller.signal)
      .then((result) => {
        users = result;
      })
      .catch((error_) => {
        if (!controller.signal.aborted) error = error_.message;
      })
      .finally(() => {
        if (!controller.signal.aborted) loading = false;
      });
    return () => controller.abort();
  });

  async function save() {
    saving = true;
    error = '';
    message = '';
    try {
      users = await request('PUT');
      message = 'Zugriffsrechte gespeichert.';
    } catch (error_) {
      error = error_ instanceof Error ? error_.message : 'Speichern fehlgeschlagen.';
    } finally {
      saving = false;
    }
  }
</script>

<section class="col-span-full rounded-xl border p-4" aria-label="Benutzerzugriff">
  <h2 class="mb-2 text-lg font-medium">Benutzerzugriff</h2>
  <p class="mb-4 text-sm">
    Nur freigegebene Benutzer sehen die Inhalte dieser Bibliothek. Der Besitzer hat immer Zugriff.
  </p>
  {#if loading}<p>Zugriffsrechte werden geladen ...</p>
  {:else}
    <table class="w-full text-left">
      <thead><tr><th class="p-2">Benutzer</th><th class="p-2">Zugriff gewähren</th></tr></thead>
      <tbody>
        {#each users as user (user.userId)}
          <tr class="border-t">
            <td class="p-2"
              ><div>{user.name || user.email}</div>
              <div class="text-sm text-gray-500">{user.email}{user.isOwner ? ' (Besitzer)' : ''}</div></td
            >
            <td class="p-2"
              ><input
                type="checkbox"
                class="size-5 accent-primary"
                bind:checked={user.hasAccess}
                disabled={user.isOwner || saving}
                aria-label={`Zugriff gewähren: ${user.name || user.email}`}
              /></td
            >
          </tr>
        {/each}
      </tbody>
    </table>
    <div class="mt-4">
      <Button onclick={save} disabled={saving || users.length === 0}
        >{saving ? 'Wird gespeichert ...' : 'Änderungen speichern'}</Button
      >
    </div>
  {/if}
  {#if error}<p role="alert" class="mt-2 text-red-600">{error}</p>{/if}
  {#if message}<p role="status" class="mt-2">{message}</p>{/if}
</section>
