"use client";

import { createContext, useContext, useEffect } from "react";
import type { ProjectNavEntry } from "@/lib/services/projects";

type SetActiveProject = (projectId: string | null) => void;

const ActiveProjectContext = createContext<SetActiveProject | null>(null);
const NavProjectsContext = createContext<{
  projects: ProjectNavEntry[];
  isAdmin: boolean;
}>({ projects: [], isAdmin: false });

export const ActiveProjectProvider = ActiveProjectContext.Provider;
export const NavProjectsProvider = NavProjectsContext.Provider;

export function useNavProjects() {
  return useContext(NavProjectsContext);
}

/** Registers the active project with AppShell for routes without `/projects/[id]`. */
export function ProjectContextSync({ projectId }: { projectId: string }) {
  const setProjectId = useContext(ActiveProjectContext);
  useEffect(() => {
    if (!setProjectId) return;
    setProjectId(projectId);
    return () => setProjectId(null);
  }, [projectId, setProjectId]);
  return null;
}
