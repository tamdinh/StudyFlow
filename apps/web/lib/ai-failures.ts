/** Why a language model failed, for the administrator. Each kind has its advice in `admin.ai.problems`. */
export type AiProblem =
  | "data_policy"
  | "bad_key"
  | "no_credit"
  | "unknown_model"
  | "no_pictures"
  | "rate_limit"
  | "rejected"
  | "refused"
  | "bad_answer"
  | "too_long"
  | "no_answer"
  | "other";

/** `status` and `detail` are the provider's own; `code` is what the worker made of them. */
export function aiProblem({
  status,
  detail,
  code,
}: {
  status: number | null;
  detail: string | null;
  code?: string;
}): AiProblem {
  const words = detail ?? "";
  // OpenRouter, when no company that runs the model keeps to what the worker asks for.
  if (/data policy/i.test(words)) return "data_policy";
  // Gemini says 400 to a wrong key.
  if (status === 401 || status === 403 || /api.?key not valid/i.test(words)) return "bad_key";
  if (status === 402 || /insufficient_quota|credit balance/i.test(words) || code === "aiQuota") {
    return "no_credit";
  }
  if (/(image|vision)[^.]*(not supported|not support|unsupported)|support image/i.test(words)) {
    return "no_pictures";
  }
  if (status === 404) return "unknown_model";
  if (status === 429) return "rate_limit";
  if (code === "tooLong" || status === 413) return "too_long";
  if (code === "aiRefused") return "refused";
  if (code === "aiAnswer") return "bad_answer";
  if (status !== null && status >= 400 && status < 500) return "rejected";
  if (code === "unavailable" || (status !== null && status >= 500)) return "no_answer";
  return code === "aiSetup" ? "rejected" : "other";
}
