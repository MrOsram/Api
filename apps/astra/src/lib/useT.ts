import { useWorkspace } from '../store';
import { tr } from './i18n';

/**
 * Translation hook for the UI layer.
 *
 * Astra already uses the short name `t` for plenty of local variables (map
 * callbacks over tools, timers, templates…), so newly localized components bind
 * the translator to `T`. That keeps a helper from silently shadowing a prop and
 * turning a label into a "not callable" runtime crash.
 */
export function useT() {
  const lang = useWorkspace().s.settings.lang;
  return (key: string) => tr(lang, key);
}

export default useT;
