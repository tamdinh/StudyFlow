import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The camera is for photographing exams, on this site's own pages only.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The Docker image needs a self-contained server, which `next start` cannot run.
  output: process.env.BUILD_STANDALONE === "true" ? "standalone" : undefined,
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  transpilePackages: [
    "@studyflow/database",
    "@studyflow/exam-engine",
    "@studyflow/question-schema",
    "@studyflow/scoring-engine",
    "@studyflow/validation",
  ],
  // With a proxy.ts, Next.js cuts every request body at 10 MB unless told otherwise. Documents may have
  // 20 MB: see MAX_DOCUMENT_BYTES.
  experimental: { proxyClientMaxBodySize: "21mb" },
  // The children's profiles and their results used to have their own pages, which people may have saved.
  redirects: () =>
    Promise.resolve(
      ["/dashboard", "/results"].map((source) => ({
        source,
        destination: "/family",
        permanent: false,
      })),
    ),
  headers: () => Promise.resolve([{ source: "/:path*", headers: securityHeaders }]),
};

export default nextConfig;
