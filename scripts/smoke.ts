/**
 * Opens the dev server in an isolated Google Chrome (own profile, headless) and loads a video,
 * reporting console errors and saving a screenshot. Requires `npm run dev` on port 5190.
 *   npx tsx scripts/smoke.ts <absolute video path> <out.png> [actions…]
 */
import { chromium } from 'playwright-core';

const [video, out, ...actions] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 860 }, locale: process.env.LOCALE ?? 'fr-FR' });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning' || m.text().startsWith('[gimbalo]')) console.log(`[${m.type()}]`, m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const started = Date.now();
await page.goto(`http://localhost:5190/?src=/@fs${video}`);
await page.waitForSelector('.topbar', { timeout: 60_000 });
console.log('opened in', Date.now() - started, 'ms');
await page.waitForTimeout(2500);
for (const action of actions) {
  const i = action.indexOf(':');
  const kind = i < 0 ? action : action.slice(0, i), arg = i < 0 ? '' : action.slice(i + 1);
  if (kind === 'key') await page.keyboard.press(arg!);
  if (kind === 'wait') await page.waitForTimeout(Number(arg));
  if (kind === 'waitfor') { const t0 = Date.now(); await page.waitForSelector(arg!, { timeout: 600_000 }); console.log('waited', Date.now() - t0, 'ms for', arg); }
  if (kind === 'click') await page.click(arg!);
  if (kind === 'drag-out') {
    // press in the viewer, release far outside it, then move: the view must not follow anymore
    const box = (await page.locator('.viewer canvas').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2, { steps: 5 });
    await page.mouse.move(box.x + box.width + 200, box.y + box.height + 120, { steps: 5 });
    await page.mouse.up();
    const yaw = await page.innerText('.g-values');
    await page.mouse.move(box.x + 100, box.y + 100, { steps: 5 });
    console.log('drag-out:', yaw.replace(/\s+/g, ' '), '->', (await page.innerText('.g-values')).replace(/\s+/g, ' '), (await page.locator('canvas.dragging').count()) ? 'STILL DRAGGING' : 'released');
  }
  if (kind === 'eval') console.log('eval:', await page.evaluate(arg!));
  if (kind === 'text') console.log('text:', (await page.innerText(arg!)).replace(/\s+/g, ' '));
  if (kind === 'opfs-export') {
    // Streams to disk through the File System Access path, using the origin private file system.
    await page.evaluate(() => {
      (window as unknown as { showSaveFilePicker: () => Promise<FileSystemFileHandle> }).showSaveFilePicker = async () =>
        (await navigator.storage.getDirectory()).getFileHandle('export.mp4', { create: true });
    });
    const t0 = Date.now();
    await page.click('.dialog .actions .primary');
    const seen: string[] = [];
    const poll = setInterval(async () => { seen.push(await page.locator('.dialog .progress span').innerText().catch(() => '—')); }, 250);
    await page.waitForSelector('.dialog .status', { timeout: 600_000 });
    clearInterval(poll);
    console.log('progress samples:', seen.map((s) => s.split(' ')[0]).join(' '));
    console.log('status:', await page.innerText('.dialog .status'), 'in', Date.now() - t0, 'ms');
    const bytes = await page.evaluate(async () => {
      const file = await (await (await navigator.storage.getDirectory()).getFileHandle('export.mp4')).getFile();
      return Array.from(new Uint8Array(await file.arrayBuffer()));
    });
    const { writeFileSync } = await import('node:fs');
    writeFileSync(arg!, new Uint8Array(bytes));
  }
  if (kind === 'drop') {
    // simulates dragging a file from the Finder onto the viewer, then dropping it
    const overlay = await page.evaluate(async (url) => {
      const blob = await (await fetch(url)).blob();
      const dt = new DataTransfer();
      dt.items.add(new File([blob], url.split('/').pop()!, { type: 'video/mp4' }));
      const target = document.querySelector('.viewer canvas')!;
      target.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }));
      target.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 100));
      const shown = document.querySelector('.drop-overlay')?.textContent ?? 'no overlay';
      target.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
      return shown;
    }, `/@fs${arg}`);
    console.log('overlay:', overlay);
    await page.waitForTimeout(2500);
    console.log('after drop:', (await page.innerText('.topbar .file')), '| overlay gone:', (await page.locator('.drop-overlay').count()) === 0);
  }
  if (kind === 'progress-export') {
    // starts an export (download path) and samples the progress bar while it runs
    await page.evaluate(() => { delete (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
    const pending = page.waitForEvent('download', { timeout: 600_000 });
    await page.click('.dialog .actions .primary');
    const seen: string[] = [];
    const poll = setInterval(async () => {
      const text = await page.evaluate(() => {
        const fill = document.querySelector('.dialog .progress .bar div') as HTMLElement | null;
        const label = document.querySelector('.dialog .progress span')?.textContent?.split(' ')[0];
        return fill ? `${label}→${Math.round(fill.getBoundingClientRect().width / fill.parentElement!.getBoundingClientRect().width * 100)}` : '—';
      }).catch(() => '—');
      seen.push(text);
    }, 150);
    await pending;
    clearInterval(poll);
    console.log('progress samples:', seen.join(' | '));
  }
  if (kind === 'download') {
    // arg = output path; the export button must be clicked by the next action
    const pending = page.waitForEvent('download', { timeout: 600_000 });
    const t0 = Date.now();
    await page.evaluate(() => { delete (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
    await page.click('.dialog .actions .primary');
    const download = await pending;
    await download.saveAs(arg!);
    console.log('exported', arg, 'in', Date.now() - t0, 'ms');
  }
}
console.log('topbar:', (await page.innerText('.topbar')).replace(/\s+/g, ' '));
await page.screenshot({ path: out });
await browser.close();
