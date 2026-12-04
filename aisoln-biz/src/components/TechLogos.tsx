import type { ReactNode } from 'react';

export function OmniVoiceMark({ className = 'w-9 h-9' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="36" height="36" rx="10" fill="#0062FF" />
      <rect x="9" y="15" width="3" height="6" rx="1.5" fill="#FFFFFF" />
      <rect x="14" y="10" width="3" height="16" rx="1.5" fill="#09DD98" />
      <rect x="19" y="12" width="3" height="12" rx="1.5" fill="#FFFFFF" />
      <rect x="24" y="15" width="3" height="6" rx="1.5" fill="#FFBD59" />
    </svg>
  );
}

export function WeddingFinderMark({ className = 'w-9 h-9' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="36" height="36" rx="10" fill="#09DD98" />
      <path
        d="M10 13V10H13M23 10H26V13M26 23V26H23M13 26H10V23"
        stroke="#06283D"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="18" cy="16" r="3.2" fill="#06283D" />
      <path
        d="M13 23.2C14.2 21 16 20 18 20C20 20 21.8 21 23 23.2"
        stroke="#06283D"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function TechLogo({ name }: { name: string }) {
  const icon = TECH_LOGO_MAP[name];
  if (icon) {
    return <span className="w-7 h-7 flex items-center justify-center shrink-0">{icon}</span>;
  }

  const monogram = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase();

  return (
    <span className="w-7 h-7 rounded-md bg-brand text-white font-mono caption-3 flex items-center justify-center shrink-0">
      {monogram}
    </span>
  );
}

const TECH_LOGO_MAP: Record<string, ReactNode> = {
  'OpenAI & Gemini': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <circle cx="14" cy="14" r="12" fill="#10A37F" fillOpacity="0.18" />
      <path
        d="M14 4L16.6 11.4L24 14L16.6 16.6L14 24L11.4 16.6L4 14L11.4 11.4L14 4Z"
        fill="#09DD98"
      />
    </svg>
  ),
  LangGraph: (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <circle cx="7" cy="14" r="3" fill="#09DD98" />
      <circle cx="21" cy="8" r="3" fill="#38BDF8" />
      <circle cx="21" cy="20" r="3" fill="#FFBD59" />
      <path d="M10 13L18 9M10 15L18 19M21 11V17" stroke="#E2E8F0" strokeWidth="1.8" />
    </svg>
  ),
  'RAG Pipelines': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <rect x="4" y="5" width="9" height="7" rx="2" fill="#38BDF8" />
      <rect x="4" y="16" width="9" height="7" rx="2" fill="#09DD98" />
      <rect x="17" y="10" width="7" height="8" rx="2" fill="#FFBD59" />
      <path d="M13 8.5H17M13 19.5H17" stroke="#E2E8F0" strokeWidth="1.6" />
    </svg>
  ),
  'Voice & ASR': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <rect x="4" y="11" width="3" height="6" rx="1.5" fill="#38BDF8" />
      <rect x="9.5" y="7" width="3" height="14" rx="1.5" fill="#09DD98" />
      <rect x="15" y="5" width="3" height="18" rx="1.5" fill="#FFFFFF" />
      <rect x="20.5" y="9" width="3" height="10" rx="1.5" fill="#FFBD59" />
    </svg>
  ),
  'Face Embeddings': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <path
        d="M5 9V6H8M20 6H23V9M23 19V22H20M8 22H5V19"
        stroke="#09DD98"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="14" cy="12" r="3" fill="#38BDF8" />
      <path d="M9.5 19C10.7 16.8 12.2 16 14 16C15.8 16 17.3 16.8 18.5 19" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  ),
  'Guardrails & Evals': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <path
        d="M14 4L22 7.5V13.5C22 18.7 18.6 22.8 14 24.5C9.4 22.8 6 18.7 6 13.5V7.5L14 4Z"
        fill="#0062FF"
        stroke="#38BDF8"
        strokeWidth="1.5"
      />
      <path d="M10.5 14L13 16.5L18 11.5" stroke="#09DD98" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  'React 19': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <circle cx="14" cy="14" r="2.4" fill="#61DAFB" />
      <ellipse cx="14" cy="14" rx="10.5" ry="4.2" stroke="#61DAFB" strokeWidth="1.5" />
      <ellipse cx="14" cy="14" rx="10.5" ry="4.2" transform="rotate(60 14 14)" stroke="#61DAFB" strokeWidth="1.5" />
      <ellipse cx="14" cy="14" rx="10.5" ry="4.2" transform="rotate(120 14 14)" stroke="#61DAFB" strokeWidth="1.5" />
    </svg>
  ),
  'Next.js': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <circle cx="14" cy="14" r="11" fill="#0F172A" stroke="#E2E8F0" strokeWidth="1.4" />
      <path d="M10 19V9L19.5 21.5M18 9V15" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  TypeScript: (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <rect x="3" y="3" width="22" height="22" rx="4" fill="#3178C6" />
      <path d="M8.5 13H15M11.75 13V21M16.5 20C17.2 20.6 18.2 20.9 19.2 20.9C20.5 20.9 21.3 20.2 21.3 19.2C21.3 18.2 20.5 17.7 19 17.2C17.6 16.7 16.7 16.1 16.7 14.8C16.7 13.5 17.8 12.6 19.4 12.6C20.3 12.6 21 12.8 21.5 13.1" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  ),
  'Tailwind CSS': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <path
        d="M8.5 12C9.5 8.8 11.7 7.5 14.5 7.5C18.2 7.5 19.2 10.2 21 10.7C22.2 11 23.3 10.5 24 9.5C23 12.7 20.8 14 18 14C14.3 14 13.3 11.3 11.5 10.8C10.3 10.5 9.2 11 8.5 12ZM4 18C5 14.8 7.2 13.5 10 13.5C13.7 13.5 14.7 16.2 16.5 16.7C17.7 17 18.8 16.5 19.5 15.5C18.5 18.7 16.3 20 13.5 20C9.8 20 8.8 17.3 7 16.8C5.8 16.5 4.7 17 4 18Z"
        fill="#38BDF8"
      />
    </svg>
  ),
  Motion: (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <rect x="3" y="3" width="22" height="22" rx="5" fill="#FFBD59" />
      <path d="M7 9L12 19L15.5 12L19 19L22 9" stroke="#06283D" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  WebRTC: (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <circle cx="14" cy="14" r="4" fill="#FFFFFF" />
      <circle cx="14" cy="6" r="3" fill="#EF4444" />
      <circle cx="7" cy="18" r="3" fill="#09DD98" />
      <circle cx="21" cy="18" r="3" fill="#38BDF8" />
    </svg>
  ),
  'Python & FastAPI': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <path d="M14 4C9.5 4 9.8 6 9.8 6V9H14.5V10H8C6 10 4.5 11.4 4.5 14C4.5 16.6 5.8 18 7.8 18H9.5V15.5C9.5 13.6 11 12.2 13 12.2H17C18.3 12.2 19.2 11.2 19.2 10V6.5C19.2 4.8 17.5 4 14 4Z" fill="#3776AB" />
      <path d="M14 24C18.5 24 18.2 22 18.2 22V19H13.5V18H20C22 18 23.5 16.6 23.5 14C23.5 11.4 22.2 10 20.2 10H18.5V12.5C18.5 14.4 17 15.8 15 15.8H11C9.7 15.8 8.8 16.8 8.8 18V21.5C8.8 23.2 10.5 24 14 24Z" fill="#FFD43B" />
    </svg>
  ),
  'Node.js & Express': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <path d="M14 3.5L23 8.7V19.3L14 24.5L5 19.3V8.7L14 3.5Z" fill="#539E43" />
      <text x="14" y="17" textAnchor="middle" fill="#FFFFFF" fontSize="9" fontWeight="700" fontFamily="Geist Mono, monospace">
        JS
      </text>
    </svg>
  ),
  'Webhooks & Queues': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <circle cx="8" cy="19" r="3" stroke="#09DD98" strokeWidth="2" />
      <circle cx="20" cy="19" r="3" stroke="#38BDF8" strokeWidth="2" />
      <circle cx="14" cy="8" r="3" stroke="#FFBD59" strokeWidth="2" />
      <path d="M12.5 10.5L9.5 16.5M15.5 10.5L18.5 16.5" stroke="#FFFFFF" strokeWidth="1.6" />
    </svg>
  ),
  'GraphQL & REST': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <polygon points="14,4 22.5,9 22.5,19 14,24 5.5,19 5.5,9" stroke="#E535AB" strokeWidth="1.8" fill="none" />
      <polygon points="14,5 21.5,19 6.5,19" stroke="#E535AB" strokeWidth="1.4" fill="none" />
      <circle cx="14" cy="4.5" r="2" fill="#E535AB" />
    </svg>
  ),
  'Twilio & Telephony': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <circle cx="14" cy="14" r="10.5" stroke="#F22F46" strokeWidth="2.2" />
      <circle cx="11" cy="11" r="1.8" fill="#F22F46" />
      <circle cx="17" cy="11" r="1.8" fill="#F22F46" />
      <circle cx="11" cy="17" r="1.8" fill="#F22F46" />
      <circle cx="17" cy="17" r="1.8" fill="#F22F46" />
    </svg>
  ),
  'Stripe & Billing': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <rect x="4" y="4" width="20" height="20" rx="5" fill="#635BFF" />
      <path d="M16.5 10.7C15.5 10.2 14.2 10 13.3 10.4C12.2 10.9 12.1 12.1 13.7 12.7C15.8 13.5 17.2 14.5 17 16.5C16.8 18.6 15 19.6 12.8 19.4C11.7 19.3 10.7 18.9 10 18.4" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  ),
  'React Native': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <circle cx="14" cy="14" r="2.3" fill="#61DAFB" />
      <ellipse cx="14" cy="14" rx="10" ry="4" stroke="#61DAFB" strokeWidth="1.5" />
      <ellipse cx="14" cy="14" rx="10" ry="4" transform="rotate(60 14 14)" stroke="#61DAFB" strokeWidth="1.5" />
      <ellipse cx="14" cy="14" rx="10" ry="4" transform="rotate(120 14 14)" stroke="#61DAFB" strokeWidth="1.5" />
    </svg>
  ),
  Flutter: (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <path d="M15.5 4L6.5 13L9.3 15.8L21 4H15.5Z" fill="#54C5F8" />
      <path d="M15.5 14L10.7 18.8L15.5 23.6H21L16.2 18.8L21 14H15.5Z" fill="#01579B" />
      <path d="M10.7 18.8L13.5 21.6L16.2 18.8L13.5 16L10.7 18.8Z" fill="#29B6F6" />
    </svg>
  ),
  Expo: (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <path d="M14 5L5.5 21.5H9L14 12L19 21.5H22.5L14 5Z" fill="#FFFFFF" />
    </svg>
  ),
  'Camera & Media': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <rect x="4" y="8" width="20" height="14" rx="4" fill="#0062FF" />
      <path d="M9.5 8L11 5.5H17L18.5 8" stroke="#38BDF8" strokeWidth="1.8" strokeLinejoin="round" />
      <circle cx="14" cy="15" r="4" fill="#09DD98" stroke="#FFFFFF" strokeWidth="1.6" />
    </svg>
  ),
  'Push Alerts': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <path d="M14 5C10.5 5 8 7.6 8 11V16L6 18.5V20H22V18.5L20 16V11C20 7.6 17.5 5 14 5Z" fill="#FFBD59" />
      <circle cx="14" cy="22.5" r="2" fill="#09DD98" />
    </svg>
  ),
  'Offline Sync': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <path d="M7 11.5C8.8 8.3 12.6 6.8 16.2 7.5C19.3 8.1 21.6 10.6 22 13.7" stroke="#09DD98" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M21 16.5C19.2 19.7 15.4 21.2 11.8 20.5C8.7 19.9 6.4 17.4 6 14.3" stroke="#38BDF8" strokeWidth="2.2" strokeLinecap="round" />
      <polygon points="22.5,14.5 19.5,12 24,11" fill="#09DD98" />
      <polygon points="5.5,13.5 8.5,16 4,17" fill="#38BDF8" />
    </svg>
  ),
  'Pytest & Vitest': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <rect x="4" y="4" width="9" height="9" rx="2" fill="#009FE3" />
      <rect x="15" y="4" width="9" height="9" rx="2" fill="#6E9F18" />
      <rect x="4" y="15" width="9" height="9" rx="2" fill="#FCC72B" />
      <path d="M16.5 19.5L18.8 21.8L23 17" stroke="#09DD98" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  Observability: (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <rect x="4" y="5" width="20" height="18" rx="4" fill="#0F172A" stroke="#38BDF8" strokeWidth="1.5" />
      <path d="M7 16H10.5L12.5 10.5L15.5 18.5L17.5 14H21" stroke="#09DD98" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  'AWS & GCP': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <path d="M8.5 18H20C22.2 18 24 16.3 24 14.2C24 12.2 22.5 10.6 20.5 10.4C19.8 7.6 17.3 5.6 14.3 5.6C11 5.6 8.3 8 7.9 11.2C5.7 11.6 4 13.4 4 15.6C4 17 5.1 18 6.6 18H8.5Z" fill="#FF9900" />
      <path d="M8 21.5C11.5 23.2 16.5 23.2 20 21" stroke="#38BDF8" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  ),
  Docker: (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <rect x="6" y="11" width="3.5" height="3" fill="#2496ED" />
      <rect x="10.5" y="11" width="3.5" height="3" fill="#2496ED" />
      <rect x="15" y="11" width="3.5" height="3" fill="#2496ED" />
      <rect x="10.5" y="7" width="3.5" height="3" fill="#2496ED" />
      <rect x="15" y="7" width="3.5" height="3" fill="#2496ED" />
      <path d="M4 15.5H22.5C22.5 15.5 24 13 25 13C25.5 15.5 23.5 20.5 16 21C8 21.5 4.5 18 4 15.5Z" fill="#2496ED" />
    </svg>
  ),
  'GitHub Actions': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <circle cx="14" cy="14" r="10" fill="#2088FF" fillOpacity="0.2" stroke="#2088FF" strokeWidth="1.6" />
      <polygon points="12,9.5 19.5,14 12,18.5" fill="#38BDF8" />
    </svg>
  ),
  Playwright: (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <path d="M5 8C5 6.5 11 5.5 13.5 7.5V16C13.5 19 9.5 21 6.5 19.5C5 18.5 5 12 5 8Z" fill="#2EAD33" />
      <path d="M23 10C23 8.5 17 7.5 14.5 9.5V18C14.5 21 18.5 23 21.5 21.5C23 20.5 23 14 23 10Z" fill="#D65348" />
    </svg>
  ),
  PostgreSQL: (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <circle cx="14" cy="13" r="8" fill="#336791" />
      <circle cx="11.5" cy="11.5" r="1.3" fill="#FFFFFF" />
      <circle cx="16.5" cy="11.5" r="1.3" fill="#FFFFFF" />
      <path d="M14 14V22C14 23 16 23.5 16.5 22" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
    </svg>
  ),
  pgvector: (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <circle cx="8" cy="9" r="2.5" fill="#38BDF8" />
      <circle cx="20" cy="9" r="2.5" fill="#09DD98" />
      <circle cx="14" cy="20" r="2.5" fill="#FFBD59" />
      <path d="M10 10L18 10M9 11L13 18M19 11L15 18" stroke="#FFFFFF" strokeWidth="1.5" />
    </svg>
  ),
  Redis: (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <polygon points="14,5 23,10 14,15 5,10" fill="#DC382D" />
      <path d="M5 14L14 19L23 14" stroke="#DC382D" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M5 18L14 23L23 18" stroke="#F87171" strokeWidth="2.2" strokeLinejoin="round" />
    </svg>
  ),
  Supabase: (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <path d="M15.8 23.2C15.1 24 13.7 23.5 13.7 22.4V15.5H21.2C22.4 15.5 23 16.9 22.2 17.8L15.8 23.2Z" fill="#3ECF8E" />
      <path d="M12.2 4.8C12.9 4 14.3 4.5 14.3 5.6V12.5H6.8C5.6 12.5 5 11.1 5.8 10.2L12.2 4.8Z" fill="#3ECF8E" fillOpacity="0.7" />
    </svg>
  ),
  'S3 Object Storage': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <path d="M7 7H21L19 22H9L7 7Z" fill="#569A31" />
      <ellipse cx="14" cy="7" rx="7" ry="2.2" fill="#7AA116" />
    </svg>
  ),
  'Prisma & SQLAlchemy': (
    <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7" aria-hidden="true">
      <path d="M13.5 4.5L5.5 18.5L13.5 23.5L22.5 19.5L13.5 4.5Z" stroke="#FFFFFF" strokeWidth="1.8" fill="#1E293B" />
      <path d="M13.5 4.5V23.5" stroke="#38BDF8" strokeWidth="1.6" />
    </svg>
  ),
};
