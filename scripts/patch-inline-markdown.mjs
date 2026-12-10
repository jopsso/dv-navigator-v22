import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const layoutPath = resolve(process.cwd(), 'app/layout.tsx');
const rendererPath = resolve(process.cwd(), 'src/components/InlineMarkdownRenderer.tsx');
if (!existsSync(layoutPath) || !existsSync(rendererPath)) {
  throw new Error('Inline Markdown renderer component is missing after source restore.');
}
const layout = readFileSync(layoutPath, 'utf8');
if (!layout.includes('InlineMarkdownRenderer')) {
  throw new Error('app/layout.tsx must mount the post-hydration InlineMarkdownRenderer component.');
}
if (layout.includes('dvn-inline-markdown-renderer') || layout.includes('dangerouslySetInnerHTML')) {
  throw new Error('Pre-hydration inline Markdown scripts are not allowed.');
}
console.log('Verified post-hydration Inline Markdown renderer.');
