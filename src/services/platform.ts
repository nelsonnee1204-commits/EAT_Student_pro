/** A student-only build embedded by the native release project. */
const buildEnv = (import.meta as ImportMeta & { env?: Record<string, string> }).env;
export const isNativeStudentBuild = buildEnv?.VITE_EAT_TARGET === 'native-student';
