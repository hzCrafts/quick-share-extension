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
