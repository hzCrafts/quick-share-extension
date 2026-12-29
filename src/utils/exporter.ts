import { createContext, domToCanvas } from 'modern-screenshot';
import { BUILTIN_THEMES } from '@/types/theme';
import { prepareOriginalMedia } from './media-fit';

export interface ExportOptions {
  scale?: number;
  quality?: number;
  cardRadius?: number;
}

const safariCardShadows: Record<string, string> = {
  'raycast-dark': '#0006',
  'liquid-glass': '#415a7929',
  'craft-editorial': '#6e57332b',
};
const CONTINUOUS_CORNER = 1.5;

function continuousCornerPoints(width: number, height: number, radius: number, curvature: number): [number, number][] {
  const r = Math.min(radius, width / 2, height / 2);
  const power = 2 / (2 ** curvature);
  const steps = Math.max(64, Math.ceil(r * 2));
  const points: [number, number][] = [[r, 0]];
  for (let corner = 0; corner < 4; corner++) {
    for (let step = 0; step <= steps; step++) {
      const angle = step / steps * Math.PI / 2;
      const sin = r * Math.sin(angle) ** power;
      const cos = r * Math.cos(angle) ** power;
      const corners: [number, number][] = [
        [width - r + sin, r - cos],
        [width - r + cos, height - r + sin],
        [r - sin, height - r + cos],
        [r - cos, r - sin],
      ];
      points.push(corners[corner]);
    }
  }
  return points;
}

function applySafariCardContour(card: HTMLElement, source: HTMLElement, theme: string): string {
  const { width, height } = source.getBoundingClientRect();
  const style = getComputedStyle(source);
  const cornerScale = Number(style.getPropertyValue('--qs-corner-scale')) || 1;
  const radius = parseFloat(style.borderTopLeftRadius) / cornerScale * 1.35;
  const points = continuousCornerPoints(width, height, radius, CONTINUOUS_CORNER);
  const coordinates = points.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`);
  const contour = `M ${coordinates[0]} L ${coordinates.slice(1).join(' ')} Z`;
  const clip = `path('${contour}')`;

  card.style.clipPath = clip;
  card.style.borderRadius = '0';
  card.style.borderColor = 'transparent';
  card.style.boxShadow = 'none';
  card.style.overflow = 'visible';
  // An SVG stroke follows the same path as the clip, including the glass glints.
  const borderWidth = parseFloat(style.borderTopWidth) || 0;
  const isGlass = theme === 'liquid-glass';
  const isObsidian = theme === 'raycast-dark';
  if (isGlass || isObsidian) {
    card.classList.add('qs-safari-contour');
    const overrides = document.createElement('style');
    overrides.textContent = isGlass
      ? '.qs-safari-contour::before, .qs-safari-contour::after { content: none !important; }'
      : '.qs-safari-contour::after { content: none !important; }';
    card.append(overrides);
  }
  if (isObsidian) {
    // WebKit shifts the pseudo-element's box shadow during SVG rasterization.
    const reflection = document.createElement('div');
    Object.assign(reflection.style, {
      position: 'absolute',
      left: '0',
      right: '0',
      bottom: '0',
      height: '22px',
      pointerEvents: 'none',
      background: [
        'linear-gradient(90deg, transparent 12%, #a93c12b8 28%, #ff8a3ec7 50%, #a93c12b8 72%, transparent 88%) bottom / 100% 1px no-repeat',
        'radial-gradient(ellipse 44% 100% at 50% 100%, #ff632e24, transparent)',
      ].join(', '),
    });
    card.append(reflection);
  }

  const rim = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  rim.setAttribute('width', String(width));
  rim.setAttribute('height', String(height));
  rim.style.cssText = `position:absolute; top:${-borderWidth}px; left:${-borderWidth}px; pointer-events:none;`;
  const color = isGlass ? 'url(#qs-safari-glass-rim)' : style.borderTopColor;
  rim.innerHTML = (isGlass
    ? `<defs><linearGradient id="qs-safari-glass-rim" x2="1" y2="1">
        <stop stop-color="#e0f9ff" stop-opacity=".82"/>
        <stop offset=".35" stop-color="white" stop-opacity=".48"/>
        <stop offset=".55" stop-color="white" stop-opacity=".12"/>
        <stop offset=".78" stop-color="#cec1e8" stop-opacity=".50"/>
        <stop offset="1" stop-color="#faf4ff" stop-opacity=".85"/>
      </linearGradient></defs>
      <path d="${contour}" fill="none" stroke="${color}" stroke-width="6" opacity=".18"/>`
    : '') + `<path d="${contour}" fill="none" stroke="${color}" stroke-width="${isGlass ? 2 : 2 * borderWidth}"/>`;
  card.append(rim);
  return clip;
}

/**
 * 将远程图片转为 Base64 DataURL，避免 Canvas 导出时被 Tainted 或受 CORS 阻拦
 */
export async function fetchImageAsDataUrl(url: string): Promise<string> {
  if (!url || url.startsWith('data:')) return url;

  // 1. 优先尝试直接在页面内 fetch
  try {
    const response = await fetch(url, { credentials: 'omit' });
    if (response.ok) {
      const blob = await response.blob();
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }
  } catch {
    // 页面上下文受 CORS 阻拦，继续尝试走 background proxy
  }

  // 2. 若页面内 fetch 失败，通过 background service worker（拥有全部 host_permissions 权限）无跨域限制抓取
  try {
    const res = (await browser.runtime.sendMessage({
      type: 'FETCH_IMAGE_BASE64',
      url,
    })) as { success?: boolean; dataUrl?: string } | undefined;

    if (res?.success && res.dataUrl) {
      return res.dataUrl;
    }
  } catch (error) {
    console.warn('[QuickShare] Background fetch fallback failed for image:', url, error);
  }

  return url;
}

/**
 * 净化待导出的 DOM 树，内联/移除 SVG <use> 引用，修复非标准 ID 以及非法 CSS 选择器，
 * 彻底防止 modern-screenshot 在 querySelector 时抛出 SyntaxError
 */
export function sanitizeDomForScreenshot(root: HTMLElement): void {
  try {
    // 1. 处理所有 <use> 元素：将引用 symbol 的内容直接内联替换，消除 <use> 标签，彻底避免 modern-screenshot 的 querySelector 语法错误
    const useElements = Array.from(root.querySelectorAll('use'));
    useElements.forEach((useEl) => {
      const href = useEl.getAttribute('href') || useEl.getAttribute('xlink:href');
      if (href && href.startsWith('#')) {
        const rawId = href.slice(1);
        // 使用 document.getElementById (支持纯数字 ID 如 "411393"，不会报 CSS 语法错误)
        let targetEl: Element | null = null;
        try {
          targetEl = root.querySelector(`[id="${rawId}"]`) || document.getElementById(rawId);
        } catch {
          targetEl = document.getElementById(rawId);
        }

        if (targetEl) {
          const fragment = document.createDocumentFragment();
          Array.from(targetEl.childNodes).forEach((child) => {
            fragment.appendChild(child.cloneNode(true));
          });
          useEl.parentNode?.replaceChild(fragment, useEl);
        } else {
          useEl.remove();
        }
      } else {
        useEl.remove();
      }
    });

    // 2. 查找所有以数字开头或包含非法 CSS 字符的 ID 并替换为合法 ID
    const idMap = new Map<string, string>();
    const elementsWithId = root.querySelectorAll<HTMLElement>('[id]');
    
    elementsWithId.forEach((el) => {
      const origId = el.getAttribute('id');
      if (!origId) return;
      if (/^[0-9]/.test(origId) || /[^a-zA-Z0-9_\-]/.test(origId)) {
        const safeId = `qs_id_${origId.replace(/[^a-zA-Z0-9_\-]/g, '_')}`;
        idMap.set(origId, safeId);
        el.setAttribute('id', safeId);
      }
    });

    // 3. 如果发生了 ID 替换，更新所有引用该 ID 的属性
    if (idMap.size > 0) {
      const allElements = root.querySelectorAll<HTMLElement>('*');
      allElements.forEach((el) => {
        ['href', 'xlink:href'].forEach((attr) => {
          const val = el.getAttribute(attr);
          if (val && val.startsWith('#')) {
            const rawId = val.slice(1);
            if (idMap.has(rawId)) {
              el.setAttribute(attr, `#${idMap.get(rawId)}`);
            }
          }
        });

        ['clip-path', 'mask', 'fill', 'filter'].forEach((attr) => {
          const val = el.getAttribute(attr);
          if (val && val.includes('url(#')) {
            let updated = val;
            idMap.forEach((safeId, rawId) => {
              updated = updated.split(`url(#${rawId})`).join(`url(#${safeId})`);
              updated = updated.split(`url('#${rawId}')`).join(`url('#${safeId}')`);
              updated = updated.split(`url("#${rawId}")`).join(`url("#${safeId}")`);
            });
            el.setAttribute(attr, updated);
          }
        });

        const style = el.getAttribute('style');
        if (style && style.includes('url(#')) {
          let updated = style;
          idMap.forEach((safeId, rawId) => {
            updated = updated.split(`url(#${rawId})`).join(`url(#${safeId})`);
            updated = updated.split(`url('#${rawId}')`).join(`url('#${safeId}')`);
            updated = updated.split(`url("#${rawId}")`).join(`url("#${safeId}")`);
          });
          el.setAttribute('style', updated);
        }
      });
    }
  } catch (err) {
    console.warn('[QuickShare] sanitizeDomForScreenshot error:', err);
  }
}

/**
 * 净化 HTML 片段中的非标准 SVG/ID 引用与冲突的暗色/行内颜色样式
 */
export function sanitizeHtmlForCard(html: string): string {
  if (!html) return '';
  try {
    const temp = document.createElement('div');
    temp.innerHTML = html;
    sanitizeDomForScreenshot(temp);

    // 0. 安全清洗：移除潜在脚本与内联危险标签
    temp.querySelectorAll('script, style, iframe, object, embed, meta, link').forEach((el) => el.remove());

    // 清洗可能污染卡片主题的外部暗色/行内颜色属性与内联 on* 事件
    temp.querySelectorAll('*').forEach((el) => {
      // 移除所有 on* 事件属性 (如 onclick, onerror)
      Array.from(el.attributes).forEach((attr) => {
        if (attr.name.toLowerCase().startsWith('on')) {
          el.removeAttribute(attr.name);
        }
      });

      const isInsideCode = el.closest('pre, code');
      if (!isInsideCode) {
        // 清理 class 中包含的 dark、prose-invert 等破坏性类
        if (el.className && typeof el.className === 'string') {
          const cleanedClasses = el.className
            .split(/\s+/)
            .filter((c) => !c.startsWith('dark:') && !c.includes('prose-invert') && c !== 'dark')
            .join(' ');
          if (cleanedClasses) {
            el.className = cleanedClasses;
          } else {
            el.removeAttribute('class');
          }
        }

        // 清除行内硬编码的 color 与 background 避免覆盖卡片当前主题
        const style = el.getAttribute('style');
        if (style) {
          (el as HTMLElement).style.removeProperty('color');
          (el as HTMLElement).style.removeProperty('background-color');
          (el as HTMLElement).style.removeProperty('background');
          if (!el.getAttribute('style')) {
            el.removeAttribute('style');
          }
        }
      }
    });

    // 清洗知乎知达/实体词搜索推荐链接，移除图标并还原为正常行内纯文本
    const entityLinks = temp.querySelectorAll<HTMLAnchorElement>(
      'a.RichContent-EntityWord, a[href*="zhida.zhihu.com"], a[class*="EntityWord"], a[data-za-not-track-link="true"]'
    );
    entityLinks.forEach((a) => {
      a.querySelectorAll('svg, .ZDI, [class*="FourPointedStar"]').forEach((icon) => icon.remove());
      const text = a.textContent?.trim() || '';
      a.replaceWith(document.createTextNode(text));
    });

    return temp.innerHTML;
  } catch {
    return html;
  }
}

/**
 * 获取真正的卡片主体节点（优先获取具备外层背景与边距的 .qs-card-wrapper，或内层 .qs-card）
 */
function getCardTargetElement(element: HTMLElement): HTMLElement {
  if (element.classList?.contains('qs-card-wrapper')) {
    return element;
  }
  const wrapper = element.querySelector<HTMLElement>('.qs-card-wrapper');
  if (wrapper) {
    return wrapper;
  }
  if (element.classList?.contains('qs-card')) {
    return element;
  }
  return element.querySelector<HTMLElement>('.qs-card') || element;
}

/**
 * 为 Canvas 应用圆角裁剪，消除 foreignObject 渲染造成的四角白底
 */
export function applyCanvasBorderRadius(canvas: HTMLCanvasElement, radius: number, cornerShape = 'round'): HTMLCanvasElement {
  if (radius <= 0) return canvas;
  const clippedCanvas = document.createElement('canvas');
  clippedCanvas.width = canvas.width;
  clippedCanvas.height = canvas.height;
  const ctx = clippedCanvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.beginPath();
  const curvature = cornerShape === 'squircle' ? 2 : Number(cornerShape.match(/^superellipse\(([\d.]+)\)$/)?.[1]);
  if (Number.isFinite(curvature) && curvature > 1 && curvature <= 2) {
    // Follow the CSS superellipse, including its flat tangent at each edge.
    // Subpixel sampling keeps the clipping path smooth at Retina resolution.
    const [start, ...points] = continuousCornerPoints(canvas.width, canvas.height, radius, curvature);
    ctx.moveTo(...start);
    for (const point of points) ctx.lineTo(...point);
    ctx.closePath();
  } else if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(0, 0, canvas.width, canvas.height, radius);
  } else {
    const w = canvas.width;
    const h = canvas.height;
    const r = Math.min(radius, w / 2, h / 2);
    ctx.moveTo(r, 0);
    ctx.lineTo(w - r, 0);
    ctx.arcTo(w, 0, w, r, r);
    ctx.lineTo(w, h - r);
    ctx.arcTo(w, h, w - r, h, r);
    ctx.lineTo(r, h);
    ctx.arcTo(0, h, 0, h - r, r);
    ctx.lineTo(0, r);
    ctx.arcTo(0, 0, r, 0, r);
    ctx.closePath();
  }
  ctx.clip();
  ctx.drawImage(canvas, 0, 0);
  return clippedCanvas;
}

function fillOuterFrameEdges(canvas: HTMLCanvasElement, scale: number, baseColor?: string): void {
  const { width, height } = canvas;
  const edge = Math.max(2, Math.ceil(scale));
  const ctx = canvas.getContext('2d');
  if (!ctx || width <= edge * 2 || height <= edge * 2) return;

  // SVG rasterization can leave a subpixel gap around a square, opaque frame.
  // Extend the nearby gradient underneath the existing pixels at each edge.
  ctx.save();
  ctx.globalCompositeOperation = 'destination-over';
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvas, edge, 0, 1, height, 0, 0, edge, height);
  ctx.drawImage(canvas, width - edge - 1, 0, 1, height, width - edge, 0, edge, height);
  ctx.drawImage(canvas, 0, edge, width, 1, 0, 0, width, edge);
  ctx.drawImage(canvas, 0, height - edge - 1, width, 1, 0, height - edge, width, edge);
  // WebKit clears the canvas between SVG paints. Back any remaining
  // translucent edge pixels with the frame color after the final paint.
  if (baseColor) {
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, width, edge);
    ctx.fillRect(0, height - edge, width, edge);
    ctx.fillRect(0, 0, edge, height);
    ctx.fillRect(width - edge, 0, edge, height);
  }
  ctx.restore();
}

// Keep galleries out of the SVG payload. Preserve their layout in the clone
// and draw the decoded photos once at export resolution.
// Video posters and inline rich text stay in the DOM with their overlays.
function separatePhotos(source: HTMLElement, scale: number) {
  const galleries = source.querySelectorAll('.qs-media-original');
  if (!galleries.length || source.querySelectorAll('.qs-media-original img').length < 2
    || !CanvasRenderingContext2D.prototype.roundRect) return;

  const frame = source.getBoundingClientRect();
  const skip = new Set<Node>();
  const photos: Array<{
    galleryIndex: number;
    index: number;
    placeholder: HTMLElement;
    draw: (ctx: CanvasRenderingContext2D) => void;
  }> = [];
  galleries.forEach((gallery, galleryIndex) => {
    Array.from(gallery.children).forEach((item, index) => {
      const image = item instanceof HTMLImageElement ? item : item.querySelector(':scope > img');
      if (!(image instanceof HTMLImageElement) || image.closest('.quick-share-video-container')
        || image.crossOrigin !== 'anonymous' || !image.complete || !image.naturalWidth || !image.naturalHeight) return;
      const rect = image.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const style = getComputedStyle(image);
      const radius = parseFloat(style.borderTopLeftRadius) || 0;
      const ratio = (style.objectFit === 'cover' ? Math.max : Math.min)(
        rect.width / image.naturalWidth, rect.height / image.naturalHeight);
      const width = image.naturalWidth * ratio;
      const height = image.naturalHeight * ratio;
      const x = rect.left - frame.left, y = rect.top - frame.top;
      const placeholder = document.createElement('div');
      const background = getComputedStyle(item).backgroundColor;
      placeholder.style.cssText = `flex:none;width:${rect.width}px;height:${rect.height}px;border-radius:${radius}px;background:${background}`;
      skip.add(item);
      photos.push({
        galleryIndex, index, placeholder,
        draw(ctx) {
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(x, y, rect.width, rect.height, radius);
          ctx.clip();
          ctx.drawImage(image, x + (rect.width - width) / 2, y + (rect.height - height) / 2, width, height);
          ctx.restore();
        },
      });
    });
  });
  if (!photos.length) return;
  return {
    filter: (node: Node) => !skip.has(node),
    restoreLayout(clone: HTMLElement) {
      const grids = clone.querySelectorAll('.qs-media-original');
      for (const { galleryIndex, index, placeholder } of photos) {
        const grid = grids[galleryIndex];
        grid.insertBefore(placeholder, grid.children.item(index));
      }
    },
    paint(canvas: HTMLCanvasElement) {
      const ctx = canvas.getContext('2d')!;
      ctx.save();
      ctx.scale(scale, scale);
      ctx.imageSmoothingQuality = 'high';
      photos.forEach(photo => photo.draw(ctx));
      ctx.restore();
    },
  };
}

/**
 * 将指定 DOM 节点渲染为裁剪了透明圆角的 Canvas
 */
export async function renderCardToCanvas(element: HTMLElement, options: ExportOptions = {}): Promise<HTMLCanvasElement> {
  const { scale = 2.5, cardRadius = 24 } = options;
  const target = getCardTargetElement(element);
  sanitizeDomForScreenshot(target);
  await prepareOriginalMedia(target, fetchImageAsDataUrl);

  // 判断是否开启了外层背景边距 (外层 100% 直角输出)
  const isOuterPadding = target.classList?.contains('has-outer-padding');
  const safariShadow = import.meta.env.SAFARI
    ? safariCardShadows[target.dataset.theme || '']
    : undefined;

  let radius = 0;
  let cornerShape = 'round';
  if (!isOuterPadding) {
    radius = cardRadius;
    try {
      const cardEl = target.classList?.contains('qs-card') ? target : target.querySelector('.qs-card');
      const cardStyle = window.getComputedStyle(cardEl || target);
      const computedRadius = cardStyle.borderRadius;
      cornerShape = cardStyle.getPropertyValue('corner-shape').trim() || 'round';
      if (computedRadius) {
        const parsed = parseFloat(computedRadius);
        if (!isNaN(parsed) && parsed > 0) {
          radius = parsed;
        }
      }
    } catch {}
  }

  const context = await createContext(target, {
    scale,
    autoDestruct: true,
    font: false,
    backgroundColor: null,
    features: {
      removeControlCharacter: true,
    },
    onCloneNode: (cloned) => {
      photos?.restoreLayout(cloned as HTMLElement);
      if (!safariShadow) return;
      // WebKit paints the outer box shadows off to the right inside foreignObject.
      const card = (cloned as HTMLElement).querySelector<HTMLElement>(':scope > .qs-card');
      const source = target.querySelector<HTMLElement>(':scope > .qs-card');
      if (!card || !source) return;
      const clip = applySafariCardContour(card, source, target.dataset.theme || '');
      if (!isOuterPadding) return;

      const shadow = document.createElement('div');
      Object.assign(shadow.style, {
        position: 'absolute',
        inset: getComputedStyle(target).padding,
        transform: 'translateY(8px)',
        filter: 'blur(10px)',
      });
      const silhouette = document.createElement('div');
      Object.assign(silhouette.style, {
        position: 'absolute',
        inset: '0',
        background: safariShadow,
        clipPath: clip,
      });
      shadow.append(silhouette);
      card.before(shadow);
    },
  });
  // createContext waits for image decoding. Filter before cloneNode, which
  // can otherwise start a second network request for each uncached image.
  const photos = separatePhotos(target, scale);
  if (photos) context.filter = photos.filter;
  // WebKit and Firefox need a second paint for embedded resources, but the
  // default retry count grows with every image, gradient and CSS mask.
  context.onEmbedNode = () => {
    context.drawImageCount = Math.min(context.drawImageCount, 2);
  };
  const rawCanvas = await domToCanvas(context);
  photos?.paint(rawCanvas);

  if (isOuterPadding) {
    if (Object.hasOwn(BUILTIN_THEMES, target.dataset.theme || '')) {
      const baseColor = target.dataset.theme === 'cloud-radio' ? getComputedStyle(target).backgroundColor : undefined;
      fillOuterFrameEdges(rawCanvas, scale, baseColor);
    }
    return rawCanvas;
  }
  return safariShadow ? rawCanvas : applyCanvasBorderRadius(rawCanvas, radius * scale, cornerShape);
}

/**
 * 将指定 DOM 节点导出为 PNG DataURL
 */
export async function captureCardAsPng(element: HTMLElement, options: ExportOptions = {}): Promise<string> {
  const { quality = 0.98 } = options;
  const canvas = await renderCardToCanvas(element, options);
  return canvas.toDataURL('image/png', quality);
}

/**
 * 将指定 DOM 节点导出并下载为文件
 */
export async function downloadCardAsPng(element: HTMLElement, filename = 'post-card.png', options: ExportOptions = {}): Promise<void> {
  const dataUrl = await captureCardAsPng(element, options);
  const link = document.createElement('a');
  link.download = filename;
  link.href = dataUrl;
  link.click();
}
