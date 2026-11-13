export const BUILT: string;
export const ENTRIES: Record<string, { entry: string; jsx?: "react" }>;
export function buildEditors(opts?: { force?: boolean; quiet?: boolean }): Promise<boolean>;
export function ensureEditorsBuilt(opts?: { quiet?: boolean }): Promise<boolean>;
