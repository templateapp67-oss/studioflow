export const ownerPasswordMinimum = 12;
export const ownerPasswordExamples = ['Cedar#Moon48', 'Moss!River74', 'Lotus$Trail3'] as const;

const obviousSequences = ['0123456789', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiopasdfghjklzxcvbnm'];
const commonPasswords = /^(?:password|passw0rd|qwerty|letmein|admin|welcome|iloveyou|changeme|abc123)[0-9]*$/;
const identityKey = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function ownerSignupPasswordError(password: string, identity: { email: string; name: string; salon: string }) {
  if ([...password].length < ownerPasswordMinimum) return 'Use at least 12 characters.';
  if (new TextEncoder().encode(password).length > 72) return 'Use a password of at most 72 bytes. Some characters use more than one byte.';

  const folded = password.normalize('NFKC').toLowerCase();
  const key = identityKey(password);
  const repeated = Array.from({ length: Math.floor(folded.length / 2) }, (_, i) => i + 1).some(length =>
    folded.length % length === 0 && folded === folded.slice(0, length).repeat(folded.length / length),
  );
  const sequential = key.length >= 8 && obviousSequences.some(sequence =>
    sequence.repeat(8).includes(key) || [...sequence].reverse().join('').repeat(8).includes(key),
  );

  if (repeated || sequential || commonPasswords.test(key)) {
    return 'Avoid repeated characters, sequences and common passwords. Choose a combination only you know.';
  }
  if (ownerPasswordExamples.some(example => example.toLowerCase() === folded)) {
    return 'Choose your own password instead of using one of the examples.';
  }
  const personalValues = [identity.email, identity.email.split('@', 1)[0], identity.name, identity.salon];
  if (key && personalValues.some(value => identityKey(value) === key)) {
    return 'Choose a password that differs from your email, full name and salon name.';
  }
  return '';
}
