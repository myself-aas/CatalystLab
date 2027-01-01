/**
 * Regenerates the server prompt spec for the CatalystLab OpenUI library
 * (`npm run genui:openui-spec`). The browser renders with the library in
 * src/pages/studio/genui/openuiLibrary.tsx; a future live-model route
 * builds its system prompt from this spec via `generateSystemPrompt`, so
 * the two can never drift. Run whenever the library changes.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { openUiLibrary } from '../src/pages/studio/genui/openuiLibrary';

const out = path.join(process.cwd(), 'src/agents/openui.spec.json');
writeFileSync(out, `${JSON.stringify(openUiLibrary.toSpec(), null, 2)}\n`);
console.log(`wrote ${out}`);
