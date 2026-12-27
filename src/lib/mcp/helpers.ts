import type { ServerContext } from "@modelcontextprotocol/server";
import { ZodError } from "zod";
import type { SessionUser } from "@/lib/permissions";
import { ServiceError } from "@/lib/services/errors";

export function getMcpUser(ctx: ServerContext): SessionUser {
  const user = ctx.http?.authInfo?.extra?.user as SessionUser | undefined;
  if (!user) {
    throw new ServiceError("Unauthorized", 401);
  }
  return user;
}

export function jsonText(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

export function toolError(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

export async function runTool<T>(fn: () => Promise<T>) {
  try {
    const result = await fn();
    return jsonText(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      return toolError(error.message);
    }
    if (error instanceof ZodError) {
      const issues = error.issues
        .map((issue) => {
          const path = issue.path.join(".");
          return path ? `${path}: ${issue.message}` : issue.message;
        })
        .join("; ");
      return toolError(`Validation error: ${issues || error.message}`);
    }
    throw error;
  }
}
