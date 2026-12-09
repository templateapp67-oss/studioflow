import React from 'react';
import { SalonProfile, SalonService, Stylist } from '../types';
import { CheckCircle, XCircle } from 'lucide-react';
import { publishingReadiness, hasRealPublishingStaff } from '../lib/publishing';

export function PublishingStatusIndicator({ profile, services, stylists }: { profile: SalonProfile; services: SalonService[]; stylists?: Stylist[] }) {
  const readiness = publishingReadiness(profile, services);
  const requirements = [
    { label: 'Business name added', met: readiness.businessName },
    { label: 'At least one service added', met: readiness.services },
    { label: 'Salon template selected', met: readiness.template },
  ];

  if (stylists) requirements.push({ label: 'Real active professional added (Team)', met: hasRealPublishingStaff(stylists) });
  const allMet = requirements.every(r => r.met);

  return (
    <section className="workspace-card mb-4" aria-label="Publishing requirements">
      <h3 className="text-sm font-semibold mb-3">Publishing Checklist</h3>
      <div className="space-y-2">
        {requirements.map((req, i) => (
          <div key={i} className={`flex items-center gap-2 text-sm ${req.met ? 'text-emerald-700' : 'text-slate-600'}`}>
            {req.met ? <CheckCircle size={16} /> : <XCircle size={16} />}
            {req.label}
          </div>
        ))}
      </div>
      {stylists && <p className="mt-3 text-xs text-slate-600">Before first publication, configure an active location, assign every bookable service to real professionals and save their working hours under Team / Staff availability by location. The server verifies these settings when you publish.</p>}
      {!allMet && (
        <p className="mt-3 text-xs text-amber-700">
          Complete all steps to enable the Publish button.
        </p>
      )}
    </section>
  );
}
