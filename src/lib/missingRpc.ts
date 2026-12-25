type RpcErrorShape = {
  code?: unknown;
  message?: unknown;
  details?: unknown;
  hint?: unknown;
};

function errorDescription(error: unknown): { code: string; description: string } | null {
  if (!error || typeof error !== 'object') return null;
  const candidate = error as RpcErrorShape;
  return {
    code: typeof candidate.code === 'string' ? candidate.code.toUpperCase() : '',
    description: [candidate.message, candidate.details, candidate.hint]
      .filter((part): part is string => typeof part === 'string')
      .join(' ')
      .toLowerCase(),
  };
}

function containsIdentifier(description: string, identifier: string): boolean {
  const normalized = identifier.toLowerCase();
  if (!/^[a-z_][a-z0-9_$]*$/.test(normalized)) return false;
  const identifiers = description.match(/[a-z_][a-z0-9_$]*/g) || [];
  return identifiers.some((part) => part === normalized);
}

/** True only when PostgREST/PostgreSQL says a named RPC cannot be resolved. */
export function isMissingRpc(error: unknown, rpcName: string): boolean {
  const candidate = errorDescription(error);
  const name = rpcName.trim();
  if (!candidate || !name || !containsIdentifier(candidate.description, name)) return false;

  if (candidate.code === '42883' || candidate.code === 'PGRST202') return true;
  return /could not find (?:the )?function|function .* does not exist|function .* was not found|schema cache/.test(candidate.description);
}

/**
 * True only for an absent relation, not an absent column, denied privilege,
 * empty result, or transport error. PostgREST uses PGRST205; PostgreSQL uses
 * SQLSTATE 42P01. Requiring the exact relation name avoids masking an
 * unrelated schema problem as an optional feature gate.
 */
export function isMissingRelation(error: unknown, relationName: string): boolean {
  const candidate = errorDescription(error);
  if (!candidate || !relationName.trim()) return false;
  const normalizedName = relationName.trim().toLowerCase().replace(/^public\./, '');
  if (!containsIdentifier(candidate.description, normalizedName)) return false;
  return candidate.code === 'PGRST205' || candidate.code === '42P01';
}
