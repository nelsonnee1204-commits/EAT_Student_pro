/** A student-only build embedded by the native release project. */
const buildEnv = (import.meta as ImportMeta & { env?: Record<string, string> }).env;
export const isNativeStudentBuild = buildEnv?.VITE_EAT_TARGET === 'native-student';

type CapacitorWindow = Window & {
  Capacitor?: { getPlatform?: () => string };
};

export function allowsBrowserSpeechSynthesis(): boolean {
  if (typeof window === 'undefined') return false;
  const platform = (window as CapacitorWindow).Capacitor?.getPlatform?.();
  // On iPadOS the property getter itself can terminate the WebKit content process.
  return platform !== 'ios' && (!isNativeStudentBuild || platform === 'android');
}

export function getBrowserSpeechSynthesis(): SpeechSynthesis | undefined {
  return allowsBrowserSpeechSynthesis() ? window.speechSynthesis : undefined;
}

export function cancelBrowserSpeech(): void {
  try {
    getBrowserSpeechSynthesis()?.cancel();
  } catch {}
}
