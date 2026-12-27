// Renders promo/index.html to an MP4, one exact frame at a time.
// Usage: node promo/render.js [out.mp4]          full video (needs playwright and ffmpeg)
//        node promo/render.js --stills dir 1 2.5  PNG stills at the given seconds
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const FPS = 30, DURATION = 20.5;

(async () => {
  const args = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] });
  const open = async () => {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
    page.on('pageerror', (e) => { console.error(e); process.exit(1); });
    await page.goto('file://' + path.join(__dirname, 'index.html') + '?capture');
    await page.waitForFunction(() => window.ready && document.querySelector('#crest').complete);
    return page;
  };
  if (args[0] === '--stills') {
    const page = await open();
    for (const t of args.slice(2)) {
      await page.evaluate((x) => renderAt(x), Number(t));
      await page.screenshot({ path: path.join(args[1], `t${t.padStart(5, '0')}.png`) });
    }
    return browser.close();
  }
  const out = args[0] || path.join(__dirname, 'hawke-vertical.mp4');
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', FPS, '-c:v', 'mjpeg', '-i', '-',
    '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p', '-c:v', 'libx264', '-crf', '17', '-preset', 'slow',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res, rej) => ff.on('close', (c) => (c ? rej(new Error('ffmpeg exited ' + c)) : res())));
  const pages = await Promise.all([open(), open(), open(), open()]);
  const total = Math.round(FPS * DURATION);
  for (let i = 0; i < total; i += pages.length) {
    const shots = await Promise.all(pages.map(async (p, k) => {
      if (i + k >= total) return null;
      await p.evaluate((x) => renderAt(x), (i + k) / FPS);
      return p.screenshot({ type: 'jpeg', quality: 97 });
    }));
    for (const b of shots) if (b && !ff.stdin.write(b)) await new Promise((r) => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  await done;
  await browser.close();
  console.log('Wrote', out);
})();
