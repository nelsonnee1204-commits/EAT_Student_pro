/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ThemeStyle } from '../../types/article';
import { AuthActorSession } from '../../types/console';
import { themeMap } from '../../utils/themeConfig';
import {
  createEatApiClient,
  normalizeApiBaseUrl,
  formatEatApiError,
  getStoredApiConfig,
  saveStoredApiConfig,
} from '../../services/apiClient';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Globe,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';

import { isNativeStudentBuild } from '../../services/platform';

interface LoginGateViewProps {
  theme: ThemeStyle;
  onLoginSuccess: (session: AuthActorSession) => void;
}

export const LoginGateView: React.FC<LoginGateViewProps> = ({ theme, onLoginSuccess }) => {
  const currentTheme = themeMap[theme];
  const initialCfg = getStoredApiConfig();

  const [baseUrl, setBaseUrl] = useState(initialCfg.baseUrl);
  const [authUid, setAuthUid] = useState(initialCfg.authUid || (isNativeStudentBuild ? 'student.local' : 'teacher.local'));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAdvancedApi, setShowAdvancedApi] = useState(false);

  const handleBackendLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUid = authUid.trim();
    if (!cleanUid) {
      setError(isNativeStudentBuild ? '请输入学生 UID。' : '请输入登录账号 UID（如 student.local 或 teacher.local）。');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const config = { baseUrl: normalizeApiBaseUrl(baseUrl), authUid: cleanUid };
      const client = createEatApiClient(() => config);
      const resp = await client.authLogin();
      const actor = resp?.actor as Record<string, unknown> | undefined;
      if (!actor || !['student', 'teacher', 'admin'].includes(String(actor.role))) {
        throw new Error('Backend 返回了无效的登录身份。');
      }
      if (isNativeStudentBuild && actor.role !== 'student') {
        throw new Error('请使用学生账号登录此应用。');
      }
      const uid = String(actor.authUid ?? actor.auth_uid ?? cleanUid);
      saveStoredApiConfig(config.baseUrl, uid);
      onLoginSuccess({
        authUid: uid,
        displayName: String(actor.displayName ?? actor.display_name ?? uid),
        role: String(actor.role),
        mode: 'backend',
        loggedInAt: Date.now(),
      });
    } catch (err) {
      setError(formatEatApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleOfflineDemoEnter = (presetRole: 'student' | 'teacher') => {
    const uid = presetRole === 'teacher' ? 'teacher.local' : 'student.local';
    onLoginSuccess({
      authUid: uid,
      displayName: presetRole === 'teacher' ? '示范教师 (离线示例)' : '示范同学 (离线示例)',
      role: presetRole,
      mode: 'offline_demo',
      loggedInAt: Date.now(),
    });
  };

  return (
    <div className={`w-full h-full flex items-center justify-center p-4 md:p-8 overflow-y-auto ${currentTheme.containerBg}`}>
      <div className={`w-full max-w-md ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} p-6 md:p-7 space-y-5`}>
        {/* Brand Header */}
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 flex items-center justify-center font-bold text-base shadow-sm shrink-0">
            EA
          </div>
          <div>
            <h1 className={`text-lg font-bold tracking-tight ${currentTheme.textHeading}`}>
              English Alive Tutor
            </h1>
            <p className={`text-xs ${currentTheme.textMuted}`}>
              登录后进入「学习控制台」· 选课精读 · 词汇复习 · 综合测试
            </p>
          </div>
        </div>

        {/* Quick UID Selector */}
        <div className="space-y-1.5">
          <div className={`text-xs font-semibold ${currentTheme.textHeading}`}>快捷切换开发账号</div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <button
              type="button"
              onClick={() => setAuthUid('student.local')}
              className={`px-3 py-2 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2 ${
                authUid.trim() === 'student.local'
                  ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-200 font-bold'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <div>
                <div>student.local</div>
                <div className="text-[10px] opacity-70 font-normal">学生端默认身份</div>
              </div>
            </button>

            {!isNativeStudentBuild && <button
              type="button"
              onClick={() => setAuthUid('teacher.local')}
              className={`px-3 py-2 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2 ${
                authUid.trim() === 'teacher.local'
                  ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-200 font-bold'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <div>
                <div>teacher.local</div>
                <div className="text-[10px] opacity-70 font-normal">教师端 (含工作台)</div>
              </div>
            </button>}
          </div>
        </div>

        <form onSubmit={handleBackendLogin} className="space-y-4">
          <div className="space-y-1">
            <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>
              登录身份 UID (x-eat-auth-uid)
            </label>
            <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03]">
              <KeyRound className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                value={authUid}
                onChange={(e) => setAuthUid(e.target.value)}
                placeholder={isNativeStudentBuild ? 'student.local' : 'student.local 或 teacher.local'}
                className={`w-full bg-transparent outline-none font-mono text-xs ${currentTheme.textHeading}`}
              />
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowAdvancedApi(!showAdvancedApi)}
              className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer flex items-center gap-1"
            >
              <Globe className="w-3 h-3" />
              <span>{showAdvancedApi ? '收起 Backend 地址配置' : `配置 Backend 地址 (${baseUrl})`}</span>
            </button>

            {showAdvancedApi && (
              <div className="mt-2 space-y-1">
                <input
                  type="url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://ihotelcloud.cn/eat"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] font-mono text-xs outline-none"
                />
                <p className="text-[11px] text-slate-500">
                  调用 <span className="font-mono">POST /api/auth/login</span> 鉴权；请输入 HTTPS Backend 基址，保留 /eat 路径。
                </p>
              </div>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 space-y-1.5 leading-relaxed">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50 shadow-sm ${currentTheme.accentBtn}`}
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
            <span>连接 Backend 登录并进入「学习控制台」</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </form>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="text-[11px] text-slate-500 flex items-center justify-between">
            <span>无 Backend 本地体验 / UI 审阅入口：</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleOfflineDemoEnter('student')}
              className="py-2 px-3 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
              <span>学生离线示例</span>
            </button>
            {!isNativeStudentBuild && <button
              type="button"
              onClick={() => handleOfflineDemoEnter('teacher')}
              className="py-2 px-3 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              <span>教师离线示例</span>
            </button>}
          </div>
        </div>
      </div>
    </div>
  );
};
