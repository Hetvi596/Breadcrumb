"use client";
import { create } from "zustand";
import { persist } from "zustand/middleware";

interface WorkspaceState {
  repoId: number | null;
  setRepo: (id: number | null) => void;
  newProject: boolean;
  setNewProject: (open: boolean) => void;
  introSeen: boolean;
  setIntroSeen: () => void;
}

export const useWorkspace = create<WorkspaceState>()(
  persist(
    (set) => ({
      repoId: null,
      setRepo: (id) => set({ repoId: id }),
      newProject: false,
      setNewProject: (open) => set({ newProject: open }),
      introSeen: false,
      setIntroSeen: () => set({ introSeen: true }),
    }),
    { name: "breadcrumb-workspace", partialize: (s) => ({ repoId: s.repoId }) },
  ),
);
