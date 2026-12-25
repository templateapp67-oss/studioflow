import { ROGENTARA_SOCIAL_LINKS } from '../../../lib/companyIdentity';

export function RogentaraSocialLinks({ className = '' }: { className?: string }) {
  return (
    <nav aria-label="Rogentara social media" className={className}>
      <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        {ROGENTARA_SOCIAL_LINKS.map((profile) => (
          <li key={profile.label}>
            <a href={profile.href} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">
              {profile.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
