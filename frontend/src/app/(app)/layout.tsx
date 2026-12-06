import { AmbientCurves } from "@/components/AmbientCurves";
import { AuthGate } from "@/components/AuthGate";
import { NewProjectDialog } from "@/components/NewProject";
import { TopNav } from "@/components/TopNav";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGate><div className="relative min-h-screen overflow-x-clip">
      <AmbientCurves />
      <TopNav />
      <main id="main" className="relative z-10 mx-auto max-w-[1640px] px-4 pb-7 pt-5 md:px-6">{children}</main>
      <NewProjectDialog />
    </div></AuthGate>
  );
}
