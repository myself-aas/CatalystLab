import type { ProjectFiles } from './workspaceTemplates';

export type ProjectFramework = 'react-vite' | 'nextjs' | 'angular';

export interface FrameworkAdapter {
  framework: ProjectFramework;
  label: string;
  status: 'ready' | 'planned';
  previewTemplate?: 'react';
  createStarterFiles?: () => ProjectFiles;
}

export interface WorkspaceProjectSummary {
  id: string;
  name: string;
  framework: ProjectFramework;
  revision: number;
  updatedAt: string;
}

export interface WorkspaceProject extends WorkspaceProjectSummary {
  files: ProjectFiles;
  createdAt: string;
}
