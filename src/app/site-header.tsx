import Link from "next/link";
import { logout } from "./login/actions";

const NAV = [
  { href: "/", label: "Mailboxes" },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/newsletters", label: "Newsletters" },
  { href: "/profiles", label: "Profiles" },
  { href: "/settings", label: "Settings" },
] as const;

/** Title, navigation and sign-out shared by every signed-in page. */
export function SiteHeader({ current }: { current: (typeof NAV)[number]["href"] }) {
  return (
    <header className="mb-8 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <h1 className="text-2xl font-semibold text-zinc-50">Ghost-Hub</h1>
        <nav className="flex flex-wrap gap-x-4 gap-y-2 text-sm" aria-label="Main">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={n.href === current ? "page" : undefined}
              className={n.href === current ? "font-medium text-zinc-50 underline decoration-brand decoration-2 underline-offset-8" : "text-zinc-400 transition hover:text-zinc-100"}
            >
              {n.label}
            </Link>
          ))}
        </nav>
      </div>
      <form action={logout}>
        <button className="text-sm text-zinc-400 transition hover:text-zinc-100">Sign out</button>
      </form>
    </header>
  );
}
