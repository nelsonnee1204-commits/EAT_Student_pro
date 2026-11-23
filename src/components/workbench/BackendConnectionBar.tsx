/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ThemeStyle } from '../../types/article';
import { formatEatApiError } from '../../services/apiClient';
import { themeMap } from '../../utils/themeConfig';
import { BackendHealthStatus, MISSING_API_GAPS } from '../../types/workbench';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Globe,
  KeyRound,
  Loader2,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';

interface BackendConnectionBarProps {
  theme: ThemeStyle;
  baseUrl: string;
  authUid: string;
  health: BackendHealthStatus;
  onSaveConfig: (nextUrl: string, nextUid: string) => Promise<void> | void;
  onProbeHealth: () => Promise<void> | void;
}

export const BackendConnectionBar: React.FC<BackendConnectionBarProps> = ({
  theme,
  baseUrl,
  authUid,
  health,
  onSaveConfig,
  onProbeHealth,
}) => {
  const currentTheme = themeMap[theme];
  const [urlInput, setUrlInput] = useState(baseUrl);
  const [uidInput, setUidInput] = useState(authUid);
  const [showGapsModal, setShowGapsModal] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  const isDirty = urlInput.trim().replace(/\/+$/, '') !== baseUrl || uidInput.trim() !== authUid;

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    setConfigError(null);
    try {
      await onSaveConfig(urlInput, uidInput);
    } catch (error) {
      setConfigError(formatEatApiError(error));
    }
  };

  const statusBadge = () => {
    switch (health.state) {
      case 'connected':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 px-2.5 py-1 rounded-lg whitespace-nowrap">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>已连通</span>
          </span>
        );
      case 'checking':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 px-2.5 py-1 rounded-lg whitespace-nowrap">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>探测中</span>
          </span>
        );
      case 'html_trap':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800/70 px-2.5 py-1 rounded-lg whitespace-nowrap">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>指向前端容器 HTML</span>
          </span>
        );
      case 'auth_error':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 px-2.5 py-1 rounded-lg whitespace-nowrap">
            <KeyRound className="w-3.5 h-3.5 shrink-0" />
            <span>UID 鉴权异常</span>
          </span>
        );
      case 'unreachable':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 px-2.5 py-1 rounded-lg whitespace-nowrap">
            <XCircle className="w-3.5 h-3.5 shrink-0" />
            <span>未连接 Backend</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-1 rounded-lg whitespace-nowrap">
            <Activity className="w-3.5 h-3.5 shrink-0" />
            <span>待探测</span>
          </span>
        );
    }
  };

  return (
    <>
      <div className={`border-b ${currentTheme.cardBorder} ${currentTheme.cardBg} px-4 md:px-6 py-2.5 shrink-0`}>
        <form
          onSubmit={handleApply}
          className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2.5"
        >
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            {statusBadge()}
            {configError && <span role="alert" className="text-xs text-rose-600">{configError}</span>}

            <label className="flex items-center gap-1.5 text-xs bg-black/[0.03] dark:bg-white/[0.04] border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 flex-1 min-w-[220px] max-w-md">
              <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className={`text-[11px] font-semibold ${currentTheme.textMuted} whitespace-nowrap`}>Backend:</span>
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://ihotelcloud.cn/eat"
                className={`w-full bg-transparent outline-none font-mono text-xs ${currentTheme.textHeading}`}
              />
            </label>

            <label className="flex items-center gap-1.5 text-xs bg-black/[0.03] dark:bg-white/[0.04] border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 w-48">
              <KeyRound className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className={`text-[11px] font-semibold ${currentTheme.textMuted} whitespace-nowrap`}>UID:</span>
              <input
                type="text"
                value={uidInput}
                onChange={(e) => setUidInput(e.target.value)}
                placeholder="teacher.local"
                className={`w-full bg-transparent outline-none font-mono text-xs ${currentTheme.textHeading}`}
              />
            </label>

            <button
              type="submit"
              disabled={health.state === 'checking'}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                isDirty
                  ? currentTheme.accentBtn
                  : 'bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/10 dark:hover:bg-white/15 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${health.state === 'checking' ? 'animate-spin' : ''}`} />
              <span>{isDirty ? '应用并重连' : '检查 /health'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowGapsModal(true)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-amber-300/80 dark:border-amber-700/70 bg-amber-50/80 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>待补全接口 ({MISSING_API_GAPS.length})</span>
            </button>
          </div>
        </form>

        {health.state !== 'connected' && health.message && (
          <div className="max-w-7xl mx-auto mt-2 text-xs text-rose-700 dark:text-rose-300 bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-lg px-3 py-2 flex items-start justify-between gap-3">
            <div className="leading-relaxed">
              <strong className="font-semibold">连接诊断：</strong>
              <span>{health.message}</span>
            </div>
            <button
              type="button"
              onClick={() => onProbeHealth()}
              className="text-xs font-semibold underline shrink-0 cursor-pointer"
            >
              重试
            </button>
          </div>
        )}
      </div>

      {/* Missing Backend APIs Modal */}
      {showGapsModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowGapsModal(false)}
        >
          <div
            className={`w-full max-w-4xl max-h-[85vh] flex flex-col ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl shadow-2xl overflow-hidden`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className={`text-base font-bold ${currentTheme.textHeading}`}>
                  原型设计 vs Backend 实际接口差异清单（V1.0 核对）
                </h3>
                <p className={`text-xs ${currentTheme.textMuted} mt-0.5`}>
                  遵循交接文档 V1.0：以下能力在 Backend 中暂未提供对应接口，前端已做诚实降级或双步适配，待 Backend 补齐后即可无缝对接。
                </p>
              </div>
              <button
                onClick={() => setShowGapsModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap">模块</th>
                      <th className="py-2.5 px-3 font-semibold">原型需求能力</th>
                      <th className="py-2.5 px-3 font-semibold">缺失 / 待扩展接口</th>
                      <th className="py-2.5 px-3 font-semibold">当前前端处理策略</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {MISSING_API_GAPS.map((gap) => (
                      <tr key={gap.id} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
                        <td className="py-2.5 px-3 font-semibold whitespace-nowrap align-top text-indigo-600 dark:text-indigo-400">
                          {gap.area}
                        </td>
                        <td className={`py-2.5 px-3 font-medium align-top ${currentTheme.textHeading}`}>
                          {gap.prototypeFeature}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-amber-700 dark:text-amber-300 align-top">
                          {gap.missingEndpoint}
                        </td>
                        <td className={`py-2.5 px-3 align-top leading-relaxed ${currentTheme.textBody}`}>
                          {gap.currentBehavior}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end">
              <button
                onClick={() => setShowGapsModal(false)}
                className={`px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${currentTheme.accentBtn}`}
              >
                我知道了
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
