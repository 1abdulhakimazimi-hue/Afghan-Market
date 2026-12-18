import { json, method } from "../_lib/http.js";
import { requireCustomer } from "../_lib/customer.js";

export default async function handler(req, res) {
  if (!method(req, res, ["GET"])) return;
  const user = await requireCustomer(req);
  if (!user) return json(res, 401, { authenticated: false });
  return json(res, 200, { authenticated: true, user: { id: user.id, name: user.name, email: user.email } });
}
