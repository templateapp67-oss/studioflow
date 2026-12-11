import { supabase } from './supabase';

export const ownerSignupNameMessages = {
  fullName: 'This full name is already in use. If you already have an account, sign in or add a distinguishing detail.',
  salonName: 'This salon name is already registered. Please choose another name.',
};

export type OwnerSignupNameIssues = Partial<typeof ownerSignupNameMessages>;

export function normalizeOwnerSignupName(value: string) {
  return value.trim().replace(/\s+/g, ' ');
}

export async function checkOwnerSignupNames(fullName: string, salonName: string): Promise<OwnerSignupNameIssues> {
  const { data, error } = await supabase.rpc('studioflow_owner_signup_name_availability', {
    p_full_name: fullName || null,
    p_salon_name: salonName || null,
  });
  if (error || typeof data?.full_name_taken !== 'boolean' || typeof data?.salon_name_taken !== 'boolean') {
    throw new Error('Name availability could not be checked. Please try again.');
  }
  const issues: OwnerSignupNameIssues = {};
  if (data.full_name_taken) issues.fullName = ownerSignupNameMessages.fullName;
  if (data.salon_name_taken) issues.salonName = ownerSignupNameMessages.salonName;
  return issues;
}

export function ownerSignupNameConflict(error: { message?: string }): OwnerSignupNameIssues {
  if (/\bstudioflow_owner_signup_full_name_taken\b/.test(error.message || '')) return { fullName: ownerSignupNameMessages.fullName };
  if (/\bstudioflow_owner_signup_salon_name_taken\b/.test(error.message || '')) return { salonName: ownerSignupNameMessages.salonName };
  return {};
}

export class OwnerSignupNameConflict extends Error {
  constructor(issues: OwnerSignupNameIssues) {
    super([issues.fullName, issues.salonName].filter(Boolean).join(' '));
  }
}
