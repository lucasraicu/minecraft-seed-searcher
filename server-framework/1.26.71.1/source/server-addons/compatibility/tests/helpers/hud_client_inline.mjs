// Inject the real shared action-bar client into VM harnesses that strip a pack
// script's imports. Prepend hudClientPrelude() to the stripped source: the client then
// runs against the sandbox's own `system`, exactly as the pack would.
import { readFileSync } from 'node:fs';

const CLIENT = new URL('../../shared/hud-notice-client.js', import.meta.url);
const EXPORTS = ['installHudNoticeClient', 'showSharedHudNotice', 'clearSharedHudNotice'];

export function hudClientPrelude() {
    const body = readFileSync(CLIENT, 'utf8')
        .replace(/^import .*;\r?$/gm, '')
        .replace(/^export /gm, '');
    return `const { ${EXPORTS.join(', ')} } = (() => {\n${body}\nreturn { ${EXPORTS.join(', ')} };\n})();\n`;
}
