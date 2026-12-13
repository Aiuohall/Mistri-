/* eslint-disable @typescript-eslint/no-require-imports, no-undef */
const fs = require('node:fs');
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '..');

const config = getDefaultConfig(projectRoot);
config.watchFolders = Array.from(new Set([...(config.watchFolders ?? []), monorepoRoot]));
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];

const originalRewrite = config.server?.rewriteRequestUrl;
config.server = {
  ...config.server,
  rewriteRequestUrl(url) {
    const rewritten = originalRewrite ? originalRewrite(url) : url;
    try {
      const isRelative = rewritten.startsWith('/');
      const parsed = new URL(rewritten, 'http://localhost');
      const prefix = isRelative ? '' : parsed.origin;

      if (parsed.pathname === '/assets') {
        const unstablePath = parsed.searchParams.get('unstable_path');
        if (unstablePath) {
          const normalized = unstablePath.replace(/^\.?\//, '');
          if (
            normalized.startsWith('assets/') &&
            !fs.existsSync(path.resolve(monorepoRoot, normalized)) &&
            fs.existsSync(path.resolve(projectRoot, normalized))
          ) {
            const relFromRoot = path
              .relative(monorepoRoot, path.resolve(projectRoot, normalized))
              .replace(/\\/g, '/');
            parsed.searchParams.set('unstable_path', './' + relFromRoot);
            return prefix + parsed.pathname + parsed.search;
          }
        }
      } else if (parsed.pathname.startsWith('/assets/assets/')) {
        const assetRel = parsed.pathname.slice('/assets/'.length);
        if (
          !fs.existsSync(path.resolve(monorepoRoot, assetRel)) &&
          fs.existsSync(path.resolve(projectRoot, assetRel))
        ) {
          const relFromRoot = path
            .relative(monorepoRoot, path.resolve(projectRoot, assetRel))
            .replace(/\\/g, '/');
          return prefix + '/assets/' + relFromRoot + parsed.search;
        }
      }
    } catch {
      // Keep original URL if parsing fails.
    }
    return rewritten;
  },
};

module.exports = config;
