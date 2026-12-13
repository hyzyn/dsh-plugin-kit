/**
 * 类型化身份函数：让插件对象获得 DshPlugin<C> 的精确类型与统一形状。
 * 不改变任何运行时行为。
 */
export function definePlugin(plugin) {
    return plugin;
}
export * from './services.js';
export * from './settings.js';
export * from './http.js';
export * from './js-expr.js';
export * from './capability.js';
export * from './grant-store.js';
export * from './elevation.js';
export * from './tier-gate.js';
export * from './tier-restrict.js';
export * from './tools-compat.js';
export * from './managed-block.js';
export * from './decode.js';
export * from './windows-shim.js';
export * from './prompt-section.js';
export * from './net-fence.js';
//# sourceMappingURL=index.js.map