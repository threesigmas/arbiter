import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { type Column, DataList } from './DataList';

interface Row {
  id: string;
  name: string;
  balance: string;
  note: string;
}

const ROWS: Row[] = [
  { id: 'a', name: 'Treasury', balance: '1.5', note: 'cold' },
  { id: 'b', name: 'Payroll', balance: '0.25', note: 'hot' },
];

const COLUMNS: Column<Row>[] = [
  { id: 'name', header: 'Wallet', primary: true, cell: (r) => r.name },
  { id: 'balance', header: 'Balance', numeric: true, cell: (r) => r.balance },
  { id: 'note', header: 'Note', hideOnCard: true, cell: (r) => r.note },
];

describe('DataList', () => {
  it('renders a captioned table with right-aligned numeric cells', () => {
    render(<DataList caption="Wallets" columns={COLUMNS} rows={ROWS} getRowId={(r) => r.id} />);
    const table = screen.getByRole('table', { name: 'Wallets' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(within(table).getByRole('columnheader', { name: 'Balance' })).toHaveClass('text-right');
    expect(within(table).getByRole('cell', { name: '1.5' })).toHaveClass('text-right', 'data');
  });

  it('renders phone cards with the primary column as title and hidden columns left out', () => {
    render(<DataList caption="Wallets" columns={COLUMNS} rows={ROWS} getRowId={(r) => r.id} />);
    const cards = within(screen.getByRole('list', { name: 'Wallets' })).getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    const first = cards[0];
    if (first === undefined) throw new Error('no card');
    expect(within(first).getByText('Treasury')).toBeInTheDocument();
    expect(within(first).getByText('Balance')).toBeInTheDocument();
    expect(within(first).queryByText('cold')).not.toBeInTheDocument();
  });

  it('shows skeletons and aria-busy while loading', () => {
    const { container } = render(
      <DataList caption="Wallets" columns={COLUMNS} rows={undefined} getRowId={(r) => r.id} loading skeletonRows={2} />,
    );
    expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true');
    const table = screen.getByRole('table', { name: 'Wallets' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(screen.queryByText('Treasury')).not.toBeInTheDocument();
  });

  it('shows the empty state', () => {
    render(<DataList caption="Wallets" columns={COLUMNS} rows={[]} getRowId={(r) => r.id} empty={<p>No wallets yet.</p>} />);
    expect(screen.getByText('No wallets yet.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows the error state with retry', async () => {
    const onRetry = vi.fn();
    render(
      <DataList
        caption="Wallets"
        columns={COLUMNS}
        rows={undefined}
        getRowId={(r) => r.id}
        error={{ title: 'Could not load wallets.', onRetry }}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load wallets.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('renders row actions in both layouts', () => {
    render(
      <DataList
        caption="Wallets"
        columns={COLUMNS}
        rows={ROWS}
        getRowId={(r) => r.id}
        actions={(r) => <button type="button">Open {r.name}</button>}
      />,
    );
    expect(screen.getAllByRole('button', { name: 'Open Treasury' })).toHaveLength(2);
  });
});
