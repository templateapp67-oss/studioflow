import React, { useRef, useState } from 'react';
import { websiteLink } from '../lib/supabase';
import { publishingUserMessage, isPublishingReady, hasRealPublishingStaff } from '../lib/publishing';
import { SalonProfile, SalonService, Stylist } from '../types';
import { PublishingStatusIndicator } from './PublishingStatusIndicator';

export type PublishedWebsite = { slug: string; published_at: string };

export function WebsitePublishPanel({ published, onPublish, onPublished, onPublishProblem, onEdit, profile, services, stylists }: {
  published: PublishedWebsite | null;
  onPublish?: () => Promise<void>;
  onPublished?: () => void;
  onPublishProblem?: (message: string) => void;
  onEdit?: () => void;
  profile?: SalonProfile;
  services?: SalonService[];
  stylists?: Stylist[];
}) {
  const busy = useRef(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const url = published ? websiteLink(published.slug) : '';
  const isReady = Boolean(profile && services && isPublishingReady(profile, services)) && (Boolean(published) || stylists === undefined || hasRealPublishingStaff(stylists));

  async function publish() {
    if (!onPublish || busy.current || !isReady) return;
    busy.current = true;
    setPublishing(true); setError(''); setStatus(''); onPublishProblem?.('');
    try {
      await onPublish();
      if(published)setStatus('Your live website was updated.');
      onPublished?.();
    } catch (e) {
      const message=publishingUserMessage(e);
      if(onPublishProblem)onPublishProblem(message);
      else setError(message);
    } finally {
      busy.current = false; setPublishing(false);
    }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(url); setStatus('Live website link copied.'); }
    catch { setStatus('Copy the live website address shown above.'); }
  }
  return <section className="workspace-card sf-owner-editor" aria-label="Publish and share website">
    {!published && profile && services && <PublishingStatusIndicator profile={profile} services={services} stylists={stylists} />}
    <h2>{published ? 'Your Website Is Ready!' : 'Publish your salon website'}</h2>
    <p className="muted">{published ? 'Saved edits update this same live address. Open it to check the customer experience.' : 'Review your preview, then publish to create your live website link.'}</p>
    {url && <a data-testid="published-live-url" className="block break-all my-4 underline" href={url} target="_blank" rel="noopener noreferrer">{url}</a>}
    <div className="action-buttons flex flex-wrap gap-3 mt-4">
      {url && <><a className="primary-action" href={url} target="_blank" rel="noopener noreferrer">View My Website</a></>}
      {onEdit && <button type="button" className="secondary-action" onClick={onEdit}>{published ? 'Edit Website' : 'Back to setup'}</button>}
      {!published && onPublish && <button data-testid="publish-panel-btn" className="primary-action" disabled={publishing || !isReady} onClick={()=>void publish()}>{publishing ? 'Publishing…' : 'Create My Website'}</button>}
    </div>
    {published && <details className="mt-3 text-sm">
      <summary className="min-h-11 cursor-pointer py-3 font-medium">Website options</summary>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="secondary-action" onClick={()=>void copy()}>Copy live link</button>
        {onPublish && <button type="button" data-testid="publish-panel-btn" className="secondary-action" disabled={publishing || !isReady} onClick={()=>void publish()}>{publishing ? 'Publishing…' : 'Publish latest changes'}</button>}
      </div>
    </details>}
    {status && <p data-testid="publish-panel-status" role="status" className="mt-3 text-sm text-emerald-700">{status}</p>}
    {error && <p data-testid="publish-panel-error" role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
  </section>;
}
