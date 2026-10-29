import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import LibraryAccess from './LibraryAccess.svelte';

describe('library access administration', () => {
  const users = [
    { userId: 'owner', name: 'Owner', email: 'owner@example.test', isOwner: true, hasAccess: true },
    { userId: 'reader', name: 'Reader', email: 'reader@example.test', isOwner: false, hasAccess: false },
  ];
  afterEach(() => vi.unstubAllGlobals());
  it('locks the owner and saves only explicit user grants', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json(users))
      .mockResolvedValueOnce(Response.json([users[0], { ...users[1], hasAccess: true }]));
    vi.stubGlobal('fetch', fetcher);
    render(LibraryAccess, { libraryId: 'library-id' });
    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(2));
    expect(screen.getAllByRole('checkbox')[0]).toBeDisabled();
    expect(screen.getAllByRole('checkbox')[0]).toBeChecked();
    expect(screen.getAllByRole('checkbox')[1]).not.toBeChecked();
    await fireEvent.click(screen.getAllByRole('checkbox')[1]);
    await fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    const [url, request] = fetcher.mock.calls[1];
    expect(url).toBe('/api/libraries/library-id/access');
    expect(request.method).toBe('PUT');
    expect(JSON.parse(request.body)).toEqual({ userIds: ['reader'] });
    await expect(screen.findByRole('status')).resolves.toHaveTextContent('Zugriffsrechte gespeichert.');
  });
  it('displays permission failures and never claims the save succeeded', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 403 })));
    render(LibraryAccess, { libraryId: 'library-id' });
    await expect(screen.findByRole('alert')).resolves.toBeVisible();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('button')).toBeDisabled();
  });
});
