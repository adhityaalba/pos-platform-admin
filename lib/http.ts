import { ApiError } from "./merchant";

export async function merchantResponse(
  status: number,
  run: () => Promise<unknown>,
) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  try {
    return Response.json(await run(), { status, headers });
  } catch (error) {
    const failure =
      error instanceof ApiError
        ? error
        : new ApiError(
            500,
            "INTERNAL_ERROR",
            "Layanan sementara tidak tersedia.",
          );
    if (failure.status === 429) headers.set("Retry-After", "60");
    if (failure.status === 401) headers.set("WWW-Authenticate", "Bearer");
    return Response.json(
      { error: { code: failure.code, message: failure.message } },
      { status: failure.status, headers },
    );
  }
}

export async function activationBody(request: Request) {
  const invalid = () =>
    new ApiError(
      400,
      "INVALID_REQUEST",
      "Kirim objek JSON dengan activation_code dan app_version.",
    );
  if (
    !request.headers
      .get("content-type")
      ?.split(";")[0]
      .trim()
      .match(/^application\/json$/i)
  )
    throw invalid();
  const reader = request.body?.getReader();
  if (!reader) throw invalid();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 4096) {
      await reader.cancel();
      throw invalid();
    }
    chunks.push(value);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw invalid();
    return body;
  } catch {
    throw invalid();
  }
}
