import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { startSessionEvents } from '@/features/session/events';
import { queryKeys } from '@/lib/ipc';
import { commandMocks, emitEvent, err, ok, resetBindingsMock } from '@/test/bindings-mock';
import { renderScreen } from '@/test/session-harness';
import { callout } from '@/test/session-fixtures';

import { CalloutModalHost } from './CalloutModalHost';
import { CalloutsPage } from './CalloutsPage';

vi.mock('@/bindings', async () => (await import('@/test/bindings-mock')).bindingsModule);

const ID = 'a1'.repeat(32);

function Host() {
  return <CalloutModalHost />;
}

async function openModal() {
  const harness = renderScreen(Host, { path: '/wallets' });
  const stop = startSessionEvents(harness.queryClient);
  const dialog = await screen.findByRole('dialog');
  return { ...harness, stop, dialog };
}

describe('CalloutModalHost', () => {
  beforeEach(() => {
    resetBindingsMock();
    commandMocks.calloutsList.mockResolvedValue(ok([callout(ID, 'Trading bot')]));
    commandMocks.connectionState.mockResolvedValue(ok({ type: 'Disconnected' }));
  });

  it('shows the request with the key fingerprint as hero data', async () => {
    const { dialog, stop } = await openModal();
    expect(within(dialog).getByText('An app wants to connect')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('It still needs a wallet and a spending rule');
    expect(within(dialog).getByText('Trading bot')).toBeInTheDocument();
    expect(within(dialog).getByText('1.2.3')).toBeInTheDocument();
    expect(within(dialog).getByText(/^A1A1 A1A1/)).toBeInTheDocument();
    stop();
  });

  it('opens when a new request arrives', async () => {
    commandMocks.calloutsList.mockResolvedValue(ok([]));
    const { queryClient } = renderScreen(Host, { path: '/wallets' });
    const stop = startSessionEvents(queryClient);
    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.callouts)).toEqual([]);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(() => {
      emitEvent('calloutAdded', callout(ID, 'Payroll'));
    });
    expect(await screen.findByRole('dialog')).toHaveTextContent('Payroll');
    stop();
  });

  it('Approve → calloutRespond(id, true); closes when the shell removes it', async () => {
    commandMocks.calloutRespond.mockImplementation(() => {
      emitEvent('calloutRemoved', { id: ID, reason: 'Answered' });
      return Promise.resolve(ok(null));
    });
    const { dialog, stop } = await openModal();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(commandMocks.calloutRespond).toHaveBeenCalledWith(ID, true);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Approved Trading bot')).toBeInTheDocument();
    stop();
  });

  it('Deny → calloutRespond(id, false)', async () => {
    commandMocks.calloutRespond.mockResolvedValue(ok(null));
    const { dialog, stop } = await openModal();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deny' }));
    expect(commandMocks.calloutRespond).toHaveBeenCalledWith(ID, false);
    stop();
  });

  it('cancelled by the client → closes and says so', async () => {
    const { stop } = await openModal();
    act(() => {
      emitEvent('calloutRemoved', { id: ID, reason: 'CancelledByClient' });
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Trading bot withdrew the request.')).toBeInTheDocument();
    stop();
  });

  it('connection lost → closes and says pending requests were dropped', async () => {
    const { stop } = await openModal();
    act(() => {
      emitEvent('calloutRemoved', { id: ID, reason: 'ConnectionLost' });
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Connection lost')).toBeInTheDocument();
    stop();
  });

  it('CalloutNotPending → tells the operator and re-reads the list', async () => {
    commandMocks.calloutRespond.mockResolvedValue(err({ type: 'CalloutNotPending', id: ID }));
    const { dialog, stop } = await openModal();
    commandMocks.calloutsList.mockResolvedValue(ok([]));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Request no longer pending')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    stop();
  });

  it('"Later" closes and leaves the request pending', async () => {
    const { dialog, queryClient, stop } = await openModal();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Later' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(queryClient.getQueryData(queryKeys.callouts)).toHaveLength(1);
    expect(commandMocks.calloutRespond).not.toHaveBeenCalled();
    stop();
  });
});

describe('CalloutsPage', () => {
  beforeEach(() => {
    resetBindingsMock();
  });

  it('lists pending requests with Approve / Deny', async () => {
    commandMocks.calloutsList.mockResolvedValue(ok([callout(ID, 'Trading bot')]));
    commandMocks.calloutRespond.mockResolvedValue(ok(null));
    renderScreen(CalloutsPage, { path: '/callouts' });
    const list = await screen.findByRole('list', { name: 'Pending requests' });
    expect(within(list).getByText('Trading bot')).toBeInTheDocument();
    await userEvent.click(within(list).getByRole('button', { name: 'Deny' }));
    expect(commandMocks.calloutRespond).toHaveBeenCalledWith(ID, false);
  });

  it('says when nothing is pending', async () => {
    commandMocks.calloutsList.mockResolvedValue(ok([]));
    renderScreen(CalloutsPage, { path: '/callouts' });
    expect(await screen.findByText('No pending requests.')).toBeInTheDocument();
  });
});
