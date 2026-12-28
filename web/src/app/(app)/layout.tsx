import { Nav } from "@/components/nav";

/**
 * Shell for every page except the hero.
 *
 * A route group, so URLs are unchanged: the hero at "/" needs the full
 * viewport with no sidebar, and every other page needs the sidebar.
 */
export default function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <Nav />
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
