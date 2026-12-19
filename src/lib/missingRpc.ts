type RpcErrorShape = {
  code?: unknown;
  message?: unknown;
  details?: unknown;
  hint?: unknown;
};

/** True only when PostgREST/PostgreSQL says a named RPC cannot be resolved. */
export function isMissingRpc(error: unknown, rpcName: string): boolean {
  if (!error || typeof error !== 'object' || !rpcName.trim()) return false;

  const candidate = error as RpcErrorShape;
  const description = [candidate.message, candidate.details, candidate.hint]
    .filter((part): part is string => typeof part === 'string')
    .join(' ')
    .toLowerCase();
  const name = rpcName.toLowerCase();
  if (!description.includes(name)) return false;

  if (candidate.code === '42883' || candidate.code === 'PGRST202') return true;
  return /could not find (?:the )?function|function .* does not exist|function .* was not found|schema cache/.test(description);
}
