import { BUILTIN_THEMES } from '@/types/theme';
import { createApp, nextTick } from 'vue';
import App from '@/entrypoints/content/App.vue';
import { XAdapter } from '@/adapters/x.adapter';
import type { PostData } from '@/types/post';
import { quotedRootFixture, QUOTED_ROOT_COMMENT, SAM_REPLY_PATH, TIMELINE_PARENT, TIMELINE_REPLY } from '../fixtures/x-quoted-root.fixture';
import '@/assets/style.css';

// Only browser boundaries are faked: saved preferences, clipboard destination,
// and deterministic media. Adapter, App, modal, card and PNG exporter are real.
const picture = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#a8b8c8"/><text x="40" y="200" font-size="30">Comment attachment</text></svg>');
const themes = Object.keys(BUILTIN_THEMES);
const rootUrl = '/landiantech/status/2119727913243414747';
const commentUrl = 'https://x.com/china_TCL/status/2119765663921459555';
const report = { cases: [] as { name: string; theme: string; checkpoints: string[] }[], failures: [] as string[] };
let theme = themes[0];
let clipboard: Blob[] = [];
const storage = {
  local: {
    get: async (key: string) => ({ [key]: key === 'quickshare_last_card_theme' ? theme : undefined }),
    set: async () => {},
  },
  onChanged: { addListener() {}, removeListener() {} },
};
Object.defineProperty(window, 'chrome', { configurable: true, value: { storage } });
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
  async write(items: ClipboardItem[]) {
    for (const item of items) clipboard.push(await item.getType('image/png'));
  },
} });

const assert = (condition: unknown, message: string) => { if (!condition) throw Error(message); };
async function until(check: () => unknown, message: string) {
  const start = performance.now();
  while (!check()) {
    if (performance.now() - start > 6000) throw Error(message);
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}
function plainRoot() {
  const holder = document.createElement('div'); holder.innerHTML = quotedRootFixture();
  holder.querySelector('[role="link"][tabindex="0"]')!.remove();
  return holder.innerHTML;
}
const parent = `<article data-testid="tweet" id="intermediate">
  <div data-testid="User-Name"><a href="/parent">Parent</a></div>
  <div data-testid="tweetText">Intermediate reply</div>
  <a href="/parent/status/2119765663921459000"><time datetime="2026-11-09T12:00:00Z">Earlier</time></a><div role="group"></div></article>`;
const cases = [
  {
    name: 'reply-without-action-group',
    html: () => plainRoot() + QUOTED_ROOT_COMMENT
      .replaceAll('article', 'div')
      .replace('<div role="group"></div>', `<div data-testid="tweetPhoto"><div role="group"></div></div>
        <div class="reply-actions" style="display:flex">
          <div><button data-testid="reply"></button></div>
          <div><button data-testid="unretweet"></button></div>
          <div><button data-testid="unlike"></button></div>
        </div>`),
    root: true,
  },
  { name: 'timeline-connected-quote', html: () => TIMELINE_PARENT + TIMELINE_REPLY, root: true, url: '/home', target: '#timeline-reply' },
  { name: 'direct-reply-connected-quote', html: () => TIMELINE_PARENT + TIMELINE_REPLY, root: true, url: SAM_REPLY_PATH, target: '#timeline-reply' },
  { name: 'timeline-misaligned-line', html: () => TIMELINE_PARENT + TIMELINE_REPLY.replace('margin-left:19px', 'margin-left:70px'), root: false, url: '/home', target: '#timeline-reply' },
  { name: 'ordinary-root', html: () => plainRoot() + QUOTED_ROOT_COMMENT, root: true },
  { name: 'quoted-root-unlinked-time', html: () => quotedRootFixture() + QUOTED_ROOT_COMMENT, root: true, quote: true },
  { name: 'quoted-root-linked-time', html: () => quotedRootFixture(true) + QUOTED_ROOT_COMMENT, root: true, quote: true },
  { name: 'root-virtualized-away', html: () => quotedRootFixture() + QUOTED_ROOT_COMMENT, root: true, quote: true, removeRoot: true },
  { name: 'comment-also-has-quote', html: () => quotedRootFixture() + QUOTED_ROOT_COMMENT.replace('<a href="/china_TCL/status/', '<div role="link" tabindex="0"><div data-testid="tweetText">Comment native quote</div><time>Old quote time</time></div><a href="/china_TCL/status/'), root: true, quote: true },
  { name: 'secondary-reply-excluded', html: () => quotedRootFixture() + parent + QUOTED_ROOT_COMMENT.replace('href="/landiantech">@landiantech', 'href="/parent">@parent'), root: false, secondary: true },
  { name: 'share-root-itself', html: () => quotedRootFixture() + QUOTED_ROOT_COMMENT, root: false, target: '#quoted-root' },
  { name: 'home-feed-unrelated-post', html: () => quotedRootFixture() + QUOTED_ROOT_COMMENT, root: false, url: '/home' },
  { name: 'navigation-clears-root-cache', html: () => quotedRootFixture() + QUOTED_ROOT_COMMENT, root: false, removeRoot: true, navigate: true },
];

async function scenario(test: typeof cases[number]) {
  const source = document.createElement('div'); source.innerHTML = test.html();
  source.querySelectorAll<HTMLImageElement>('img').forEach(img => { img.src = picture; });
  document.body.appendChild(source);
  const appHost = document.createElement('div'); document.body.appendChild(appHost);
  const adapter = new XAdapter();
  const app = createApp(App);
  const vm = app.mount(appHost) as unknown as { openShareModal(post: PostData | Promise<PostData | null>): Promise<void> };
  const originalUrl = location.href;
  let delivered: PostData | null | undefined;
  clipboard = [];
  try {
    history.replaceState(null, '', test.url || rootUrl);
    adapter.start(post => {
      void Promise.resolve(post).then(value => { delivered = value; });
      void vm.openShareModal(post);
    });
    if (test.navigate) history.replaceState(null, '', '/other/status/9999999');
    if (test.removeRoot) source.querySelector('#quoted-root')!.remove();
    await nextTick();
    const button = source.querySelector<HTMLButtonElement>(`${test.target || '#quoted-root-comment'} .quick-share-x-wrapper button`);
    assert(button, 'share button was not injected');
    if (test.name === 'reply-without-action-group') {
      assert(button!.closest('.reply-actions') && button!.getBoundingClientRect().width > 0, 'reply button misplaced or hidden');
      assert(source.querySelectorAll('.quick-share-x-wrapper').length === 2, 'expected one share button per post');
    }
    button!.click();
    await until(() => delivered, 'share button did not deliver extracted data');
    assert(!!delivered!.contextThread?.rootPost === (test.root || !!test.secondary), 'wrong root in adapter callback');
    assert(!!delivered!.contextThread?.parentPost === !!test.secondary, 'wrong reply depth');
    const sourceCard = () => appHost.querySelector('.render-source .qs-card-wrapper');
    await until(() => sourceCard()?.getAttribute('data-theme') === theme, 'real App/modal did not mount the export source with the saved theme');
    const card = sourceCard()!;
    assert(card.getAttribute('data-theme') === theme, 'saved theme was not restored');
    assert(!!card.querySelector('.qs-reply-quote') === test.root, 'root missing or wrongly added in card');
    const footer = card.querySelector('.qs-footer-url');
    if (!test.target) assert(footer?.getAttribute('title') === commentUrl, 'footer no longer points to the comment');
    const threaded = test.root && (test.quote || test.target === '#timeline-reply');
    assert(card.querySelectorAll('.qs-thread-row').length === (threaded ? 2 : 0), 'wrong conversation layout');
    if (threaded) {
      const [root, reply] = card.querySelectorAll('.qs-thread-row');
      assert(root.matches('.qs-reply-quote') && reply.matches('.qs-thread-reply'), 'reply must follow the root');
      assert(!card.querySelector('.quick-share-quote-tweet .quick-share-quote-tweet'), 'nested quote frames');
      const avatars = Array.from(card.querySelectorAll('.qs-thread-row > .qs-reply-quote-header > .quick-share-quote-avatar'), el => el.getBoundingClientRect());
      const line = root.querySelector('.qs-thread-line')!.getBoundingClientRect();
      assert(avatars.length === 2 && line.height > 0 && line.top > avatars[0].bottom && line.bottom < avatars[1].top, 'connector overlaps an avatar');
      assert(avatars.every(r => Math.abs((r.left + r.right - line.left - line.right) / 2) < 1), 'connector off center');
    }
    if (test.target === '#timeline-reply') {
      assert(footer?.getAttribute('title') === 'https://x.com' + SAM_REPLY_PATH, 'footer lost Sam’s reply URL');
      assert(card.textContent?.includes('ok') && card.textContent.includes('好的'), 'reply or translation missing');
      if (test.root) {
        const root = card.querySelector('.qs-reply-quote')!;
        assert(root.querySelector('.quick-share-quote-name')?.textContent === 'Dhruv Saroha', 'wrong outer author');
        assert(root.querySelector(':scope > .quick-share-quote-text')?.textContent?.includes('Astra 6.4'), 'missing outer post');
        assert(root.querySelector('.qs-reply-native-quote')?.textContent?.includes('urgent moment'), 'missing nested quote');
      }
    } else if (test.root) {
      assert(card.querySelector('.qs-reply-quote > .quick-share-quote-text')?.textContent?.includes('只要你的脸皮够'), 'root text missing');
      assert(card.querySelector('.qs-reply-quote time')?.getAttribute('datetime') === '2026-11-09T09:44:51.000Z', 'root borrowed quote timestamp');
      if (test.quote) {
        assert(card.querySelector('.qs-reply-native-quote')?.textContent?.includes('Thanks 😉'), 'root native quote missing');
        assert(card.querySelector('.qs-thread-reply > .quick-share-quote-media-grid img'), 'reply lost its attachment');
        if (test.name === 'comment-also-has-quote') assert(card.querySelector('.qs-thread-reply .qs-native-quote')?.textContent?.includes('Comment native quote'), 'reply lost its own quote');
      } else {
        assert(card.querySelector('.qs-media-gallery')!.compareDocumentPosition(card.querySelector('.qs-reply-quote')!) & Node.DOCUMENT_POSITION_FOLLOWING, 'root was placed above comment attachment');
      }
    }
    await until(() => clipboard.length === 1 && appHost.querySelector('.preview-panel')?.getAttribute('aria-busy') === 'false', 'real preview PNG / automatic copy did not finish');
    const preview = appHost.querySelector<HTMLImageElement>('.preview-image img')!;
    await preview.decode();
    if (import.meta.env.SAFARI && CSS.supports('clip-path: shape(from 0 0, line to 100% 0, line to 100% 100%, close)')) {
      const surface = appHost.querySelector<HTMLElement>('.editor-surface')!;
      const dialog = appHost.querySelector<HTMLElement>('[role="dialog"]')!;
      assert(getComputedStyle(surface).clipPath.startsWith('shape('), 'Safari dialog surface lost its continuous outline');
      assert(getComputedStyle(dialog).boxShadow !== 'none', 'Safari dialog lost its outer shadow');
      const rect = surface.getBoundingClientRect();
      assert(!surface.contains(document.elementFromPoint(rect.left + 3, rect.top + 3)), 'Safari preview extends beyond the clipped corner');
    }
    const automatic = await createImageBitmap(clipboard[0]);
    assert(automatic.width === 1485 && automatic.height > 400, 'invalid Retina PNG');
    assert(preview.naturalWidth === automatic.width && preview.naturalHeight === automatic.height, 'preview differs from copied PNG');
    if (import.meta.env.SAFARI && theme === 'raycast-dark') {
      const strip = document.createElement('canvas');
      strip.width = Math.floor(automatic.width * 0.37);
      strip.height = 22;
      const ctx = strip.getContext('2d')!;
      // The 36 CSS-pixel frame stays outside the bottom reflection.
      ctx.drawImage(automatic, Math.floor(automatic.width / 2), automatic.height - 90 - strip.height,
        strip.width, strip.height, 0, 0, strip.width, strip.height);
      const pixels = ctx.getImageData(0, 0, strip.width, strip.height).data;
      let warmEdge = false;
      let strongestStep = 0;
      for (let row = 0; row < strip.height; row++) {
        const start = row * strip.width * 4;
        if (pixels[start] > 100 && pixels[start] > pixels[start + 1] * 1.4) warmEdge = true;
        for (let x = 4; x < strip.width * 4; x += 4) {
          strongestStep = Math.max(strongestStep, Math.abs(pixels[start + x] - pixels[start + x - 4]));
        }
      }
      assert(warmEdge, 'Safari Obsidian export lost its warm bottom reflection');
      assert(strongestStep < 18, 'Safari Obsidian export has a hard edge in its bottom reflection');
    }
    automatic.close();
    const before = clipboard.length;
    appHost.querySelector<HTMLButtonElement>('.export-actions .secondary-button')!.click();
    await until(() => clipboard.length === before + 1, 'manual copy did not produce a PNG');
    const manual = await createImageBitmap(clipboard[before]);
    assert(manual.width === preview.naturalWidth && manual.height === preview.naturalHeight, 'manual copy differs from preview');
    manual.close();
    const saved = await fetch(`/__media_results/${theme}-${test.name}.png`, { method: 'POST', body: clipboard[before] });
    assert(saved.ok, 'invalid or missing manual-copy PNG');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await nextTick();
    assert(!appHost.querySelector('[role="dialog"]'), 'Escape did not close the real modal');
    report.cases.push({ name: test.name, theme, checkpoints: ['injected-button', 'adapter-context', 'real-app-modal', 'card-content-order', 'preview-png', 'automatic-copy-png', 'manual-copy-png', 'escape-close'] });
  } finally {
    adapter.stop(); app.unmount(); appHost.remove(); source.remove();
    history.replaceState(null, '', originalUrl);
  }
}

async function run() {
  for (theme of themes) for (const test of cases) {
    try { await scenario(test); }
    catch (error) { throw new Error(`${theme}/${test.name}: ${error instanceof Error ? error.message : error}`); }
  }
}
run().catch(error => report.failures.push(error.stack || String(error))).finally(async () => {
  document.querySelector('#status')!.textContent = JSON.stringify(report, null, 2);
  await fetch('/__media_results/report.json', { method: 'POST', body: JSON.stringify(report, null, 2) });
});
