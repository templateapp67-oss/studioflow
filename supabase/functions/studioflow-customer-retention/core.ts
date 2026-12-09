export type RetentionRecipient = {
  owner_id: string; kind: 'birthday' | 'revisit'; phone: string; customer_name: string;
  salon_name: string; slug: string; message: string; offer: string;
};

export function retentionMessage(job: RetentionRecipient) {
  const values: Record<string, string> = {
    customer_name: job.customer_name,
    salon_name: job.salon_name,
    booking_link: 'https://nexorasalon.online/?site=' + encodeURIComponent(job.slug),
    offer_code: job.kind === 'birthday' && job.offer ? 'Offer code: ' + job.offer : '',
  };
  const content = job.message.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (placeholder, key: string) => values[key] ?? placeholder);
  const offer = values.offer_code && !/\{\{\s*offer_code\s*\}\}/.test(job.message) ? ' ' + values.offer_code : '';
  return (content + offer).replace(/\s+/g, ' ').trim().slice(0, 950);
}

export async function sendRetentionMessage(
  job: RetentionRecipient,
  provider: {phoneId: string; token: string; template: string; language: string; version: string},
  transport: typeof fetch = fetch,
): Promise<{status: 'accepted' | 'failed' | 'unknown'; id?: string}> {
  const body = retentionMessage(job);
  if (!body) return { status: 'failed' };
  try {
    const response = await transport(`https://graph.facebook.com/${provider.version}/${provider.phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + provider.token, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(12_000),
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: job.phone,
        type: 'template',
        template: {
          name: provider.template,
          language: { code: provider.language },
          components: [{ type: 'body', parameters: [{ type: 'text', text: body }] }],
        },
      }),
    });
    const data = await response.json().catch(() => ({}));
    const messageId = data.messages?.[0]?.id;
    if (response.ok && typeof messageId === 'string' && messageId) return { status: 'accepted', id: messageId };
    return { status: response.ok || response.status >= 500 ? 'unknown' : 'failed' };
  } catch {
    return { status: 'unknown' };
  }
}
