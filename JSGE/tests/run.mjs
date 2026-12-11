/**
 * JSGE test runner
 *
 *   node run.mjs                         -> runs tests/test.html and prints PASS / FAIL
 *   node run.mjs exemples/cam/index.html 2000
 *                                        -> opens any page of the project (path relative to the
 *                                           folder containing JSGE), waits 2000 ms, reports console errors
 *
 * A screenshot of the page is saved to tests/shot.png.
 * Env: CHROME_PATH (default /usr/bin/google-chrome), PORT (default 8765)
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..', '..'); // folder containing JSGE (and the examples)
const engineDir = path.basename(path.resolve(here, '..'));
const port = Number(process.env.PORT || 8765);
const chromePath = process.env.CHROME_PATH || '/usr/bin/google-chrome';

const target = process.argv[2] || `${engineDir}/tests/test.html`;
const isTestPage = !process.argv[2];
const waitMs = Number(process.argv[3] || 2000);

// ES modules need to be served over HTTP
const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: projectRoot, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 800));

let failed = 0;
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
    const logs = [];
    page.on('console', m => {
        if (m.type() === 'error' || (m.type() === 'warning' && !m.text().includes('willReadFrequently')))
            logs.push(`[${m.type()}] ${m.text()}`);
    });
    page.on('response', r => { if (r.status() >= 400 && !r.url().endsWith('favicon.ico')) logs.push(`[http ${r.status()}] ${r.url()}`); });
    page.on('pageerror', e => { logs.push(`[pageerror] ${e.stack || e}`); failed++; });
    await page.goto(`http://127.0.0.1:${port}/${target.split('/').map(encodeURIComponent).join('/')}`);
    if (isTestPage) {
        await page.waitForFunction(() => window.__done === true, null, { timeout: 180000 }).catch(async (error) => {
            const last = await page.evaluate(() => window.__results?.slice(-1)[0]?.name).catch(() => null);
            throw new Error(`The suite did not end (last check: ${last ?? 'none'}): ${error.message}\n${logs.join('\n')}`);
        });
        const results = await page.evaluate(() => window.__results);
        for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : '  -> ' + r.detail}`);
        failed += results.filter(r => !r.ok).length;
        console.log(`\n${results.length - results.filter(r => !r.ok).length}/${results.length} passed`);
    } else {
        await page.waitForTimeout(waitMs);
    }
    await page.screenshot({ path: path.join(here, 'shot.png'), fullPage: true });
    // The browser requests favicon.ico by itself: that 404 is not reported by page.on('response'), filter it here
    const shown = logs.filter(l => !l.includes('Failed to load resource') || logs.some(x => x.startsWith('[http')));
    if (shown.length) console.log('\nConsole:\n' + shown.join('\n'));
} finally {
    await browser.close();
    server.kill();
}
process.exit(failed ? 1 : 0);
