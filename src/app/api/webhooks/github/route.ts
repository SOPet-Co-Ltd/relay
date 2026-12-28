import { NextResponse } from "next/server";
import { ServiceError } from "@/lib/services/errors";
import { processGitHubWebhook } from "@/lib/services/github";

export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const signatureHeader = req.headers.get("x-hub-signature-256");
    const eventName = req.headers.get("x-github-event");

    const result = await processGitHubWebhook({
      rawBody,
      signatureHeader,
      eventName,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[POST /api/webhooks/github]", error);
    return NextResponse.json(
      { error: "Failed to process webhook" },
      { status: 500 },
    );
  }
}
