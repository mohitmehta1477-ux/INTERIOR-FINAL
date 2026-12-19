import { Link } from "@tanstack/react-router";

/** The parts of one menu entry as tabs. One part needs no tabs. */
export function ViewTabs({ tab, current, views }: { tab: string; current: string; views: readonly { view: string; label: string }[] }) {
  if (views.length < 2) return null;
  return (
    <nav className="flex flex-wrap gap-2" aria-label="Sections of this page">
      {views.map((item) => (
        <Link key={item.view} to="/social-media" search={{ tab, sub: item.view }} resetScroll={false} aria-current={item.view === current ? "page" : undefined} className={item.view === current ? "pill pill-active" : "pill"}>
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
