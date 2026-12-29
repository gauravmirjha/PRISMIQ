import Link from "next/link";
import type { ReactNode } from "react";
import { NavLink } from "@/components/nav-link";
import { signOutAction } from "@/lib/actions";
import { requireUser } from "@/lib/auth";

export default async function StudioLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  return (
    <>
      <a href="#main" className="button absolute left-3 top-3 z-10 -translate-y-24 bg-sheet focus:translate-y-0">Skip to content</a>
      <header className="bg-sheet">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-x-7 px-5 sm:px-8">
          <Link href="/" className="py-3 text-lg font-[720] [font-stretch:125%]">PRISMIQ</Link>
          <nav aria-label="Main" className="order-last flex w-full gap-x-5 sm:order-none sm:gap-x-6 sm:w-auto">
            <NavLink href="/" exact>Projects</NavLink>
            <NavLink href="/library">Library</NavLink>
            <NavLink href="/guide">Guide</NavLink>
            <NavLink href="/agents">Agents</NavLink>
            <NavLink href="/settings">Settings</NavLink>
          </nav>
          <form action={signOutAction} className="ml-auto flex items-center gap-4">
            <span className="hidden text-graphite sm:inline">{user.displayName}</span>
            <button className="link min-h-11">Sign out</button>
          </form>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-[1360px] px-5 pb-24 pt-9 sm:px-8">{children}</main>
    </>
  );
}
