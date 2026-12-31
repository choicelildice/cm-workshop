/**
 * Whether the browser is on a Mac, detected as React Flow detects one for its
 * own defaults. False where there is no browser.
 */
export const isMac = () => typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac')
