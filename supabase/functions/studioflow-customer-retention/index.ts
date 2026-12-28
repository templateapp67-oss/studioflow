// @ts-ignore Supabase Edge runtime pinned npm import.
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';
import { sendRetentionMessage, type RetentionRecipient } from './core.ts';

function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
}

const headers = { 'Cache-Control': 'no-store' };

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return Response.json({ error: 'POST required' }, { status: 405, headers });
  const workerToken = request.headers.get('x-worker-token') || '';
  if (!/^[a-f0-9]{64}$/.test(workerToken)) return Response.json({ error: 'Unauthorized' }, { status: 401, headers });

  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const verification = await db.rpc('studioflow_verify_retention_worker', { p_token: workerToken });
    if (verification.error || verification.data !== true) return Response.json({ error: 'Unauthorized' }, { status: 401, headers });

    const template = Deno.env.get('STUDIOFLOW_RETENTION_WHATSAPP_TEMPLATE')?.trim() || '';
    const language = Deno.env.get('STUDIOFLOW_RETENTION_WHATSAPP_LANGUAGE')?.trim() || 'en_US';
    const version = Deno.env.get('META_GRAPH_API_VERSION')?.trim() || 'v27.0';
    if (!/^[a-z0-9_]+$/.test(template) || !/^[a-z]{2}(?:_[A-Z]{2})?$/.test(language) || !/^v\d+\.0$/.test(version)) {
      return Response.json({ error: 'An approved retention template is required' }, { status: 503, headers });
    }

    const keyResult = await db.rpc('nexora_whatsapp_token_key');
    if (keyResult.error || typeof keyResult.data !== 'string') throw new Error('WhatsApp credential unavailable');
    const tokenKey = decodeBase64(keyResult.data);
    if (tokenKey.length !== 32) throw new Error('Invalid WhatsApp credential');
    const key = await crypto.subtle.importKey('raw', tokenKey, { name: 'AES-GCM' }, false, ['decrypt']);

    const { data, error } = await db.rpc('studioflow_retention_claim');
    if (error || !Array.isArray(data)) throw new Error('Retention claim failed');
    const counts = { accepted: 0, failed: 0, unknown: 0, skipped: 0, acknowledgementErrors: 0 };
    const senderCache = new Map<string, Promise<{ phoneId: string; token: string } | null>>();

    const loadSender = async (ownerId: string) => {
      const sender = await db.from('salon_whatsapp_connections')
        .select('phone_number_id,access_token_ciphertext,access_token_iv')
        .eq('owner_id', ownerId).eq('connection_status', 'connected').eq('webhook_subscribed', true).maybeSingle();
      if (sender.error) throw new Error('Sender lookup failed');
      if (!sender.data || !/^\d+$/.test(sender.data.phone_number_id || '')) return null;
      const plaintext = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: decodeBase64(sender.data.access_token_iv) },
        key,
        decodeBase64(sender.data.access_token_ciphertext),
      );
      return { phoneId: sender.data.phone_number_id, token: new TextDecoder().decode(plaintext) };
    };

    async function deliver(id: string) {
      let result: { status: 'accepted' | 'failed' | 'unknown' | 'skipped'; id?: string } = { status: 'skipped' };
      try {
        const first = await db.rpc('studioflow_retention_recipient', { p_id: id });
        if (first.error) throw new Error('Recipient lookup failed');
        const owner = first.data?.owner_id;
        if (owner) {
          if (!senderCache.has(owner)) senderCache.set(owner, loadSender(owner));
          const sender = await senderCache.get(owner);
          if (sender) {
            // Recheck consent, eligibility, and booking state just before dispatch.
            const latest = await db.rpc('studioflow_retention_recipient', { p_id: id });
            if (latest.error) throw new Error('Consent lookup failed');
            if (latest.data) {
              const quota=await db.rpc('wa_reserve',{o:owner,k:'retention:'+id,f:'rebook'});
              if(quota.error)throw Error('Quota check failed');
              if(quota.data?.ok){
                result=await sendRetentionMessage(latest.data as RetentionRecipient,{...sender,template,language,version});
                const audit=await db.rpc('wa_receipt',{o:owner,k:'retention:'+id,external:result.id||null,stage:result.status==='accepted'?'accepted':result.status==='failed'?'failed':'check'});
                if(audit.error)throw Error('Billing reconciliation failed');
              }
            }
          }
        }
      } catch {
        result = { status: 'failed' };
      }
      counts[result.status]++;
      try {
        const finish = await db.rpc('studioflow_retention_finish', {
          p_id: id, p_status: result.status, p_message_id: result.id || null,
        });
        if (finish.error) counts.acknowledgementErrors++;
      } catch {
        // An unacknowledged request remains claimed, preventing a duplicate send.
        counts.acknowledgementErrors++;
      }
    }

    const ids = data.filter((id: unknown): id is string => typeof id === 'string');
    for (let offset = 0; offset < ids.length; offset += 8) {
      await Promise.all(ids.slice(offset, offset + 8).map(deliver));
    }
    return Response.json(counts, { status: counts.acknowledgementErrors ? 503 : 200, headers });
  } catch {
    return Response.json({ error: 'Customer retention worker unavailable' }, { status: 503, headers });
  }
});
