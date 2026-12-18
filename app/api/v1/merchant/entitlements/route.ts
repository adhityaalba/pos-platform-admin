import { synchronize } from "@/lib/merchant";
import { merchantResponse } from "@/lib/http";

export async function GET(request: Request) {
  return merchantResponse(200, () =>
    synchronize(
      request.headers.get("authorization"),
      request.headers.get("x-merchant-version"),
    ),
  );
}
