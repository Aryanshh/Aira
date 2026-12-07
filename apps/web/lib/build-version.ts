import fs from "fs";
import path from "path";

let cachedLocalBuildId: string | null = null;

/**
 * Resolves the active deployment/build identifier for automatic client updates.
 * On Vercel, uses the immutable deployment/commit ID; locally reads .next/BUILD_ID.
 */
export function getServerBuildId(): string {
  const envId =
    process.env.VERCEL_DEPLOYMENT_ID ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.NEXT_PUBLIC_APP_BUILD_ID;
  if (envId) {
    return envId;
  }

  if (cachedLocalBuildId) {
    return cachedLocalBuildId;
  }

  try {
    const buildIdPath = path.join(process.cwd(), ".next", "BUILD_ID");
    if (fs.existsSync(buildIdPath)) {
      cachedLocalBuildId = fs.readFileSync(buildIdPath, "utf8").trim();
      return cachedLocalBuildId;
    }
  } catch {
    // Fallback below
  }

  return "dev";
}
