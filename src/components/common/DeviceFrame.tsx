/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { DeviceType, ThemeStyle } from '../../types/article';
import { themeMap } from '../../utils/themeConfig';

interface DeviceFrameProps {
  device: DeviceType;
  theme: ThemeStyle;
  fitViewport?: boolean;
  children: React.ReactNode;
}

export const DeviceFrame: React.FC<DeviceFrameProps> = ({ device, theme, fitViewport = false, children }) => {
  const currentTheme = themeMap[theme];

  if (device === 'responsive') {
    return (
      <div className={`w-full ${fitViewport ? 'h-dvh overflow-hidden' : 'min-h-screen'} ${currentTheme.containerBg} ${currentTheme.fontBody} transition-colors duration-300`}>
        {children}
      </div>
    );
  }

  if (device === 'pad') {
    // iPad Landscape (1194x834 / scaled to container)
    return (
      <div className={`w-full py-4 px-2 md:px-6 flex justify-center items-center overflow-x-auto ${fitViewport ? 'h-dvh overflow-y-hidden' : 'min-h-screen'} bg-slate-900/90 backdrop-blur-sm`}>
        <div className={`relative w-full max-w-[1240px] aspect-[1194/834] ${fitViewport ? 'max-h-full' : 'min-h-[680px]'} bg-slate-950 p-3.5 md:p-5 rounded-[2.5rem] shadow-[0_25px_60px_-15px_rgba(0,0,0,0.7)] border-4 border-slate-700/80 flex flex-col shrink-0`}>
          {/* iPad Camera & Microphone dot */}
          <div className="absolute top-1/2 -left-2.5 -translate-y-1/2 flex flex-col items-center gap-1.5 pointer-events-none">
            <div className="w-2 h-2 rounded-full bg-slate-800 border border-slate-700"></div>
          </div>
          <div className="absolute top-2.5 left-1/2 -translate-x-1/2 flex items-center gap-2 pointer-events-none">
            <div className="w-2 h-2 rounded-full bg-slate-900 border border-slate-700/80"></div>
          </div>

          {/* iPad Screen Glass Area */}
          <div className={`w-full h-full rounded-[1.75rem] overflow-hidden flex flex-col ${currentTheme.containerBg} ${currentTheme.fontBody} relative shadow-inner`}>
            {children}
          </div>

          {/* iPad Bottom Home Indicator Bar */}
          <div className="absolute bottom-1 left-1/2 -translate-x-1/2 w-32 h-1 bg-slate-600/70 rounded-full pointer-events-none"></div>
        </div>
      </div>
    );
  }

  // Phone Portrait (390x844 scaled)
  return (
    <div className={`w-full py-6 px-4 flex justify-center items-center ${fitViewport ? 'h-dvh overflow-hidden' : 'min-h-screen'} bg-slate-900/90 backdrop-blur-sm`}>
      <div className={`relative w-full max-w-[390px] h-[820px] ${fitViewport ? 'max-h-full' : 'max-h-[92vh]'} bg-slate-950 p-3.5 rounded-[3rem] shadow-[0_25px_60px_-15px_rgba(0,0,0,0.8)] border-4 border-slate-700/80 flex flex-col shrink-0`}>
        {/* Dynamic Island / Speaker Pill */}
        <div className="absolute top-5 left-1/2 -translate-x-1/2 w-24 h-6 bg-black rounded-full z-50 flex items-center justify-end pr-2 pointer-events-none border border-slate-800">
          <div className="w-2.5 h-2.5 rounded-full bg-slate-900 border border-slate-700"></div>
        </div>

        {/* Screen Glass Area */}
        <div className={`w-full h-full rounded-[2.25rem] overflow-hidden flex flex-col ${currentTheme.containerBg} ${currentTheme.fontBody} relative shadow-inner pt-6`}>
          {children}
        </div>

        {/* Phone Bottom Home Bar */}
        <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 w-28 h-1 bg-slate-500/80 rounded-full pointer-events-none"></div>
      </div>
    </div>
  );
};
