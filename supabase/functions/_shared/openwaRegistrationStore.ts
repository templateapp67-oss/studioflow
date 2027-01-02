// PostgREST bridge, only for a server-side service-role Supabase client.
// The caller supplies the privileged client's rpc method; no client-side
// auth token or user-controlled RPC name is accepted.
import type {RegistrationChallengeStore} from './openwaRegistrationChallenge.ts';
import {RegistrationGatewayError} from './openwaRegistration.ts';

type Params = {
  p_action: 'reserve'|'sent'|'begin_verify'|'finish_verify';
  p_phone: string; p_subject: string; p_id: string;
  p_success?: boolean; p_operation?: string;
  p_outcome?: 'verified'|'wrong_code'|'uncertain'; p_proof?: string|null;
};
type Rpc = (name: 'nexora_registration_challenge_rpc', args: Params) => PromiseLike<{data: unknown; error: unknown}>;
export function createRegistrationChallengeStore(rpc: Rpc): RegistrationChallengeStore {
  type Binding = Parameters<RegistrationChallengeStore['reserve']>[0];
  const base = (b: Binding) => ({p_phone:b.phoneKey,p_subject:b.subjectKey,p_id:b.id});
  async function call(args: Params): Promise<boolean> {
    try {
      const result = await rpc('nexora_registration_challenge_rpc',args);
      if (result.error || typeof result.data !== 'boolean') throw new Error();
      return result.data;
    } catch {
      // Do not expose PostgREST diagnostics, SQL, bindings or credentials.
      throw new RegistrationGatewayError('unavailable');
    }
  }
  return {
    reserve: b=>call({...base(b),p_action:'reserve'}),
    sent: (b,success)=>call({...base(b),p_action:'sent',p_success:success}),
    beginVerify: (b,operation)=>call({...base(b),p_action:'begin_verify',p_operation:operation}),
    finishVerify: (b,operation,outcome,proof)=>call({...base(b),p_action:'finish_verify',p_operation:operation,p_outcome:outcome,p_proof:proof}),
  };
}
