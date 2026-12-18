import { allowed } from "@/lib/db";
import { activate, appVersion, ApiError } from "@/lib/merchant";
import { activationBody, merchantResponse } from "@/lib/http";

export async function POST(request: Request) {
  return merchantResponse(201, async () => {
    if (!(await allowed("merchant-activation", 60)))
      throw new ApiError(429, "RATE_LIMITED", "Coba lagi setelah satu menit.");
    const body = await activationBody(request);
    return activate(
      body.activation_code,
      appVersion(body.app_version),
      body.expected_client_id,
      body.owner_email,
      body.request_key,
    );
  });
}
