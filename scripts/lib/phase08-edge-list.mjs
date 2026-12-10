// Supabase CLI v3 `functions list --output-format=json` serializes successful
// output as an object containing `functions` (and a message field), not as a
// bare array. Accept the legacy array and CLI/connector envelope variants too.
export function normalizePhase08FunctionList(value) {
  const candidates = [value, value?.functions, value?.items, value?.data?.functions, value?.data?.items];
  const functions = candidates.find(Array.isArray);
  if (!functions) {
    const keys = value && typeof value === 'object' && !Array.isArray(value)
      ? Object.keys(value).sort().join(',')
      : typeof value;
    throw new Error(`Supabase CLI returned an unexpected function-list shape (top-level: ${keys}).`);
  }
  return functions;
}
