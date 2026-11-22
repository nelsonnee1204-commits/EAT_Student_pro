/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ThemeStyle } from '../types/article';

export interface ThemeTokens {
  id: ThemeStyle;
  name: string;
  enName: string;
  tagline: string;
  targetAge: string;
  description: string;
  containerBg: string;
  cardBg: string;
  cardBorder: string;
  cardShadow: string;
  textHeading: string;
  textBody: string;
  textMuted: string;
  accentBtn: string;
  accentBadge: string;
  accentBorder: string;
  sentenceActive: string;
  vocabHighlight: string;
  patternHighlight: string;
  fontDisplay: string;
  fontBody: string;
  rounded: string;
  roundedSm: string;
  playerBg: string;
  waveformBarColor: string;
  isDarkTheme: boolean;
}

export const themeMap: Record<ThemeStyle, ThemeTokens> = {
  minimal: {
    id: 'minimal',
    name: '简洁学习型',
    enName: 'Minimal Learning',
    tagline: '清爽 · 纯粹 · 深度聚焦',
    targetAge: '适合 12–16 岁初高中生',
    description: '以沉浸式英文原文字稿为核心。去除任何侵入式卡通元素或喧嚣装饰，采用高对比度排版与温润白底，符合学术自修与高强度精读要求。',
    containerBg: 'bg-slate-50 text-slate-800',
    cardBg: 'bg-white',
    cardBorder: 'border-slate-200/90',
    cardShadow: 'shadow-sm',
    textHeading: 'text-slate-900',
    textBody: 'text-slate-700',
    textMuted: 'text-slate-500',
    accentBtn: 'bg-slate-900 hover:bg-slate-800 text-white',
    accentBadge: 'bg-indigo-50 text-indigo-700 border border-indigo-200/60',
    accentBorder: 'border-indigo-500',
    sentenceActive: 'bg-indigo-50/80 text-indigo-950 font-medium ring-1 ring-indigo-200 shadow-sm',
    vocabHighlight: 'border-b-2 border-indigo-500 text-indigo-900 dark:text-indigo-200 font-semibold cursor-pointer hover:text-indigo-600 transition-colors',
    patternHighlight: 'bg-emerald-100/70 text-emerald-950 dark:bg-emerald-950/50 dark:text-emerald-100 rounded px-1 cursor-pointer transition-colors',
    fontDisplay: "font-['Plus_Jakarta_Sans',sans-serif]",
    fontBody: "font-['Plus_Jakarta_Sans',sans-serif]",
    rounded: 'rounded-xl',
    roundedSm: 'rounded-lg',
    playerBg: 'bg-white/95 border-t border-slate-200 shadow-lg backdrop-blur-md',
    waveformBarColor: 'bg-indigo-500',
    isDarkTheme: false,
  },
  playful: {
    id: 'playful',
    name: '轻卡通型',
    enName: 'Playful Learning',
    tagline: '亲和 · 温暖 · 激励探索',
    targetAge: '适合 8–12 岁少儿与小学中高年级',
    description: '采用温润暖黄基底与柔和粉彩。大圆角卡片、友善的吉祥物“Leo”学习伙伴、积极的成就反馈与星星徽章，有效化解低龄学生对英文长文的畏难心理。',
    containerBg: 'bg-[#FFFDF4] text-amber-950',
    cardBg: 'bg-white',
    cardBorder: 'border-amber-200/90',
    cardShadow: 'shadow-md shadow-amber-900/5',
    textHeading: 'text-amber-950',
    textBody: 'text-amber-900/90',
    textMuted: 'text-amber-700/70',
    accentBtn: 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white font-bold shadow-md shadow-amber-400/30',
    accentBadge: 'bg-amber-100 text-amber-900 border border-amber-300',
    accentBorder: 'border-amber-500',
    sentenceActive: 'bg-amber-100 text-amber-950 font-medium ring-2 ring-amber-300 rounded-xl shadow-sm',
    vocabHighlight: 'border-b-2 border-amber-600 text-amber-950 font-semibold cursor-pointer hover:bg-amber-100/50 transition-colors',
    patternHighlight: 'bg-emerald-100 text-emerald-950 font-medium rounded px-1 cursor-pointer transition-colors',
    fontDisplay: "font-['Fredoka',sans-serif]",
    fontBody: "font-['Outfit',sans-serif]",
    rounded: 'rounded-3xl',
    roundedSm: 'rounded-2xl',
    playerBg: 'bg-white/95 border-t-2 border-amber-200 shadow-xl backdrop-blur-md',
    waveformBarColor: 'bg-amber-500',
    isDarkTheme: false,
  },
  adventure: {
    id: 'adventure',
    name: '探索成长型',
    enName: 'Adventure Learning',
    tagline: '关卡 · 远征 · 知识探险',
    targetAge: '适合 10–15 岁青少年',
    description: '把精读过程设计为知识大陆探索任务。四大论证领域如同四个探险关卡，配有航海金铜色系、羊皮纸质感面板、指南针式段落索引与探险 XP 反馈。',
    containerBg: 'bg-[#0B1528] text-slate-100',
    cardBg: 'bg-[#132238]/95',
    cardBorder: 'border-cyan-800/60',
    cardShadow: 'shadow-lg shadow-black/40',
    textHeading: 'text-amber-200',
    textBody: 'text-slate-200',
    textMuted: 'text-cyan-200/60',
    accentBtn: 'bg-gradient-to-r from-amber-500 to-emerald-500 hover:from-amber-600 hover:to-emerald-600 text-slate-950 font-bold shadow-md shadow-amber-500/20',
    accentBadge: 'bg-cyan-950 text-cyan-300 border border-cyan-700/60',
    accentBorder: 'border-amber-500',
    sentenceActive: 'bg-cyan-950/90 text-cyan-100 ring-2 ring-emerald-500/80 rounded-lg shadow-md',
    vocabHighlight: 'border-b-2 border-amber-400 text-amber-300 font-semibold hover:text-amber-200 cursor-pointer transition-colors',
    patternHighlight: 'bg-emerald-950/70 text-emerald-300 rounded px-1 cursor-pointer transition-colors',
    fontDisplay: "font-['Cinzel',serif]",
    fontBody: "font-['Outfit',sans-serif]",
    rounded: 'rounded-xl',
    roundedSm: 'rounded-lg',
    playerBg: 'bg-[#0E1A30]/95 border-t border-cyan-800/70 shadow-2xl backdrop-blur-md',
    waveformBarColor: 'bg-emerald-400',
    isDarkTheme: true,
  },
  modern: {
    id: 'modern',
    name: '现代创意型',
    enName: 'Modern Creative',
    tagline: '极客 · 质感 · 科技先锋',
    targetAge: '适合 12–16 岁新世代学生',
    description: '借鉴专业创作工具的暗调玻璃拟态美学。黑曜石底色、电光紫与青色微光、精美频谱动态反馈与几何极简控制台，极具未来感与高级学习质感。',
    containerBg: 'bg-[#090D16] text-slate-100',
    cardBg: 'bg-slate-900/80 backdrop-blur-xl',
    cardBorder: 'border-slate-800/80',
    cardShadow: 'shadow-2xl shadow-indigo-950/20',
    textHeading: 'text-white',
    textBody: 'text-slate-200',
    textMuted: 'text-slate-400',
    accentBtn: 'bg-gradient-to-r from-violet-600 via-indigo-600 to-cyan-500 hover:opacity-95 text-white font-semibold shadow-lg shadow-violet-500/25',
    accentBadge: 'bg-violet-950/80 text-violet-300 border border-violet-800/50',
    accentBorder: 'border-violet-500',
    sentenceActive: 'bg-violet-950/50 text-violet-100 ring-1 ring-violet-500/60 shadow-[inset_0_0_15px_rgba(139,92,246,0.15)] rounded-lg',
    vocabHighlight: 'border-b-2 border-cyan-400 text-cyan-300 font-semibold hover:text-cyan-200 cursor-pointer transition-colors',
    patternHighlight: 'bg-emerald-950/60 text-emerald-300 rounded px-1 cursor-pointer transition-colors',
    fontDisplay: "font-['Outfit',sans-serif]",
    fontBody: "font-['Plus_Jakarta_Sans',sans-serif]",
    rounded: 'rounded-2xl',
    roundedSm: 'rounded-xl',
    playerBg: 'bg-slate-950/90 border-t border-slate-800/90 shadow-2xl backdrop-blur-xl',
    waveformBarColor: 'bg-gradient-to-t from-violet-500 to-cyan-400',
    isDarkTheme: true,
  }
};
