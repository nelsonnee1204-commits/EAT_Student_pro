/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ThemeStyle } from '../../types/article';
import { themeMap } from '../../utils/themeConfig';
import { X, Check, Sparkles, BookOpen, Compass, Monitor, Palette, Type, Layout, Navigation, Eye } from 'lucide-react';

interface DesignComparisonModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentTheme: ThemeStyle;
  onSelectTheme: (theme: ThemeStyle) => void;
}

export const DesignComparisonModal: React.FC<DesignComparisonModalProps> = ({
  isOpen,
  onClose,
  currentTheme,
  onSelectTheme,
}) => {
  if (!isOpen) return null;

  const comparisonData = [
    {
      id: 'minimal' as ThemeStyle,
      title: 'Minimal Learning (简洁学习型)',
      age: '12–16 岁 (初中/高中高阶自驱学习者)',
      colorPalette: '温润奶白底 (#F8FAFC) + 沉静石板黑 (#0F172A) + 雅致克莱因紫靛 (#4F46E5)',
      fontSystem: 'Plus Jakarta Sans (几何无衬线，字距开阔，超强英文可读性)',
      layout: 'Pad 横屏 60/40 经典双栏比例，边距留白 24–32px，零装饰性堆叠，单卡片层级',
      navMode: '顶部极简三段式纯文字导航，右侧辅助折叠面板，快捷键与轻度触控',
      interaction: '点句毫秒级原位高亮，轻触生词平滑淡入气泡，无打扰纯净沉浸精读模式',
      pros: '抗视觉疲劳最高，文本阅读效率最佳，适合大段学术议论文研读与考试备战',
    },
    {
      id: 'playful' as ThemeStyle,
      title: 'Playful Learning (轻卡通型)',
      age: '8–12 岁 (小学中高年级至初一启蒙阶段)',
      colorPalette: '暖意香草奶油 (#FFFDF4) + 阳光琥珀橙 (#F59E0B) + 薄荷青翠 (#10B981) + 珊瑚粉',
      fontSystem: 'Fredoka (圆润标题) + Outfit (饱满正文，字形开朗无棱角)',
      layout: '超大圆角卡片 (r=24~32px)，轻阴影悬浮感，触控目标 ≥48px 防止误触',
      navMode: '图标+大字标签分段式触控底栏，伙伴“小狮子 Leo”状态提示',
      interaction: '句句跟读奖励星星、填空答对爆彩带与音效鼓励、生词卡片卡通配图引导',
      pros: '极大消解低龄学生对英文长难句的畏难情绪，寓教于乐但文本可读性不打折扣',
    },
    {
      id: 'adventure' as ThemeStyle,
      title: 'Adventure Learning (探索成长型)',
      age: '10–15 岁 (探险与关卡成就导向型青少年)',
      colorPalette: '深海夜空蓝 (#0B1528) + 航海金铜 (#D97706) + 绿洲宝石绿 (#059669)',
      fontSystem: 'Cinzel (古典史诗感大写标头) + Outfit (坚实清晰正文字体)',
      layout: '羊皮纸与古图纸纹理卡片，篇章作为“关卡岛屿”，段落节点如同探险路标',
      navMode: '探索罗盘式的章节进度条，任务清单 Checkpoints 导航，XP 经验值指示器',
      interaction: '将难句攻克与句型仿写视作解锁新大陆钥匙，点击句子激活探险光束',
      pros: '极强探索沉浸感与闯关自豪感，不流于廉价游戏化，强调知识征服与自主成长',
    },
    {
      id: 'modern' as ThemeStyle,
      title: 'Modern Creative (现代创意型)',
      age: '12–16 岁 (对数码科技与现代审美敏锐的青少年)',
      colorPalette: '黑曜石黑 (#090D16) + 电光霓虹紫 (#8B5CF6) + 青空蓝微光 (#06B6D4)',
      fontSystem: 'Outfit (几何先锋标题) + Plus Jakarta Sans (现代极简正文)',
      layout: '暗色高透玻璃拟态 (Glassmorphism)，1px 细腻光晕描边，高密度信息仪表板',
      navMode: '悬浮胶囊型多态工具栏，极简多维手势滑动，模块化拖拽与折叠面板',
      interaction: '实时动态多段音频频谱跃动，精致微妙的物理缓动阻尼，Figma/Apple 级高级质感',
      pros: '契合新世代数字原住民审美，极度帅气高级，激发创作与自主探究欲望',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 bg-black/75 backdrop-blur-md animate-in fade-in duration-200">
      <div className="bg-slate-900 border border-slate-700/80 rounded-2xl md:rounded-3xl max-w-5xl w-full max-h-[90vh] overflow-hidden flex flex-col text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="p-4 md:p-6 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center border border-indigo-500/30">
              <Palette className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                English Alive Tutor — UI/UX 四大视觉风格深度对比方案
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                第一阶段视觉探索：独立比对颜色、字体、布局、导航与交互模型，不混合妥协
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Table / Cards */}
        <div className="p-4 md:p-6 overflow-y-auto space-y-6 text-sm">
          {/* Quick Comparison Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {comparisonData.map((item) => {
              const isSelected = currentTheme === item.id;
              return (
                <div
                  key={item.id}
                  className={`p-5 rounded-2xl border transition-all relative flex flex-col justify-between ${
                    isSelected
                      ? 'bg-slate-800/90 border-indigo-500 shadow-lg shadow-indigo-500/10 ring-2 ring-indigo-500/30'
                      : 'bg-slate-950/50 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  {isSelected && (
                    <div className="absolute top-4 right-4 px-2 py-0.5 text-[11px] font-semibold bg-indigo-500 text-white rounded-full flex items-center gap-1">
                      <Check className="w-3 h-3" /> 当前体验方案
                    </div>
                  )}

                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      {item.id === 'minimal' && <BookOpen className="w-4 h-4 text-indigo-400" />}
                      {item.id === 'playful' && <Sparkles className="w-4 h-4 text-amber-400" />}
                      {item.id === 'adventure' && <Compass className="w-4 h-4 text-emerald-400" />}
                      {item.id === 'modern' && <Monitor className="w-4 h-4 text-violet-400" />}
                      <h3 className="font-bold text-base text-white">{item.title}</h3>
                    </div>
                    <div className="text-xs text-indigo-300 font-medium mb-3">{item.age}</div>

                    <div className="space-y-2 text-xs text-slate-300 mb-4">
                      <div className="flex items-start gap-2">
                        <Palette className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                        <div><strong className="text-slate-200">色彩体系：</strong>{item.colorPalette}</div>
                      </div>
                      <div className="flex items-start gap-2">
                        <Type className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                        <div><strong className="text-slate-200">字体排印：</strong>{item.fontSystem}</div>
                      </div>
                      <div className="flex items-start gap-2">
                        <Layout className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                        <div><strong className="text-slate-200">布局特点：</strong>{item.layout}</div>
                      </div>
                      <div className="flex items-start gap-2">
                        <Navigation className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                        <div><strong className="text-slate-200">导航模式：</strong>{item.navMode}</div>
                      </div>
                      <div className="flex items-start gap-2">
                        <Eye className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                        <div><strong className="text-slate-200">交互核心：</strong>{item.interaction}</div>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between">
                    <span className="text-[11px] text-slate-400 italic">“{item.pros}”</span>
                    <button
                      onClick={() => {
                        onSelectTheme(item.id);
                        onClose();
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 ml-2 ${
                        isSelected
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                      }`}
                    >
                      {isSelected ? '生效中' : '即刻切换试用'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Design Rationale Table & Standards */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
            <h4 className="font-semibold text-white text-sm flex items-center gap-2">
              <span>📋</span> 架构与落地原则备忘（遵循《01_教案原型系统设计_V1.1》与 Universal Frontend Design Constitution）
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-slate-300">
              <div className="p-3 bg-slate-900 rounded-lg border border-slate-800">
                <div className="font-bold text-indigo-400 mb-1">1. 严禁篡改唯一权威正文</div>
                <p className="text-slate-400">所有普通阅读、精读高亮、听力留白、写作结构、思维导图均投影自同一份 Article JSON AST，不各自维护副本。</p>
              </div>
              <div className="p-3 bg-slate-900 rounded-lg border border-slate-800">
                <div className="font-bold text-amber-400 mb-1">2. 真实音频只消费不臆测</div>
                <p className="text-slate-400">真实音频 218.07 秒，支持 22 句精准时间轴高亮点播；时间轴未对齐时安全降级提示，绝不编造假同步。</p>
              </div>
              <div className="p-3 bg-slate-900 rounded-lg border border-slate-800">
                <div className="font-bold text-emerald-400 mb-1">3. 严守 3条A类与3条B类</div>
                <p className="text-slate-400">仅保留音频修订工作底稿中的 3 条典型句仿写与 3 条难句解析，绝不为了填充界面随意编造第四句。</p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-800 bg-slate-950/90 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl transition-colors"
          >
            关闭并返回交互原型
          </button>
        </div>
      </div>
    </div>
  );
};
