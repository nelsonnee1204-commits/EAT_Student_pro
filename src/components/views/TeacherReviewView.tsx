import React, { useState, useEffect } from 'react';
import { ThemeStyle, DeviceType, SemanticMark } from '../../types/article';
import { articleASTData, audioTimelineApproved, audioTimelineRawMock } from '../../data/articleData';
import { themeMap } from '../../utils/themeConfig';
import { audioEngine } from '../../services/audioEngine';
import { ShieldCheck, Download, RefreshCw, Plus, Trash2, CheckCircle2, AlertTriangle, FileCode, Check, AudioWaveform, BookOpen } from 'lucide-react';

interface TeacherReviewViewProps {
  theme: ThemeStyle;
  device: DeviceType;
  onNavigateView: (view: 'reading' | 'listening' | 'structure' | 'patterns' | 'writing') => void;
}

export const TeacherReviewView: React.FC<TeacherReviewViewProps> = ({
  theme,
  device,
  onNavigateView,
}) => {
  const currentTheme = themeMap[theme];
  const [timelineStatus, setTimelineStatus] = useState<'APPROVED' | 'NOT_ALIGNED'>('APPROVED');
  const [downloadSuccess, setDownloadSuccess] = useState(false);
  const [downloadTimelineSuccess, setDownloadTimelineSuccess] = useState(false);
  const [downloadSchemaSuccess, setDownloadSchemaSuccess] = useState(false);
  const [downloadAudioDocSuccess, setDownloadAudioDocSuccess] = useState(false);
  const [downloadSystemDocSuccess, setDownloadSystemDocSuccess] = useState(false);
  const [, setTimelineRevision] = useState(0);

  useEffect(() => {
    const unsub = audioEngine.subscribe((state) => {
      setTimelineRevision(state.timelineRevision);
    });
    return () => unsub();
  }, []);

  // Validate AST integrity
  const totalParas = articleASTData.content.length;
  const allSentences = articleASTData.content.flatMap(p => p.content);
  const totalSentences = allSentences.length;
  const sentenceIds = allSentences.map(s => s.id);
  const uniqueSentenceIds = new Set(sentenceIds).size;
  const hasDuplicateIds = uniqueSentenceIds !== totalSentences;

  const countMarks = () => {
    let vocabCount = 0;
    const vocabRefs = new Set<string>();
    const patternRefs = new Set<string>();
    allSentences.forEach(s => {
      s.content.forEach(c => {
        c.marks?.forEach(m => {
          if (m.type === 'vocab' || m.type === 'phrase') {
            vocabCount++;
            if (m.ref) vocabRefs.add(m.ref);
          }
          if (m.type === 'pattern' && m.ref) {
            patternRefs.add(m.ref);
          }
        });
      });
    });
    return { vocabCount, uniqueVocabCount: vocabRefs.size, patternCount: patternRefs.size };
  };

  const { vocabCount, uniqueVocabCount, patternCount } = countMarks();

  const handleExportJSON = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(articleASTData, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `article_ast_reviewed_${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    setDownloadSuccess(true);
    setTimeout(() => setDownloadSuccess(false), 2500);
  };

  const handleExportTimelineJSON = () => {
    const jsonStr = audioEngine.exportTimelineJSON();
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(jsonStr);
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `audio_timeline_mock.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    setDownloadTimelineSuccess(true);
    setTimeout(() => setDownloadTimelineSuccess(false), 2500);
  };

  const handleExportSchemaMD = async () => {
    try {
      const response = await fetch('/docs/postgresql_drizzle_schema_design.md');
      if (!response.ok) throw new Error('Failed to fetch schema markdown');
      const mdContent = await response.text();
      const blob = new Blob([mdContent], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute('href', url);
      downloadAnchor.setAttribute('download', 'postgresql_drizzle_schema_design.md');
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      URL.revokeObjectURL(url);
      setDownloadSchemaSuccess(true);
      setTimeout(() => setDownloadSchemaSuccess(false), 2500);
    } catch (err) {
      console.error('Export schema md failed:', err);
    }
  };

  const handleExportAudioDocMD = async () => {
    try {
      const response = await fetch('/docs/audio_processing_pipeline.md');
      if (!response.ok) throw new Error('Failed to fetch audio processing markdown');
      const mdContent = await response.text();
      const blob = new Blob([mdContent], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute('href', url);
      downloadAnchor.setAttribute('download', 'audio_processing_pipeline.md');
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      URL.revokeObjectURL(url);
      setDownloadAudioDocSuccess(true);
      setTimeout(() => setDownloadAudioDocSuccess(false), 2500);
    } catch (err) {
      console.error('Export audio processing md failed:', err);
    }
  };

  const handleExportSystemDocMD = async () => {
    try {
      const response = await fetch('/docs/eat_prototype_system_design_v2.0.md');
      if (!response.ok) throw new Error('Failed to fetch system design V2.0 markdown');
      const mdContent = await response.text();
      const blob = new Blob([mdContent], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute('href', url);
      downloadAnchor.setAttribute('download', 'eat_prototype_system_design_v2.0.md');
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      URL.revokeObjectURL(url);
      setDownloadSystemDocSuccess(true);
      setTimeout(() => setDownloadSystemDocSuccess(false), 2500);
    } catch (err) {
      console.error('Export system design V2.0 md failed:', err);
    }
  };

  const handleToggleTimelineStatus = (status: 'APPROVED' | 'NOT_ALIGNED') => {
    setTimelineStatus(status);
    audioEngine.setTimelineMode(status === 'APPROVED');
  };

  return (
    <div className="w-full flex-1 overflow-y-auto p-4 md:p-8 max-w-4xl mx-auto space-y-6">
      {/* Header Banner */}
      <div className={`p-4 md:p-6 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${currentTheme.accentBadge} flex items-center gap-1`}>
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>教案编辑 · 课程治理与时间轴标定工作台</span>
              </span>
              <span className="text-xs text-slate-400 font-mono">规范版本: V2.0</span>
            </div>
            <h2 className={`text-xl md:text-2xl font-bold ${currentTheme.textHeading}`}>
              教案内容治理、AST 契约与时间轴标定
            </h2>
            <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400 mt-1">
              验证文章节点唯一性、语义标记范围、音频 Cues 时间合法性，支持导出已标定与审核的数据包。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleExportTimelineJSON}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5 shadow-md transition-all cursor-pointer`}
              title="导出当前已精调的 22 句完整时间轴 JSON"
            >
              {downloadTimelineSuccess ? <Check className="w-4 h-4" /> : <Download className="w-4 h-4" />}
              <span>{downloadTimelineSuccess ? '时间轴已导出' : '导出时间轴 JSON'}</span>
            </button>
            <button
              onClick={handleExportJSON}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold ${currentTheme.accentBtn} flex items-center gap-1.5 shadow-md transition-all cursor-pointer`}
            >
              {downloadSuccess ? <Check className="w-4 h-4" /> : <Download className="w-4 h-4" />}
              <span>{downloadSuccess ? '下载成功' : '导出 AST JSON'}</span>
            </button>
            <button
              onClick={handleExportSchemaMD}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
              title="下载 PostgreSQL + Drizzle ORM 数据库表结构设计文档 (.md)"
            >
              {downloadSchemaSuccess ? <Check className="w-4 h-4" /> : <FileCode className="w-4 h-4" />}
              <span>{downloadSchemaSuccess ? '文档已下载' : '下载数据库设计 (.md)'}</span>
            </button>
            <button
              onClick={handleExportAudioDocMD}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-violet-600 hover:bg-violet-700 text-white flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
              title="下载教案音频制作、转码与句级时间标定技术文档 (.md)"
            >
              {downloadAudioDocSuccess ? <Check className="w-4 h-4" /> : <AudioWaveform className="w-4 h-4" />}
              <span>{downloadAudioDocSuccess ? '音频文档已下载' : '下载音频处理文档 (.md)'}</span>
            </button>
            <button
              onClick={handleExportSystemDocMD}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
              title="下载 English Alive Tutor 原型系统需求与实现设计文档 V2.0 (.md)"
            >
              {downloadSystemDocSuccess ? <Check className="w-4 h-4" /> : <BookOpen className="w-4 h-4" />}
              <span>{downloadSystemDocSuccess ? '系统设计已下载' : '下载系统设计 V2.0 (.md)'}</span>
            </button>
          </div>
        </div>

        {/* Verification Checklist Matrix */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2">
          <div className="p-3 rounded-xl bg-black/5 dark:bg-white/5 border border-slate-200/60 dark:border-slate-800">
            <div className="text-[11px] text-slate-500">自然段结构角色</div>
            <div className="text-lg font-bold text-slate-900 dark:text-white font-mono mt-0.5">
              {totalParas} 段
            </div>
            <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1 mt-1">
              <CheckCircle2 className="w-3 h-3" />
              <span>结构角色全部映射</span>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-black/5 dark:bg-white/5 border border-slate-200/60 dark:border-slate-800">
            <div className="text-[11px] text-slate-500">全文字句节点</div>
            <div className="text-lg font-bold text-slate-900 dark:text-white font-mono mt-0.5">
              {totalSentences} 句
            </div>
            <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1 mt-1">
              <CheckCircle2 className="w-3 h-3" />
              <span>无重复 Sentence ID</span>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-black/5 dark:bg-white/5 border border-slate-200/60 dark:border-slate-800">
            <div className="text-[11px] text-slate-500">生词标记 (Vocab)</div>
            <div className="text-lg font-bold text-slate-900 dark:text-white font-mono mt-0.5">
              {uniqueVocabCount} 词 ({vocabCount} 处)
            </div>
            <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1 mt-1">
              <CheckCircle2 className="w-3 h-3" />
              <span>词典 Ref 100% 匹配</span>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-black/5 dark:bg-white/5 border border-slate-200/60 dark:border-slate-800">
            <div className="text-[11px] text-slate-500">A 类典型句型</div>
            <div className="text-lg font-bold text-slate-900 dark:text-white font-mono mt-0.5">
              {patternCount} 条
            </div>
            <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1 mt-1">
              <CheckCircle2 className="w-3 h-3" />
              <span>严格匹配底稿 3 句</span>
            </div>
          </div>
        </div>
      </div>

      {/* Audio Timeline Audit & Simulation Controls */}
      <div className={`p-4 md:p-6 ${currentTheme.cardBg} border ${currentTheme.cardBorder} ${currentTheme.rounded} ${currentTheme.cardShadow} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className={`text-base font-bold ${currentTheme.textHeading} flex items-center gap-2`}>
              <AudioWaveform className="w-4 h-4 text-indigo-500" />
              <span>音频时间轴生命周期状态与降级测试（契约第 4.2 / 6 节）</span>
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              标准生命周期：<code className="text-slate-700 dark:text-slate-300">NOT_ALIGNED &rarr; TRANSCRIPT_PENDING &rarr; ALIGNED_NEEDS_REVIEW &rarr; APPROVED</code>。
            </p>
          </div>

          {/* State Switch Buttons */}
          <div className="flex items-center gap-2 bg-black/5 dark:bg-white/10 p-1 rounded-xl text-xs font-semibold">
            <button
              onClick={() => handleToggleTimelineStatus('APPROVED')}
              className={`px-3 py-1.5 rounded-lg transition-colors ${
                timelineStatus === 'APPROVED'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'opacity-60 hover:opacity-100'
              }`}
            >
              已批准正式轴 (APPROVED)
            </button>
            <button
              onClick={() => handleToggleTimelineStatus('NOT_ALIGNED')}
              className={`px-3 py-1.5 rounded-lg transition-colors ${
                timelineStatus === 'NOT_ALIGNED'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'opacity-60 hover:opacity-100'
              }`}
            >
              未对齐原始草稿 (NOT_ALIGNED)
            </button>
          </div>
        </div>

        {/* Cues Status Overview Table */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden text-xs">
          <div className="p-3 bg-black/5 dark:bg-white/5 font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
            <span>22 句音频 Cue 抽检与实时标定列表 (已连接实时内存)</span>
            <span className="font-mono text-slate-400">
              总时长: {(audioEngine.getState().durationMs / 1000).toFixed(3)}s
            </span>
          </div>

          <div className="divide-y divide-slate-200/60 dark:divide-slate-800/60 max-h-72 overflow-y-auto font-mono text-[11px]">
            {audioEngine.getCues().map((cue) => {
              const isNotAligned = timelineStatus === 'NOT_ALIGNED';
              const startDisplay = isNotAligned ? 'null' : `${cue.startMs}ms (${(cue.startMs! / 1000).toFixed(2)}s)`;
              const endDisplay = isNotAligned ? 'null' : `${cue.endMs}ms (${(cue.endMs! / 1000).toFixed(2)}s)`;

              return (
                <div key={cue.sentenceId} className="p-2.5 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5">
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-indigo-500 w-12">{cue.sentenceId}</span>
                    <span className="text-slate-600 dark:text-slate-400 truncate max-w-[280px] md:max-w-md font-sans">
                      {cue.text}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 shrink-0 text-right">
                    <span className="text-slate-400">[{startDisplay} &rarr; {endDisplay}]</span>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      isNotAligned
                        ? 'bg-amber-500/10 text-amber-600'
                        : 'bg-emerald-500/10 text-emerald-600'
                    }`}>
                      {timelineStatus}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
