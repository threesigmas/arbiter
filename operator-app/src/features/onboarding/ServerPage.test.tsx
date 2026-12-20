import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { commandMocks, err, ok, resetBindingsMock } from '@/test/bindings-mock';
import { renderScreen } from '@/test/session-harness';
import { CA_FINGERPRINT, endpoint, identityPresent } from '@/test/session-fixtures';

import { ServerPage } from './ServerPage';

vi.mock('@/bindings', async () => (await import('@/test/bindings-mock')).bindingsModule);

const TOKEN = 'secret-bootstrap-token-123';
const URL = `arbiter://127.0.0.1:50051?cert=MIIB&bootstrap_token=${TOKEN}`;

function paste(input: HTMLElement, value: string) {
  fireEvent.input(input, { target: { value } });
  fireEvent.paste(input);
}

describe('ServerPage', () => {
  beforeEach(() => {
    resetBindingsMock();
    commandMocks.identityStatus.mockResolvedValue(ok(identityPresent));
    commandMocks.serverInfo.mockResolvedValue(ok(null));
    commandMocks.connectionState.mockResolvedValue(ok({ type: 'NotConfigured', missing: 'Server' }));
    commandMocks.serverParseUrl.mockResolvedValue(ok({ endpoint, has_bootstrap_token: true }));
    commandMocks.serverSave.mockResolvedValue(ok({ endpoint, has_bootstrap_token: true }));
    commandMocks.connectionConnect.mockResolvedValue(ok({ type: 'Connecting', server: endpoint, attempt: 1 }));
  });

  it('parses → previews → saves → clears the input → connects', async () => {
    const { router, queryClient, container } = renderScreen(ServerPage, { path: '/onboarding/server' });
    const input = await screen.findByLabelText('Arbiter URL');
    const save = screen.getByRole('button', { name: 'Save and connect' });
    expect(save).toBeDisabled();

    paste(input, URL);
    await waitFor(() => {
      expect(commandMocks.serverParseUrl).toHaveBeenCalledWith(URL);
    });

    // Preview: host:port and the CA fingerprint in groups, token presence only.
    expect(await screen.findByText('127.0.0.1:50051')).toBeInTheDocument();
    expect(screen.getByText(CA_FINGERPRINT.slice(0, 4).toUpperCase(), { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Bootstrap token included')).toBeInTheDocument();
    expect(container.textContent).not.toContain(TOKEN);

    await waitFor(() => {
      expect(save).toBeEnabled();
    });
    await userEvent.click(save);

    await waitFor(() => {
      expect(commandMocks.serverSave).toHaveBeenCalledWith(URL);
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/connect');
    });
    expect(commandMocks.connectionConnect).toHaveBeenCalledOnce();
    expect((input as HTMLTextAreaElement).value).toBe('');

    // The URL (and its token) is nowhere in the query or mutation caches, or the location.
    const cached = JSON.stringify([
      queryClient.getQueryCache().getAll().map((q) => [q.queryKey, q.state.data]),
      queryClient.getMutationCache().getAll().map((m) => m.state.variables),
    ]);
    expect(cached).not.toContain(TOKEN);
    expect(router.state.location.href).not.toContain(TOKEN);
  });

  it('shows the URL error as a field error and keeps save disabled', async () => {
    commandMocks.serverParseUrl.mockResolvedValue(err({ type: 'InvalidArbiterUrl', reason: 'InvalidScheme' }));
    renderScreen(ServerPage, { path: '/onboarding/server' });
    const input = await screen.findByLabelText('Arbiter URL');
    paste(input, 'https://example.com');
    expect(await screen.findByText('Not an Arbiter URL. It must start with arbiter://')).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Save and connect' })).toBeDisabled();
    expect(commandMocks.serverSave).not.toHaveBeenCalled();
  });

  it('drops the preview as soon as the text changes, so a stale preview can never be saved', async () => {
    renderScreen(ServerPage, { path: '/onboarding/server' });
    const input = await screen.findByLabelText('Arbiter URL');
    const save = screen.getByRole('button', { name: 'Save and connect' });
    paste(input, URL);
    expect(await screen.findByText('127.0.0.1:50051')).toBeInTheDocument();
    await waitFor(() => {
      expect(save).toBeEnabled();
    });

    // Edit and press Enter inside the re-parse debounce.
    const other = 'arbiter://10.0.0.9:50051?cert=MIIC';
    fireEvent.input(input, { target: { value: other } });
    expect(screen.queryByText('127.0.0.1:50051')).not.toBeInTheDocument();
    expect(save).toBeDisabled();
    const form = input.closest('form');
    expect(form).not.toBeNull();
    if (form !== null) fireEvent.submit(form);
    expect(commandMocks.serverSave).not.toHaveBeenCalled();

    // Once the new text is parsed, its own preview can be saved.
    await waitFor(() => {
      expect(commandMocks.serverParseUrl).toHaveBeenLastCalledWith(other);
    });
    await waitFor(() => {
      expect(save).toBeEnabled();
    });
  });

  it('forgets the server again if the saved one differs from the preview', async () => {
    commandMocks.serverSave.mockResolvedValue(
      ok({ endpoint: { ...endpoint, ca_fingerprint: 'ab'.repeat(32) }, has_bootstrap_token: true }),
    );
    commandMocks.serverForget.mockResolvedValue(ok(null));
    const { router } = renderScreen(ServerPage, { path: '/onboarding/server' });
    const input = await screen.findByLabelText('Arbiter URL');
    const save = screen.getByRole('button', { name: 'Save and connect' });
    paste(input, URL);
    await waitFor(() => {
      expect(save).toBeEnabled();
    });
    await userEvent.click(save);

    expect(await screen.findByText('The URL changed before saving')).toBeInTheDocument();
    expect(commandMocks.serverSave).toHaveBeenCalledWith(URL);
    expect(commandMocks.serverForget).toHaveBeenCalledOnce();
    expect(commandMocks.connectionConnect).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe('/onboarding/server');
  });
});
