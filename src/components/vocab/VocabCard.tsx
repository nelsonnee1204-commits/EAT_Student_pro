/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { VocabItem, ThemeStyle } from '../../types/article';
import { themeMap } from '../../utils/themeConfig';
import { Volume2, Bookmark, BookmarkCheck, X } from 'lucide-react';

import { speechEngine } from '../../services/vocabService';

interface VocabCardProps {
  vocab: VocabItem;
  theme: ThemeStyle;
  pronounceNonce?: number;
  onClose?: () => void;
  onPlaySentence?: () => void;
}

export const VocabCard: React.FC<VocabCardProps> = ({
  vocab,
  theme,
  pronounceNonce = 0,
  onClose,
  onPlaySentence,
}) => {
  const [isSaved, setIsSaved] = useState(false);
  const [isPlayingWord, setIsPlayingWord] = useState(false);
  const currentTheme = themeMap[theme];

  useEffect(() => {
    if (!pronounceNonce) return;
    setIsPlayingWord(true);
    const timer = window.setTimeout(() => setIsPlayingWord(false), 900);
    return () => window.clearTimeout(timer);
  }, [pronounceNonce, vocab.id]);

  const handlePronounce = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsPlayingWord(true);
    try {
      await speechEngine.speak(vocab.word, 1.0, { vocabId: vocab.id });
    } finally {
      setTimeout(() => setIsPlayingWord(false), 800);
    }
  };

  return (
    <div className={`p-4 md:p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} transition-all relative animate-in fade-in zoom-in-95 duration-200`}>
      {/* Header bar: Word + Phonetics + Level + Actions */}
      <div className="flex items-start justify-between gap-3 mb-2.5">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className={`text-xl md:text-2xl font-bold ${currentTheme.textHeading} tracking-tight`}>
              {vocab.word}
            </h3>
            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
              {vocab.pos}
            </span>
            <span className={`text-[11px] px-2 py-0.5 rounded-full ${currentTheme.accentBadge}`}>
              {vocab.level}
            </span>
          </div>

          <div className="flex items-center gap-2 mt-1">
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {vocab.phonetic}
            </span>
            <button
              onClick={handlePronounce}
              className={`p-1 rounded-md text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors ${isPlayingWord ? 'text-indigo-600 animate-pulse' : ''}`}
              title="听标准发音"
            >
              <Volume2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => setIsSaved(!isSaved)}
            className={`p-1.5 rounded-lg text-xs flex items-center gap-1 transition-colors ${
              isSaved
                ? 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50'
                : 'text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title={isSaved ? "已加入生词本" : "加入生词本"}
          >
            {isSaved ? <BookmarkCheck className="w-4 h-4 fill-current" /> : <Bookmark className="w-4 h-4" />}
          </button>
          {onClose && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Chinese Definition */}
      <div className="mb-3">
        <div className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
          <span>🇨🇳</span>
          <span>{vocab.chinese}</span>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 italic leading-relaxed">
          {vocab.englishDef}
        </p>
      </div>

      {/* Collocation from Text */}
      <div className="p-2.5 rounded-lg bg-black/5 dark:bg-white/5 border border-black/5 dark:border-white/5 mb-3 text-xs">
        <div className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1 mb-0.5">
          <span>🔗</span>
          <span>课文地道搭配：</span>
        </div>
        <div className="text-indigo-600 dark:text-indigo-300 font-medium">
          {vocab.collocation}
        </div>
      </div>

      {/* Sentence Example in Context */}
      <div className="text-xs text-slate-500 dark:text-slate-400 border-l-2 border-indigo-400/60 pl-2.5 py-0.5">
        <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-0.5">
          课文原句情境
        </div>
        <p className="italic text-slate-700 dark:text-slate-300">
          "{vocab.exampleSentence}"
        </p>
      </div>

      {/* Action Footer */}
      {onPlaySentence && (
        <div className="mt-3.5 pt-2.5 border-t border-slate-200/60 dark:border-slate-800/80 flex items-center justify-between">
          <span className="text-[11px] text-slate-400">点击句子播放该句原声</span>
          <button
            onClick={onPlaySentence}
            className={`px-3 py-1 text-xs font-medium rounded-lg flex items-center gap-1 ${currentTheme.accentBtn} transition-all`}
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>听句子原声</span>
          </button>
        </div>
      )}
    </div>
  );
};
