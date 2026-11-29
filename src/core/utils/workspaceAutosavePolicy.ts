import { isIntranetContext } from '../../platform/dataMode';
import type { DataModeContext } from '../../platform/dataMode';

export function isIntranetWorkspaceMode({ session, settings }: DataModeContext = {}): boolean {
  return isIntranetContext({ session, settings });
}

export function shouldUseWorkspaceAutosave({ disabled = false, session, settings }: DataModeContext & { disabled?: boolean } = {}): boolean {
  return !disabled && !isIntranetWorkspaceMode({ session, settings });
}
