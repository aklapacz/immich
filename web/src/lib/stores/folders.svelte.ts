import {
  getAssetsByOriginalPath,
  getUniqueOriginalPaths,
  /**
   * TODO: Incorrect type
   */
  type AssetResponseDto,
} from '@immich/sdk';
import { eventManager } from '$lib/managers/event-manager.svelte';
import { libraryFilterManager } from '$lib/managers/library-filter.svelte';
import { TreeNode } from '$lib/utils/tree-utils';

type AssetCache = {
  [path: string]: AssetResponseDto[];
};

class FoldersStore {
  folders = $state.raw<TreeNode | null>(null);
  private initialized = false;
  private filterKey = '';
  private assets = $state<AssetCache>({});

  constructor() {
    eventManager.on({
      AuthLogout: () => this.clearCache(),
    });
  }

  async fetchTree(): Promise<TreeNode> {
    const key = this.ensureFilter();
    if (this.initialized) {
      return this.folders!;
    }
    const paths = await getUniqueOriginalPaths();
    if (key !== JSON.stringify(libraryFilterManager.options)) return this.fetchTree();
    this.folders = TreeNode.fromPaths(paths);
    this.folders.collapse();
    this.initialized = true;
    return this.folders;
  }

  bustAssetCache() {
    this.assets = {};
  }

  async refreshAssetsByPath(path: string): Promise<AssetResponseDto[]> {
    const key = this.ensureFilter();
    const assets = await getAssetsByOriginalPath({ path });
    if (key !== JSON.stringify(libraryFilterManager.options)) return this.refreshAssetsByPath(path);
    return (this.assets[path] = assets);
  }

  async fetchAssetsByPath(path: string) {
    this.ensureFilter();
    return this.assets[path] ?? (await this.refreshAssetsByPath(path));
  }

  private ensureFilter() {
    const key = JSON.stringify(libraryFilterManager.options);
    if (this.filterKey !== key) {
      this.clearCache(true);
      this.filterKey = key;
    }
    return key;
  }

  clearCache(keepTree = false) {
    this.initialized = false;
    this.assets = {};
    if (!keepTree) this.folders = null;
  }
}

export const foldersStore = new FoldersStore();
