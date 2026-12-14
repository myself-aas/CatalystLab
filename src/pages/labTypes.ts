import type { LabFiles } from './labTemplates';

export type LabFramework = 'react-vite' | 'nextjs' | 'angular';

export interface FrameworkAdapter {
  framework: LabFramework;
  label: string;
  status: 'ready' | 'planned';
  previewTemplate?: 'react';
  createStarterFiles?: () => LabFiles;
}

export interface LabProjectSummary {
  id: string;
  name: string;
  framework: LabFramework;
  revision: number;
  updatedAt: string;
}

export interface LabProject extends LabProjectSummary {
  files: LabFiles;
  createdAt: string;
}
