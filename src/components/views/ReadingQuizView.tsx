/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ThemeStyle, DeviceType, ReadingSubView } from '../../types/article';
import { readingQuizList, articleASTData } from '../../data/articleData';
import { themeMap } from '../../utils/themeConfig';
import { usePracticeAttempt } from '../LearningRecordsContext';
import { audioEngine } from '../../services/audioEngine';
import confetti from 'canvas-confetti';
import {
  CheckCircle2,
  XCircle,
  HelpCircle,
  RotateCcw,
  Award,
  Volume2,
  BookOpen,
  Eye,
  EyeOff,
  Sparkles,
  FileText,
} from 'lucide-react';

interface ReadingQuizViewProps {
  theme: ThemeStyle;
  device: DeviceType;
  reducedMotion?: boolean;
  onSentenceClick: (sentenceId: string) => void;
  onSubViewChange?: (subView: ReadingSubView) => void;
}

export const ReadingQuizView: React.FC<ReadingQuizViewProps> = ({
  theme,
  device,
  reducedMotion = false,
  onSentenceClick,
  onSubViewChange,
}) => {
  const currentTheme = themeMap[theme];
  const practice = usePracticeAttempt('reading_quiz');
  const { answers: selectedAnswers, submitted: isSubmitted } = practice;
  const [showPassageRef, setShowPassageRef] = useState(false);
  const [activePassageParaId, setActivePassageParaId] = useState<string | null>(null);

  const totalQuestions = readingQuizList.length;
  const answeredCount = Object.keys(selectedAnswers).length;
  const correctCount = readingQuizList.filter(
    (q) => selectedAnswers[q.id] === q.correctAnswer
  ).length;

  const handleSelectOption = (questionId: string, optionLabel: string) => {
    if (isSubmitted) return;
    practice.edit((prev) => ({
      ...prev,
      [questionId]: optionLabel,
    }));
  };

  const handleSubmit = () => {
    if (!practice.submit()) return;
    const score = readingQuizList.filter(
      (q) => selectedAnswers[q.id] === q.correctAnswer
    ).length;
    if (score === totalQuestions && !reducedMotion) {
      try {
        confetti({
          particleCount: 55,
          spread: 70,
          origin: { y: 0.65 },
        });
      } catch (_) {}
    }
  };

  const handleReset = () => {
    practice.reset();
    setActivePassageParaId(null);
  };

  const handleLocateSentence = (sentenceId?: string, paragraphId?: string) => {
    if (sentenceId) {
      onSentenceClick(sentenceId);
      audioEngine.playSentence(sentenceId);
    }
    if (paragraphId) {
      setShowPassageRef(true);
      setActivePassageParaId(paragraphId);
      setTimeout(() => {
        const el = document.getElementById(`quiz-ref-${paragraphId}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 60);
    }
  };

  const scrollToQuestion = (qId: string) => {
    const el = document.getElementById(`quiz-question-${qId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  return (
    <div className={`w-full flex-1 flex flex-col ${device === 'pad' ? 'lg:flex-row' : ''} overflow-hidden`}>
      {practice.error && <p role="alert" className="px-4 py-2 text-xs text-rose-600">{practice.error}</p>}
      {/* Left/Main Column: Reading Comprehension Quiz Questions */}
      <div
        className={`flex-1 overflow-y-auto p-4 md:p-6 space-y-5 max-w-4xl ${
          device === 'pad' ? 'border-r border-slate-200/60 dark:border-slate-800/80' : ''
        }`}
      >
        {/* Header Bar */}
        <div className="pb-3 border-b border-slate-200/60 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${currentTheme.accentBadge} flex items-center gap-1`}>
                <HelpCircle className="w-3.5 h-3.5" />
                <span>阅读测验 · 原文理解检测</span>
              </span>
              <span className="text-xs text-slate-400 font-mono">
                共 {totalQuestions} 题 · 单项选择
              </span>
            </div>
            <h1 className={`text-xl md:text-2xl font-bold ${currentTheme.textHeading} tracking-tight font-display`}>
              《{articleASTData.title}》阅读理解测验
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
            <button
              onClick={handleReset}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/20 text-slate-700 dark:text-slate-200 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>重新作答</span>
            </button>
            <button
              onClick={handleSubmit}
              disabled={isSubmitted || answeredCount === 0}
              className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${currentTheme.accentBtn}`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{isSubmitted ? '已提交批改' : `提交答案 (${answeredCount}/${totalQuestions})`}</span>
            </button>
          </div>
        </div>

        {/* Result Summary Banner after Submit */}
        {isSubmitted && (
          <div
            className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
              correctCount === totalQuestions
                ? 'bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-100'
                : 'bg-indigo-50/90 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800 text-indigo-950 dark:text-indigo-100'
            }`}
          >
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-base ${
                  correctCount === totalQuestions
                    ? 'bg-emerald-500 text-white'
                    : 'bg-indigo-600 text-white'
                }`}
              >
                <Award className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold">
                  测验得分：{correctCount} / {totalQuestions} 题（正确率 {Math.round((correctCount / totalQuestions) * 100)}%）
                </div>
                <div className="text-xs opacity-80 mt-0.5">
                  {correctCount === totalQuestions
                    ? '🎉 全部答对！你已准确掌握全文核心论点与细节依据。'
                    : '查看下方每题解析与原文定位音频，巩固未答对的考点。'}
                </div>
              </div>
            </div>
            <button
              onClick={() => onSubViewChange?.('article')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/80 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-white transition-colors cursor-pointer"
            >
              返回文章听读 &rarr;
            </button>
          </div>
        )}

        {/* Questions List */}
        <div className="space-y-4">
          {readingQuizList.map((item) => {
            const selected = selectedAnswers[item.id];
            const isCorrect = selected === item.correctAnswer;

            return (
              <div
                key={item.id}
                id={`quiz-question-${item.id}`}
                className={`p-4 md:p-5 ${currentTheme.cardBg} border ${
                  isSubmitted
                    ? isCorrect
                      ? 'border-emerald-400/80 dark:border-emerald-700'
                      : 'border-rose-400/80 dark:border-rose-700'
                    : currentTheme.cardBorder
                } ${currentTheme.rounded} ${currentTheme.cardShadow} space-y-3.5 transition-all`}
              >
                {/* Question Title */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <span className="w-6 h-6 rounded-lg bg-indigo-600 text-white text-xs font-bold font-mono flex items-center justify-center shrink-0 mt-0.5">
                      {item.questionNumber}
                    </span>
                    <h3 className={`text-sm md:text-base font-semibold ${currentTheme.textHeading} leading-relaxed`}>
                      {item.question}
                    </h3>
                  </div>

                  {item.relatedSentenceId && (
                    <button
                      onClick={() => handleLocateSentence(item.relatedSentenceId, item.relatedParagraphId)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-black/5 dark:bg-white/10 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 transition-colors flex items-center gap-1 shrink-0 cursor-pointer"
                      title="播放原文依据句音频并对照段落"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>听原文依据</span>
                    </button>
                  )}
                </div>

                {/* Options */}
                <div className="grid grid-cols-1 gap-2 pl-0 md:pl-8">
                  {item.options.map((opt) => {
                    const isPicked = selected === opt.label;
                    const isAnswer = item.correctAnswer === opt.label;

                    let optionStyle =
                      'bg-black/[0.03] dark:bg-white/[0.04] border-slate-200/80 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-600 text-slate-700 dark:text-slate-200';

                    if (isSubmitted) {
                      if (isAnswer) {
                        optionStyle =
                          'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-900 dark:text-emerald-100 font-semibold ring-1 ring-emerald-500/40';
                      } else if (isPicked && !isAnswer) {
                        optionStyle =
                          'bg-rose-50 dark:bg-rose-950/50 border-rose-500 text-rose-900 dark:text-rose-100 font-semibold';
                      } else {
                        optionStyle =
                          'bg-black/[0.02] dark:bg-white/[0.02] border-slate-200/50 dark:border-slate-800/60 opacity-65 text-slate-500 dark:text-slate-400';
                      }
                    } else if (isPicked) {
                      optionStyle =
                        'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500 text-indigo-950 dark:text-indigo-100 font-semibold ring-2 ring-indigo-500/30';
                    }

                    return (
                      <button
                        key={opt.label}
                        onClick={() => handleSelectOption(item.id, opt.label)}
                        disabled={isSubmitted}
                        className={`w-full text-left p-3 rounded-xl border text-xs md:text-sm transition-all flex items-center justify-between gap-3 ${
                          isSubmitted ? 'cursor-default' : 'cursor-pointer'
                        } ${optionStyle}`}
                      >
                        <div className="flex items-start gap-2.5">
                          <span
                            className={`w-5 h-5 rounded-md text-[11px] font-mono font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                              isSubmitted && isAnswer
                                ? 'bg-emerald-600 text-white'
                                : isSubmitted && isPicked && !isAnswer
                                ? 'bg-rose-600 text-white'
                                : isPicked
                                ? 'bg-indigo-600 text-white'
                                : 'bg-black/10 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {opt.label}
                          </span>
                          <span className="leading-relaxed">{opt.text}</span>
                        </div>

                        {isSubmitted && isAnswer && (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        )}
                        {isSubmitted && isPicked && !isAnswer && (
                          <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Explanation after submission */}
                {isSubmitted && (
                  <div className="ml-0 md:ml-8 p-3 rounded-xl bg-slate-100/80 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-800 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                        <span>
                          正确答案：{item.correctAnswer}
                          {selected
                            ? isCorrect
                              ? '（回答正确）'
                              : `（你选择了 ${selected}）`
                            : '（未作答）'}
                        </span>
                      </span>
                      {item.relatedParagraphId && (
                        <span className="font-mono text-[11px] text-slate-400">
                          定位：{item.relatedParagraphId.toUpperCase()}
                        </span>
                      )}
                    </div>
                    {item.explanation && (
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                        {item.explanation}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Right Column: Quiz Navigator & Optional Original Passage Reference */}
      <div
        className={`w-full ${
          device === 'pad' ? 'lg:w-[360px] xl:w-[400px]' : ''
        } p-4 md:p-6 overflow-y-auto space-y-4 bg-slate-100/60 dark:bg-slate-950/60 shrink-0`}
      >
        <div className="flex items-center justify-between pb-2 border-b border-slate-200/60 dark:border-slate-800/80">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5 text-indigo-500" />
            <span>答题卡与原文参照</span>
          </div>
          <span className="text-[11px] text-slate-400 font-mono">
            {answeredCount}/{totalQuestions} 已作答
          </span>
        </div>

        {/* Question Quick Navigator */}
        <div className={`p-4 rounded-2xl border ${currentTheme.cardBg} ${currentTheme.cardBorder} space-y-3`}>
          <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center justify-between">
            <span>题目导航</span>
            {isSubmitted && (
              <span className="text-emerald-600 dark:text-emerald-400 font-mono">
                得分 {correctCount}/{totalQuestions}
              </span>
            )}
          </div>
          <div className="grid grid-cols-4 gap-2">
            {readingQuizList.map((q) => {
              const sel = selectedAnswers[q.id];
              const ok = sel === q.correctAnswer;
              let btnClass =
                'bg-black/5 dark:bg-white/5 text-slate-600 dark:text-slate-300 border-transparent';

              if (isSubmitted) {
                btnClass = ok
                  ? 'bg-emerald-500 text-white border-emerald-500 font-bold'
                  : 'bg-rose-500 text-white border-rose-500 font-bold';
              } else if (sel) {
                btnClass = 'bg-indigo-600 text-white border-indigo-600 font-bold';
              }

              return (
                <button
                  key={q.id}
                  onClick={() => scrollToQuestion(q.id)}
                  className={`py-2 rounded-xl border text-xs font-mono transition-all cursor-pointer ${btnClass}`}
                >
                  Q{q.questionNumber}
                  {sel ? ` · ${sel}` : ''}
                </button>
              );
            })}
          </div>
        </div>

        {/* Toggleable Passage Reference */}
        <div className={`p-4 rounded-2xl border ${currentTheme.cardBg} ${currentTheme.cardBorder} space-y-3`}>
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-indigo-500" />
              <span>课文原文速查</span>
            </div>
            <button
              onClick={() => setShowPassageRef(!showPassageRef)}
              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-black/5 dark:bg-white/10 hover:bg-black/10 text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
            >
              {showPassageRef ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showPassageRef ? '收起原文' : '展开原文'}</span>
            </button>
          </div>

          {showPassageRef ? (
            <div className="max-h-[420px] overflow-y-auto space-y-2.5 pr-1 text-xs leading-relaxed">
              {articleASTData.content.map((para, pIdx) => {
                const isHighlighted = activePassageParaId === para.id;
                return (
                  <div
                    key={para.id}
                    id={`quiz-ref-${para.id}`}
                    className={`p-2.5 rounded-xl border transition-all ${
                      isHighlighted
                        ? 'bg-indigo-50/90 dark:bg-indigo-950/60 border-indigo-400 dark:border-indigo-700 ring-2 ring-indigo-400/30'
                        : 'bg-black/[0.02] dark:bg-white/[0.03] border-slate-200/60 dark:border-slate-800'
                    }`}
                  >
                    <div className="text-[10px] font-mono font-bold text-indigo-500 mb-1">
                      Paragraph {pIdx + 1} · {para.structureRole}
                    </div>
                    <p className="text-slate-700 dark:text-slate-300">
                      {para.content.map((s) => s.content.map((c) => c.text).join('')).join('')}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              做题过程中如需回看课文细节，可点击“展开原文”或点击每题右上角的“听原文依据”快速定位段落并听原声。
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
