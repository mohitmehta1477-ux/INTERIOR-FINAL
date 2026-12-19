import { Link, useRouterState } from "@tanstack/react-router";
import { SOCIAL_SECTIONS, socialSection, type SocialLevel } from "./sections";

const ICON = "size-[1.05rem] shrink-0 opacity-70 transition-opacity duration-300 group-hover:opacity-100";

/** Side-menu entries for the Social Media team: six direct links. What each page holds follows the person's level. */
export function SocialNav({ level, onNavigate }: { level: SocialLevel; onNavigate: () => void }) {
  const current = useRouterState({
    select: (state) => {
      if (state.location.pathname !== "/social-media") return "";
      const search: Record<string, unknown> = state.location.search;
      return socialSection(search["tab"], level).tab;
    },
  });
  return (
    <div className="mb-2 flex flex-col gap-0.5 border-b pb-2" role="group" aria-label="Social Media & Marketing">
      <p className="sidebar-label px-3 pt-1 pb-1.5 text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground">Social Media & Marketing</p>
      {SOCIAL_SECTIONS.map((section) => (
        <Link key={section.tab} to="/social-media" search={{ tab: section.tab }} onClick={onNavigate} title={section.label} aria-current={current === section.tab ? "page" : undefined} className={`nav-item group ${current === section.tab ? "nav-item-active" : ""}`}>
          <section.icon className={ICON} />
          <span className="sidebar-label truncate">{section.label}</span>
        </Link>
      ))}
    </div>
  );
}
