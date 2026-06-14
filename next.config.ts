import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // better-sqlite3 是原生模块，需走外部依赖而非打包
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;
