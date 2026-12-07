import { NextResponse } from "next/server";
import { getServerBuildId } from "@/lib/build-version";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    { buildId: getServerBuildId() },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
        Pragma: "no-cache",
        Expires: "0",
      },
    }
  );
}
