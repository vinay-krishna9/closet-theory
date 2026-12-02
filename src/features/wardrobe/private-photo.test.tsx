import { createElement } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrivateGarmentPhoto } from './private-photo';

const account = vi.hoisted(() => ({ userId: 'owner-a', verified: true }));
vi.mock('@/features/account/runtime', () => ({ useAccount: () => account }));
vi.mock('next/image', () => ({
  default: ({
    fill,
    unoptimized,
    sizes,
    ...props
  }: React.ImgHTMLAttributes<HTMLImageElement> & {
    fill?: boolean;
    unoptimized?: boolean;
    sizes?: string;
  }) => {
    void fill;
    void unoptimized;
    void sizes;
    return createElement('img', props);
  },
}));
const photo = {
  id: 'f6deba71-c92b-482d-99da-cd65ea19e18f',
  variant: 'cutout' as const,
};
const response = () =>
  new Response(new Blob(['sample'], { type: 'image/png' }), {
    headers: { 'content-type': 'image/png' },
  });
beforeEach(() => {
  account.userId = 'owner-a';
  account.verified = true;
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:private-fixture');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('aborts an old owner read and cannot display its late response after the account changes', async () => {
  let release!: (value: Response) => void;
  const fetcher = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    )
    .mockResolvedValueOnce(response());
  vi.stubGlobal('fetch', fetcher);
  const view = render(<PrivateGarmentPhoto photo={photo} />);
  account.userId = 'owner-b';
  view.rerender(<PrivateGarmentPhoto photo={photo} />);
  expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);
  await screen.findByRole('img');
  await act(async () => release(response()));
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[1][0]).toContain('owner=owner-b');
  expect(fetcher.mock.calls[1][1].cache).toBe('no-store');
  account.verified = false;
  view.rerender(<PrivateGarmentPhoto photo={photo} />);
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:private-fixture');
});

it('clears private pixels on pagehide and reauthorizes a persisted back navigation', async () => {
  const fetcher = vi.fn().mockImplementation(async () => response());
  vi.stubGlobal('fetch', fetcher);
  const view = render(<PrivateGarmentPhoto photo={photo} />);
  const image = await screen.findByRole('img');
  fireEvent(window, new Event('pagehide'));
  expect(image).not.toHaveAttribute('src');
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:private-fixture');
  const shown = new Event('pageshow');
  Object.defineProperty(shown, 'persisted', { value: true });
  fireEvent(window, shown);
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  await screen.findByRole('img');
  view.unmount();
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
});

it('offers retry when authorization or image delivery fails', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(response());
  vi.stubGlobal('fetch', fetcher);
  render(<PrivateGarmentPhoto photo={photo} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Retry photo' }));
  await screen.findByRole('img');
  expect(fetcher).toHaveBeenCalledTimes(2);
});
