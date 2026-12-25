import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { XAdapter } from '@/adapters/x.adapter';
import { X_TWEET_SIMPLE_HTML, X_TWEET_MULTILINE_IMAGES_HTML } from '../fixtures/x.fixture';
import { quotedRootFixture, QUOTED_ROOT_COMMENT, SAM_REPLY_PATH, TIMELINE_PARENT, TIMELINE_REPLY } from '../fixtures/x-quoted-root.fixture';

describe('XAdapter 结构解析与数据提取测试', () => {
  let adapter: XAdapter;

  beforeEach(() => {
    adapter = new XAdapter();
    document.body.innerHTML = '';
    Object.defineProperty(window, 'location', { value: new URL('https://x.com/elonmusk/status/1000'), writable: true });
  });

  it('does not attach an unrelated earlier tweet from the home feed', async () => {
    Object.defineProperty(window, 'location', { value: new URL('https://x.com/home'), writable: true });
    document.body.innerHTML = X_TWEET_SIMPLE_HTML + X_TWEET_SIMPLE_HTML.replaceAll('123456789', '987654321');
    const tweets = document.querySelectorAll<HTMLElement>('article');
    const post = await adapter.extract(tweets[1]);
    expect(post?.contextThread).toBeUndefined();
  });

  afterEach(() => adapter.stop());

  describe('linked replies outside the original post detail page', () => {
    beforeEach(() => {
      Object.defineProperty(window, 'location', { value: new URL('https://x.com/home'), writable: true });
      document.body.innerHTML = TIMELINE_PARENT + TIMELINE_REPLY;
      // happy-dom has no layout. Place both segments in their avatar columns.
      const avatar = document.querySelector('#timeline-reply [data-testid="Tweet-User-Avatar"]')!;
      avatar.before(document.querySelector('.thread-header')!);
    });

    it.each(['/home', '/sama/with_replies', '/search?q=Astra', SAM_REPLY_PATH])('attaches the outer post and keeps its native quote on %s', async path => {
      Object.defineProperty(window, 'location', { value: new URL(path, 'https://x.com'), writable: true });
      const post = await adapter.extract(document.getElementById('timeline-reply')!);
      expect(post?.url).toBe('https://x.com' + SAM_REPLY_PATH);
      expect(post?.contextThread?.rootPost?.author.handle).toBe('@DhruvvSaroha');
      expect(post?.contextThread?.rootPost?.contentHtml).toContain('Astra 6.4');
      expect(post?.contextThread?.rootPost?.quoteHtml).toContain('urgent moment');
      expect(post?.contextThread?.parentPost).toBeUndefined();
      expect((await adapter.extract(document.getElementById('timeline-parent')!))?.contextThread).toBeUndefined();
    });

    it('recognizes one conversation wrapping multiple cells without visible connectors', async () => {
      document.querySelectorAll('[style*="width:2px"]').forEach(el => el.remove());
      document.body.innerHTML = `<div data-testid="conversationthread">${document.body.innerHTML}</div>`;
      const post = await adapter.extract(document.getElementById('timeline-reply')!);
      expect(post?.contextThread?.rootPost?.url).toBe('https://x.com/DhruvvSaroha/status/200');
    });

    it.each(['#timeline-parent', '#timeline-reply'])('does not infer a timeline parent with the line missing from %s', async selector => {
      document.querySelector(selector + ' [style*="width:2px"]')!.remove();
      expect((await adapter.extract(document.getElementById('timeline-reply')!))?.contextThread).toBeUndefined();
    });

    it('never joins visible line segments across an ad', async () => {
      document.body.firstElementChild!.insertAdjacentHTML('afterend', '<article data-testid="tweet"><span>Ad</span></article>');
      expect((await adapter.extract(document.getElementById('timeline-reply')!))?.contextThread).toBeUndefined();
    });

    it('keeps separate feeds independent even with matching connector segments', async () => {
      document.body.firstElementChild!.setAttribute('role', 'feed');
      document.body.lastElementChild!.setAttribute('role', 'feed');
      expect((await adapter.extract(document.getElementById('timeline-reply')!))?.contextThread).toBeUndefined();
    });

    it('keeps excerpts independent of connected timeline posts', async () => {
      const post = await adapter.extract(document.getElementById('timeline-reply')!, { selectedText: 'ok' });
      expect(post?.isExcerpt).toBe(true);
      expect(post?.contextThread).toBeUndefined();
    });

    it('does not repeat the quoted text when the parent only adds an attachment', async () => {
      document.querySelector('#timeline-parent [data-testid="tweetText"]')!.outerHTML =
        '<div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/parent.jpg?name=large"></div>';
      const root = (await adapter.extract(document.getElementById('timeline-reply')!))?.contextThread?.rootPost;
      expect(root?.media).toHaveLength(1);
      expect(root?.contentHtml).toBeUndefined();
      expect(root?.quoteHtml).toContain('urgent moment');
    });
  });

  it.each([false, true])('attaches a quoted focal post to its first-level comment (linked quote time: %s)', async linked => {
    Object.defineProperty(window, 'location', { value: new URL('https://x.com/landiantech/status/2119727913243414747'), writable: true });
    document.body.innerHTML = quotedRootFixture(linked) + QUOTED_ROOT_COMMENT;
    const root = document.getElementById('quoted-root')!;
    expect(adapter.extractTweetId(root)).toBe('2119727913243414747');
    expect(adapter.isPromotedTweet(root)).toBe(false);
    const post = await adapter.extract(document.getElementById('quoted-root-comment')!);
    expect(post?.url).toBe('https://x.com/china_TCL/status/2119765663921459555');
    expect(post?.media).toHaveLength(1);
    expect(post?.contextThread?.parentPost).toBeUndefined();
    const context = post?.contextThread?.rootPost;
    expect(context?.url).toBe('https://x.com/landiantech/status/2119727913243414747');
    expect(context?.createdAt).toBe('2026-11-09T09:44:51.000Z');
    expect(context?.contentHtml).toContain('只要你的脸皮够');
    expect(context?.quoteHtml).toContain('Thanks 😉');
    expect((await adapter.extract(root))?.contextThread).toBeUndefined();
  });

  it('retains the quoted root snapshot when scrolling removes it from the detail page', async () => {
    Object.defineProperty(window, 'location', { value: new URL('https://x.com/landiantech/status/2119727913243414747'), writable: true });
    document.body.innerHTML = quotedRootFixture() + QUOTED_ROOT_COMMENT;
    adapter.start(() => {});
    document.getElementById('quoted-root')!.remove();
    const post = await adapter.extract(document.getElementById('quoted-root-comment')!);
    expect(post?.contextThread?.rootPost?.contentHtml).toContain('只要你的脸皮够');
    expect(post?.contextThread?.rootPost?.quoteHtml).toContain('Thanks 😉');
  });

  it('uses a quoted comment own link/date rather than the timestamp inside its quote', async () => {
    Object.defineProperty(window, 'location', { value: new URL('https://x.com/landiantech/status/2119727913243414747'), writable: true });
    const quote = '<div role="link" tabindex="0"><div data-testid="tweetText">Comment quote</div><time datetime="2000-01-01T00:00:00Z">Old date</time></div>';
    document.body.innerHTML = quotedRootFixture() + QUOTED_ROOT_COMMENT.replace('<a href="/china_TCL/status/', quote + '<a href="/china_TCL/status/');
    const post = await adapter.extract(document.getElementById('quoted-root-comment')!);
    expect(post?.url).toBe('https://x.com/china_TCL/status/2119765663921459555');
    expect(post?.createdAt).toBe('2026-11-09T12:14:00.000Z');
    expect(post?.quoteHtml).toContain('Comment quote');
    expect(post?.contextThread?.rootPost?.author.handle).toBe('@landiantech');
  });

  it('does not borrow a quote timestamp when the outer post has no own status link', async () => {
    document.body.innerHTML = quotedRootFixture(true).replace(/<a href="\/landiantech\/status\/[\s\S]*?<\/a>/, '');
    const root = document.getElementById('quoted-root')!;
    expect(adapter.extractTweetId(root)).toBeNull();
    expect(adapter.isPromotedTweet(root)).toBe(true);
  });

  it.each([
    [3410, 1974, 320, 320, 1],
    [3410, 1974, 354, 300, 1.18],
    [3410, 1974, 341, 197.4, 341 / 197.4],
    [1246, 2048, 320, 320, 1],
    [2000, 2000, 320, 320, 1],
    [0, 0, 320, 320, 1],
    [3410, 1974, 0, 0, undefined],
    [1400, 1000, 390, 300, 1.3],
    [900, 1600, 320, 400, .8],
    [3410, 1974, 320, 0, undefined],
    [3410, 1974, 0, 320, undefined],
  ])('preserves the page frame regardless of bitmap dimensions: %s×%s in %s×%s', async (w, h, fw, fh, expected) => {
    for (const quoted of [false, true]) {
      const photo = '<div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/frame.jpg?name=small"></div>';
      document.body.innerHTML = `<article data-testid="tweet"><div data-testid="User-Name"><a href="/author">Author</a></div><div data-testid="tweetText">Text</div>${quoted ? `<div data-testid="quoteTweet"><div data-testid="User-Name"><a href="/quoted">Quoted</a></div><div data-testid="tweetText">Quote</div>${photo}</div>` : photo}</article>`;
      const image = document.querySelector('img')!;
      Object.defineProperties(image, { naturalWidth: { value: w }, naturalHeight: { value: h } });
      image.parentElement!.getBoundingClientRect = () => ({ width: fw, height: fh } as DOMRect);
      const post = await adapter.extract(document.querySelector('article')!, undefined, true);
      if (quoted) {
        const root = document.createElement('div'); root.innerHTML = post!.quoteHtml!;
        const value = root.querySelector('img')!.getAttribute('data-qs-display-ratio');
        if (expected === undefined) expect(value).toBeNull();
        else expect(Number(value)).toBeCloseTo(expected, 5);
        expect(post!.media).toBeUndefined();
      } else {
        if (expected === undefined) expect(post!.media![0].displayAspectRatio).toBeUndefined();
        else expect(post!.media![0].displayAspectRatio).toBeCloseTo(expected, 5);
      }
    }
  });

  it('reads separate photo/video frames in an offscreen carousel in DOM order', async () => {
    document.body.innerHTML = `<article data-testid="tweet"><div data-testid="tweetText">Media</div>
      <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/a.jpg"></div>
      <div data-testid="tweetPhoto"><div data-testid="videoPlayer"><video poster="https://pbs.twimg.com/ext_tw_video_thumb/b.jpg"></video></div></div>
      <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/c.jpg"></div></article>`;
    const frames = document.querySelectorAll<HTMLElement>('[data-testid="tweetPhoto"]');
    [1, .8, 1.2].forEach((ratio, i) => {
      frames[i].getBoundingClientRect = () => ({ left: 400 + i * 600, width: 600, height: 600 / ratio } as DOMRect);
    });
    const video = document.querySelector('video')!;
    Object.defineProperties(video, { videoWidth: { value: 1920 }, videoHeight: { value: 1080 } });
    const post = await adapter.extract(document.querySelector('article')!, undefined, true);
    expect(post?.media?.map(m => m.type)).toEqual(['image', 'video', 'image']);
    expect(post?.media?.map(m => m.displayAspectRatio)).toEqual([1, .8, 1.2]);
    expect(post?.media?.[1].aspectRatio).toBeCloseTo(16 / 9);
  });

  describe('1. 路由与 URL 匹配', () => {
    it('匹配 x.com 和 twitter.com', () => {
      expect(adapter.match(new URL('https://x.com/elonmusk/status/123'))).toBe(true);
      expect(adapter.match(new URL('https://twitter.com/elonmusk/status/123'))).toBe(true);
      expect(adapter.match(new URL('https://zhihu.com'))).toBe(false);
    });
  });

  describe('2. 推文数据提取与换行/图片保真', () => {
    it('keeps an attached image separate from the quoted post', async () => {
      document.body.innerHTML = `<article data-testid="tweet">
        <div data-testid="User-Name"><a href="/author">Author</a></div>
        <div data-testid="tweetText">My comment</div>
        <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/own?name=small"></div>
        <div role="link" data-testid="quoteTweet">
          <div data-testid="User-Name"><a href="/quoted">Quoted author</a></div>
          <div data-testid="tweetText">Quoted text</div>
          <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/quoted?name=small"></div>
        </div>
        <a href="/author/status/123"><time datetime="2026-09-23T00:00:00Z">Sep 23</time></a>
      </article>`;
      const post = await adapter.extract(document.querySelector<HTMLElement>('article')!);
      expect(post?.contentHtml).toContain('My comment');
      expect(post?.contentHtml).not.toContain('Quoted text');
      expect(post?.quoteHtml).toContain('Quoted text');
      expect(post?.media?.map(item => item.url)).toEqual(['https://pbs.twimg.com/media/own?name=large']);
    });

    it('does not turn a text-only quote avatar or link preview into a blurry video', async () => {
      document.body.innerHTML = `<article data-testid="tweet">
        <div data-testid="User-Name"><a href="/TimothyYe">Timothy</a></div>
        <div data-testid="tweetText">My comment</div>
        <div role="link" data-testid="quoteTweet">
          <div data-testid="User-Name"><a href="/TimothyYe">Timothy</a></div>
          <div style="background-image: url('https://pbs.twimg.com/profile_images/low-res-avatar.jpg')"></div>
          <div data-testid="tweetText">Text-only quoted post</div>
          <div data-testid="card.wrapper"><img src="https://pbs.twimg.com/media/link-preview?name=small"></div>
          <a href="https://x.com/TimothyYe/status/previous"><img src="https://pbs.twimg.com/media/unmarked-link-preview?name=small"></a>
        </div>
        <a href="/TimothyYe/status/2102700990071963988"><time>Sep 23</time></a>
      </article>`;
      const post = await adapter.extract(document.querySelector<HTMLElement>('article')!);
      expect(post?.quoteHtml).toContain('Text-only quoted post');
      expect(post?.quoteHtml).not.toContain('quick-share-quote-media-grid');
      expect(post?.quoteHtml).not.toContain('video thumbnail');
      expect(post?.media).toBeUndefined();
    });

    it('keeps a video when it is attached to the quoted post', async () => {
      document.body.innerHTML = `<article data-testid="tweet">
        <div data-testid="User-Name"><a href="/author">Author</a></div>
        <div data-testid="tweetText">My comment</div>
        <div role="link" data-testid="quoteTweet">
          <div data-testid="User-Name"><a href="/quoted">Quoted author</a></div>
          <div data-testid="tweetText">Quoted post with video</div>
          <div data-testid="videoComponent">
            <div style="background-image: url('https://pbs.twimg.com/amplify_video_thumb/123/img/cover.jpg')"></div>
          </div>
        </div>
        <a href="/author/status/123"><time>Sep 23</time></a>
      </article>`;
      const post = await adapter.extract(document.querySelector<HTMLElement>('article')!);
      expect(post?.quoteHtml).toContain('video thumbnail');
      expect(post?.quoteHtml).toContain('amplify_video_thumb/123/img/cover.jpg');
      expect(post?.media).toBeUndefined();
    });

    const video = (id: string, duration: string) => `<div data-testid="videoComponent"><div data-testid="videoPlayer"><video poster="https://pbs.twimg.com/amplify_video_thumb/${id}/img/cover.jpg"></video><span>${duration}</span></div></div>`;
    const tweetWithMedia = (media: string) => `<article data-testid="tweet">
      <div data-testid="User-Name"><a href="/author">Author</a></div>
      <div data-testid="tweetText">Two videos</div>${media}
      <a href="/author/status/123"><time>Oct 16</time></a>
    </article>`;

    it('extracts both videos under a shared placement wrapper exactly once and in order', async () => {
      document.body.innerHTML = tweetWithMedia(`<div data-testid="placementTracking">${video('first', '0:12')}${video('second', '1:23')}</div>`);
      const videos = document.querySelectorAll('video');
      Object.defineProperties(videos[0], { videoWidth: { value: 1920 }, videoHeight: { value: 1080 } });
      Object.defineProperties(videos[1], { videoWidth: { value: 1080 }, videoHeight: { value: 1920 } });
      const post = await adapter.extract(document.querySelector<HTMLElement>('article')!);
      expect(post?.media?.map(m => m.aspectRatio)).toEqual([16 / 9, 9 / 16]);
      expect(post?.media?.map(m => [m.type, m.posterUrl, m.duration])).toEqual([
        ['video', 'https://pbs.twimg.com/amplify_video_thumb/first/img/cover.jpg', '0:12'],
        ['video', 'https://pbs.twimg.com/amplify_video_thumb/second/img/cover.jpg', '1:23'],
      ]);
    });

    it('keeps mixed media order and does not duplicate a video placeholder as a photo', async () => {
      document.body.innerHTML = tweetWithMedia(`${video('first', '0:12')}
        <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/photo?name=small"></div>
        <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/placeholder?name=small">${video('second', '0:30')}</div>`);
      const post = await adapter.extract(document.querySelector<HTMLElement>('article')!);
      expect(post?.media?.map(m => m.type)).toEqual(['video', 'image', 'video']);
      expect(post?.media?.[1]?.url).toBe('https://pbs.twimg.com/media/photo?name=large');
    });

    it('keeps multiple quoted videos separate from the main post and renders both badges', async () => {
      document.body.innerHTML = tweetWithMedia(`${video('own', '0:05')}
        <div role="link" data-testid="quoteTweet">
          <div data-testid="User-Name"><a href="/quoted">Quoted author</a></div>
          <div data-testid="tweetText">Quoted videos</div>
          <div data-testid="placementTracking">${video('first', '0:12')}${video('second', '1:23')}</div>
        </div>`);
      const videos = document.querySelectorAll('video');
      videos[1]!.getBoundingClientRect = () => ({ width: 160, height: 90 } as DOMRect);
      videos[2]!.getBoundingClientRect = () => ({ width: 90, height: 160 } as DOMRect);
      const post = await adapter.extract(document.querySelector<HTMLElement>('article')!);
      expect(post?.media).toHaveLength(1);
      expect(post?.media?.[0]?.posterUrl).toContain('/own/');
      const quote = document.createElement('div');
      quote.innerHTML = post?.quoteHtml || '';
      expect(quote.querySelectorAll('.qs-video-play-badge')).toHaveLength(2);
      expect(Array.from(quote.querySelectorAll('.qs-video-duration-badge')).map(el => el.textContent)).toEqual(['0:12', '1:23']);
      expect(quote.querySelector('.qs-media-mosaic.qs-media-video-pair')).not.toBeNull();
      expect(quote.querySelectorAll('.qs-video-media-item')).toHaveLength(2);
      expect((quote.querySelector('.quick-share-quote-media-grid') as HTMLElement).style.gridTemplateColumns).toBe('minmax(0, 1.7777777777777777fr) minmax(0, 0.5625fr)');
      expect(Array.from(quote.querySelectorAll('.quick-share-quote-img')).map(el => el.getAttribute('src'))).toEqual([
        'https://pbs.twimg.com/amplify_video_thumb/first/img/cover.jpg',
        'https://pbs.twimg.com/amplify_video_thumb/second/img/cover.jpg',
      ]);
    });

    it('正确提取单推文作者、handle、头像、正文及规范 URL', async () => {
      document.body.innerHTML = X_TWEET_SIMPLE_HTML;
      const tweetEl = document.querySelector<HTMLElement>('article[data-testid="tweet"]')!;
      expect(tweetEl).not.toBeNull();

      const postData = await adapter.extract(tweetEl);
      expect(postData).not.toBeNull();

      expect(postData?.platform).toBe('x');
      expect(postData?.author.name).toBe('Elon Musk');
      expect(postData?.author.handle).toBe('@elonmusk');
      expect(postData?.author.avatarUrl).toContain('avatar_normal.jpg');
      expect(postData?.contentHtml).toContain('Slow is Fast');
      
      // 验证 URL 剔除追踪参数
      expect(postData?.url).toBe('https://x.com/elonmusk/status/1234567890');
    });

    it('正确提取多段落换行推文与图片数组', async () => {
      document.body.innerHTML = X_TWEET_MULTILINE_IMAGES_HTML;
      const tweetEl = document.querySelector<HTMLElement>('article[data-testid="tweet"]')!;

      const postData = await adapter.extract(tweetEl);
      expect(postData).not.toBeNull();

      // 验证换行符 <br> 完整保留
      expect(postData?.contentHtml).toContain('<br');
      expect(postData?.contentHtml).toContain('First paragraph');
      expect(postData?.contentHtml).toContain('Second paragraph');

      // 验证多图解析与高清源升级
      expect(postData?.media?.length).toBe(2);
      expect(postData?.media?.[0].url).toContain('name=large');
      expect(postData?.media?.[1].url).toContain('name=large');
    });

    it('正确将 X 原生文本节点中的 \\n 转换为 <br /> 标签，避免排版合并坍缩', async () => {
      const rawTweetHtml = `
        <article data-testid="tweet">
          <div data-testid="User-Name">
            <a href="/author"><span>Author</span></a>
          </div>
          <div data-testid="tweetText">
            <span>第一行观点
第二行分析

第三行结论</span>
          </div>
          <a href="/author/status/2097150432996892889">
            <time datetime="2026-09-09T00:00:00.000Z">Sep 9</time>
          </a>
        </article>
      `;
      document.body.innerHTML = rawTweetHtml;
      const tweetEl = document.querySelector<HTMLElement>('article[data-testid="tweet"]')!;

      const postData = await adapter.extract(tweetEl);
      expect(postData).not.toBeNull();

      // 验证 contentHtml 内存在 3 个 <br> 换行
      const temp = document.createElement('div');
      temp.innerHTML = postData!.contentHtml!;

      const brTags = temp.querySelectorAll('br');
      expect(brTags.length).toBe(3);
      expect(postData?.contentHtml).toContain('第一行观点<br>第二行分析<br><br>第三行结论');
    });

    it('正确向上追溯二级评论的主帖 (Root Post) 与上级回复 (Parent Post)', async () => {
      const threadHtml = `
        <article data-testid="tweet" id="tweet-root">
          <div data-testid="User-Name"><a href="/elonmusk"><span>Elon Musk</span></a></div>
          <div data-testid="tweetText"><span>主帖内容：Optimus release date</span></div>
          <a href="/elonmusk/status/1000"><time>1h</time></a>
        </article>
        <article data-testid="tweet" id="tweet-parent">
          <div data-testid="User-Name"><a href="/user1"><span>User 1</span></a></div>
          <div data-testid="tweetText"><span>一级评论：When is demo?</span></div>
          <a href="/user1/status/1001"><time>45m</time></a>
        </article>
        <article data-testid="tweet" id="tweet-current">
          <div data-testid="User-Name"><a href="/user2"><span>User 2</span></a></div>
          <div><span>Replying to </span><a href="/user1">@user1</a></div>
          <div data-testid="tweetText"><span>二级评论：Probably next month.</span></div>
          <a href="/user2/status/1002"><time>30m</time></a>
        </article>
      `;
      document.body.innerHTML = threadHtml;
      const currentTweetEl = document.getElementById('tweet-current')!;

      const postData = await adapter.extract(currentTweetEl);
      expect(postData).not.toBeNull();
      expect(postData?.contextThread).toBeDefined();

      // 验证上级回复正确识别为 User 1
      expect(postData?.contextThread?.parentPost?.author.name).toBe('User 1');
      expect(postData?.contextThread?.parentPost?.content).toBe('一级评论：When is demo?');

      // 验证主帖
      expect(postData?.contextThread?.rootPost?.author.name).toBe('Elon Musk');
      expect(postData?.contextThread?.rootPost?.content).toBe('主帖内容：Optimus release date');
    });

    it('当评论直接回复主帖（即使上方有其他兄弟评论）时，正确排除无关的上一个评论，仅保留主帖', async () => {
      const threadHtml = `
        <article data-testid="tweet" id="tweet-root">
          <div data-testid="User-Name"><a href="/elonmusk"><span>Elon Musk</span></a></div>
          <div data-testid="tweetText"><span>主帖内容：Optimus release date</span></div>
          <a href="/elonmusk/status/1000"><time>1h</time></a>
        </article>
        <article data-testid="tweet" id="tweet-sibling">
          <div data-testid="User-Name"><a href="/user1"><span>User 1</span></a></div>
          <div><span>Replying to </span><a href="/elonmusk">@elonmusk</a></div>
          <div data-testid="tweetText"><span>兄弟评论1：Cool!</span></div>
          <a href="/user1/status/1001"><time>45m</time></a>
        </article>
        <article data-testid="tweet" id="tweet-current">
          <div data-testid="User-Name"><a href="/user2"><span>User 2</span></a></div>
          <div><span>Replying to </span><a href="/elonmusk">@elonmusk</a></div>
          <div data-testid="tweetText"><span>兄弟评论2（直接回复主帖）：Amazing progress.</span></div>
          <a href="/user2/status/1002"><time>30m</time></a>
        </article>
      `;
      document.body.innerHTML = threadHtml;
      const currentTweetEl = document.getElementById('tweet-current')!;

      const postData = await adapter.extract(currentTweetEl);
      expect(postData).not.toBeNull();
      expect(postData?.contextThread).toBeDefined();

      // 验证由于当前评论直接回复 @elonmusk，上方的 User 1 兄弟评论被正确排除（parentPost 为 undefined）
      expect(postData?.contextThread?.parentPost).toBeUndefined();
    });

    const contextTweet = (id: string, author: string, text: string, connector = false) => `
      <article data-testid="tweet" id="tweet-${id}">
        <div>${connector ? '<div style="width:2px;height:24px;background-color:rgb(50,50,50)"></div>' : ''}<div data-testid="Tweet-User-Avatar"><img src="https://example.com/avatar.jpg"></div>${connector ? '<div style="width:2px;height:24px;background-color:rgb(50,50,50)"></div>' : ''}</div>
        <div data-testid="User-Name"><a href="/${author}">${author}</a></div>
        <div data-testid="tweetText">${text}</div>
        <a href="/${author}/status/${id}"><time>Oct 19</time></a>
      </article>`;

    it('includes the loaded original post when opening a first-level reply URL directly', async () => {
      Object.defineProperty(window, 'location', { value: new URL('https://x.com/Stan82Stan/status/2112091361142813090?s=20'), writable: true });
      document.body.innerHTML = contextTweet('2000', 'elonmusk', 'Next year, I will give one of my SpaceX shares to every kid in America.', true)
        + contextTweet('2112091361142813090', 'Stan82Stan', 'Now all left wingers will be squealing…', true);
      const post = await adapter.extract(document.getElementById('tweet-2112091361142813090')!);
      expect(post?.contextThread?.rootPost?.author.name).toBe('elonmusk');
      expect(post?.contextThread?.rootPost?.content).toContain('SpaceX shares');
      expect(post?.contextThread?.parentPost).toBeUndefined();
      expect(post?.url).toBe('https://x.com/Stan82Stan/status/2112091361142813090');
    });

    it('does not treat an unrelated earlier post as the parent of the focal tweet', async () => {
      document.body.innerHTML = contextTweet('900', 'other', 'Unrelated post', true)
        + contextTweet('1000', 'elonmusk', 'A new standalone post mentioning @other');
      expect((await adapter.extract(document.getElementById('tweet-1000')!))?.contextThread).toBeUndefined();
    });

    it('preserves the distinction between a first-level reply and a deeper focal reply', async () => {
      Object.defineProperty(window, 'location', { value: new URL('https://x.com/child/status/1002'), writable: true });
      document.body.innerHTML = contextTweet('1000', 'root', 'Original post', true)
        + contextTweet('1001', 'parent', 'First reply', true) + contextTweet('1002', 'child', 'Second reply', true);
      const post = await adapter.extract(document.getElementById('tweet-1002')!);
      expect(post?.contextThread?.rootPost?.content).toBe('Original post');
      expect(post?.contextThread?.parentPost?.content).toBe('First reply');
    });

    it('retains the loaded focal post after X removes it while scrolling through replies', async () => {
      Object.defineProperty(window, 'location', { value: new URL('https://x.com/elonmusk/status/2112089556615123114'), writable: true });
      document.body.innerHTML = contextTweet('2112089556615123114', 'elonmusk', 'Next year, I will give one of my SpaceX shares to every kid in America.')
        + contextTweet('2112091361142813090', 'Stan82Stan', 'Now all left wingers will be squealing…');
      adapter.start(() => {});
      document.getElementById('tweet-2112089556615123114')!.remove();
      const post = await adapter.extract(document.getElementById('tweet-2112091361142813090')!);
      expect(post?.contextThread?.rootPost?.content).toContain('SpaceX shares');
      expect(post?.contextThread?.rootPost?.url).toBe('https://x.com/elonmusk/status/2112089556615123114');
      expect(post?.contextThread?.parentPost).toBeUndefined();
    });

    it('clears the cached root when navigating to another detail page', async () => {
      document.body.innerHTML = contextTweet('1000', 'elonmusk', 'Old root');
      adapter.start(() => {});
      Object.defineProperty(window, 'location', { value: new URL('https://x.com/other/status/2000'), writable: true });
      document.body.innerHTML = contextTweet('2001', 'reply', 'Reply on another page');
      expect((await adapter.extract(document.getElementById('tweet-2001')!))?.contextThread).toBeUndefined();
    });

    it('does not treat a sibling comment with its own downward thread as the parent', async () => {
      const line = '<div style="width:2px;height:24px;background-color:rgb(50,50,50)"></div>';
      document.body.innerHTML = contextTweet('1000', 'elonmusk', 'Root post')
        + contextTweet('1001', 'sibling', 'Other first-level comment')
        + contextTweet('1002', 'Stan82Stan', 'First-level comment');
      const siblingAvatar = document.querySelector('[id="tweet-1001"] [data-testid="Tweet-User-Avatar"]')!;
      siblingAvatar.parentElement!.appendChild(document.createRange().createContextualFragment(line));
      const post = await adapter.extract(document.getElementById('tweet-1002')!);
      expect(adapter.hasThreadConnector(document.getElementById('tweet-1001')!, 'top')).toBe(false);
      expect(adapter.hasThreadConnector(document.getElementById('tweet-1001')!, 'bottom')).toBe(true);
      expect(post?.contextThread?.parentPost).toBeUndefined();
      expect(post?.contextThread?.rootPost?.content).toBe('Root post');
    });

    it('does not use an inline mention of a sibling as proof of replying to it', async () => {
      document.body.innerHTML = contextTweet('1000', 'elonmusk', 'Root post')
        + contextTweet('1001', 'sibling', 'Other first-level comment')
        + contextTweet('1002', 'Stan82Stan', 'I agree with @sibling');
      const post = await adapter.extract(document.getElementById('tweet-1002')!);
      expect(post?.contextThread?.parentPost).toBeUndefined();
      expect(post?.contextThread?.rootPost?.content).toBe('Root post');
    });

    it('当点击主帖 (Focal Tweet) 本身时，不生成任何向上上下文 (contextThread 为 undefined)', async () => {
      // 模拟当前页面处于主帖 URL
      Object.defineProperty(window, 'location', {
        value: new URL('https://x.com/elonmusk/status/1000'),
        writable: true,
      });

      const rootHtml = `
        <article data-testid="tweet" id="tweet-root">
          <div data-testid="User-Name"><a href="/elonmusk"><span>Elon Musk</span></a></div>
          <div data-testid="tweetText"><span>主帖内容：Optimus release date</span></div>
          <a href="/elonmusk/status/1000"><time>1h</time></a>
        </article>
      `;
      document.body.innerHTML = rootHtml;
      const rootTweetEl = document.getElementById('tweet-root')!;

      const postData = await adapter.extract(rootTweetEl);
      expect(postData).not.toBeNull();
      // 主帖自身绝不生成向上上下文
      expect(postData?.contextThread).toBeUndefined();
    });

    it('当页面存在主帖作者的其他散落评论时，精准识别主帖与评论，不将同一作者的其他回复误认作父级', async () => {
      Object.defineProperty(window, 'location', {
        value: new URL('https://x.com/xiqingongzi/status/2098267710362898575'),
        writable: true,
      });

      const threadHtml = `
        <article data-testid="tweet" id="tweet-root">
          <div data-testid="User-Name"><a href="/xiqingongzi"><span>Bestony | 白宦成</span></a></div>
          <div data-testid="tweetText"><span>主帖内容：忘了和大家说，我曾经是飞书开放平台负责 OpenAPI 治理和审批的产品经理</span></div>
          <a href="/xiqingongzi/status/2098267710362898575"><time>4h</time></a>
        </article>
        <article data-testid="tweet" id="tweet-other-reply">
          <div data-testid="User-Name"><a href="/xiqingongzi"><span>Bestony | 白宦成</span></a></div>
          <div><span>Replying to </span><a href="/user_other">@user_other</a></div>
          <div data-testid="tweetText"><span>评论回复：会涉及到 breaking changes</span></div>
          <a href="/xiqingongzi/status/2098270000000000000"><time>3h</time></a>
        </article>
        <article data-testid="tweet" id="tweet-evan">
          <div data-testid="User-Name"><a href="/RanRan113080440"><span>Evan</span></a></div>
          <div><span>Replying to </span><a href="/xiqingongzi">@xiqingongzi</a></div>
          <div data-testid="tweetText"><span>评论内容：既然遇到了，我就先骂一下，你们字节的那些开发文档</span></div>
          <a href="/RanRan113080440/status/2098280768472793526"><time>2h</time></a>
        </article>
      `;
      document.body.innerHTML = threadHtml;
      const evanTweetEl = document.getElementById('tweet-evan')!;

      const postData = await adapter.extract(evanTweetEl);
      expect(postData).not.toBeNull();
      expect(postData?.contextThread).toBeDefined();

      // 验证由于 Evan 与 tweet-other-reply 之间没有 Thread 连线且 Evan 是直接评论主帖，parentPost 必须为 undefined
      expect(postData?.contextThread?.parentPost).toBeUndefined();

      // 验证 rootPost 精准命中真正的主帖，而不是那条 breaking changes 评论
      expect(postData?.contextThread?.rootPost?.url).toContain('2098267710362898575');
      expect(postData?.contextThread?.rootPost?.content).toContain('忘了和大家说');
    });

    it('当评论上方存在 Starlink 等推广广告推文时，广告被彻底过滤，评论精准关联真实主帖且 parentPost 为 undefined', async () => {
      Object.defineProperty(window, 'location', {
        value: new URL('https://x.com/xiqingongzi/status/2098267710362898575'),
        writable: true,
      });

      const threadHtml = `
        <article data-testid="tweet" id="tweet-root">
          <div data-testid="User-Name"><a href="/xiqingongzi"><span>Bestony | 白宦成</span></a></div>
          <div data-testid="tweetText"><span>主帖内容：忘了和大家说</span></div>
          <a href="/xiqingongzi/status/2098267710362898575"><time>4h</time></a>
        </article>
        <article data-testid="tweet" id="tweet-ad">
          <div data-testid="User-Name"><a href="/Starlink"><span>Starlink</span></a></div>
          <div><span>Ad</span></div>
          <div data-testid="tweetText"><span>High-speed internet anywhere. Order now.</span></div>
          <!-- 广告推文通常没有常规的 /status/ 链接 -->
          <a href="https://starlink.com/ads"><span>Sponsored</span></a>
        </article>
        <article data-testid="tweet" id="tweet-evan">
          <div data-testid="User-Name"><a href="/RanRan113080440"><span>Evan</span></a></div>
          <!-- 一级评论正文上方无 Replying to @Starlink -->
          <div data-testid="tweetText"><span>评论内容：既然遇到了，我就先骂一下</span></div>
          <a href="/RanRan113080440/status/2098280768472793526"><time>2h</time></a>
        </article>
      `;
      document.body.innerHTML = threadHtml;
      const evanTweetEl = document.getElementById('tweet-evan')!;

      const postData = await adapter.extract(evanTweetEl);
      expect(postData).not.toBeNull();
      expect(postData?.contextThread).toBeDefined();

      // 验证 Starlink 广告被完全过滤，parentPost 为 undefined
      expect(postData?.contextThread?.parentPost).toBeUndefined();

      // 验证 rootPost 仍为真实主帖 Bestony
      expect(postData?.contextThread?.rootPost?.author.name).toBe('Bestony | 白宦成');
    });

    it('当点击二级回复（如 Bestony 回复 Evan 的评论）时，精准识别 parentPost (Evan) 与 rootPost (Bestony 主帖)', async () => {
      Object.defineProperty(window, 'location', {
        value: new URL('https://x.com/xiqingongzi/status/2098267710362898575'),
        writable: true,
      });

      const threadHtml = `
        <article data-testid="tweet" id="tweet-root">
          <div data-testid="User-Name"><a href="/xiqingongzi"><span>Bestony | 白宦成</span></a></div>
          <div data-testid="tweetText"><span>主帖内容：忘了和大家说</span></div>
          <a href="/xiqingongzi/status/2098267710362898575"><time>4h</time></a>
        </article>
        <div data-testid="cellInnerDiv">
          <article data-testid="tweet" id="tweet-evan">
            <div data-testid="User-Name"><a href="/RanRan113080440"><span>Evan</span></a></div>
            <div data-testid="tweetText"><span>评论内容：既然遇到了，我就先骂一下</span></div>
            <a href="/RanRan113080440/status/2098280768472793526"><time>2h</time></a>
          </article>
          <article data-testid="tweet" id="tweet-bestony-reply">
            <div data-testid="User-Name"><a href="/xiqingongzi"><span>Bestony | 白宦成</span></a></div>
            <div data-testid="tweetText"><span>@RanRan113080440 这里几个事：1. 飞书的文档真的治理过；我们再友商里不算差</span></div>
            <a href="/xiqingongzi/status/2098285000000000000"><time>1h</time></a>
          </article>
        </div>
      `;
      document.body.innerHTML = threadHtml;
      const bestonyReplyEl = document.getElementById('tweet-bestony-reply')!;

      const postData = await adapter.extract(bestonyReplyEl);
      expect(postData).not.toBeNull();
      expect(postData?.contextThread).toBeDefined();

      // 验证精准提取 Evan 为直接上级评论
      expect(postData?.contextThread?.parentPost?.author.name).toBe('Evan');
      expect(postData?.contextThread?.parentPost?.content).toContain('既然遇到了，我就先骂一下');

      // 验证精准提取 Bestony 主帖为顶层 Root Post
      expect(postData?.contextThread?.rootPost?.author.name).toBe('Bestony | 白宦成');
      expect(postData?.contextThread?.rootPost?.content).toContain('忘了和大家说');
    });
  });
});
