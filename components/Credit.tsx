import { DEVELOPER, INSTAGRAM, INSTAGRAM_HANDLE, INSTAGRAM_ICON, LINKEDIN, LINKEDIN_ICON } from "@/lib/credit";

const Glyph = ({ svg }: { svg: string }) => <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden dangerouslySetInnerHTML={{ __html: svg }} />;

/** "Developed by Rohit Kumar", with his Instagram (and LinkedIn). */
export default function Credit({ className = "" }: { className?: string }) {
  const link = "flex items-center gap-1.5 rounded-full px-2 py-1 text-white/60 transition-colors hover:bg-white/10 hover:text-white";
  return (
    <div className={`flex flex-wrap items-center gap-x-1 gap-y-1 text-[12px] text-white/45 ${className}`}>
      <span>
        Developed by <span className="font-semibold text-white/75">{DEVELOPER}</span>
      </span>
      <a href={INSTAGRAM} target="_blank" rel="noopener noreferrer" className={link} aria-label={`${DEVELOPER} on Instagram`}>
        <Glyph svg={INSTAGRAM_ICON} />@{INSTAGRAM_HANDLE}
      </a>
      {LINKEDIN && (
        <a href={LINKEDIN} target="_blank" rel="noopener noreferrer" className={link} aria-label={`${DEVELOPER} on LinkedIn`}>
          <Glyph svg={LINKEDIN_ICON} />
          LinkedIn
        </a>
      )}
    </div>
  );
}
