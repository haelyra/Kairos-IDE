/** An absolute path of any OS: /x, a drive path, or a network share. No node:path here, so a row reads the same on every machine. */
export const isAbsolutePath = (path: string): boolean => /^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(path);
