/** Pure session-restoration policy, kept separate for offline regression tests. */

export type SessionIdentity = {
  user?: { id?: string | null } | null;
  access_token?: string;
} | null | undefined;

export function authSessionKey(session: SessionIdentity): string {
  return session?.user?.id && session.access_token ? `${session.user.id}:${session.access_token}` : '';
}

export function canRetainVerifiedSession(input: {
  previousReady: boolean;
  previousKey: string;
  candidateKey: string;
  verifiedKey: string;
}): boolean {
  return input.previousReady
    && Boolean(input.previousKey)
    && Boolean(input.verifiedKey)
    && input.previousKey === input.verifiedKey
    && (!input.candidateKey || input.candidateKey === input.verifiedKey);
}
