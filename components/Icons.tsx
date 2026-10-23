type P = { className?: string };
const base = "h-5 w-5";

export const PlayIcon = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}><path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11.04-6.86a1 1 0 0 0 0-1.72L9.5 4.28A1 1 0 0 0 8 5.14Z" /></svg>
);
export const PauseIcon = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}><rect x="6" y="4.5" width="4" height="15" rx="1.2" /><rect x="14" y="4.5" width="4" height="15" rx="1.2" /></svg>
);
export const NextIcon = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}><path d="M4 6.2v11.6a1 1 0 0 0 1.53.85L13 13.5v4.3a1 1 0 0 0 1.53.85l8-5.8a1 1 0 0 0 0-1.7l-8-5.8A1 1 0 0 0 13 6.2v4.3L5.53 5.35A1 1 0 0 0 4 6.2Z" /></svg>
);
export const PrevIcon = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} rotate-180`}><path d="M4 6.2v11.6a1 1 0 0 0 1.53.85L13 13.5v4.3a1 1 0 0 0 1.53.85l8-5.8a1 1 0 0 0 0-1.7l-8-5.8A1 1 0 0 0 13 6.2v4.3L5.53 5.35A1 1 0 0 0 4 6.2Z" /></svg>
);
export const VolumeIcon = ({ className = base, muted }: P & { muted?: boolean }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className={className}>
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
    {muted ? <path d="m16 9 5 6m0-6-5 6" /> : <><path d="M15.5 9a4 4 0 0 1 0 6" /><path d="M18 6.5a7.5 7.5 0 0 1 0 11" /></>}
  </svg>
);
export const BackIcon = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}><path d="m15 18-6-6 6-6" /></svg>
);
export const CheckIcon = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={className}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
);
export const AlertIcon = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={className}><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.5v.01" /></svg>
);
export const Spinner = ({ className = "h-4 w-4" }: P) => (
  <svg viewBox="0 0 24 24" className={`${className} animate-spin`} fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".2" strokeWidth="3" /><path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>
);
export const SpotifyLogo = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.59 14.42a.62.62 0 0 1-.86.21c-2.35-1.44-5.3-1.76-8.79-.96a.62.62 0 1 1-.28-1.22c3.81-.87 7.08-.5 9.72 1.11.3.18.39.56.21.86Zm1.22-2.73a.78.78 0 0 1-1.07.26c-2.69-1.65-6.79-2.13-9.97-1.17a.78.78 0 0 1-.45-1.5c3.63-1.1 8.15-.57 11.24 1.33.37.23.48.71.25 1.08Zm.1-2.83C14.69 8.95 9.37 8.77 6.3 9.7a.94.94 0 1 1-.54-1.8c3.53-1.07 9.4-.86 13.1 1.33a.94.94 0 0 1-.95 1.63Z" /></svg>
);
export const AppleMusicLogo = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}><path d="M18.5 3.1 9.3 5a1 1 0 0 0-.8 1v9.4a3 3 0 1 0 1.8 2.75V9.6l7.4-1.5v5.3a3 3 0 1 0 1.8 2.75V4.08a1 1 0 0 0-1-.98Z" /></svg>
);
export const HomeIcon = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}><path d="M11.3 2.7a1 1 0 0 1 1.4 0l8.6 8.2c.6.6.2 1.6-.7 1.6H19v7.3a1.7 1.7 0 0 1-1.7 1.7h-3.1v-5.4a1 1 0 0 0-1-1h-2.4a1 1 0 0 0-1 1v5.4H6.7A1.7 1.7 0 0 1 5 19.8v-7.3H3.4c-.9 0-1.3-1-.7-1.6z" /></svg>
);
export const LibraryIcon = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}><rect x="3" y="3" width="3.2" height="18" rx="1.2" /><rect x="8.2" y="3" width="3.2" height="18" rx="1.2" /><path d="m14.3 4.4 1.6-.4a1.2 1.2 0 0 1 1.4.9l3.6 14.3a1.2 1.2 0 0 1-.9 1.4l-1.6.4a1.2 1.2 0 0 1-1.4-.9L13.4 5.8a1.2 1.2 0 0 1 .9-1.4Z" /></svg>
);
export const SearchIcon = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" className={className}><circle cx="10.5" cy="10.5" r="6.5" /><path d="m20 20-4.6-4.6" /></svg>
);
export const ChevronRight = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={className}><path d="m9 5 7 7-7 7" /></svg>
);
export const ChevronDown = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className={className}><path d="m5 9 7 7 7-7" /></svg>
);
export const PhoneIcon = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={className}><rect x="6" y="2" width="12" height="20" rx="3" /><path d="M11 18h2" /></svg>
);
export const HeartIcon = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}><path d="M12 20.7s-8.5-5-8.5-11.1A4.9 4.9 0 0 1 12 6.4a4.9 4.9 0 0 1 8.5 3.2c0 6.1-8.5 11.1-8.5 11.1Z" /></svg>
);
export const ClockIcon = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" className={className}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></svg>
);
export const PlaylistIcon = ({ className = base }: P) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" className={className}><path d="M4 6h11M4 11h11M4 16h7" /><path d="M19 5v10.5" /><circle cx="17" cy="16" r="2.2" fill="currentColor" /></svg>
);
