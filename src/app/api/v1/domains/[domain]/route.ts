import { z } from "zod";
import { getDefaultDomainService, jsonError, jsonFromError } from "@/lib/app-shares";
import { isOperator } from "@/lib/operator";
import { isShareServiceError, type ShareServiceError } from "@/lib/shares";

type Context = { params: Promise<{ domain: string }> };

const attachSchema = z.strictObject({ shareId: z.string().min(1) });

function refused(): Response {
  return jsonError(404, "not_found", "Not found.");
}

function respond(result: object | ShareServiceError): Response {
  return isShareServiceError(result) ? jsonFromError(result) : Response.json(result);
}

export async function GET(request: Request, context: Context): Promise<Response> {
  if (!isOperator(request)) return refused();
  return respond(await getDefaultDomainService().status((await context.params).domain));
}

export async function PUT(request: Request, context: Context): Promise<Response> {
  if (!isOperator(request)) return refused();
  const body = attachSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return jsonError(400, "invalid_payload", 'Send JSON like {"shareId": "…"}.');
  }
  const { domain } = await context.params;
  return respond(await getDefaultDomainService().attach(domain, body.data.shareId));
}

export async function DELETE(request: Request, context: Context): Promise<Response> {
  if (!isOperator(request)) return refused();
  return respond(await getDefaultDomainService().detach((await context.params).domain));
}
