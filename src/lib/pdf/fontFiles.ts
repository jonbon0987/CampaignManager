// The EB Garamond faces as Vite asset URLs, fetched only when a PDF is made.

import latin400 from '@fontsource/eb-garamond/files/eb-garamond-latin-400-normal.woff?url';
import latin400i from '@fontsource/eb-garamond/files/eb-garamond-latin-400-italic.woff?url';
import latin600 from '@fontsource/eb-garamond/files/eb-garamond-latin-600-normal.woff?url';
import latin600i from '@fontsource/eb-garamond/files/eb-garamond-latin-600-italic.woff?url';
import ext400 from '@fontsource/eb-garamond/files/eb-garamond-latin-ext-400-normal.woff?url';
import ext400i from '@fontsource/eb-garamond/files/eb-garamond-latin-ext-400-italic.woff?url';
import ext600 from '@fontsource/eb-garamond/files/eb-garamond-latin-ext-600-normal.woff?url';
import ext600i from '@fontsource/eb-garamond/files/eb-garamond-latin-ext-600-italic.woff?url';
import type { FontSource } from './fonts';

const URLS: Record<string, string> = {
  'latin-400-normal': latin400, 'latin-400-italic': latin400i, 'latin-600-normal': latin600, 'latin-600-italic': latin600i,
  'latin-ext-400-normal': ext400, 'latin-ext-400-italic': ext400i, 'latin-ext-600-normal': ext600, 'latin-ext-600-italic': ext600i,
};

export const appFontSource: FontSource = (subset, weight, style) => new URL(URLS[`${subset}-${weight}-${style}`], window.location.href).href;
