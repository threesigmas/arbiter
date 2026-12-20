import { cn } from '@/lib/cn';
import { chainName } from '@/lib/format';

export interface ChainIdProps {
  id: bigint | number | string;
  /** Show the chain's name before the id when known. Default true. */
  showName?: boolean;
  className?: string;
}

/** EVM chain id in tabular digits, with its name when known: `Sepolia 11155111`. */
export function ChainId({ id, showName = true, className }: ChainIdProps) {
  const name = showName ? chainName(id) : undefined;
  return (
    <span className={cn('inline-flex items-baseline gap-2 whitespace-nowrap', className)}>
      {name !== undefined && <span className="text-text">{name}</span>}
      <span className={cn('data', name === undefined ? 'text-text' : 'text-text-muted')}>
        <span className="sr-only">chain id </span>
        {String(id)}
      </span>
    </span>
  );
}
