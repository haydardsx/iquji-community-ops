import {
  type CertificateAccountInput,
  certificateAccountsSchema,
} from "@/contracts/certificate-accounts";
import { pluginOperationRunSchema } from "@/contracts/plugins";
import { fetchJson } from "@/shared/api/client";

export const certificateAccountsQueryKey = ["certificate-accounts"];
export async function fetchCertificateAccounts() {
  return certificateAccountsSchema.parse(await fetchJson("platform/certificate-accounts"));
}
export async function saveCertificateAccount(
  input: CertificateAccountInput,
  id?: string,
  requestKey?: string,
) {
  return pluginOperationRunSchema.parse(
    await fetchJson(`platform/certificate-accounts${id ? `/${encodeURIComponent(id)}` : ""}`, {
      method: id ? "PUT" : "POST",
      requestKey,
      body: input,
    }),
  );
}
export async function deleteCertificateAccount(id: string, requestKey?: string) {
  return pluginOperationRunSchema.parse(
    await fetchJson(`platform/certificate-accounts/${encodeURIComponent(id)}`, {
      method: "DELETE",
      requestKey,
    }),
  );
}
