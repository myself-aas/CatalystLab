/**
 * Category is a label derived from capability flags, not an independent field. A template's category must equal
 * categoryFromCapabilities(its capabilities); a test checks every manifest. Order matters: the most demanding
 * capability names the category.
 */
import { type Category } from './classify';

export function categoryFromCapabilities(capabilities: Record<string, boolean | number>): Category {
  if (capabilities.needsDb === true) return 'data_app';
  if (capabilities.needsAuth === true) return 'gated';
  if (typeof capabilities.cacheTtl === 'number' && capabilities.cacheTtl > 0) return 'integration';
  if (capabilities.spa === true) return 'spa';
  if (capabilities.needsApi === true) return 'static_form';
  return 'static';
}
