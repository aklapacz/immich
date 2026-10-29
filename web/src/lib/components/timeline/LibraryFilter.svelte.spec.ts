import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { sdkMock } from '$lib/__mocks__/sdk.mock';
import LibraryFilter from './LibraryFilter.svelte';

vi.mock('$lib/managers/auth-manager.svelte', () => ({
  authManager: { authenticated: true, user: { id: 'current-user' } },
}));
vi.mock('$lib/managers/asset-multi-select-manager.svelte', () => ({ assetMultiSelectManager: { clear: vi.fn() } }));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));

describe('LibraryFilter', () => {
  const libraries = [
    { id: 'family', name: 'Fotos Familie', ownerId: 'current-user' },
    { id: 'tours', name: 'Fotos Touren', ownerId: 'current-user' },
  ];
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    sdkMock.getTimelineLibraries.mockResolvedValue(libraries);
  });

  it('restores only available libraries and stores changes per user', async () => {
    localStorage.setItem('immich.timeline.excluded-libraries.current-user', JSON.stringify(['tours', 'deleted']));
    const onChange = vi.fn();
    render(LibraryFilter, { onChange });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(['tours']));
    await fireEvent.click(screen.getByText('Bibliotheken · 1 ausgeblendet'));
    const tours = screen.getByRole('checkbox', { name: 'Fotos Touren' });
    expect(tours).not.toBeChecked();
    await fireEvent.click(tours);
    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(JSON.parse(localStorage.getItem('immich.timeline.excluded-libraries.current-user')!)).toEqual([]);
    expect(screen.getByRole('checkbox', { name: 'Fotos Familie' })).toBeChecked();
  });

  it('keeps the photo overview usable if library loading fails', async () => {
    sdkMock.getTimelineLibraries.mockRejectedValue(new Error('Unavailable'));
    const onChange = vi.fn();
    render(LibraryFilter, { onChange });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith([]));
    await fireEvent.click(screen.getByText('Bibliotheken · alle'));
    expect(screen.getByRole('alert')).toHaveTextContent('Bibliotheken konnten nicht geladen werden');
  });

  it('stores the internal library selection and closes when the pointer leaves', async () => {
    localStorage.setItem('immich.timeline.excluded-libraries.current-user', JSON.stringify(['immich']));
    const onChange = vi.fn();
    const { container } = render(LibraryFilter, { onChange });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(['immich']));
    await fireEvent.click(screen.getByText('Bibliotheken · 1 ausgeblendet'));
    const checkbox = screen.getByRole('checkbox', { name: 'Immich-Bibliothek' });
    expect(checkbox).not.toBeChecked();
    await fireEvent.click(checkbox);
    expect(onChange).toHaveBeenLastCalledWith([]);
    const details = container.querySelector('details')!;
    details.open = true;
    await fireEvent.mouseLeave(details);
    expect(details.open).toBe(false);
  });
  it('removes revoked libraries from the picker when the browser window regains focus', async () => {
    sdkMock.getTimelineLibraries.mockResolvedValueOnce(libraries).mockResolvedValueOnce([libraries[0]]);
    render(LibraryFilter);
    await waitFor(() => expect(screen.getByText('Fotos Touren')).toBeInTheDocument());
    dispatchEvent(new Event('focus'));
    await waitFor(() => expect(sdkMock.getTimelineLibraries).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText('Fotos Touren')).not.toBeInTheDocument());
    expect(screen.getByText('Fotos Familie')).toBeInTheDocument();
  });
});
