<script lang="ts">
  import MenuOption from '$lib/components/shared-components/context-menu/MenuOption.svelte';
  import { assetMultiSelectManager } from '$lib/managers/asset-multi-select-manager.svelte';
  import MigrateLibraryModal from '$lib/modals/MigrateLibraryModal.svelte';
  import { modalManager } from '@immich/ui';
  import { mdiFolderMove } from '@mdi/js';

  let { assetId }: { assetId?: string } = $props();
  async function open() {
    const ids = assetId ? [assetId] : assetMultiSelectManager.ownedAssets.map((asset) => asset.id);
    if (await modalManager.show(MigrateLibraryModal, { ids })) {
      assetMultiSelectManager.clear();
      window.location.reload();
    }
  }
</script>

<MenuOption text="Migrate to Library" icon={mdiFolderMove} onClick={open} />
