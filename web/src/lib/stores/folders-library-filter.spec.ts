import { sdkMock } from '$lib/__mocks__/sdk.mock';
import { foldersStore } from './folders.svelte';

const selection = vi.hoisted(() => ({ options: {} as { excludeUploads?: boolean } }));
vi.mock('$lib/managers/library-filter.svelte', () => ({ libraryFilterManager: selection }));

describe('folder caches with library filters', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    foldersStore.clearCache();
    selection.options = {};
  });

  it('does not replace a filtered tree with a late response for the previous selection', async () => {
    let resolveOld!: (paths: string[]) => void;
    sdkMock.getUniqueOriginalPaths.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOld = resolve;
        }),
    );
    const old = foldersStore.fetchTree();
    selection.options = { excludeUploads: true };
    sdkMock.getUniqueOriginalPaths.mockResolvedValueOnce(['/external']);
    const current = await foldersStore.fetchTree();
    resolveOld(['/uploads']);
    await expect(old).resolves.toBe(current);
    expect(foldersStore.folders).toBe(current);
  });

  it('discards cached assets when the library selection changes', async () => {
    sdkMock.getAssetsByOriginalPath.mockResolvedValue([]);
    await foldersStore.fetchAssetsByPath('/folder');
    await foldersStore.fetchAssetsByPath('/folder');
    expect(sdkMock.getAssetsByOriginalPath).toHaveBeenCalledTimes(1);
    selection.options = { excludeUploads: true };
    await foldersStore.fetchAssetsByPath('/folder');
    expect(sdkMock.getAssetsByOriginalPath).toHaveBeenCalledTimes(2);
  });
});
