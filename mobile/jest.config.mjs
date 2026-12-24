import { URL, fileURLToPath } from 'node:url';
import preset from 'jest-expo/jest-preset.js';

const scripts = '\\.[jt]sx?$';
const [babelJest, options] = preset.transform[scripts];
const plugin = fileURLToPath(new URL('./jest/alert-sound-imports-plugin.cjs', import.meta.url));

export default {
  preset: 'jest-expo',
  transform: {
    ...preset.transform,
    [scripts]: [babelJest, { ...options, plugins: [...(options.plugins ?? []), plugin] }],
  },
};
