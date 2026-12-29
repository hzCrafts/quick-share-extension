import { afterEach, describe, expect, it, vi } from 'vitest';
import { XAdapter } from '@/adapters/x.adapter';
import { X_TWEET_MULTILINE_IMAGES_HTML, X_TWEET_SIMPLE_HTML } from '../fixtures/x.fixture';

const adapter = new XAdapter();
const button = '.quick-share-x-wrapper button';
const actions = `<div class="actions">
  <div><button data-testid="reply"></button></div>
  <div><button data-testid="retweet"></button></div>
  <div><button data-testid="like"></button></div>
  <div><button data-testid="bookmark"></button><button aria-label="Share post"></button></div>
</div>`;

afterEach(() => {
  adapter.stop();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('X share button placement', () => {
  it('uses the post and reply action rows, ignoring earlier media and quote groups', async () => {
    vi.stubGlobal('location', new URL('https://x.com/antigravity/status/9876543210'));
    document.body.innerHTML = X_TWEET_MULTILINE_IMAGES_HTML.replace('<div role="group"></div>',
      '<div data-testid="tweetPhoto"><div role="group"></div></div>' + actions)
      + X_TWEET_SIMPLE_HTML.replace('<div role="group" aria-label="Tweet actions"></div>',
        '<div data-testid="quoteTweet"><div role="group"></div></div>' + actions.replace('class="actions"', 'class="actions" role="group"'));
    const share = vi.fn();
    adapter.start(share);
    expect(document.querySelectorAll('.actions ' + button)).toHaveLength(2);
    expect(document.querySelectorAll(button)).toHaveLength(2);
    const [main, reply] = document.querySelectorAll<HTMLButtonElement>(button);
    main!.click();
    reply!.click();
    const [post, comment] = await Promise.all(share.mock.calls.map(([value]) => value));
    expect(post.media).toHaveLength(2);
    expect(comment.url).toContain('/elonmusk/status/1234567890');
    expect(comment.contextThread?.rootPost?.url).toBe(post.url);
  });

  it('handles a non-article tweet, re-rendered toolbar and a cloned stale button', async () => {
    adapter.start(() => {});
    document.body.innerHTML = X_TWEET_SIMPLE_HTML.replaceAll('article', 'div')
      .replace('<div role="group" aria-label="Tweet actions"></div>', actions);
    const row = document.querySelector('.actions')!;
    await vi.waitFor(() => expect(row.querySelector(button)).toBeTruthy());
    const clone = row.cloneNode(true) as HTMLElement;
    row.replaceWith(clone);
    const stale = clone.querySelector(button);
    await vi.waitFor(() => expect(clone.querySelector(button)).not.toBe(stale));
    expect(document.querySelectorAll(button)).toHaveLength(1);
    expect(adapter.findEntityFromNode(clone)).toBe(document.body.firstElementChild);
  });

  it('does not inject into a quote, photo or unrelated toolbar while the post is loading', () => {
    document.body.innerHTML = `<article data-testid="tweet">
      <div data-testid="quoteTweet"><div role="group">${actions}</div></div>
      <div data-testid="tweetPhoto"><div role="group"></div></div>
    </article><article>${actions}</article>`;
    adapter.start(() => {});
    expect(document.querySelector(button)).toBeNull();
  });

  it('waits for a delayed toolbar on a semantic article without tweet or group markers', async () => {
    document.body.innerHTML = X_TWEET_SIMPLE_HTML
      .replace('data-testid="tweet"', 'role="article"')
      .replace('<div role="group" aria-label="Tweet actions"></div>',
        '<div role="group"><div data-testid="tweetPhoto"></div></div><section class="actions"></section>');
    adapter.start(() => {});
    expect(document.querySelector(button)).toBeNull();
    const row = document.querySelector('.actions')!;
    row.setAttribute('role', 'toolbar');
    await vi.waitFor(() => expect(row.querySelector(button)).toBeTruthy());
    row.toggleAttribute('hidden', true);
    await vi.waitFor(() => expect(document.querySelector(button)).toBeNull());
    row.toggleAttribute('hidden', false);
    await vi.waitFor(() => expect(row.querySelector(button)).toBeTruthy());
  });
});

// X's engagement-action layout has neither data-testid nor <time>. The first
// profile link contains only the avatar. The detail permalink follows the media.
describe('X engagement-action layout', () => {
  const row = `<div role="group" class="actions">
    <div data-engagement-action="reply"><button></button></div>
    <button data-engagement-action="share"></button></div>`;
  const post = (user: string, id: string, body: string) => `<article>
    <div data-post-avatar></div>
    <div data-anchor-to-hovered-child>
      <a href="/${user}"><img alt="@${user}" src="https://pbs.twimg.com/profile_images/${user}.jpg"></a>
      <a href="/${user}"><div dir="auto">${user} News</div></a>
      <a href="/${user}"><span dir="ltr">@${user}</span></a>
    </div>${body}
    <a data-base-ui-tooltip-trigger href="/${user}/status/${id}">12h</a>
    <a href="/${user}/status/${id}/analytics">Views</a>
    ${row}<div role="group" class="composer"></div></article>`;
  const id = '2137416486650343916';
  it('finds the common action row when share is grouped with bookmark and no role is present', async () => {
    document.body.innerHTML = post('reader', id, '').replace(row, `<div class="actions">
      <div data-engagement-action="reply"></div>
      <div><button data-engagement-action="bookmark"></button><button id="share"></button></div>
    </div>`);
    adapter.start(() => {});
    expect(document.querySelector(button)).toBeNull();
    document.querySelector('#share')!.setAttribute('data-engagement-action', 'share');
    await vi.waitFor(() => expect(document.querySelector('.actions > ' + button)).toBeTruthy());
  });

  it('keeps the new Article reader body separate from its byline, styles and cover', async () => {
    document.body.innerHTML = post('writer', id, `<section>
      <a data-article-part="cover"><img src="https://pbs.twimg.com/media/cover"></a>
      <h1 data-article-part="title">Title</h1><div data-article-part="byline">Byline</div>
      <div data-article-part="body"><style>p { margin:0 }</style>
        <div data-article-body-html><p>Start</p><img src="https://pbs.twimg.com/media/inline"><p>End</p></div>
      </div></section>`);
    const root = document.querySelector('article')!;
    expect(adapter.getContentRootFromEntity(root)).toBe(root.querySelector('[data-article-body-html]'));
    const excerpt = await adapter.extract(root, { selectedText: 'End' });
    expect(excerpt?.article).toEqual({ title: 'Title', coverUrl: 'https://pbs.twimg.com/media/cover?name=large' });
    const full = await adapter.extract(root);
    expect(full?.contentHtml).toMatch(/cover.*Title.*Start.*inline.*End/);
    expect(full?.contentHtml).not.toMatch(/Byline|<style/);
    expect(full?.media).toBeUndefined();
  });

  it('shares the translated post, photos and reply with their own identities and context', async () => {
    vi.stubGlobal('location', new URL('https://x.com/news/status/' + id));
    document.body.innerHTML = post('news', id, `
      <div dir="auto" lang="en"><span>First line\nSecond line<font lang="zh-CN">译文</font></span></div>
      <div role="group">${[1, 2].map(n => `<a data-engagement-action="media" href="/news/status/${id}/photo/${n}"><img src="https://pbs.twimg.com/media/${n}.jpg"></a>`).join('')}</div>`)
      + post('reader', '2137425039871934928', '<div dir="auto" lang="en">Reply</div>');
    const share = vi.fn();
    adapter.start(share);
    expect(document.querySelectorAll('.actions ' + button)).toHaveLength(2);
    expect(document.querySelectorAll(button)).toHaveLength(2);
    const root = document.querySelector('article')!;
    expect(adapter.findEntityFromNode(root.querySelector('font')!)).toBe(root);
    expect(adapter.getContentRootFromEntity(root)).toBe(root.querySelector('div[lang]'));
    document.querySelectorAll<HTMLButtonElement>(button).forEach(btn => btn.click());
    const [main, reply] = await Promise.all(share.mock.calls.map(([value]) => value));
    expect(main.author).toEqual({ name: 'news News', handle: '@news', avatarUrl: 'https://pbs.twimg.com/profile_images/news.jpg' });
    expect(main.createdAt).toBe('2026-12-28T05:12:56.352Z');
    expect(main.contentHtml).toMatch(/First line<br[^>]*>Second line.*译文/);
    expect(main.media).toHaveLength(2);
    expect(reply.url).toBe('https://x.com/reader/status/2137425039871934928');
    expect(reply.contextThread?.rootPost?.url).toBe('https://x.com/news/status/' + id);
  });

  it('keeps embedded articles out of the outer post and waits for its own share control', async () => {
    const quote = `<div data-slot="embedded-tweet-frame" role="link" tabindex="0">
      <a href="/original/status/123"></a><article><div data-anchor-to-hovered-child>
      <div dir="auto">Original</div><span dir="ltr">@original</span></div>
      <div lang="en" dir="auto">Quoted text</div><div role="group"></div></article></div>`;
    document.body.innerHTML = post('news', id, quote).replace(row, '');
    adapter.start(() => {});
    expect(document.querySelector(button)).toBeNull();
    const root = document.querySelector('article')!;
    root.insertAdjacentHTML('beforeend', row);
    await vi.waitFor(() => expect(root.querySelector('.actions ' + button)).toBeTruthy());
    expect(document.querySelectorAll(button)).toHaveLength(1);
    const data = await adapter.extract(root);
    expect(data?.url).toBe('https://x.com/news/status/' + id);
    expect(data?.contentHtml).toBeUndefined();
    expect(data?.quoteHtml).toContain('@original');
    expect(data?.quoteHtml).toContain('Quoted text');
  });
});
