import { LAB_STARTER_TEMPLATES, starterFilesForTemplate, type LabStarterTemplateId } from './labStarterTemplates';
import type { LabProject } from './labTypes';
import type { LabFiles } from './labTemplates';
import { labFetcher, labMutation } from './labApi';

export const LAB_GALLERY = LAB_STARTER_TEMPLATES.map((template) => ({
  id: template.id,
  title: template.title,
  description: template.description,
  brief: template.brief,
})) as Array<{ id: LabStarterTemplateId; title: string; description: string; brief: string }>;

export function galleryStarterFiles(templateId: LabStarterTemplateId): LabFiles {
  return starterFilesForTemplate(templateId);
}

export function createRemixSnapshot(project: LabProject, id: string): LabProject {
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

export async function remixProject(projectId: string, templateId?: LabStarterTemplateId): Promise<LabProject> {
  const source = await labFetcher<{ project: LabProject }>(`/api/workspace/projects/${encodeURIComponent(projectId)}`);
  const original = source.project;
  const files = templateId ? galleryStarterFiles(templateId) : structuredClone(original.files);
  const created = await labMutation<{ project: LabProject }>('/api/workspace/projects', 'POST', {
    name: `Remix of ${original.name}`.slice(0, 80),
    framework: 'react-vite',
    files,
  });
  return created.project;
}
