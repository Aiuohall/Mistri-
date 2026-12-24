/* global module */

/**
 * Jest cannot run import() without extra Node flags, so the alert sound tests load those modules
 * with require(). Other files keep failing softly instead of pulling in real native modules.
 */
module.exports = function dynamicImportToRequire({ template }) {
  const load = template.expression('Promise.resolve().then(() => require(SOURCE))');
  return {
    visitor: {
      CallExpression(path, state) {
        if (path.node.callee.type !== 'Import') return;
        if (!/[\\/]src[\\/]alert-sound\.ts$/.test(state.filename ?? '')) return;
        path.replaceWith(load({ SOURCE: path.node.arguments[0] }));
      },
    },
  };
};
