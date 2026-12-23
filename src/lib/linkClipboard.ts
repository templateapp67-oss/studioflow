/** Write exactly the supplied share payload; never alter referrals, tokens or destinations. */
export async function copyShareValue(value: string): Promise<void> {
  if (!value) throw new Error('No link is available.');
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    throw new Error('Clipboard unavailable.');
  }
  await navigator.clipboard.writeText(value);
}
