import packageJson from '../../package.json';

/**
 * Single-source-of-truth frontend release version derived from admin-portal/package.json.
 */
export const APP_VERSION: string = packageJson.version;
export const APP_VERSION_LABEL = `v${APP_VERSION}`;
export const APP_COMMIT_SHA: string = (process.env.NEXT_PUBLIC_GIT_SHA || '').trim();
export const APP_BUILD_LABEL: string = APP_COMMIT_SHA
  ? `${APP_VERSION_LABEL} (${APP_COMMIT_SHA})`
  : APP_VERSION_LABEL;
