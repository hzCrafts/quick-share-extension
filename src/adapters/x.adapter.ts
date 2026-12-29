import { BaseAdapter, type OnShareTrigger, type ExcerptSelection } from './base';
import type { PostData, PostMedia } from '@/types/post';
import { mediaLayoutClasses, videoPairColumns } from '@/utils/media-layout';
import { cleanShareUrl } from '@/utils/url';
import { sanitizeHtmlForCard } from '@/utils/exporter';

// Keep injection, excerpts and reply lookup on the same post boundary.
const TWEET_SELECTOR = [
  '[data-testid="tweet"]',
  'article:has([data-engagement-action="share"]):has([data-post-avatar], [data-anchor-to-hovered-child])',
  'article:has([data-testid="User-Name"]):has(a[href*="/status/"] time):not(:has([data-testid="tweet"]))',
].join(', ');
const AUTHOR = '[data-testid="User-Name"], [data-anchor-to-hovered-child]';
const TEXT = 'div[data-testid="tweetText"], div[lang][dir="auto"]';
const ARTICLE_BODY = '[data-testid="twitterArticleRichTextView"], [data-article-body-html]';
const ACTION_GROUP = '[role="group"], [role="toolbar"]';
const NON_ACTION_AREA = [
  '[data-testid="quoteTweet"]', '[data-testid="tweetPhoto"]', '[data-testid="videoPlayer"]',
  '[data-slot="embedded-tweet-frame"]', '[role="link"][tabindex="0"]', '[aria-hidden="true"]', '[hidden]',
].join(', ');
const LINK_CARD_SELECTOR = '[data-testid="card.wrapper"], [data-testid="card.layoutLarge.detail"], [data-testid="card.layoutSmall.detail"], [data-testid="linkCard"]';

export class XAdapter extends BaseAdapter {
  readonly platform = 'x';
  readonly name = 'X';
  private cachedFocalId: string | null = null;
  private cachedFocalHtml = '';
  private cachedFocalPost: Promise<PostData | null> | null = null;
  private readonly buttons = new WeakMap<HTMLElement, HTMLElement>();
  private observer: MutationObserver | null = null;
  private onShareCallback: OnShareTrigger | null = null;

  match(url: URL): boolean {
    return ['x.com', 'twitter.com'].some(domain => url.hostname === domain || url.hostname.endsWith(`.${domain}`));
  }

  start(onShare: OnShareTrigger): void {
    this.onShareCallback = onShare;
    this.observer?.disconnect();
    this.observer = new MutationObserver(() => {
      this.scanAndInject();
    });

    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ['role', 'data-testid', 'data-engagement-action', 'data-anchor-to-hovered-child', 'hidden', 'aria-hidden'],
    });
    this.scanAndInject();
  }

  stop(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    this.cachedFocalId = null;
    this.cachedFocalHtml = '';
    this.cachedFocalPost = null;
    document.querySelectorAll('.quick-share-x-wrapper').forEach((el) => el.remove());
  }

  /**
   * 检查选区节点是否处于 X 推文容器内部
   */
  findEntityFromNode(node: Node): HTMLElement | null {
    const el = (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement) as HTMLElement | null;
    if (!el) return null;
    return el.closest<HTMLElement>(TWEET_SELECTOR);
  }

  /**
   * 获取 X 推文的正文根容器
   */
  getContentRootFromEntity(entity: HTMLElement): HTMLElement | null {
    return this.getArticleView(entity)?.querySelector<HTMLElement>(ARTICLE_BODY)
      || entity.querySelector<HTMLElement>(TEXT) || entity;
  }

  private getArticleView(entity: HTMLElement): HTMLElement | undefined {
    const quote = this.findQuoteElement(entity);
    const title = entity.querySelector<HTMLElement>('[data-article-part="title"]');
    if (title && !quote?.contains(title) && title.parentElement?.querySelector('[data-article-body-html]')) {
      return title.parentElement;
    }
    return Array.from(entity.querySelectorAll<HTMLElement>('[data-testid="twitterArticleReadView"]'))
      .find(view => !quote?.contains(view) && !!view.querySelector('[data-testid="twitterArticleRichTextView"]'));
  }

  private extractArticleHeader(entity: HTMLElement): PostData['article'] {
    const view = this.getArticleView(entity);
    const titleEl = view?.querySelector<HTMLElement>('[data-testid="twitter-article-title"], [data-article-part="title"]');
    const title = titleEl?.textContent?.trim();
    if (!view || !titleEl || !title) return;
    // Only a header image before the title is a cover. Never substitute an
    // avatar, an inline body image, a quote's cover or page-wide OG metadata.
    const cover = Array.from(view.querySelectorAll<HTMLImageElement>('img')).find(img =>
      !!(titleEl.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_PRECEDING)
      && !img.closest('[data-testid="twitterArticleRichTextView"]')
      && !img.src.includes('profile_images')
    );
    let coverUrl: string | undefined;
    if (cover?.getAttribute('src')) {
      try {
        const url = new URL(cover.getAttribute('src')!, window.location.href);
        if (['https:', 'http:'].includes(url.protocol)) {
          if (url.hostname === 'pbs.twimg.com') url.searchParams.set('name', 'large');
          coverUrl = url.href;
        }
      } catch { /* Missing/invalid covers leave a title-only header. */ }
    }
    return { title, ...(coverUrl ? { coverUrl } : {}) };
  }

  /** Keep only this detail page's loaded post when X virtualizes it away. */
  private rememberFocalPost(tweets: HTMLElement[]): void {
    const id = this.getFocalTweetId();
    if (id !== this.cachedFocalId) {
      this.cachedFocalId = id;
      this.cachedFocalHtml = '';
      this.cachedFocalPost = null;
    }
    if (!id) return;
    const root = tweets.find(tweet => this.extractTweetId(tweet) === id);
    if (!root || this.isPromotedTweet(root)) return;
    // Exclude our injected button so injection does not invalidate the snapshot.
    const clone = root.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('.quick-share-x-wrapper').forEach(el => el.remove());
    const html = clone.innerHTML;
    if (html === this.cachedFocalHtml) return;
    this.cachedFocalHtml = html;
    this.cachedFocalPost = this.extract(root, undefined, true);
  }

  private findActionRow(tweet: HTMLElement): HTMLElement | null {
    const belongsToPost = (el: HTMLElement) => {
      const excluded = el.closest(NON_ACTION_AREA);
      return (!excluded || excluded === tweet || !tweet.contains(excluded)) && el.closest(TWEET_SELECTOR) === tweet;
    };

    // X's new action bar has no test IDs. Never guess from a carousel or
    // the reply composer while the native controls are still loading.
    const shares = tweet.querySelectorAll<HTMLElement>('[data-engagement-action="share"]');
    if (shares.length) {
      const share = Array.from(shares).find(belongsToPost);
      // Some reply rows have no group role. The first wrapper only holds
      // bookmark + share, so walk up to the row containing reply as well.
      for (let row = share?.parentElement; row && row !== tweet; row = row.parentElement) {
        if (row.matches(ACTION_GROUP) || row.querySelector('[data-engagement-action="reply"]')) return row;
      }
      return null;
    }

    // Prefer the native controls. A media carousel can be the first "group",
    // and the actual action row may have no group role at all.
    const controls = Array.from(tweet.querySelectorAll<HTMLElement>(
      '[data-testid="reply"], [data-testid="retweet"], [data-testid="unretweet"], [data-testid="like"], [data-testid="unlike"]'
    )).filter(belongsToPost);
    for (let row = controls[0]?.parentElement; row && row !== tweet; row = row.parentElement) {
      if (controls.length > 1 ? controls.every(control => row.contains(control)) : row.matches(ACTION_GROUP)) return row;
    }
    // During hydration the only group may still be the media carousel.
    const groups = tweet.querySelectorAll<HTMLElement>(ACTION_GROUP);
    return Array.from(groups).reverse().find(group =>
      belongsToPost(group) && !group.querySelector('[data-testid="tweetPhoto"], [data-testid="videoPlayer"], [data-testid="tweetText"]')
    ) ?? null;
  }

  private scanAndInject(): void {
    const tweets = document.querySelectorAll<HTMLElement>(TWEET_SELECTOR);
    this.rememberFocalPost(Array.from(tweets));
    tweets.forEach((tweet) => {
      const actionGroup = this.findActionRow(tweet);
      const mounted = this.buttons.get(tweet);
      if (actionGroup && mounted?.parentElement === actionGroup && mounted.firstElementChild) return;
      mounted?.remove();
      if (!actionGroup) return;
      // Cloned rows retain markup but lose listeners. Only replace a row
      // we owned, so two installed copies cannot keep replacing each other.
      const existing = actionGroup.querySelector(':scope > .quick-share-x-wrapper');
      if (existing && !mounted) return;
      existing?.remove();

      const wrapper = document.createElement('div');
      wrapper.className = 'quick-share-x-wrapper';
      wrapper.style.display = 'inline-flex';
      wrapper.style.alignItems = 'center';
      wrapper.style.justifyContent = 'center';
      wrapper.style.cursor = 'pointer';
      wrapper.style.padding = '0 6px';
      wrapper.style.color = 'rgb(113, 118, 123)';

      const btn = this.createShareButton(() => {
        if (this.onShareCallback) {
          this.onShareCallback(
            (async () => {
              await this.ensureExpanded(tweet);
              return this.extract(tweet);
            })()
          );
        }
      }, 'QuickShare 一键制图分享', 22);

      btn.style.background = 'transparent';
      btn.style.border = 'none';
      btn.style.cursor = 'pointer';
      btn.style.display = 'flex';
      btn.style.alignItems = 'center';
      btn.style.justifyContent = 'center';
      btn.style.padding = '4px';
      btn.style.borderRadius = '9999px';
      btn.style.color = 'inherit';
      btn.style.transition = 'background-color 0.2s, transform 0.15s';
      btn.onmouseenter = () => {
        btn.style.backgroundColor = 'rgba(29, 155, 240, 0.12)';
        btn.style.transform = 'scale(1.08)';
      };
      btn.onmouseleave = () => {
        btn.style.backgroundColor = 'transparent';
        btn.style.transform = 'scale(1)';
      };

      wrapper.appendChild(btn);
      this.buttons.set(tweet, wrapper);
      actionGroup.appendChild(wrapper);
    });
  }

  /**
   * 检查长推文是否有「Show more / 显示更多」，若有则自动点击展开
   */
  private async ensureExpanded(tweet: HTMLElement): Promise<void> {
    const showMoreSelectors = [
      'button[data-testid="tweet-text-show-more-link"]',
      'div[data-testid="tweetText"] + div[role="button"]',
      'div[role="button"][tabindex="0"]',
    ];

    for (const selector of showMoreSelectors) {
      const candidates = tweet.querySelectorAll<HTMLElement>(selector);
      for (const btn of candidates) {
        const text = btn.textContent?.trim().toLowerCase() || '';
        if (text.includes('show more') || text.includes('显示更多') || text.includes('展开')) {
          btn.click();
          await new Promise<void>((resolve) => setTimeout(resolve, 150));
          return;
        }
      }
    }
  }

  async extract(tweet?: HTMLElement, selection?: ExcerptSelection, skipContext = false): Promise<PostData | null> {
    if (!tweet) return null;

    try {
      const author = this.readAuthor(tweet);

      // 提取时间与原文链接并清洗
      const timeEl = this.getOwnTimestamp(tweet);
      const timeParentLink = timeEl?.closest('a');
      let rawUrl = timeParentLink ? (timeParentLink.getAttribute('href') || timeParentLink.href) : window.location.href;
      if (rawUrl.startsWith('/')) {
        rawUrl = `https://x.com${rawUrl}`;
      }
      const cleanUrl = cleanShareUrl(rawUrl);

      // 1. 提取正文内容与富文本 HTML
      let content = '';
      let contentHtml: string | undefined = undefined;
      let quoteHtml: string | undefined;
      let quoteElement: HTMLElement | undefined;
      let excerptBeforeHtml: string | undefined = undefined;
      let excerptAfterHtml: string | undefined = undefined;
      const isExcerpt = Boolean(selection);

      const articleView = this.getArticleView(tweet);
      const articleBody = articleView?.querySelector<HTMLElement>('[data-article-body-html]');
      if (selection) {
        // 划选引述模式：保留富文本结构并提取前后上下文
        content = selection.selectedText.trim();
        const temp = document.createElement('div');
        temp.innerHTML = selection.selectedHtml || selection.selectedText.trim();
        this.convertNewlinesToBr(temp);
        contentHtml = sanitizeHtmlForCard(temp.innerHTML);

        if (selection.beforeHtml) {
          const beforeTemp = document.createElement('div');
          beforeTemp.innerHTML = selection.beforeHtml;
          this.convertNewlinesToBr(beforeTemp);
          excerptBeforeHtml = sanitizeHtmlForCard(beforeTemp.innerHTML);
        }
        if (selection.afterHtml) {
          const afterTemp = document.createElement('div');
          afterTemp.innerHTML = selection.afterHtml;
          this.convertNewlinesToBr(afterTemp);
          excerptAfterHtml = sanitizeHtmlForCard(afterTemp.innerHTML);
        }
      } else if (articleView && articleBody) {
        // Keep the new reader's images inline. The byline is already in the
        // card header and the body wrapper also contains X's stylesheet.
        const article = document.createElement('div');
        for (const part of articleView.querySelectorAll('[data-article-part="cover"] img, [data-article-part="title"], [data-article-body-html]')) {
          article.appendChild(part.cloneNode(true));
        }
        contentHtml = sanitizeHtmlForCard(article.innerHTML);
        content = article.textContent?.trim() || '';
      } else {
        // When the outer post has media but no text, the first tweetText
        // belongs to the quote. Render it only inside its native frame.
        const quoteData = this.extractQuoteTweet(tweet);
        const tweetTextEl = Array.from(tweet.querySelectorAll<HTMLElement>(TEXT))
          .find(el => !quoteData?.element.contains(el));
        if (tweetTextEl) {
          const clone = tweetTextEl.cloneNode(true) as HTMLElement;
          const links = clone.querySelectorAll<HTMLAnchorElement>('a');
          links.forEach((a) => {
            const href = a.getAttribute('href') || '';
            const text = a.textContent?.trim() || '';
            if (text.startsWith('@') || text.startsWith('#')) return;
            let actualUrl = a.title || href;
            if (actualUrl.startsWith('/')) {
              actualUrl = `https://x.com${actualUrl}`;
            }
            const span = document.createElement('span');
            span.textContent = ` ${actualUrl} `;
            a.replaceWith(span);
          });

          // 将 X 原生文本节点中的 \n 换行符显式转换为 <br />，确保排版换行 100% 保真
          this.convertNewlinesToBr(clone);

          // 处理推文内嵌表情 emoji <img> 保持行内尺寸与对齐
          clone.querySelectorAll<HTMLImageElement>('img').forEach((img) => {
            if (img.src && (img.src.includes('emoji') || img.alt)) {
              img.className = 'inline-block w-4 h-4 align-text-bottom mx-0.5';
            }
          });

          content = clone.textContent?.trim() || '';
          contentHtml = sanitizeHtmlForCard(clone.innerHTML);
        }

        // 检查 Link Card / 网页链接卡片
        const cardEl = tweet.querySelector<HTMLElement>(
          'div[data-testid="card.wrapper"], [data-testid="card.layoutLarge.detail"], [data-testid="card.layoutSmall.detail"], div[data-testid="linkCard"], a[target="_blank"][role="link"]'
        );
        let cardUrl = '';
        if (cardEl) {
          const cardLink = cardEl.tagName.toLowerCase() === 'a' ? (cardEl as HTMLAnchorElement) : cardEl.querySelector<HTMLAnchorElement>('a[href]');
          if (cardLink) {
            const rawCardHref = cardLink.getAttribute('href') || cardLink.title || '';
            if (rawCardHref && (rawCardHref.startsWith('http') || !rawCardHref.startsWith('/'))) {
              cardUrl = cleanShareUrl(rawCardHref);
            }
          }
        }

        // 如果正文中未包含卡片链接，则附在正文末尾（排版位于图片上方）
        if (cardUrl && !content.includes(cardUrl)) {
          content = content ? `${content}\n\n${cardUrl}` : cardUrl;
          if (contentHtml) {
            contentHtml += `<p><a href="${cardUrl}">${cardUrl}</a></p>`;
          }
        }

        // 检查是否存在转发/引用原帖 (Quote Tweet)
        if (quoteData) {
          content += quoteData.text;
          quoteHtml = quoteData.html;
          quoteElement = quoteData.element;
        }
      }

      // 2. 提取当前推文自身的独立配图与视频（严格排除 Quote Tweet 原帖内的图片/视频）
      let mediaList: PostMedia[] | undefined = undefined;
      if (!selection && !articleBody) {
        const list = this.extractMedia(tweet, quoteElement || undefined);

        if (list.length > 0) mediaList = list;
      }

      // 3. 提取推文上下文对话链 (上级回复 / 主帖)
      let contextThread = undefined;
      if (!skipContext && !selection) {
        contextThread = await this.findContextThread(tweet);
      }

      return {
        id: cleanUrl,
        platform: 'x',
        createdAt: timeEl?.getAttribute('datetime') || this.statusDate(timeParentLink),
        url: cleanUrl,
        author,
        content,
        contentHtml,
        quoteHtml,
        isExcerpt,
        ...(selection ? { article: this.extractArticleHeader(tweet) } : {}),
        excerptBeforeHtml,
        excerptAfterHtml,
        media: mediaList,
        contextThread,
      };
    } catch (err) {
      console.error('[QuickShare] Failed to extract tweet data:', err);
      return null;
    }
  }

  /**
   * 从推文节点提取其唯一的推文 ID (Tweet ID)
   */
  extractTweetId(tweet: HTMLElement): string | null {
    const timeLink = this.getOwnTimestamp(tweet)?.closest<HTMLAnchorElement>('a');
    const href = timeLink?.getAttribute('href') || timeLink?.href || '';
    const match = href.match(/\/status\/(\d+)/);
    return match ? match[1] : null;
  }

  /**
   * 获取当前页面 URL 中的焦点/主推文 ID (Focal Tweet ID)
   */
  getFocalTweetId(): string | null {
    if (typeof window === 'undefined' || !window.location) return null;
    const match = window.location.pathname.match(/\/status\/(\d+)/);
    return match ? match[1] : null;
  }

  /**
   * 提取推文的作者 Handle (如 "@username")
   */
  extractAuthorHandle(tweet: HTMLElement): string {
    return this.readAuthor(tweet).handle || '';
  }

  private readAuthor(root: HTMLElement, fallback = 'Unknown'): PostData['author'] {
    const header = root.querySelector(AUTHOR);
    // The new layout starts with an image-only link. Embedded posts use
    // plain name and handle elements instead of links.
    const links = Array.from(header?.querySelectorAll('a') ?? []).filter(a => a.textContent?.trim());
    const parts = header?.textContent?.split('@') ?? [];
    const name = links[0]?.textContent?.trim() || header?.querySelector('[dir="auto"]')?.textContent?.trim()
      || parts[0]?.trim() || fallback;
    const handle = links.slice(1).find(a => a.textContent?.trim().startsWith('@'))?.textContent?.trim()
      || header?.querySelector('span[dir="ltr"]')?.textContent?.trim().match(/^@\w+/)?.[0]
      || links[0]?.getAttribute('href')?.replace(/^\//, '@')
      || (parts[1] ? '@' + parts[1].split('·')[0]?.trim() : '');
    const avatar = header?.querySelector<HTMLImageElement>('img[alt^="@"], img[src*="profile_images"]')
      || root.querySelector<HTMLImageElement>('[data-testid="Tweet-User-Avatar"] img, img[src*="profile_images"]');
    return { name, handle, avatarUrl: avatar?.getAttribute('src') || avatar?.src };
  }

  /**
   * 提取正文之外的回复目标，正文提及不能证明父子关系
   */
  extractRepliedHandles(tweet: HTMLElement): string[] {
    const handles: string[] = [];
    const userNameEl = tweet.querySelector(AUTHOR);

    // 1. 扫描推文内所有用户链接 (排除操作栏和头像)
    const allLinks = Array.from(tweet.querySelectorAll<HTMLAnchorElement>('a[href^="/"]'));
    for (const a of allLinks) {
      if (a.closest(`${TEXT}, [data-testid="quoteTweet"], [role="link"][tabindex="0"]`)) continue;
      if (a.closest('div[role="group"]') || a.closest('div[data-testid="Tweet-User-Avatar"]')) continue;
      if (userNameEl && userNameEl.contains(a)) continue;

      const text = a.textContent?.trim() || '';
      const href = a.getAttribute('href') || '';
      if (text.startsWith('@')) {
        const clean = text.toLowerCase();
        if (!handles.includes(clean)) {
          handles.push(clean);
        }
      } else if (href.startsWith('/') && !href.includes('/status/') && !href.includes('/i/')) {
        const clean = `@${href.replace(/^\//, '').split('/')[0]}`.toLowerCase();
        if (clean !== '@' && !handles.includes(clean)) {
          handles.push(clean);
        }
      }
    }

    return handles;
  }

  /**
   * 检查推文节点是否存在垂直 Thread 连接线 (视觉连线)
   */
  hasThreadConnector(tweet: HTMLElement, position: 'top' | 'bottom'): boolean {
    const avatar = tweet.querySelector<HTMLElement>('div[data-testid="Tweet-User-Avatar"], [data-post-avatar]');
    const avatarCol = avatar?.parentElement;
    if (!avatarCol || !avatar) return false;

    // X can put the upper segment in a separate row above the avatar column.
    // Outside the column require a measured line aligned with this avatar.
    const avatarRect = avatar.getBoundingClientRect();
    const lineCandidates = tweet.querySelectorAll<HTMLElement>('div, span');
    for (const el of lineCandidates) {
      const inColumn = avatarCol.contains(el);
      if (!inColumn && (!avatarRect.height || el.hasChildNodes())) continue;
      if (avatar.contains(el) || el.contains(avatar) || el.closest('[data-testid="tweetText"], [data-testid="quoteTweet"], div[role="link"], [role="group"]')) continue;
      const lineRect = el.getBoundingClientRect();
      if (avatarRect.height) {
        if (lineRect.width < 1 || lineRect.width > 6 || lineRect.height < 6) continue;
        const centerOffset = lineRect.left + lineRect.width / 2 - (avatarRect.left + avatarRect.width / 2);
        const gap = position === 'top' ? avatarRect.top - lineRect.bottom : lineRect.top - avatarRect.bottom;
        if (Math.abs(centerOffset) > 3 || gap < -1 || gap > 12) continue;
      } else {
        // Only use DOM order inside the avatar column when layout is unavailable.
        const style = window.getComputedStyle(el);
        const width = parseFloat(style.width);
        if (!(width >= 1 && width <= 6 && parseFloat(style.height) >= 6)) continue;
        const order = el.compareDocumentPosition(avatar);
        if (!(order & (position === 'top' ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING))) continue;
      }
      const bg = window.getComputedStyle(el).backgroundColor;
      if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') return true;
    }
    return false;
  }

  /**
   * 检查两个推文是否处于同一个 DOM Conversation 容器 / cellInnerDiv 内
   */
  isSameConversationContainer(tweetA: HTMLElement, tweetB: HTMLElement): boolean {
    return ['[data-testid="conversationthread"]', '[data-testid="cellInnerDiv"]'].some(selector => {
      const container = tweetA.closest(selector);
      return container && container === tweetB.closest(selector);
    });
  }

  /**
   * 检查推文是否为赞助/推广广告推文 (Promoted / Ad Tweet)
   */
  isPromotedTweet(tweet: HTMLElement): boolean {
    // 1. 检查推文是否缺少常规 time 链接（广告推文通常没有标准的推文发布时间 /status/ 链接）
    const timeLink = this.getOwnTimestamp(tweet)?.closest<HTMLAnchorElement>('a');
    const href = timeLink?.getAttribute('href') || timeLink?.href || '';
    if (!timeLink || !href.includes('/status/')) {
      return true;
    }

    // 2. 检查是否有独立的推广/广告标记
    const badges = tweet.querySelectorAll('span, div');
    for (const el of badges) {
      if (el.children.length === 0) {
        const text = el.textContent?.trim() || '';
        if (text === 'Ad' || text === 'Promoted' || text === '推广' || text === '赞助' || text === '广告') {
          return true;
        }
      }
    }

    return false;
  }

  /**
   * 严格验证 candidate 上级推文是否为当前推文真实的直接父回复
   */
  private isValidParentTweet(currentTweet: HTMLElement, parentCandidate: HTMLElement, rootHandle: string): boolean {
    if (this.isPromotedTweet(parentCandidate)) return false;

    const parentTweetId = this.extractTweetId(parentCandidate);
    if (!parentTweetId) return false;
    const parentHandle = this.extractAuthorHandle(parentCandidate).toLowerCase();
    rootHandle = rootHandle.toLowerCase();
    const repliedHandles = this.extractRepliedHandles(currentTweet);

    // An explicit reply to the root is not a reply to its neighboring sibling.
    if (rootHandle && repliedHandles.includes(rootHandle) && !repliedHandles.includes(parentHandle)) return false;

    // 1. 如果当前推文明确包含指向 parentHandle 的回复或提及标记
    if (parentHandle && repliedHandles.some((h) => h === parentHandle || h === parentHandle.replace(/^@/, ''))) {
      if (parentHandle === rootHandle) {
        // 同作者多条回复时需确认连线
        return (this.hasThreadConnector(currentTweet, 'top') && this.hasThreadConnector(parentCandidate, 'bottom')) || this.isSameConversationContainer(currentTweet, parentCandidate);
      }
      return true;
    }

    // 2. 检查 DOM 容器与 Thread 物理连线
    if (this.isSameConversationContainer(currentTweet, parentCandidate)) {
      return true;
    }
    if (this.hasThreadConnector(currentTweet, 'top') && this.hasThreadConnector(parentCandidate, 'bottom')) {
      return true;
    }

    return false;
  }

  /**
   * 向上追溯当前推文的上级推文 (Parent Tweet) 与主帖 (Root Tweet)
   */
  private async findContextThread(tweet: HTMLElement): Promise<{ rootPost?: PostData; parentPost?: PostData } | undefined> {
    try {
      if (this.isPromotedTweet(tweet)) return undefined;

      const currentTweetId = this.extractTweetId(tweet);
      const focalTweetId = this.getFocalTweetId();

      if (!currentTweetId) return undefined;

      const tweets = Array.from(document.querySelectorAll<HTMLElement>(TWEET_SELECTOR))
        .filter(t => !t.parentElement?.closest(TWEET_SELECTOR));
      this.rememberFocalPost(tweets);

      // The timeline has no focal ID. As with a direct reply URL, walk only
      // explicitly connected posts. Ads and timeline boundaries break a chain.
      if (!focalTweetId || currentTweetId === focalTweetId) {
        const scope = '[role="feed"], [role="region"], [role="dialog"], [data-testid="primaryColumn"]';
        const timeline = tweet.closest(scope);
        const ancestors: HTMLElement[] = [];
        let child = tweet;
        for (let i = tweets.indexOf(tweet) - 1; i >= 0; i--) {
          const candidate = tweets[i]!;
          if (candidate.closest(scope) !== timeline || this.isPromotedTweet(candidate)
            || this.extractTweetId(candidate) === currentTweetId) break;
          const connected = this.isSameConversationContainer(child, candidate) || (
            this.hasThreadConnector(child, 'top') && this.hasThreadConnector(candidate, 'bottom')
          );
          if (!connected) break;
          ancestors.push(candidate);
          child = candidate;
        }
        if (!ancestors.length) return undefined;
        const root = ancestors[ancestors.length - 1]!;
        const [rootPost, parentPost] = await Promise.all([
          this.extract(root, undefined, true),
          ancestors.length > 1 ? this.extract(ancestors[0]!, undefined, true) : Promise.resolve(null),
        ]);
        return rootPost ? { rootPost, parentPost: parentPost || undefined } : undefined;
      }

      // 2. 精准定位真实主帖 (Root Tweet)：在 DOM 列表中查找匹配 focalTweetId 的推文
      const allTweets = tweets.filter(t => !this.isPromotedTweet(t));
      const currentIndex = allTweets.indexOf(tweet);
      if (currentIndex < 0) return undefined;
      const rootTweet = allTweets.find(t => this.extractTweetId(t) === focalTweetId);

      // 主帖必须已加载且位于当前评论之前，不能引用自己或后续推荐。
      if (rootTweet && allTweets.indexOf(rootTweet) >= currentIndex) {
        return undefined;
      }

      const rootPost = rootTweet
        ? await this.extract(rootTweet, undefined, true)
        : await this.cachedFocalPost;
      if (!rootPost) return undefined;

      // 3. 寻找并严格验证直接父级回复 (Parent Tweet)
      let parentCandidate: HTMLElement | null = null;
      if (currentIndex > 0) {
        const prev = allTweets[currentIndex - 1];
        if (prev !== tweet) {
          parentCandidate = prev;
        }
      }

      const isSameAsRoot = Boolean(parentCandidate && this.extractTweetId(parentCandidate) === focalTweetId);
      const isParentValid = Boolean(
        parentCandidate &&
        !isSameAsRoot &&
        this.isValidParentTweet(tweet, parentCandidate, rootPost.author.handle || '')
      );

      const parentPost = isParentValid && parentCandidate
        ? await this.extract(parentCandidate, undefined, true) : null;

      if (!parentPost && !rootPost) return undefined;

      return {
        parentPost: parentPost || undefined,
        rootPost: rootPost || undefined,
      };
    } catch (e) {
      console.warn('[QuickShare] Failed to find context thread:', e);
      return undefined;
    }
  }

  /**
   * 提取转发/引用的原帖 (Quote Tweet) 结构
   */
  private findQuoteElement(tweet: HTMLElement): HTMLElement | null {
    // 寻找推文容器内部的引用推文块 (role="link" 且内部含有 User-Name 或 tweetText，或者是旧版 data-testid="quoteTweet")
    const candidates = tweet.querySelectorAll<HTMLElement>(
      '[data-slot="embedded-tweet-frame"], div[role="link"], div[data-testid="quoteTweet"], [role="link"][tabindex="0"]'
    );
    let quoteEl: HTMLElement | null = null;
    for (const el of candidates) {
      if (el === tweet) continue;
      // 排除操作栏内的链接、用户头像链接、时间链接等非 Quote 卡片
      if (el.closest('div[role="group"]') || el.closest('div[data-testid="User-Name"]')) continue;
      if (el.matches('[data-slot="embedded-tweet-frame"]') || el.querySelector('[data-testid="User-Name"], [data-testid="Tweet-User-Avatar"], [data-testid="tweetText"]')) {
        quoteEl = el;
        break;
      }
    }
    return quoteEl;
  }

  private getOwnTimestamp(tweet: HTMLElement): HTMLElement | undefined {
    const quote = this.findQuoteElement(tweet);
    const own = (el: HTMLElement) => !quote?.contains(el) && el.closest(TWEET_SELECTOR) === tweet;
    const time = Array.from(tweet.querySelectorAll('time')).find(own);
    if (time) return time;
    // Detail timestamps follow the photos and quoted status. Exclude their
    // links, analytics and links in the body even when they precede the date.
    return Array.from(tweet.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]')).find(a =>
      /^\/[^/]+\/status\/\d+\/?$/.test(a.pathname) && !a.closest(`${TEXT}, ${ARTICLE_BODY}`) && own(a)
    );
  }

  private statusDate(link?: HTMLAnchorElement | null): string | undefined {
    // X now shows relative labels without <time>. Modern Snowflake IDs
    // encode the exact publication millisecond above the low 22 bits.
    const id = link?.pathname.match(/\/status\/(\d{18,19})\/?$/)?.[1];
    return id ? new Date(Number(BigInt(id) >> BigInt(22)) + 1288834974657).toISOString() : undefined;
  }

  private extractQuoteTweet(tweet: HTMLElement): { html: string; text: string; element: HTMLElement } | null {
    const quoteEl = this.findQuoteElement(tweet);
    if (!quoteEl) return null;

    const { name: quoteAuthorName, handle: quoteHandle, avatarUrl } = this.readAuthor(quoteEl, '原帖作者');
    const time = quoteEl.querySelector('time, span[data-base-ui-tooltip-trigger]')?.textContent?.trim();
    const quoteTime = time ? `· ${time}` : '';

    // 3. 提取原帖正文
    let quoteTextHtml = '';
    let quoteRawText = '';
    const tweetTextEl = quoteEl.querySelector<HTMLElement>(TEXT);
    if (tweetTextEl) {
      const clone = tweetTextEl.cloneNode(true) as HTMLElement;
      // 转换链接
      clone.querySelectorAll<HTMLAnchorElement>('a').forEach((a) => {
        const href = a.getAttribute('href') || '';
        const text = a.textContent?.trim() || '';
        if (text.startsWith('@') || text.startsWith('#')) return;
        let actualUrl = a.title || href;
        if (actualUrl.startsWith('/')) {
          actualUrl = `https://x.com${actualUrl}`;
        }
        const span = document.createElement('span');
        span.textContent = ` ${actualUrl} `;
        a.replaceWith(span);
      });
      this.convertNewlinesToBr(clone);
      clone.querySelectorAll<HTMLImageElement>('img').forEach((img) => {
        if (img.src && (img.src.includes('emoji') || img.alt)) {
          img.className = 'inline-block w-4 h-4 align-text-bottom mx-0.5';
        }
      });
      quoteTextHtml = clone.innerHTML;
      quoteRawText = clone.textContent?.trim() || '';
    }

    // Use the same ordered media extraction for native quotes and main posts.
    const quoteMedia = this.extractMedia(quoteEl, undefined, true);

    // 5. 组装嵌入式 Quote Tweet DOM
    let html = '<div class="quick-share-quote-tweet">';
    
    // Header
    html += '<div class="quick-share-quote-header">';
    if (avatarUrl) {
      html += `<img class="quick-share-quote-avatar" src="${avatarUrl}" alt="avatar" crossorigin="anonymous" />`;
    }
    html += `<span class="quick-share-quote-name">${quoteAuthorName}</span>`;
    if (quoteHandle) {
      html += `<span class="quick-share-quote-handle">${quoteHandle}</span>`;
    }
    if (quoteTime) {
      html += `<span class="quick-share-quote-time">${quoteTime}</span>`;
    }
    html += '</div>';

    // Body
    if (quoteTextHtml) {
      html += `<div class="quick-share-quote-text">${quoteTextHtml}</div>`;
    }

    // Media: keep all photos/video covers in their original order.
    if (quoteMedia.length > 0) {
      const gridClass = quoteMedia.length === 1 ? 'grid-cols-1' : Object.entries(mediaLayoutClasses(quoteMedia))
        .filter(([, enabled]) => enabled).map(([name]) => name).join(' ');
      const columns = videoPairColumns(quoteMedia);
      const gridStyle = columns ? ` style="display:grid;grid-template-columns:${columns}"` : '';
      html += `<div${gridStyle} data-qs-media-platform="x" class="quick-share-quote-media-grid ${gridClass}">`;
      quoteMedia.forEach((media) => {
        if (media.type === 'video') html += '<div class="quick-share-video-container qs-video-media-item">';
        const frame = media.displayAspectRatio ? ` data-qs-display-ratio="${media.displayAspectRatio}"` : '';
        html += `<img class="quick-share-quote-img" src="${media.posterUrl || media.url}"${frame} alt="${media.type === 'video' ? 'video thumbnail' : 'media'}" crossorigin="anonymous" />`;
        if (media.type === 'video') {
          html += '<div class="qs-video-play-badge"><svg viewBox="0 0 24 24" fill="currentColor" class="w-5 h-5 ml-0.5"><path d="M8 5v14l11-7z"/></svg></div>';
          if (media.duration) html += `<div class="qs-video-duration-badge">${media.duration}</div>`;
          html += '</div>';
        }
      });
      html += '</div>';
    }

    html += '</div>';

    const text = `\n\n[原帖 @${quoteHandle} ${quoteAuthorName}]: ${quoteRawText}`;

    return {
      html,
      text,
      element: quoteEl,
    };
  }

  /** Extract each attachment once, without letting a shared placement wrapper
   * make all players resolve to the first video's poster. */
  private extractMedia(root: HTMLElement, excluded?: HTMLElement, excludeLinkCards = false): PostMedia[] {
    const videoSelector = '[data-testid="videoComponent"], [data-testid="videoPlayer"], video';
    const photoSelector = 'div[data-testid="tweetPhoto"] img, img[src*="pbs.twimg.com/media/"], img[src*="pbs.twimg.com/card_img/"], div[data-testid="card.wrapper"] img, [data-testid="card.layoutLarge.detail"] img';
    const media: PostMedia[] = [];
    const seen = new Set<string>();
    for (const node of root.querySelectorAll<HTMLElement>(`${photoSelector}, ${videoSelector}`)) {
      if (excluded?.contains(node) || (excludeLinkCards && node.closest(LINK_CARD_SELECTOR))) continue;
      if (node.matches(videoSelector)) {
        // Process the innermost marker, then find only its own player shell.
        if (node.querySelector(videoSelector)) continue;
        const shell = node.closest<HTMLElement>('[data-testid="videoPlayer"], [data-testid="videoComponent"]');
        const container = shell && root.contains(shell) && shell.querySelectorAll('video').length <= 1 ? shell : node;
        const info = this.extractVideoInfo(container);
        if (!info || seen.has(info.posterUrl)) continue;
        seen.add(info.posterUrl);
        media.push({ type: 'video', url: info.posterUrl, posterUrl: info.posterUrl, duration: info.duration, aspectRatio: info.aspectRatio,
          displayAspectRatio: this.getMediaFrameRatio(node, root) });
      } else {
        // Quoted attachments must be explicitly marked; a link preview is not a photo.
        if (excludeLinkCards && !node.closest('[data-testid="tweetPhoto"], [data-engagement-action="media"]')) continue;
        // Video placeholders can be siblings of the player within tweetPhoto.
        if (node.closest(videoSelector) || node.closest('[data-testid="tweetPhoto"]')?.querySelector(videoSelector)) continue;
        const img = node as HTMLImageElement;
        if (!img.src || img.src.includes('emoji') || img.src.includes('profile_images')) continue;
        const url = img.src.replace(/name=[a-zA-Z0-9_]+/, 'name=large');
        if (seen.has(url)) continue;
        seen.add(url);
        const displayAspectRatio = this.getMediaFrameRatio(img, root);
        media.push({ type: 'image', url, ...(displayAspectRatio ? { displayAspectRatio } : {}) });
      }
    }
    return media;
  }

  private getMediaFrameRatio(node: HTMLElement, root: HTMLElement): number | undefined {
    // Measure the full tile, even when a carousel clips part of it offscreen.
    // Never infer the page's crop from the downloaded file's dimensions.
    const photo = node.closest<HTMLElement>('[data-testid="tweetPhoto"]');
    const frame = photo && root.contains(photo) ? photo : node;
    const { width, height } = frame.getBoundingClientRect();
    const ratio = width / height;
    return width > 0 && height > 0 && Number.isFinite(ratio) ? ratio : undefined;
  }

  /**
   * 提取视频海报 (Poster) 及视频时长
   */
  private extractVideoInfo(container: HTMLElement): { posterUrl: string; duration?: string; aspectRatio?: number } | null {
    let posterUrl = '';
    let duration: string | undefined = undefined;

    // 1. 从 video 标签提取 poster 属性
    const videoEl = container.tagName.toLowerCase() === 'video' ? (container as HTMLVideoElement) : container.querySelector<HTMLVideoElement>('video');
    if (videoEl) {
      posterUrl = videoEl.getAttribute('poster') || videoEl.poster || '';
    }

    // 2. 若无 poster，尝试从推文背景图或视频缩略图 img 标签提取
    if (!posterUrl) {
      const thumbImg = container.querySelector<HTMLImageElement>(
        'img[src*="amplify_video_thumb"], img[src*="ext_tw_video_thumb"], img[src*="video_thumb"], img[src*="pbs.twimg.com/media/"]'
      );
      if (thumbImg) {
        posterUrl = thumbImg.getAttribute('src') || thumbImg.src || '';
      }
    }

    // 3. 若仍未找到，检查 style 中是否有 background-image
    if (!posterUrl) {
      const bgEls = container.querySelectorAll<HTMLElement>('[style*="background-image"]');
      for (const el of bgEls) {
        const bg = el.style.backgroundImage || '';
        const match = bg.match(/url\(["']?(https:\/\/[^"']+)["']?\)/);
        if (match && match[1] && (match[1].includes('video_thumb') || match[1].includes('amplify_video_thumb'))) {
          posterUrl = match[1];
          break;
        }
      }
    }

    if (!posterUrl) return null;

    // 4. 提取视频时长文本 (例如 3:40, 0:15 等格式)
    const durationRegex = /^\d{1,2}:\d{2}(:\d{2})?$/;
    const textEls = container.querySelectorAll<HTMLElement>('span, div[role="progressbar"] + span, [data-testid="app-bar-duration"]');
    for (const el of textEls) {
      const text = el.textContent?.trim() || '';
      if (durationRegex.test(text)) {
        duration = text;
        break;
      }
    }
    if (!duration) {
      const allSpans = container.querySelectorAll('span');
      for (const s of allSpans) {
        const t = s.textContent?.trim() || '';
        if (durationRegex.test(t)) {
          duration = t;
          break;
        }
      }
    }

    const posterImage = container.querySelector<HTMLImageElement>('img');
    const bounds = (videoEl || container).getBoundingClientRect();
    // Prefer intrinsic dimensions. Before metadata is loaded, X's player still
    // reserves the correct media rectangle, so the two widths can be preserved.
    const ratio = videoEl?.videoWidth && videoEl.videoHeight
      ? videoEl.videoWidth / videoEl.videoHeight
      : posterImage?.naturalWidth && posterImage.naturalHeight
        ? posterImage.naturalWidth / posterImage.naturalHeight
        : bounds?.width && bounds.height ? bounds.width / bounds.height : undefined;
    return {
      posterUrl,
      duration,
      aspectRatio: ratio && Number.isFinite(ratio) && ratio > 0 ? ratio : undefined,
    };
  }

  /**
   * 将 X (Twitter) 原生文本节点中的 \n 换行符显式转换为 <br />，确保排版换行 100% 保真
   */
  private convertNewlinesToBr(root: HTMLElement): void {
    // Draft.js div paragraphs lose their host stylesheet in the card. Mark
    // leaf paragraphs for the shared paragraph CSS without changing their DOM.
    root.querySelectorAll<HTMLElement>('.public-DraftStyleDefault-block').forEach(block => {
      if (block.closest('pre, code, li') || block.querySelector('p, div, ul, ol, figure, img, video')) return;
      block.classList.add('quick-share-article-paragraph');
    });
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const textNodes: Text[] = [];
    while (walker.nextNode()) {
      textNodes.push(walker.currentNode as Text);
    }

    textNodes.forEach((node) => {
      if (!node.nodeValue || !node.nodeValue.includes('\n')) return;

      // HTML 块之间的缩进不是正文换行；行内元素之间的换行仍需保留。
      if (node.nodeValue.trim() === '') {
        const blockTags = /^(P|DIV|SECTION|ARTICLE|FIGURE|FIGCAPTION|UL|OL|LI|BLOCKQUOTE|TABLE|H[1-6]|PRE|HR)$/;
        const isBlock = (sibling: Node | null) => sibling instanceof Element && blockTags.test(sibling.tagName);
        if (!node.previousSibling || !node.nextSibling || isBlock(node.previousSibling) || isBlock(node.nextSibling)) {
          node.remove();
          return;
        }
      }

      const fragment = document.createDocumentFragment();
      const parts = node.nodeValue.split('\n');
      parts.forEach((part, index) => {
        if (index > 0) {
          fragment.appendChild(document.createElement('br'));
        }
        if (part) {
          fragment.appendChild(document.createTextNode(part));
        }
      });
      node.parentNode?.replaceChild(fragment, node);
    });
  }
}
