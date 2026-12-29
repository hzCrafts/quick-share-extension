<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { formatDisplayUrl } from '@/utils/url';
import { formatPostDate } from '@/utils/post-date';
import type { PostData, PostMedia } from '@/types/post';
import type { CardRenderOptions, QuickShareTheme } from '@/types/theme';
import { mediaLayoutClasses as mediaLayout, videoPairColumns } from '@/utils/media-layout';
import { getThemeById } from '@/utils/theme-engine';
import { prepareExcerpt } from '@/utils/excerpt';
import ThemeOrb from '@/components/ThemeOrb.vue';

const props = defineProps<{
  post: PostData;
  options: CardRenderOptions;
  customThemes?: QuickShareTheme[];
}>();

const mediaGridStyle = (media: PostMedia[]) => media.length > 1 ? {
  display: 'grid',
  gridTemplateColumns: videoPairColumns(media) || `repeat(${media.length > 4 ? 3 : 2}, minmax(0, 1fr))`,
} : undefined;

const currentTheme = computed<QuickShareTheme>(() => {
  return getThemeById(props.options.themeId, props.customThemes);
});

const excerpt = computed(() => prepareExcerpt(
  props.post.contentHtml || '',
  props.post.excerptBeforeHtml || '',
  props.post.excerptAfterHtml || ''
));
const excerptContent = computed(() => props.post.isExcerpt ? excerpt.value.content : props.post.contentHtml);
// 一级评论使用已有上下文；兼容旧版显式传入的父帖数据。
const quotedPost = computed(() => {
  if (props.post.isExcerpt) return undefined;
  const candidate = props.post.parentThreadPost || (
    !props.post.contextThread?.parentPost ? props.post.contextThread?.rootPost : undefined
  );
  return candidate && candidate.id !== props.post.id ? candidate : undefined;
});
// A root with its own X quote needs two peer rows, not a quote inside a quote.
const isXThread = computed(() => props.post.platform === 'x' && !!quotedPost.value?.quoteHtml);
const contextRows = computed(() => {
  const root = quotedPost.value;
  if (!root) return [];
  return isXThread.value ? [root, props.post] : [root];
});
const excerptBefore = computed(() => excerpt.value.before);
const excerptAfter = computed(() => excerpt.value.after);

// 计算卡片专属 CSS 变量字典
const themeCssVars = computed(() => {
  const theme = currentTheme.value;
  const isSerif = theme.typography.fontFamily === 'serif';
  const isMono = theme.typography.fontFamily === 'mono';

  let resolvedFontFamily = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif";
  if (isSerif) {
    resolvedFontFamily = "Charter, 'Songti SC', 'Source Han Serif SC', Georgia, Cambria, 'Times New Roman', serif";
  } else if (isMono) {
    resolvedFontFamily = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  } else if (theme.typography.fontFamily !== 'sans') {
    resolvedFontFamily = theme.typography.fontFamily;
  }

  const baseVars: Record<string, string> = {
    '--qs-outer-bg': theme.ambient.outerBackground,
    '--qs-card-bg': theme.card.background,
    '--qs-card-backdrop-filter': theme.card.backdropFilter || 'none',
    '--qs-card-border': theme.card.border || 'none',
    '--qs-card-shadow': theme.card.shadow,
    '--qs-card-inner-glow': theme.card.innerGlow || 'none',
    '--qs-text-primary': theme.typography.textPrimary,
    '--qs-text-secondary': theme.typography.textSecondary,
    '--qs-text-muted': theme.typography.textMuted || theme.typography.textSecondary,
    '--qs-prompt-bg': theme.components?.promptCard?.background || (theme.ambient.isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.04)'),
    '--qs-prompt-border': theme.components?.promptCard?.border || 'none',
    '--qs-prompt-header-color': theme.components?.promptCard?.headerColor || 'inherit',
    '--qs-prompt-radius': theme.components?.promptCard?.borderRadius || '18px',
    '--qs-quote-bg': theme.components?.quoteBlock?.background || (theme.ambient.isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.04)'),
    '--qs-quote-border': theme.components?.quoteBlock?.borderColor || (theme.ambient.isDark ? 'rgba(255, 255, 255, 0.3)' : 'rgba(0, 0, 0, 0.3)'),
    '--qs-quote-radius': theme.components?.quoteBlock?.borderRadius || '0 12px 12px 0',
    '--qs-code-bg': theme.components?.codeBlock?.background || (theme.ambient.isDark ? '#141418' : '#f1f5f9'),
    '--qs-code-text': theme.components?.codeBlock?.color || theme.typography.textPrimary,
    '--qs-code-border': theme.components?.codeBlock?.border || 'none',
    '--qs-code-radius': theme.components?.codeBlock?.borderRadius || '12px',
    '--qs-table-border': theme.components?.table?.borderColor || (theme.ambient.isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.08)'),
    '--qs-table-header-bg': theme.components?.table?.headerBg || (theme.ambient.isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.03)'),
    '--qs-table-row-even-bg': theme.components?.table?.rowEvenBg || (theme.ambient.isDark ? 'rgba(255, 255, 255, 0.02)' : 'rgba(0, 0, 0, 0.01)'),
    '--qs-font-family': resolvedFontFamily,
    '--qs-padding': `${props.options.padding}px`,
    '--qs-card-radius': `${props.options.cardRadius}px`,
  };

  // 展开自定义扩展 CSS 变量
  if (theme.customVars) {
    for (const [k, v] of Object.entries(theme.customVars)) {
      baseVars[k] = v;
    }
  }

  return baseVars;
});

const avatarRadiusStyle = computed(() => {
  switch (props.options.authorAvatarRadius) {
    case 'rounded-full':
      return { borderRadius: '9999px' };
    case 'rounded-xl':
      return { borderRadius: '12px' };
    case 'rounded-none':
    default:
      return { borderRadius: '0px' };
  }
});

// 平台显示与 Favicon 规范 (优先使用 theme.components.platformBadge 覆写，无覆写时基于 isDark 自动调配)
const platformConfig = computed(() => {
  const isDark = currentTheme.value.ambient.isDark;
  const customBadge = currentTheme.value.components?.platformBadge;

  const getPlatformBase = () => {
    switch (props.post.platform) {
      case 'zhihu':
        return {
          name: '知乎',
          faviconUrl: 'https://static.zhihu.com/heifetz/favicon.ico',
          style: {
            backgroundColor: isDark ? 'rgba(0, 102, 255, 0.22)' : 'rgba(0, 102, 255, 0.10)',
            color: isDark ? '#60a5fa' : '#0066ff',
          },
        };
      case 'x':
        return {
          name: 'X',
          faviconUrl: 'https://abs.twimg.com/favicons/twitter.3.ico',
          style: {
            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.08)',
            color: isDark ? '#ffffff' : '#0f172a',
          },
        };
      case 'chatgpt':
        return {
          name: 'ChatGPT',
          faviconUrl: 'https://chatgpt.com/favicon.ico',
          style: {
            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.08)',
            color: isDark ? '#ffffff' : '#0f172a',
          },
        };
      case 'gemini':
        return {
          name: 'Gemini',
          faviconUrl: 'https://www.gstatic.com/lamda/images/gemini_sparkle_4g_512_lt_f94943af3be039176192d.png',
          style: {
            backgroundColor: isDark ? 'rgba(26, 115, 232, 0.25)' : 'rgba(26, 115, 232, 0.10)',
            color: isDark ? '#93c5fd' : '#1a73e8',
          },
        };
      case 'weibo':
        return {
          name: '微博',
          faviconUrl: 'https://weibo.com/favicon.ico',
          style: {
            backgroundColor: isDark ? 'rgba(230, 22, 45, 0.22)' : 'rgba(230, 22, 45, 0.10)',
            color: isDark ? '#f87171' : '#e6162d',
          },
        };
      case 'jike':
        return {
          name: '即刻',
          faviconUrl: 'https://web.okjike.com/favicon.ico',
          style: {
            backgroundColor: isDark ? 'rgba(255, 228, 17, 0.25)' : 'rgba(255, 228, 17, 0.20)',
            color: isDark ? '#fef08a' : '#333333',
          },
        };
      default: {
        return {
          name: props.post.siteName || '网页',
          faviconUrl: props.post.siteIconUrl || '',
          style: {
            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(100, 116, 139, 0.10)',
            color: isDark ? '#cbd5e1' : '#475569',
          },
        };
      }
    }
  };

  const base = getPlatformBase();
  if (customBadge) {
    return {
      ...base,
      style: {
        ...base.style,
        ...(customBadge.background ? { backgroundColor: customBadge.background } : {}),
        ...(customBadge.color ? { color: customBadge.color } : {}),
        ...(customBadge.border ? { border: customBadge.border } : {}),
        ...(customBadge.borderRadius ? { borderRadius: customBadge.borderRadius } : {}),
      },
    };
  }
  return base;
});

const isAiPlatform = computed(() => props.post.platform === 'chatgpt' || props.post.platform === 'gemini');
const titleOnlyHeader = computed(() => props.post.platform === 'universal' && !props.post.author.name.trim());
const headerTitle = computed(() => props.post.title || props.post.siteName || '');
const hasCardContent = computed(() => {
  // An attachment-only post has no body: do not render a blank paragraph and
  // its margins. Keep excerpts and every non-empty body's original formatting.
  if (props.post.isExcerpt || (props.post.title && !titleOnlyHeader.value)
    || (isAiPlatform.value && props.post.promptHtml)) return true;
  if (!props.post.contentHtml) return !!props.post.content.trim();
  const body = document.createElement('template');
  body.innerHTML = props.post.contentHtml;
  return !!body.content.textContent?.trim()
    || !!body.content.querySelector('img, video, svg, iframe, canvas, math, table, hr');
});
const isWechatArticle = computed(() => {
  if (props.post.platform !== 'universal') return false;
  try { return new URL(props.post.url).hostname === 'mp.weixin.qq.com'; }
  catch { return false; }
});
const accountAvatarFailed = ref(false);
watch(() => props.post.author.avatarUrl, () => { accountAvatarFailed.value = false; });
const articleCoverFailed = ref(false);
watch(() => props.post.article?.coverUrl, () => { articleCoverFailed.value = false; });
</script>

<template>
  <!-- 卡片外层包装容器 (标准 640px 物理排版宽度，外层 100% 直角) -->
  <div
    class="qs-card-wrapper"
    :data-theme="currentTheme.id"
    :class="{ 'has-outer-padding': options.showOuterPadding, 'qs-wechat-article': isWechatArticle, 'has-reply-quote': !!quotedPost && !isXThread, 'has-native-quote': !!post.quoteHtml }"
    :style="themeCssVars"
  >
    <!-- 环境空间弥散光核层 (Ambient Glows) -->
    <div
      v-if="options.showOuterPadding && currentTheme.ambient.glows && currentTheme.ambient.glows.length > 0"
      class="qs-ambient-glows-container"
    >
      <div
        v-for="(glow, gIdx) in currentTheme.ambient.glows"
        :key="gIdx"
        class="qs-ambient-glow-item"
        :style="{
          background: `radial-gradient(ellipse at center, ${glow.color} 0%, transparent 70%)`,
          left: glow.position.split(' ')[0] || '50%',
          top: glow.position.split(' ')[1] || '50%',
          width: glow.size.split(' ')[0] || '400px',
          height: glow.size.split(' ')[1] || glow.size.split(' ')[0] || '300px',
          filter: `blur(${glow.blur || '80px'})`,
          opacity: glow.opacity ?? 0.8,
        }"
      />
    </div>

    <template v-if="currentTheme.id === 'cloud-radio' && options.showOuterPadding">
      <div class="qs-meadow-sky" aria-hidden="true" />
      <div class="qs-meadow-field" aria-hidden="true" />
    </template>

    <!-- 卡片主体 (圆角、浮起多层立体阴影、物理材质) -->
    <div class="qs-card">
      <!-- 顶部 1px Specular 镜面高光反射光刃 (Apple Liquid Glass / Raycast 硬件质感) -->
      <div
        v-if="currentTheme.card.borderHighlight"
        class="qs-specular-highlight"
        :style="{ background: currentTheme.card.borderHighlight }"
      />

      <template v-if="!isXThread">
      <div class="qs-card-header" :class="{ 'qs-title-header': titleOnlyHeader }">
        <div v-if="titleOnlyHeader" class="qs-title-meta">
          <h3 v-if="headerTitle" class="qs-header-title">{{ headerTitle }}</h3>
          <time v-if="formatPostDate(post.createdAt)" class="qs-post-date" :datetime="post.createdAt">{{ formatPostDate(post.createdAt) }}</time>
        </div>
        <div v-else class="qs-author-box">
          <div v-if="isWechatArticle" class="qs-publisher-avatar">
            <img
              v-if="post.author.avatarUrl && !accountAvatarFailed"
              crossorigin="anonymous"
              :src="post.author.avatarUrl"
              :alt="post.author.name"
              @error="accountAvatarFailed = true"
            />
            <ThemeOrb v-else :theme="currentTheme" class="qs-publisher-orb" />
          </div>
          <img
            v-else-if="post.author.avatarUrl"
            crossorigin="anonymous"
            :src="post.author.avatarUrl"
            alt="avatar"
            class="qs-avatar-img"
            :style="avatarRadiusStyle"
          />
          <div
            v-else
            class="qs-avatar-fallback"
            :style="avatarRadiusStyle"
          >
            {{ post.author.name.slice(0, 1) }}
          </div>

          <div class="qs-author-meta">
            <div class="qs-author-line">
              <span class="qs-author-name">{{ post.author.name }}</span>
              <span v-if="post.author.handle" class="qs-author-handle">{{ post.author.handle }}</span>
            </div>
            <time v-if="formatPostDate(post.createdAt)" class="qs-post-date" :datetime="post.createdAt">{{ formatPostDate(post.createdAt) }}</time>
          </div>
        </div>
      </div>

      <!-- Content 区域 -->
        <!-- Content: 标题（如有）与正文/图文流 -->
        <div v-if="hasCardContent" class="qs-card-content">
          <section v-if="post.isExcerpt && post.article" class="qs-article-heading">
            <img v-if="post.article.coverUrl && !articleCoverFailed" crossorigin="anonymous" :src="post.article.coverUrl"
              class="qs-article-cover" alt="" @error="articleCoverFailed = true" />
            <h3 class="qs-article-title">{{ post.article.title }}</h3>
          </section>
          <!-- 1. AI 对话场景：用户提问 Prompt -->
          <div
            v-if="isAiPlatform && (post.title || post.promptHtml)"
            class="qs-prompt-container"
          >
            <div
              class="qs-prompt-header"
              :style="{ color: themeCssVars['--qs-prompt-header-color'] }"
            >
              <span class="qs-prompt-dot"></span>
              Prompt
            </div>
            <!-- 富文本 Prompt (支持原样文本、全宽高清图片与文件卡片) -->
            <div
              v-if="post.promptHtml"
              class="quick-share-prompt-body"
              v-html="post.promptHtml"
            />
            <!-- 纯文本 Prompt 兜底 -->
            <div
              v-else
              class="qs-prompt-plain"
            >
              {{ post.title }}
            </div>
          </div>

          <!-- 2. 非 AI 场景：常规文章/帖子标题 -->
          <h3
            v-else-if="post.title && !titleOnlyHeader"
            class="qs-post-title"
          >
            {{ post.title }}
          </h3>
          
          <!-- 1. 划选摘录模式：保留原 DOM 格式，支持段落内水平渐变 + 段落外垂直渐变 -->
          <div v-if="post.isExcerpt" class="qs-excerpt-wrapper">
            <!-- 上方前置段落（垂直顶部淡出渐显 + 微模糊） -->
            <div
              v-if="excerptBefore"
              class="quick-share-excerpt-top-fade quick-share-rich-body"
              :style="{
                fontSize: `${15 * options.fontScale}px`,
                lineHeight: 1.7,
              }"
            ><div v-html="excerptBefore" /></div>

            <!-- 选中的核心段落（完整保留原生 DOM 格式与自然字号，内含文字水平渐显渐隐） -->
            <div
              class="quick-share-rich-body"
              :style="{
                fontSize: `${15 * options.fontScale}px`,
                lineHeight: 1.7,
              }"
              v-if="excerptContent"
              v-html="excerptContent"
            />

            <p v-else class="qs-plain-content" :style="{ fontSize: `${15 * options.fontScale}px` }">{{ post.content }}</p>

            <!-- 下方后置段落（垂直底部淡出渐隐 + 微模糊） -->
            <div
              v-if="excerptAfter"
              class="quick-share-excerpt-bottom-fade quick-share-rich-body"
              :style="{
                fontSize: `${15 * options.fontScale}px`,
                lineHeight: 1.7,
              }"
            ><div v-html="excerptAfter" /></div>
          </div>

          <!-- 2. 全文分享模式 -->
          <template v-else>
            <!-- 富文本图文混排模式 -->
            <div
              v-if="post.contentHtml"
              class="quick-share-rich-body"
              :style="{
                fontSize: `${15 * options.fontScale}px`,
                lineHeight: 1.7,
              }"
              v-html="excerptContent"
            />

            <!-- 纯文本模式 -->
            <p
              v-else
              class="qs-plain-content"
              :style="{
                fontSize: `${15 * options.fontScale}px`,
                lineHeight: 1.7,
              }"
            >
              {{ post.content }}
            </p>
          </template>
        </div>

        <!-- Keep crossorigin before :src to avoid a second request in WebKit. -->
        <div
          v-if="!post.isExcerpt && post.media && post.media.length > 0"
          class="qs-media-gallery"
          :data-qs-media-platform="post.platform"
          :class="mediaLayout(post.media)"
          :style="mediaGridStyle(post.media)"
        >
          <div
            v-for="(item, idx) in post.media"
            :key="idx"
            class="qs-media-item"
            :class="{ 'qs-video-media-item': item.type === 'video' }"
          >
            <div
              v-if="item.type === 'video'"
              class="quick-share-video-container"
            >
              <img
                crossorigin="anonymous"
                :src="item.posterUrl || item.url"
                :data-qs-display-ratio="item.displayAspectRatio"
                alt="video thumbnail"
                class="qs-media-img"
              />
              <div class="qs-video-play-badge">
                <svg viewBox="0 0 24 24" fill="currentColor" class="w-6 h-6 ml-0.5">
                  <path d="M8 5v14l11-7z" />
                </svg>
              </div>
              <div
                v-if="item.duration"
                class="qs-video-duration-badge"
              >
                {{ item.duration }}
              </div>
            </div>
            <img
              v-else
              crossorigin="anonymous"
              :src="item.url"
              :data-qs-display-ratio="item.displayAspectRatio"
              alt="media"
              class="qs-media-img"
            />
          </div>
        </div>

      <div v-if="post.quoteHtml && !post.isExcerpt" class="qs-native-quote" v-html="post.quoteHtml" />

      </template>

      <div
        v-for="(entry, index) in contextRows"
        :key="entry.id"
        :class="{
          'qs-reply-quote': index === 0,
          'quick-share-quote-tweet': !isXThread,
          'qs-thread-row': isXThread,
          'qs-thread-reply': index === 1,
        }"
      >
        <span v-if="isXThread && index === 0" class="qs-thread-line" aria-hidden="true" />
        <div class="quick-share-quote-header qs-reply-quote-header">
          <img v-if="entry.author.avatarUrl" crossorigin="anonymous" :src="entry.author.avatarUrl" class="quick-share-quote-avatar" alt="avatar" />
          <span v-else class="quick-share-quote-avatar qs-quote-avatar-fallback">{{ entry.author.name.slice(0, 1) }}</span>
          <span class="quick-share-quote-name">{{ entry.author.name }}</span>
          <span v-if="entry.author.handle" class="quick-share-quote-handle">{{ entry.author.handle }}</span>
          <time v-if="formatPostDate(entry.createdAt)" class="quick-share-quote-time" :datetime="entry.createdAt">{{ formatPostDate(entry.createdAt) }}</time>
        </div>
        <div v-if="entry.contentHtml || (!entry.quoteHtml && entry.content)" class="quick-share-quote-text" :style="{ fontSize: `${(isXThread ? 15 : 13.5) * options.fontScale}px` }">
          <div v-if="entry.contentHtml" class="quick-share-rich-body" v-html="entry.contentHtml" />
          <p v-else class="qs-plain-content">{{ entry.content }}</p>
        </div>
        <div v-if="entry.media?.length" class="quick-share-quote-media-grid" :data-qs-media-platform="entry.platform" :class="mediaLayout(entry.media)" :style="mediaGridStyle(entry.media)">
          <div v-for="(item, index) in entry.media" :key="index" :class="{ 'quick-share-video-container': item.type === 'video', 'qs-video-media-item': item.type === 'video' }">
            <img crossorigin="anonymous" :src="item.posterUrl || item.url" :data-qs-display-ratio="item.displayAspectRatio" class="quick-share-quote-img" alt="media" />
            <template v-if="item.type === 'video'">
              <div class="qs-video-play-badge"><svg viewBox="0 0 24 24" fill="currentColor" class="w-6 h-6 ml-0.5"><path d="M8 5v14l11-7z" /></svg></div>
              <div v-if="item.duration" class="qs-video-duration-badge">{{ item.duration }}</div>
            </template>
          </div>
        </div>
        <div v-if="entry.quoteHtml" :class="index === 0 ? 'qs-reply-native-quote' : 'qs-native-quote'" v-html="entry.quoteHtml" />
      </div>

      <!-- Footer: 原文链接与站点图标 -->
      <div
        v-if="post.url && !isAiPlatform"
        class="qs-card-footer"
      >
        <div class="qs-footer-url" :title="post.url">
          {{ formatDisplayUrl(post.url) }}
        </div>
        <div v-if="platformConfig.faviconUrl" class="qs-platform-badge" :title="platformConfig.name">
          <img
            crossorigin="anonymous"
            :src="platformConfig.faviconUrl"
            :alt="platformConfig.name"
            class="qs-platform-icon"
            @error="(e: any) => e.target.style.display = 'none'"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 卡片外层包装容器 (标准 640px 物理排版宽度，外层 100% 直角) */
.qs-card-wrapper {
  --qs-corner-scale: 1;
  --qs-media-radius: 8px;
  position: relative;
  box-sizing: border-box;
  user-select: text;
  width: 640px;
  max-width: 640px;
  display: flex;
  flex-direction: column;
  background: transparent;
  padding: 0;
  border-radius: 0px !important;
  font-family: var(--qs-font-family);
  color: var(--qs-text-primary);
  overflow: hidden;
}

/* 开启背景边距：外层四个角彻底直角 (border-radius: 0)，填充 48px 主题外层背景衬底 */
.qs-card-wrapper.has-outer-padding {
  /* Shrink the background with the card, keeping all four insets equal. */
  width: 594px;
  background: var(--qs-outer-bg);
  padding: 48px;
  border-radius: 0px !important;
}

/* Raycast Wrapped 材质仅作用于曜石主题，不改变正文结构。 */
.qs-card-wrapper[data-theme='raycast-dark'].has-outer-padding {
  padding: 36px;
}
.qs-card-wrapper[data-theme='raycast-dark'] .qs-card {
  padding: 28px;
}
.qs-card-wrapper[data-theme='raycast-dark'] .qs-card::after {
  content: '';
  position: absolute;
  left: 12%;
  right: 12%;
  bottom: 0;
  height: 1px;
  background: linear-gradient(90deg, transparent, #a93c12b8 22%, #ff8a3ec7 50%, #a93c12b8 78%, transparent);
  box-shadow: 0 -2px 18px 2px #ff632e2a;
  pointer-events: none;
}
.qs-card-wrapper[data-theme='raycast-dark'] .qs-card-header {
  padding-bottom: 22px;
  margin-bottom: 12px;
  border-bottom: 1px solid rgba(255, 255, 255, .09);
}
.qs-card-wrapper[data-theme='raycast-dark'] .qs-avatar-fallback {
  background: linear-gradient(145deg, #2d2926, #100f0f);
  border: 1px solid #ffffff20;
  box-shadow: inset 0 1px 1px #ffffff12;
  color: #f1e4d6;
}
.qs-card-wrapper[data-theme='raycast-dark'] .qs-author-handle {
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 10px;
}
.qs-card-wrapper[data-theme='raycast-dark'] .qs-card-footer {
  border-top: 1px solid rgba(255, 255, 255, .09);
  padding-top: 18px;
}

.qs-card-wrapper[data-theme='liquid-glass'].has-outer-padding,
.qs-card-wrapper[data-theme='craft-editorial'].has-outer-padding {
  padding: 32px;
}
.qs-card-wrapper[data-theme='liquid-glass'] .qs-card {
  /* Keep the content inset after removing the 1px border. All optical layers
     now share the exact same border box and native corner geometry. */
  padding: 31px;
  border-radius: calc(28px * var(--qs-corner-scale));
}
.qs-card-wrapper[data-theme='liquid-glass'] .qs-author-handle,
.qs-card-wrapper[data-theme='liquid-glass'] .qs-footer-url {
  opacity: 1;
}
/* Native clipping keeps the rim concentric with the card at every size.
   The narrow colored edge and soft glints are static glass cues for PNGs. */
.qs-card-wrapper[data-theme='liquid-glass'] .qs-card::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  padding: 1px;
  background: linear-gradient(135deg,
    rgba(224,249,255,.76), rgba(255,255,255,.22) 28%,
    rgba(255,255,255,.04) 48%, rgba(206,193,232,.38) 72%,
    rgba(250,244,255,.70));
  -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  mask-composite: exclude;
  pointer-events: none;
}
.qs-card-wrapper[data-theme='liquid-glass'] .qs-card::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  box-shadow: inset 0 2px 4px rgba(255,255,255,.42),
    inset 0 -2px 4px rgba(246,239,255,.30);
  -webkit-mask-image: linear-gradient(115deg, #000, transparent 38%, transparent 62%, #000);
  mask-image: linear-gradient(115deg, #000, transparent 38%, transparent 62%, #000);
  pointer-events: none;
}
.qs-card-wrapper[data-theme='liquid-glass'] :deep(.quick-share-quote-tweet) {
  background: rgba(255,255,255,.22);
  border-color: rgba(107,133,160,.10);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.28);
}

.qs-card-wrapper[data-theme='craft-editorial'] .qs-card {
  box-shadow: var(--qs-card-shadow);
  padding: 30px;
  border-radius: calc(24px * var(--qs-corner-scale));
}
.qs-card-wrapper[data-theme='liquid-glass'] .qs-card-header,
.qs-card-wrapper[data-theme='craft-editorial'] .qs-card-header {
  padding-bottom: 22px;
  margin-bottom: 12px;
  border-bottom: 1px solid rgba(125, 137, 153, .2);
}
.qs-card-wrapper[data-theme='craft-editorial'] .qs-card-header {
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif;
  border-bottom-color: #ded8ce;
}
.qs-card-wrapper[data-theme='liquid-glass'] .qs-card-footer,
.qs-card-wrapper[data-theme='craft-editorial'] .qs-card-footer {
  padding-top: 20px;
  border-top: 1px solid rgba(125, 137, 153, .22);
}
.qs-card-wrapper[data-theme='liquid-glass'] .qs-card-header,
.qs-card-wrapper[data-theme='liquid-glass'] .qs-card-footer {
  border-color: rgba(99,125,150,.13);
}
/* Low-contrast grain is a surface background, so it never covers content. */
.qs-card-wrapper[data-theme='craft-editorial'] .qs-card {
  background-image: url('@/assets/paper-fiber.png');
  background-size: 320px 320px;
  background-repeat: repeat;
  background-blend-mode: multiply;
}
.qs-card-wrapper[data-theme='craft-editorial'] .qs-card-header,
.qs-card-wrapper[data-theme='craft-editorial'] .qs-card-footer {
  border-color: #a2907329;
}
.qs-card-wrapper[data-theme='raycast-dark'] :deep(.quick-share-quote-tweet) {
  background: linear-gradient(145deg, #242426, #171719);
  border-color: #ffffff0d;
  box-shadow: inset 0 1px #ffffff05;
}
.qs-card-wrapper[data-theme='craft-editorial'] :deep(.quick-share-quote-tweet) {
  background: #e8decb35;
  border-color: #b6a38929;
}
.qs-card-wrapper[data-theme='craft-editorial'] .qs-footer-url::before {
  content: '';
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 1px;
  margin-right: 9px;
  background: #bd7d70;
}

/* The sky stretches on long posts. Pixel art stays at two CSS pixels per cell. */
.qs-card-wrapper[data-theme='cloud-radio'].has-outer-padding {
  padding: 42px;
}
.qs-meadow-sky,
.qs-meadow-field {
  position: absolute;
  inset: 0;
  pointer-events: none;
  image-rendering: pixelated;
}
.qs-meadow-sky {
  background:
    url('@/assets/meadow-clouds.png') center top / 594px 160px no-repeat,
    url('@/assets/meadow-hills.png') center bottom / 594px 180px no-repeat;
}
.qs-meadow-field {
  z-index: 2;
  top: auto;
  height: 104px;
  background: url('@/assets/meadow-field.png') center bottom / 594px 104px no-repeat;
}
.qs-card-wrapper[data-theme='cloud-radio'] .qs-card {
  padding: 24px 26px;
  border-radius: calc(18px * var(--qs-corner-scale));
}
.qs-card-wrapper[data-theme='cloud-radio'].has-outer-padding .qs-card {
  /* Leave the lower right of the paper clear for the headphones. */
  padding-bottom: 54px;
}
.qs-card-wrapper[data-theme='cloud-radio'] .qs-card-header {
  padding-bottom: 14px;
  border-bottom: 2px dashed #cfded1;
}
.qs-card-wrapper[data-theme='cloud-radio'] .qs-avatar-fallback {
  background: #ffe28c;
  color: #354a50;
  border: 2px solid currentColor;
}
.qs-card-wrapper[data-theme='cloud-radio'] .qs-card-footer {
  padding-top: 14px;
  border-top: 2px dashed #cfded1;
}
.qs-card-wrapper[data-theme='cloud-radio'] .qs-footer-url,
.qs-card-wrapper[data-theme='cloud-radio'] .qs-author-handle {
  opacity: 1;
}
.qs-card-wrapper[data-theme='cloud-radio'] :deep(.quick-share-quote-tweet) {
  background: #edf6ee;
  border-color: #bed7c9;
}

/* 环境空间弥散光核容器 */
.qs-ambient-glows-container {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
  z-index: 0;
}

.qs-ambient-glow-item {
  position: absolute;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  pointer-events: none;
}

/* 卡片主体容器 (圆角、浮起多层立体大阴影、内发光、内边距) */
.qs-card {
  position: relative;
  overflow: hidden;
  box-sizing: border-box;
  width: 100%;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background: var(--qs-card-bg);
  border: var(--qs-card-border);
  box-shadow: var(--qs-card-shadow), var(--qs-card-inner-glow);
  backdrop-filter: var(--qs-card-backdrop-filter);
  -webkit-backdrop-filter: var(--qs-card-backdrop-filter);
  border-radius: calc(var(--qs-card-radius) * var(--qs-corner-scale));
  padding: var(--qs-padding);
  color: var(--qs-text-primary);
  z-index: 1;
}

/* The offscreen host stays 640px; export the narrower background itself. */
.qs-card-wrapper.has-outer-padding > .qs-card {
  width: 100%;
}

/* 顶部 1px Specular 镜面高光光刃 */
.qs-specular-highlight {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 1px;
  pointer-events: none;
  z-index: 2;
}

/* Header */
.qs-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  width: 100%;
}

.qs-author-box {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  flex: 1;
}

.qs-title-header { align-items: flex-start; }
.qs-title-meta { min-width: 0; flex: 1; }
.qs-header-title {
  margin: 0;
  color: var(--qs-text-primary);
  font-size: 22px;
  font-weight: 700;
  line-height: 1.45;
  letter-spacing: -.025em;
  overflow-wrap: anywhere;
}
.qs-title-meta .qs-post-date { margin-top: 8px; }

/* Missing account avatars share the editor's exact theme-orb component. */
.qs-publisher-avatar {
  width: 44px;
  height: 44px;
  flex: 0 0 44px;
}
.qs-publisher-avatar img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 16px;
}
.qs-publisher-avatar .qs-publisher-orb {
  --orb-edge: rgba(106, 132, 165, .2);
  --orb-shadow: rgba(67, 99, 139, .14);
  --orb-glow: rgba(145, 190, 229, .08);
  --orb-highlight: rgba(255, 255, 255, .4);
  filter: saturate(1.06);
  box-shadow:
    inset 0 0 0 1px var(--orb-edge),
    inset 0 1px 2px var(--orb-highlight),
    0 2px 5px var(--orb-shadow),
    0 0 8px var(--orb-glow);
}
.qs-card-wrapper[data-theme='raycast-dark'] .qs-publisher-orb {
  --orb-edge: rgba(237, 192, 127, .26);
  --orb-shadow: rgba(0, 0, 0, .18);
  --orb-glow: rgba(230, 157, 69, .09);
  --orb-highlight: rgba(255, 230, 190, .12);
}
.qs-card-wrapper[data-theme='craft-editorial'] .qs-publisher-orb {
  --orb-edge: rgba(152, 121, 80, .2);
  --orb-shadow: rgba(119, 92, 58, .13);
  --orb-glow: rgba(178, 148, 107, .06);
  --orb-highlight: rgba(255, 252, 244, .45);
}

.qs-avatar-img {
  width: 44px;
  height: 44px;
  object-fit: cover;
  flex-shrink: 0;
  box-shadow: none;
  border: none;
  background: transparent;
}

.qs-avatar-fallback {
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: #0284c7;
  color: #ffffff;
  font-weight: 700;
  font-size: 18px;
}

.qs-author-meta {
  min-width: 0;
  flex: 1;
}

.qs-author-name {
  font-weight: 700;
  font-size: 16px;
  line-height: 1.35;
  color: var(--qs-text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.qs-author-handle {
  font-size: 12px;
  color: var(--qs-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 2px;
  opacity: 0.85;
}

.qs-author-line {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}
.qs-author-line .qs-author-handle { margin-top: 0; }
.qs-post-date {
  display: block;
  margin-top: 4px;
  font-size: 10px;
  line-height: 1.5;
  color: var(--qs-text-secondary);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  font-variant-numeric: tabular-nums;
}

/* 平台 Badge */
.qs-platform-badge {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.qs-platform-icon {
  width: 16px;
  height: 16px;
  object-fit: contain;
}

/* Content */
.qs-article-heading {
  margin-bottom: 18px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--qs-table-border);
}
.qs-article-cover {
  display: block;
  width: 100%;
  aspect-ratio: 5 / 2;
  object-fit: cover;
  border-radius: var(--qs-media-radius);
  margin-bottom: 14px;
}
.qs-article-title {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
  line-height: 1.45;
  letter-spacing: -.02em;
  color: var(--qs-text-primary);
  overflow-wrap: anywhere;
}
.qs-card-content {
  margin-bottom: 12px;
  width: 100%;
  word-break: break-word;
}

.qs-post-title {
  font-weight: 800;
  font-size: 20px;
  line-height: 1.35;
  letter-spacing: -0.015em;
  margin-top: 0;
  margin-bottom: 16px;
  color: var(--qs-text-primary);
  word-break: break-word;
}

/* AI Prompt 区域 */
.qs-prompt-container {
  margin-bottom: 24px;
  width: 100%;
  border-radius: var(--qs-prompt-radius);
  padding: 16px;
  background: var(--qs-prompt-bg);
  border: var(--qs-prompt-border);
  box-sizing: border-box;
}

.qs-prompt-header {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--qs-prompt-header-color);
  margin-bottom: 6px;
}

.qs-prompt-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background-color: currentColor;
  opacity: 0.8;
}

.qs-prompt-plain {
  font-size: 14.5px;
  font-weight: 600;
  line-height: 1.6;
  color: var(--qs-text-primary);
  word-break: break-word;
}

.qs-plain-content {
  white-space: pre-wrap;
  line-height: 1.7;
  font-size: 15px;
  color: var(--qs-text-primary);
  word-break: break-word;
  margin: 0;
}

/* 划选 Excerpt 上下文 */
.qs-excerpt-wrapper {
  width: 100%;
}

.quick-share-excerpt-top-fade {
  max-height: 3.4em;
  white-space: pre-line;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  opacity: 0.32;
  filter: blur(0.35px);
  position: relative;
  mask-image: linear-gradient(
    to bottom,
    rgba(0, 0, 0, 0) 0%,
    rgba(0, 0, 0, 0.45) 40%,
    rgba(0, 0, 0, 1) 100%
  );
  -webkit-mask-image: linear-gradient(
    to bottom,
    rgba(0, 0, 0, 0) 0%,
    rgba(0, 0, 0, 0.45) 40%,
    rgba(0, 0, 0, 1) 100%
  );
  margin-bottom: 6px;
  user-select: none;
  pointer-events: none;
}

.quick-share-excerpt-bottom-fade {
  max-height: 3.4em;
  white-space: pre-line;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  opacity: 0.35;
  filter: blur(0.35px);
  position: relative;
  mask-image: linear-gradient(
    to top,
    rgba(0, 0, 0, 0) 0%,
    rgba(0, 0, 0, 0.45) 40%,
    rgba(0, 0, 0, 1) 100%
  );
  -webkit-mask-image: linear-gradient(
    to top,
    rgba(0, 0, 0, 0) 0%,
    rgba(0, 0, 0, 0.45) 40%,
    rgba(0, 0, 0, 1) 100%
  );
  margin-top: 6px;
  user-select: none;
  pointer-events: none;
}

.quick-share-excerpt-top-fade > :deep(*),
.quick-share-excerpt-bottom-fade > :deep(*) {
  flex-shrink: 0;
  margin-top: 0;
  margin-bottom: 0;
}

/* 段落内部：前置文字水平淡入渐显与微模糊 */
:deep(.quick-share-inline-fade-in) {
  display: inline;
  opacity: 0.4;
  filter: blur(0.4px);
  background: linear-gradient(to right, transparent 0%, var(--qs-text-primary) 95%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}

/* 段落内部：选中的核心文字，100% 锐利高亮 */
:deep(.quick-share-spotlight) {
  display: inline;
  opacity: 1;
  filter: none;
  color: var(--qs-text-primary);
}

/* 段落内部：后置文字水平淡出渐隐与微模糊 */
:deep(.quick-share-inline-fade-out) {
  display: inline;
  opacity: 0.4;
  filter: blur(0.4px);
  background: linear-gradient(to right, var(--qs-text-primary) 5%, transparent 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}

/* 忽略上下文中的多余图片与按钮以维持纯净书摘质感，并防御空列表项导致的孤立圆点 */
:deep(.quick-share-excerpt-top-fade img),
:deep(.quick-share-excerpt-bottom-fade img),
:deep(.quick-share-excerpt-top-fade button),
:deep(.quick-share-excerpt-bottom-fade button),
:deep(.quick-share-excerpt-top-fade li:empty),
:deep(.quick-share-excerpt-bottom-fade li:empty),
:deep(.quick-share-excerpt-top-fade ul:empty),
:deep(.quick-share-excerpt-bottom-fade ul:empty),
:deep(.quick-share-excerpt-top-fade ol:empty),
:deep(.quick-share-excerpt-bottom-fade ol:empty),
:deep(.quick-share-excerpt-top-fade p:empty),
:deep(.quick-share-excerpt-bottom-fade p:empty),
:deep(.cdk-visually-hidden),
:deep(.visually-hidden),
:deep(.sr-only),
:deep([class*="visually-hidden"]),
:deep([class*="screen-reader"]),
:deep(.model-response-header),
:deep([class*="model-response-header"]) {
  display: none !important;
}

/* 富文本容器：统一字色与继承重置 */
.quick-share-rich-body {
  color: var(--qs-text-primary);
  line-height: 1.7;
  word-break: break-word;
}

:deep(.quick-share-rich-body) {
  color: var(--qs-text-primary);
}

:deep(.quick-share-rich-body *) {
  color: inherit;
}

:deep(.quick-share-rich-body p),
:deep(.quick-share-rich-body .quick-share-article-paragraph) {
  margin-top: 0;
  margin-bottom: 0.85em;
  word-break: break-word;
}

/* WeChat renders paragraph leaves as either p or section. Its stylesheet does
   not cross into the card; restore the 1.5em paragraph gap without spacing
   structural sections a second time or rewriting the selected DOM. */
.qs-wechat-article :deep(.quick-share-rich-body p),
.qs-wechat-article :deep(.quick-share-rich-body section:not(:has(p, section, div, ul, ol, table, blockquote, pre, h1, h2, h3, h4, h5, h6))) {
  margin-top: 0;
  margin-bottom: 1.5em;
}

:deep(.quick-share-rich-body blockquote) {
  padding: 10px 16px;
  margin-top: 14px;
  margin-bottom: 14px;
  border-left: 3.5px solid var(--qs-quote-border);
  background-color: var(--qs-quote-bg);
  border-radius: var(--qs-quote-radius);
  opacity: 0.95;
}

:deep(.quick-share-rich-body blockquote p:last-child) {
  margin-bottom: 0;
}

/* The quote owns its 18px separation. Keep the normal 12px content margin
   only when attachments sit between the text and the native quote. */
.has-native-quote .qs-card-content:has(+ .qs-native-quote),
.has-reply-quote .qs-card-content,
.has-reply-quote .qs-media-gallery {
  margin-bottom: 0;
}
.has-native-quote .qs-media-gallery {
  margin-bottom: 0;
}
.qs-native-quote :deep(.quick-share-quote-tweet) {
  margin-top: 18px;
  margin-bottom: 12px;
}
.has-reply-quote .qs-reply-quote {
  margin-top: 18px;
  margin-bottom: 12px;
}
/* Keep the avatar rail outside the body so media and native quotes align. */
.qs-thread-row {
  --avatar: 36px;
  position: relative;
  padding-left: calc(var(--avatar) + 10px);
  min-height: var(--avatar);
}
.qs-thread-row.qs-reply-quote {
  padding-bottom: 22px;
  min-height: calc(var(--avatar) + 22px);
}
.qs-thread-line {
  position: absolute;
  left: calc(var(--avatar) / 2 - 1px);
  width: 2px;
  top: calc(var(--avatar) + 4px);
  bottom: 4px;
  border-radius: 1px;
  background: var(--qs-text-secondary);
  opacity: .32;
}
.qs-thread-row > .qs-reply-quote-header {
  margin-bottom: 0;
  min-height: 21px;
  align-items: baseline;
}
.qs-thread-row > .qs-reply-quote-header .quick-share-quote-avatar {
  position: absolute;
  top: 0;
  left: 0;
  width: var(--avatar);
  height: var(--avatar);
  font-size: 15px;
  font-weight: 600;
}
.qs-thread-row > .qs-reply-quote-header .quick-share-quote-name {
  font-size: 15px;
}
.qs-thread-row > .quick-share-quote-text {
  margin-top: 2px;
  line-height: 1.55;
}
.qs-thread-row :deep(.quick-share-quote-tweet) {
  margin: 12px 0 0;
}
.qs-thread-reply {
  margin-bottom: 16px;
}

.qs-reply-quote-header {
  flex-wrap: wrap;
  row-gap: 4px;
}
.qs-reply-quote-header .quick-share-quote-name {
  flex-shrink: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.qs-quote-avatar-fallback {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--qs-table-border);
  color: var(--qs-text-secondary);
  font-size: 11px;
}
.qs-reply-quote .quick-share-quote-media-grid:not(.qs-media-mosaic):not(.qs-media-original) .quick-share-quote-img {
  max-height: none;
  object-fit: contain;
}

/* X (Twitter) 转发原帖引用卡片 (Quote Tweet Box) */
:deep(.quick-share-quote-tweet) {
  margin-top: 14px;
  border-radius: calc(20px * var(--qs-corner-scale));
  border: 1px solid var(--qs-table-border, rgba(255, 255, 255, 0.12));
  background: var(--qs-prompt-bg, rgba(255, 255, 255, 0.04));
  padding: 12px 14px;
  box-sizing: border-box;
  width: 100%;
}

:deep(.quick-share-quote-header) {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
  font-size: 13px;
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

:deep(.quick-share-quote-avatar) {
  width: 20px;
  height: 20px;
  border-radius: 9999px;
  object-fit: cover;
  flex-shrink: 0;
}

:deep(.quick-share-quote-name) {
  font-weight: 700;
  font-size: 13.5px;
  color: var(--qs-text-primary);
  flex-shrink: 0;
}

:deep(.quick-share-quote-handle) {
  font-size: 12px;
  color: var(--qs-text-secondary);
  opacity: 0.85;
  overflow: hidden;
  text-overflow: ellipsis;
}

:deep(.quick-share-quote-time) {
  font-size: 12px;
  color: var(--qs-text-secondary);
  opacity: 0.75;
  flex-shrink: 0;
}

:deep(.quick-share-quote-text) {
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--qs-text-primary);
  word-break: break-word;
  margin-top: 4px;
}

:deep(.quick-share-quote-text p) {
  margin: 0;
}

:deep(.quick-share-quote-media-grid) {
  display: grid;
  gap: 6px;
  margin-top: 10px;
  width: 100%;
  border-radius: 0;
  overflow: hidden;
}

:deep(.quick-share-quote-media-grid.grid-cols-1) {
  grid-template-columns: 1fr;
}

:deep(.quick-share-quote-media-grid.grid-cols-2) {
  grid-template-columns: repeat(2, 1fr);
}

:deep(.quick-share-quote-img) {
  width: 100%;
  height: auto;
  max-height: 280px;
  object-fit: cover;
  border-radius: var(--qs-media-radius);
  display: block;
}

:deep(.quick-share-rich-body .quick-share-rich-img) {
  display: block;
  width: 100%;
  max-width: 100%;
  height: auto;
  object-fit: contain;
  border-radius: var(--qs-media-radius);
  margin: 14px auto;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
}

:deep(.quick-share-rich-body ul) {
  list-style-type: disc;
  padding-left: 1.5em;
  margin: 0.8em 0;
}

:deep(.quick-share-rich-body ol) {
  list-style-type: decimal;
  padding-left: 1.5em;
  margin: 0.8em 0;
}

:deep(.quick-share-rich-body li) {
  margin-bottom: 0.45em;
}

:deep(.quick-share-rich-body li > p) {
  margin-bottom: 0.35em;
}

:deep(.quick-share-rich-body h1),
:deep(.quick-share-rich-body h2),
:deep(.quick-share-rich-body h3) {
  font-weight: 700;
  margin-top: 1.2em;
  margin-bottom: 0.5em;
  color: var(--qs-text-primary);
}

:deep(.quick-share-rich-body a) {
  color: var(--qs-text-primary);
  text-decoration: underline;
  text-underline-offset: 3px;
  opacity: 0.85;
}

:deep(.quick-share-rich-body pre),
:deep(.quick-share-rich-body code),
:deep(.quick-share-rich-body code-block),
:deep(.quick-share-rich-body [class*="code-block"]),
:deep(.quick-share-rich-body [class*="code-container"]) {
  font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

:deep(.quick-share-rich-body pre),
:deep(.quick-share-rich-body code-block),
:deep(.quick-share-rich-body [class*="code-block"]) {
  background-color: var(--qs-code-bg);
  color: var(--qs-code-text);
  border: var(--qs-code-border);
  border-radius: var(--qs-code-radius);
  padding: 12px 14px;
  margin: 12px 0;
  max-width: 100%;
  width: 100%;
  box-sizing: border-box;
  overflow-x: hidden !important;
  white-space: pre-wrap !important;
  word-break: break-all !important;
  overflow-wrap: anywhere !important;
  word-wrap: break-word !important;
}

:deep(.quick-share-rich-body pre *),
:deep(.quick-share-rich-body pre code),
:deep(.quick-share-rich-body code-block *),
:deep(.quick-share-rich-body [class*="code-block"] *) {
  white-space: pre-wrap !important;
  word-break: break-all !important;
  overflow-wrap: anywhere !important;
  word-wrap: break-word !important;
  max-width: 100% !important;
  box-sizing: border-box !important;
}

/* 行内普通 code 标签 (非 pre 内部) */
:deep(.quick-share-rich-body :not(pre) > code),
:deep(.quick-share-rich-body p code),
:deep(.quick-share-rich-body li code) {
  background-color: var(--qs-code-bg);
  color: var(--qs-code-text);
  border-radius: 8px;
  padding: 2px 6px;
  font-size: 0.9em;
  white-space: pre-wrap !important;
  word-break: break-all !important;
  overflow-wrap: anywhere !important;
}

/* 表格排版与边框美化 */
:deep(.quick-share-rich-body table) {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  margin: 14px 0;
  font-size: 0.88em;
  line-height: 1.55;
  border: 1px solid var(--qs-table-border);
  border-radius: 12px;
  overflow: hidden;
}

:deep(.quick-share-rich-body th),
:deep(.quick-share-rich-body td) {
  border-right: 1px solid var(--qs-table-border);
  border-bottom: 1px solid var(--qs-table-border);
  padding: 8px 12px;
  text-align: left;
}

:deep(.quick-share-rich-body th:last-child),
:deep(.quick-share-rich-body td:last-child) {
  border-right: none;
}

:deep(.quick-share-rich-body tr:last-child td) {
  border-bottom: none;
}

:deep(.quick-share-rich-body th) {
  background-color: var(--qs-table-header-bg);
  font-weight: 700;
}

:deep(.quick-share-rich-body tr:nth-child(even)) {
  background-color: var(--qs-table-row-even-bg);
}

/* Prompt 内部富文本与图片附件 */
.quick-share-prompt-body {
  font-size: 14.5px;
  font-weight: 600;
  line-height: 1.6;
  color: var(--qs-text-primary);
  word-break: break-word;
}

:deep(.quick-share-prompt-body) {
  color: var(--qs-text-primary);
}

:deep(.quick-share-prompt-body *) {
  color: inherit;
}

:deep(.quick-share-prompt-body p) {
  margin-bottom: 0.5em;
}

:deep(.quick-share-prompt-body p:last-child) {
  margin-bottom: 0;
}

:deep(.quick-share-prompt-body .quick-share-prompt-img),
:deep(.quick-share-prompt-body img) {
  display: block;
  width: 100% !important;
  max-width: 100% !important;
  height: auto !important;
  max-height: none !important;
  object-fit: contain !important;
  border-radius: var(--qs-media-radius);
  margin-top: 10px;
  margin-bottom: 8px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
}

:deep(.quick-share-prompt-body .quick-share-prompt-file-chip),
:deep(.quick-share-prompt-body mat-card),
:deep(.quick-share-prompt-body [class*="file-preview"]),
:deep(.quick-share-prompt-body [class*="attachment-preview"]),
:deep(.quick-share-prompt-body [class*="file-chip"]) {
  display: flex !important;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  margin-top: 10px;
  margin-bottom: 6px;
  border-radius: 16px;
  background-color: var(--qs-code-bg);
  border: 1px solid var(--qs-prompt-border);
  font-size: 13px;
  font-weight: 500;
  width: 100%;
  box-sizing: border-box;
}

:deep(.quick-share-prompt-body [class*="file-icon"]),
:deep(.quick-share-prompt-body mat-icon) {
  font-size: 20px;
  width: 20px;
  height: 20px;
  opacity: 0.85;
}

/* Media 区域 (推文配图等) */
.qs-media-gallery {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 12px;
  width: 100%;
  border-radius: 0;
  overflow: hidden;
}

.qs-media-item {
  width: 100%;
  background-color: rgba(0, 0, 0, 0.04);
  border-radius: var(--qs-media-radius);
  overflow: hidden;
}

.qs-media-img {
  width: 100%;
  height: auto;
  object-fit: contain;
  border-radius: var(--qs-media-radius);
  display: block;
  margin: 0 auto;
}

/* 同一套网格用于帖子附图、评论引用以及原生引用帖。 */
:deep(.qs-media-mosaic) {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  overflow: hidden;
  border-radius: 0;
}
:deep(.qs-media-mosaic > *) {
  min-width: 0;
  min-height: 0;
  width: 100%;
  aspect-ratio: 1;
  overflow: hidden;
  border-radius: var(--qs-media-radius);
}
:deep(.qs-media-mosaic img),
:deep(.qs-media-mosaic .quick-share-video-container) {
  width: 100%;
  height: 100%;
  max-height: none;
  object-fit: cover;
  border-radius: var(--qs-media-radius);
}
:deep(.qs-media-three),
:deep(.qs-media-four) {
  aspect-ratio: 4 / 3;
  grid-template-rows: repeat(2, minmax(0, 1fr));
}
:deep(.qs-media-three > *),
:deep(.qs-media-four > *) {
  height: 100%;
  aspect-ratio: auto;
}
:deep(.qs-media-three > :first-child) {
  grid-row: span 2;
}
:deep(.qs-media-many) {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

/* Only a pair of videos with known ratios uses proportional, equal-height
   columns. Mixed media and groups of 3+ keep the compact mosaic above. */
:deep(.qs-media-mosaic.qs-media-video-pair) {
  aspect-ratio: auto;
  grid-template-rows: none;
  align-items: start;
}
:deep(.qs-media-video-pair > *) {
  grid-row: auto;
}
:deep(.qs-media-video-pair > .qs-video-media-item) {
  height: auto;
  aspect-ratio: auto;
  align-self: start;
}
:deep(.qs-media-video-pair .quick-share-video-container),
:deep(.qs-media-video-pair img),
:deep(.quick-share-quote-media-grid:not(.qs-media-mosaic) .qs-video-media-item img) {
  height: auto;
  max-height: none;
  aspect-ratio: auto;
  object-fit: contain;
}

/* Complete source images, fitted into compact equal-height rows on export. */
:deep(.qs-media-original) {
  display: flex !important;
  flex-direction: row;
  flex-wrap: wrap;
  justify-content: flex-start;
  align-items: flex-start;
  gap: 6px;
  aspect-ratio: auto;
  grid-template-rows: none;
}
:deep(.qs-media-original > *) {
  flex: 0 0 var(--qs-media-width);
  width: var(--qs-media-width) !important;
  height: auto;
  max-height: none;
  aspect-ratio: auto;
  grid-row: auto;
}
:deep(.qs-media-original img),
:deep(.qs-media-original .quick-share-video-container) {
  width: 100%;
  height: auto;
  max-height: none;
  aspect-ratio: auto;
  object-fit: contain;
}

:deep(.qs-media-original > .qs-media-site-frame) {
  height: var(--qs-media-height);
}
:deep(.qs-media-original .qs-media-site-frame img),
:deep(.quick-share-quote-media-grid.qs-media-original > .qs-media-site-frame img),
:deep(.qs-media-original > img.qs-media-site-frame) {
  height: var(--qs-media-height);
  object-fit: cover;
}

/* 视频容器与播放微标 / 时长胶囊 */
.quick-share-video-container {
  position: relative;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: var(--qs-media-radius);
}

:deep(.quick-share-video-container) {
  position: relative;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: var(--qs-media-radius);
}

.qs-video-play-badge {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 52px;
  height: 52px;
  background-color: rgba(15, 20, 25, 0.75);
  backdrop-filter: blur(6px);
  border-radius: 9999px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
  pointer-events: none;
}

:deep(.qs-video-play-badge) {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 44px;
  height: 44px;
  background-color: rgba(15, 20, 25, 0.75);
  backdrop-filter: blur(4px);
  border-radius: 9999px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
  pointer-events: none;
}

.qs-video-duration-badge {
  position: absolute;
  bottom: 10px;
  right: 10px;
  background-color: rgba(15, 20, 25, 0.8);
  backdrop-filter: blur(4px);
  color: #ffffff;
  font-size: 12px;
  font-weight: 600;
  padding: 3px 7px;
  border-radius: 8px;
  letter-spacing: 0.02em;
  pointer-events: none;
}

:deep(.qs-video-duration-badge) {
  position: absolute;
  bottom: 8px;
  right: 8px;
  background-color: rgba(15, 20, 25, 0.8);
  backdrop-filter: blur(4px);
  color: #ffffff;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 8px;
  letter-spacing: 0.02em;
  pointer-events: none;
}

/* Footer */
.qs-card-footer {
  padding-top: 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  width: 100%;
  box-sizing: border-box;
}

.qs-footer-url {
  flex: 1;
  min-width: 0;
  font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11.5px;
  line-height: 1.4;
  color: var(--qs-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  opacity: 0.85;
  user-select: all;
  letter-spacing: -0.01em;
}



/* A longer superellipse transition flattens gently into the straight edges.
   Older renderers keep the circular corners and their original dimensions. */
@supports (corner-shape: superellipse(1.5)) {
  .qs-card-wrapper {
    --qs-corner-scale: 1.35;
  }

  .qs-card,
  :deep(.quick-share-quote-tweet) {
    corner-shape: superellipse(1.5);
  }

  .qs-card::before,
  .qs-card::after {
    corner-shape: inherit;
  }
}
</style>
