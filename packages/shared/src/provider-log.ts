/** Keep SDK warnings and debug output out of worker and diagnostic logs. */
export const quietSdkLog = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};
