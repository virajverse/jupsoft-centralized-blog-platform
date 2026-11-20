import * as fs from 'fs';
import * as path from 'path';

export interface AppVersionInfo {
  version: string;
  commit: string | null;
}

function readPackageVersion(): string {
  const candidates = [
    // ts-node / Jest execution (backend/src/common/utils)
    path.resolve(__dirname, '../../../package.json'),
    // Compiled nest build output (backend/dist/src/common/utils)
    path.resolve(__dirname, '../../../../package.json'),
    // Working directory fallbacks
    path.resolve(process.cwd(), 'package.json'),
    path.resolve(process.cwd(), 'backend/package.json'),
  ];

  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const raw = fs.readFileSync(candidate, 'utf8');
      const parsed = JSON.parse(raw) as { name?: string; version?: string };
      if (parsed?.name === 'jupsoft-blog-backend' && typeof parsed.version === 'string' && parsed.version.trim()) {
        return parsed.version.trim();
      }
    } catch {
      // Ignore unreadable candidate and try next path
    }
  }

  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const raw = fs.readFileSync(candidate, 'utf8');
      const parsed = JSON.parse(raw) as { version?: string };
      if (typeof parsed?.version === 'string' && parsed.version.trim()) {
        return parsed.version.trim();
      }
    } catch {
      // Ignore unreadable candidate and try next path
    }
  }

  return process.env.npm_package_version?.trim() || '0.0.0';
}

function findGitDirectory(startDir: string): string | null {
  let current = path.resolve(startDir);
  for (let i = 0; i < 6; i += 1) {
    const gitPath = path.join(current, '.git');
    if (fs.existsSync(gitPath) && fs.statSync(gitPath).isDirectory()) {
      return gitPath;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

function readGitCommitSha(): string | null {
  const envSha = (process.env.GIT_COMMIT_SHA || process.env.BUILD_COMMIT_SHA || '').trim();
  if (/^[0-9a-f]{7,40}$/i.test(envSha)) {
    return envSha.slice(0, 7);
  }

  try {
    const gitDir = findGitDirectory(__dirname) || findGitDirectory(process.cwd());
    if (!gitDir) return null;

    const headPath = path.join(gitDir, 'HEAD');
    if (!fs.existsSync(headPath)) return null;
    const headContent = fs.readFileSync(headPath, 'utf8').trim();

    if (headContent.startsWith('ref:')) {
      const refRelPath = headContent.replace(/^ref:\s*/, '').trim();
      const refPath = path.join(gitDir, refRelPath);
      if (fs.existsSync(refPath)) {
        const sha = fs.readFileSync(refPath, 'utf8').trim();
        return /^[0-9a-f]{7,40}$/i.test(sha) ? sha.slice(0, 7) : null;
      }

      const packedRefsPath = path.join(gitDir, 'packed-refs');
      if (fs.existsSync(packedRefsPath)) {
        const packed = fs.readFileSync(packedRefsPath, 'utf8').split(/\r?\n/);
        for (const line of packed) {
          if (!line || line.startsWith('#') || line.startsWith('^')) continue;
          const [sha, refName] = line.trim().split(/\s+/);
          if (refName === refRelPath && /^[0-9a-f]{7,40}$/i.test(sha)) {
            return sha.slice(0, 7);
          }
        }
      }
      return null;
    }

    return /^[0-9a-f]{7,40}$/i.test(headContent) ? headContent.slice(0, 7) : null;
  } catch {
    return null;
  }
}

/**
 * Single-source-of-truth backend release metadata derived from backend/package.json
 * and optional environment/git HEAD commit SHA.
 */
export function resolveAppVersionInfo(): AppVersionInfo {
  return {
    version: readPackageVersion(),
    commit: readGitCommitSha(),
  };
}

export const APP_VERSION_INFO = resolveAppVersionInfo();
export const APP_VERSION = APP_VERSION_INFO.version;
export const APP_COMMIT_SHA = APP_VERSION_INFO.commit;
