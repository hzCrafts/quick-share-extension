export type BuiltinCardThemeId =
  | 'raycast-dark'
  | 'liquid-glass'
  | 'craft-editorial'
  | 'cloud-radio';

export type CardThemeId = BuiltinCardThemeId | (string & {});

/**
 * 环境弥散光核配置 (用于 Raycast 破晓光晕 / Apple 流动光斑)
 */
export interface AmbientGlow {
  color: string;
  position: string; // e.g. '50% 100%', 'bottom center', 'top right'
  size: string; // e.g. '500px 240px', '70% 50%'
  blur?: string; // e.g. '80px'
  opacity?: number; // 0.0 ~ 1.0
}

/**
 * 解耦的高自由度卡片主题架构
 */
export interface QuickShareTheme {
  $schema?: string;
  version: 1; // 语义化版本号，用于向后兼容与迁移
  id: CardThemeId;
  name: string;
  author?: string;
  description?: string;
  previewColor: string; // 在主题选择器中展示的色块或渐变

  // 1. 环境底色与多层空间弥散光斑 (Ambient & Light Field)
  ambient: {
    isDark: boolean;
    outerBackground: string; // 外部衬底背景 (纯色、线性渐变、径向渐变或 Mesh)
    glows?: AmbientGlow[]; // 空间多重弥散光核 (Raycast破晓光晕 / Apple流体光斑)
    noiseOpacity?: number; // 磨砂微噪点强度 (0 ~ 1)
  };

  // 2. 卡片容器材质与光学高光 (Surface & Specular Highlights)
  card: {
    background: string; // 纯色、半透明 RGBA、多重微渐变
    backdropFilter?: string; // 毛玻璃滤镜，如 'blur(24px) saturate(180%)'
    border?: string; // 基础边框
    borderHighlight?: string; // 顶部 1px 镜面反光光刃 (linear-gradient)
    shadow: string; // 多层物理立体投影
    innerGlow?: string; // 内发光微雕倒角 (inset box-shadow)
  };

  // 3. 字体与排版体系 (Typography)
  typography: {
    fontFamily: 'sans' | 'serif' | 'mono' | string;
    textPrimary: string;
    textSecondary: string;
    textMuted?: string;
    headingFontFamily?: string;
    codeFontFamily?: string;
  };

  // 4. 组件级独立样式覆写 (Component-level Overrides)
  components?: {
    platformBadge?: {
      background?: string;
      color?: string;
      border?: string;
      borderRadius?: string;
    };
    promptCard?: {
      background?: string;
      border?: string;
      borderRadius?: string;
      headerColor?: string;
    };
    quoteBlock?: {
      background?: string;
      borderColor?: string;
      borderWidth?: string;
      borderRadius?: string;
    };
    codeBlock?: {
      background?: string;
      color?: string;
      border?: string;
      borderRadius?: string;
    };
    table?: {
      borderColor?: string;
      headerBg?: string;
      rowEvenBg?: string;
    };
    footer?: {
      textColor?: string;
      borderTop?: string;
    };
  };

  // 5. 极限扩展：自由 CSS 变量与覆盖
  customVars?: Record<string, string>;
}

export interface CardRenderOptions {
  themeId: CardThemeId;
  showOuterPadding: boolean; // 是否启用外层直角背景边距
  padding: number; // 24, 32
  showQrCode: boolean;
  showWatermark: boolean;
  showStats: boolean;
  fontScale: number; // 0.9, 1.0, 1.1, 1.2
  cardRadius: number; // 主卡片圆角，默认 24px
  authorAvatarRadius: 'rounded-full' | 'rounded-xl' | 'rounded-none';
  aspectRatio: 'auto' | '1:1' | '4:3' | '16:9';
}

/**
 * 精选预设主题
 */
export const BUILTIN_THEMES: Record<BuiltinCardThemeId, QuickShareTheme> = {
  // 1. Raycast Wrapped：深黑面板、琥珀边缘光与精细分隔线
  'raycast-dark': {
    version: 1,
    id: 'raycast-dark',
    name: 'Raycast 曜石',
    author: 'QuickShare',
    description: '深黑面板、明亮橙色辉光与精密发光边缘',
    previewColor: 'radial-gradient(ellipse at 50% 115%, #ff8a35 0%, #b84512 29%, #0a0807 68%)',
    ambient: {
      isDark: true,
      outerBackground: 'radial-gradient(ellipse at 18% 105%, #f46e27 0%, #a63812 23%, #4b1b10 48%, #120d0c 78%)',
      glows: [],
    },
    card: {
      background: 'radial-gradient(ellipse 100% 180px at 15% 115%, #c2541626, transparent 90%), linear-gradient(150deg, #19191b, #0d0d0f 44%, #0c0b0c)',
      backdropFilter: 'none',
      border: '1px solid rgba(255,255,255,.11)',
      borderHighlight: 'linear-gradient(90deg, rgba(255,255,255,.015), rgba(255,255,255,.28) 50%, rgba(255,255,255,.015))',
      shadow: '0 3px 5px #0005, 0 16px 32px -9px #0009',
      innerGlow: 'inset 0 1px 0 rgba(255,255,255,.055), inset 0 -1px 0 rgba(255,112,48,.26)',
    },
    typography: {
      fontFamily: 'sans',
      textPrimary: '#ededee',
      textSecondary: '#929093',
      textMuted: '#71717a',
    },
    components: {
      platformBadge: {
        background: 'rgba(255, 255, 255, 0.03)',
        color: '#f4f4f5',
        border: '1px solid rgba(255, 255, 255, 0.12)',
        borderRadius: '12px',
      },
      promptCard: {
        background: 'linear-gradient(180deg, rgba(39, 39, 42, 0.70) 0%, rgba(24, 24, 27, 0.80) 100%)',
        border: '1px solid rgba(255, 255, 255, 0.09)',
        borderRadius: '18px',
        headerColor: '#fb923c',
      },
      quoteBlock: {
        background: 'rgba(249, 115, 22, 0.06)',
        borderColor: '#f97316',
        borderRadius: '0 12px 12px 0',
      },
      codeBlock: {
        background: '#0d0d11',
        color: '#f4f4f5',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        borderRadius: '12px',
      },
      table: {
        borderColor: 'rgba(255, 255, 255, 0.12)',
        headerBg: 'rgba(255, 255, 255, 0.06)',
        rowEvenBg: 'rgba(255, 255, 255, 0.02)',
      },
    },
  },

  // 2. 冰川玻璃：无纹理、无线条的连续柔光渐变。
  'liquid-glass': {
    version: 1, id: 'liquid-glass', name: '冰川玻璃', author: 'QuickShare',
    description: '低饱和冰蓝与浅紫柔光，通透的浅色玻璃',
    previewColor: 'linear-gradient(135deg, #b7d4de, #edf2f5 55%, #cec7df)',
    ambient: {
      isDark: false,
      outerBackground: 'radial-gradient(ellipse at 0% 13%, #94bdcd 0%, transparent 64%), radial-gradient(ellipse at 100% 92%, #b7acd0 0%, transparent 65%), radial-gradient(ellipse at 80% 0%, #f7f8fa 0%, transparent 65%), #e5edf1',
      glows: [], noiseOpacity: 0,
    },
    card: {
      background: 'linear-gradient(135deg, rgba(255,255,255,.24), rgba(255,255,255,.48) 48%, rgba(255,255,255,.20))',
      backdropFilter: 'none',
      border: 'none',
      shadow: '0 2px 5px -2px rgba(49,78,112,.20), 0 20px 30px -17px rgba(65,90,121,.32)',
      innerGlow: 'inset 0 1px 1px rgba(255,255,255,.58), inset 0 -1px 1px rgba(255,255,255,.40), inset 1px 0 3px rgba(155,204,221,.22), inset -1px 0 3px rgba(174,162,205,.16)',
    },
    typography: { fontFamily: 'sans', textPrimary: '#192330', textSecondary: '#536479', textMuted: '#718095' },
    components: {
      promptCard: { background: 'rgba(255,255,255,.4)', border: '1px solid rgba(133,159,193,.18)', borderRadius: '18px', headerColor: '#597b9b' },
      quoteBlock: { background: 'rgba(158,194,223,.09)', borderColor: '#9bbbd4', borderRadius: '0 10px 10px 0' },
      codeBlock: { background: '#eaf0f8', color: '#25384b', border: '1px solid #d6e1ee', borderRadius: '12px' },
      table: { borderColor: '#d5dfeb', headerBg: '#e9eff7', rowEvenBg: 'rgba(255,255,255,.35)' },
      footer: { textColor: '#8794a7', borderTop: '1px solid rgba(117,139,166,.22)' },
    },
  },
  // 3. 暖纸墨色：暖白细纸纹与克制的朱红点缀。
  'craft-editorial': {
    version: 1, id: 'craft-editorial', name: '暖纸墨色', author: 'QuickShare',
    description: '暖白纸感、墨色宋体与一抹朱红',
    previewColor: 'linear-gradient(135deg, #e5dac8, #f7f1e7 55%, #e9ddca)',
    ambient: {
      isDark: false,
      outerBackground: 'radial-gradient(ellipse at 15% 4%, #f1ebe0, transparent 80%), #e3dacb',
      glows: [], noiseOpacity: 0,
    },
    card: {
      background: '#faf7ef',
      border: '1px solid #fffdf480',
      shadow: '0 1px 2px #6e573322, 0 6px 13px -8px #6e57333b, 0 16px 24px -20px #6e57332b',
      innerGlow: 'none',
    },
    typography: { fontFamily: 'serif', textPrimary: '#292824', textSecondary: '#827a6f', textMuted: '#a49d93' },
    components: {
      promptCard: { background: '#f0ece4', border: '1px solid #e3ddd3', borderRadius: '14px', headerColor: '#a56b60' },
      quoteBlock: { background: 'rgba(185,128,113,.05)', borderColor: '#bd8779', borderRadius: '0 8px 8px 0' },
      codeBlock: { background: '#eeebe4', color: '#37352f', border: '1px solid #ded8ce', borderRadius: '10px' },
      table: { borderColor: '#ded8ce', headerBg: '#eeebe4', rowEvenBg: '#f5f2ec' },
      footer: { textColor: '#827a6f', borderTop: '1px solid #dcd6ce' },
    },
  },
  'cloud-radio': {
    version: 1, id: 'cloud-radio', name: '云朵电台', author: 'QuickShare',
    description: '像素蓝天、白云和戴着耳机的草地小伙伴',
    previewColor: 'radial-gradient(ellipse 38% 19% at 32% 38%, #fffdf0 95%, transparent 100%), linear-gradient(165deg, #79b8fa 15%, #a6dcff 60%, #77b47b 61%, #629b57)',
    ambient: {
      isDark: false,
      outerBackground: 'linear-gradient(#77b8fa, #a5d9fc 190px, #bce7ff), #a5d9fc',
    },
    card: {
      background: '#fffdf2',
      border: '2px solid #354a50',
      shadow: '0 3px 0 #aacfc7, 0 5px 0 #354a50, 0 8px 0 #28454424',
      innerGlow: 'none',
    },
    typography: {
      fontFamily: "ui-rounded, 'Hiragino Maru Gothic ProN', 'PingFang SC', 'Microsoft YaHei', sans-serif",
      textPrimary: '#253c42', textSecondary: '#526f74', textMuted: '#627b80',
    },
    components: {
      promptCard: { background: '#e7f4ec', border: '1px solid #b8d5cc', borderRadius: '14px', headerColor: '#357662' },
      quoteBlock: { background: '#e7f4ec', borderColor: '#7bb08b', borderRadius: '0 10px 10px 0' },
      codeBlock: { background: '#eff5ef', color: '#253c42', border: '1px solid #bcd3c5', borderRadius: '10px' },
      table: { borderColor: '#bdd5c8', headerBg: '#e1f0e7', rowEvenBg: '#f4f6eb' },
    },
  },
};

/**
 * 保持兼容旧调用的 PRESET_THEMES 引用
 */
export const PRESET_THEMES = BUILTIN_THEMES;
