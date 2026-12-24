import { REACT_STARTER_FILES, type LabFiles } from './labTemplates';
import type { FrameworkAdapter, LabFramework } from './labTypes';

export const FRAMEWORK_ADAPTERS: Record<LabFramework, FrameworkAdapter> = {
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

export function starterFilesFor(framework: LabFramework): LabFiles | null {
  const adapter = FRAMEWORK_ADAPTERS[framework];
  if (adapter.status !== 'ready' || !adapter.createStarterFiles) return null;
  return adapter.createStarterFiles();
}
