import type { SVGProps } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CloudOff,
  Code2,
  Eye,
  EyeOff,
  FolderOpen,
  Monitor,
  MousePointer2,
  History,
  Download,
  CopyPlus,
  Network,
  PackageOpen,
  Palette,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Terminal,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';

const icons = {
  terminal: Terminal,
  arrow_forward: ArrowRight,
  arrow_back: ArrowLeft,
  add: Plus,
  cloud_off: CloudOff,
  deployed_code: PackageOpen,
  hub: Network,
  folder_open: FolderOpen,
  ads_click: MousePointer2,
  desktop_windows: Monitor,
  smartphone: Smartphone,
  palette: Palette,
  code: Code2,
  shield_lock: ShieldCheck,
  visibility: Eye,
  visibility_off: EyeOff,
  tune: SlidersHorizontal,
  delete: Trash2,
  close: X,
  history: History,
  download: Download,
  copy: CopyPlus,
} satisfies Record<string, LucideIcon>;

export type LabIconName = keyof typeof icons;

interface LabIconProps extends SVGProps<SVGSVGElement> {
  name: LabIconName;
  size?: number;
}

export function LabIcon({ name, size = 18, strokeWidth = 1.8, ...props }: LabIconProps) {
  const Icon = icons[name];
  return <Icon aria-hidden="true" size={size} strokeWidth={strokeWidth} {...props} />;
}
