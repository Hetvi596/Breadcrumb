/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Keep local Windows builds within the available memory and avoid concurrent
  // compiler workers racing to create the same generated route directories.
  experimental: { cpus: 1, webpackBuildWorker: false, parallelServerCompiles: false, parallelServerBuildTraces: false },
  async headers() {
    return [{ source: "/(.*)", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Frame-Options", value: "DENY" },
    ] }];
  },
};
export default nextConfig;
