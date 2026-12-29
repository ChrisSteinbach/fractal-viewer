import type { BrowserType } from "playwright-core";

export const chromium: BrowserType;
export const firefox: BrowserType;
export function surfaceEngines(
  mode: string,
  fourD: boolean,
): ("compute" | "webgl")[];
export const UNSAFE_FLAG: string;
export const REFUSAL: string;
export const MARK_OF_4D_WEBGL: string;
