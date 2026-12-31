import { REACT_STARTER_FILES, type ProjectFiles } from './workspaceTemplates';
import type { FrameworkAdapter, ProjectFramework } from './workspaceTypes';

export const FRAMEWORK_ADAPTERS: Record<ProjectFramework, FrameworkAdapter> = {
  'react-vite': {
    framework: 'react-vite',
    label: 'React (Sandpack)',
    status: 'ready',
    previewTemplate: 'react',
    createStarterFiles: () => ({ ...REACT_STARTER_FILES }),
  },
  nextjs: {
    framework: 'nextjs',
    label: 'Next.js',
    status: 'planned',
  },
  angular: {
    framework: 'angular',
    label: 'Angular',
    status: 'planned',
  },
};

export function starterFilesFor(framework: ProjectFramework): ProjectFiles | null {
  const adapter = FRAMEWORK_ADAPTERS[framework];
  if (adapter.status !== 'ready' || !adapter.createStarterFiles) return null;
  return adapter.createStarterFiles();
}
