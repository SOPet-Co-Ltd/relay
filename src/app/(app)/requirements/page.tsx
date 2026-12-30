import { redirect } from "next/navigation";
import { getDefaultProject } from "@/lib/workspace";

export default async function RequirementsIndexPage() {
  const project = await getDefaultProject();
  redirect(`/projects/${project.id}/phases?tab=requirements`);
}
