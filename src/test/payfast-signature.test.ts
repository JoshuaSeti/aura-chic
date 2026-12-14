import { createHash } from "node:crypto";
import { isValidItnSignature } from "../../supabase/functions/payfast-notify/signature.ts";

const sign = (s: string) => createHash("md5").update(s).digest("hex");

describe("Payfast payment notification signature", () => {
  const fields = "m_payment_id=order-1&pf_payment_id=99&payment_status=COMPLETE&item_name=SosoFab+Order&item_description=&amount_gross=1199.00&custom_str1=order-1&custom_str2=&name_last=";

  it("accepts a genuine notification that contains empty fields", () => {
    const signature = sign(`${fields}&passphrase=secret%2Fphrase`);
    expect(isValidItnSignature(`${fields}&signature=${signature}`, "secret/phrase")).toBe(true);
  });

  it("rejects a notification whose amount was tampered with", () => {
    const signature = sign(`${fields}&passphrase=secret%2Fphrase`);
    const tampered = fields.replace("1199.00", "1.00");
    expect(isValidItnSignature(`${tampered}&signature=${signature}`, "secret/phrase")).toBe(false);
  });

  it("rejects a notification with no signature", () => {
    expect(isValidItnSignature(fields, "secret/phrase")).toBe(false);
  });
});
