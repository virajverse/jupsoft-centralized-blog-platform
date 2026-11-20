import fs from "fs";
import path from "path";
import type { NextConfig } from "next";

function resolveBuildGitSha(): string {
  const fromEnv = (process.env.NEXT_PUBLIC_GIT_SHA || process.env.GIT_COMMIT_SHA || "").trim();
  if (/^[0-9a-f]{7,40}$/i.test(fromEnv)) return fromEnv.slice(0, 7);

  try {
    const gitDir = path.resolve(__dirname, "..", ".git");
    const headPath = path.join(gitDir, "HEAD");
    if (!fs.existsSync(headPath)) return "";
    const head = fs.readFileSync(headPath, "utf8").trim();
    if (head.startsWith("ref:")) {
      const refRel = head.replace(/^ref:\s*/, "").trim();
      const refFile = path.join(gitDir, refRel);
      if (fs.existsSync(refFile)) {
        const sha = fs.readFileSync(refFile, "utf8").trim();
        return /^[0-9a-f]{7,40}$/i.test(sha) ? sha.slice(0, 7) : "";
      }
      return "";
    }
    return /^[0-9a-f]{7,40}$/i.test(head) ? head.slice(0, 7) : "";
  } catch {
    return "";
  }
}

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_GIT_SHA: resolveBuildGitSha(),
  },
  devIndicators: {
    position: 'bottom-right',
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  turbopack: {
    root: path.resolve(__dirname, '..'),
  },
  experimental: {
    optimizePackageImports: ['lucide-react'],
    cpus: 1,
  },
  async redirects() {
    return [
      {
        source: '/index.html',
        destination: '/',
        permanent: true,
      },
      {
        source: '/landing.html',
        destination: '/',
        permanent: true,
      },
      {
        source: '/contact.html',
        destination: 'https://jupsoft.com/contact-us',
        permanent: true,
      },
      {
        source: '/contact',
        destination: 'https://jupsoft.com/contact-us',
        permanent: true,
      },
      {
        source: '/developers.html',
        destination: '/developers',
        permanent: true,
      },
      {
        source: '/api.html',
        destination: '/developers',
        permanent: true,
      },
      {
        source: '/api',
        destination: '/developers',
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: '/',
          destination: '/landing.html',
        },
        {
          source: '/developers',
          destination: '/developers.html',
        },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: '/uploads/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
      {
        source: '/fonts/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
      {
        source: '/vectors/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
      {
        source: '/:path*.png',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
      {
        source: '/:path*.webp',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
    ];
  },
};

export default nextConfig;
