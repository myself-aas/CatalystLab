import { WORKSPACE_STARTER_TEMPLATES, starterFilesForTemplate, type WorkspaceStarterTemplateId } from './workspaceStarterTemplates';
import type { WorkspaceProject } from './workspaceTypes';
import type { ProjectFiles } from './workspaceTemplates';
import { workspaceFetcher, workspaceMutation } from './workspaceApi';

export const WORKSPACE_GALLERY = WORKSPACE_STARTER_TEMPLATES.map((template) => ({
  id: template.id,
  title: template.title,
  description: template.description,
  brief: template.brief,
})) as Array<{ id: WorkspaceStarterTemplateId; title: string; description: string; brief: string }>;

export function galleryStarterFiles(templateId: WorkspaceStarterTemplateId): ProjectFiles {
  return starterFilesForTemplate(templateId);
}

export function createRemixSnapshot(project: WorkspaceProject, id: string): WorkspaceProject {
  const now = new Date().toISOString();
  return {
    id,
    name: `Remix of ${project.name}`.slice(0, 80),
    framework: project.framework,
    revision: 1,
    updatedAt: now,
    createdAt: now,
    files: structuredClone(project.files),
  };
}

export async function remixProject(projectId: string, templateId?: WorkspaceStarterTemplateId): Promise<WorkspaceProject> {
  const source = await workspaceFetcher<{ project: WorkspaceProject }>(`/api/workspace/projects/${encodeURIComponent(projectId)}`);
  const original = source.project;
  const files = templateId ? galleryStarterFiles(templateId) : structuredClone(original.files);
  const created = await workspaceMutation<{ project: WorkspaceProject }>('/api/workspace/projects', 'POST', {
    name: `Remix of ${original.name}`.slice(0, 80),
    framework: 'react-vite',
    files,
  });
  return created.project;
}
