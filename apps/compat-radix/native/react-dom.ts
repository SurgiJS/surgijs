export const flushSync = <T>(fn?: () => T): T | undefined => fn?.();

export default { flushSync };
