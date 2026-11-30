import {
  effectiveResponseKind,
  hasClientRequest,
  isBrokerManagementResult,
} from "./relationshipFollowUp.ts";

export const SENT_EMAIL_SUBJECT_MAX = 2000;
export const SENT_EMAIL_BODY_MAX = 20000;

export type EmailResponseKind = "client_reply" | "broker_result";

export function sentEmailCreationKey(input: {
  companyId: string;
  contactId: string | null;
  subject: string;
  body: string;
}): string {
  const material = [
    input.companyId.trim(),
    input.contactId?.trim() ?? "",
    input.subject.trim(),
    input.body.trim(),
  ].join("\u0000");
  return `sent-email:${hashMaterial(material)}`;
}

export function validateConfirmedEmail(input: {
  subject: string;
  body: string;
}): string | null {
  const body = input.body.trim();
  const subject = input.subject.trim();
  if (!body) {
    return "Add the email body you sent, then confirm.";
  }
  if (body.length > SENT_EMAIL_BODY_MAX) {
    return `Email body must be ${SENT_EMAIL_BODY_MAX} characters or less.`;
  }
  if (subject.length > SENT_EMAIL_SUBJECT_MAX) {
    return `Subject must be ${SENT_EMAIL_SUBJECT_MAX} characters or less.`;
  }
  return null;
}

export function validateEmailResponse(input: {
  kind: string;
  text: string;
  respondedAt: string;
}): string | null {
  if (input.kind !== "client_reply" && input.kind !== "broker_result") {
    return "Choose whether this is a customer response or your own result.";
  }
  const text = input.text.trim();
  if (!text) {
    return "Add the response or result before saving.";
  }
  if (text.length > SENT_EMAIL_BODY_MAX) {
    return `Response must be ${SENT_EMAIL_BODY_MAX} characters or less.`;
  }
  if (!input.respondedAt || Number.isNaN(Date.parse(input.respondedAt))) {
    return "Choose the date of this response or result.";
  }
  if (
    input.kind === "client_reply" &&
    isBrokerManagementResult(text) &&
    !hasClientRequest(text)
  ) {
    return "This describes your own outreach, not a reply from the customer. Save it as a broker result.";
  }
  return null;
}

export function sentEmailStatusLabel(input: {
  responseKind: string | null;
  responseText: string | null;
}): string {
  const kind = displayedResponseKind(input.responseKind, input.responseText);
  if (kind === "client_reply") return "Client response recorded";
  if (kind === "broker_result") return "Broker result recorded";
  return "Sent · No response recorded";
}

export function displayedResponseKind(
  kind: string | null,
  text: string | null,
): EmailResponseKind | null {
  return effectiveResponseKind(kind, text);
}

export const SENT_EMAIL_NOTE_MARKER = "\n\n[[lm-sent-email]]\n";

export interface StoredSentEmailMeta {
  outreachType: string | null;
  responseKind: EmailResponseKind | null;
  responseText: string | null;
  responseAt: string | null;
}

export function packSentEmailNotes(
  body: string,
  meta: StoredSentEmailMeta,
): string {
  return `${body.trim()}${SENT_EMAIL_NOTE_MARKER}${JSON.stringify({
    v: 1,
    outreachType: meta.outreachType,
    responseKind: meta.responseKind,
    responseText: meta.responseText,
    responseAt: meta.responseAt,
  })}`;
}

export function readSentEmailNotes(notes: string | null | undefined): {
  body: string;
  meta: StoredSentEmailMeta | null;
} {
  const raw = notes ?? "";
  const index = raw.indexOf(SENT_EMAIL_NOTE_MARKER);
  if (index < 0) return { body: raw, meta: null };

  try {
    const parsed = JSON.parse(raw.slice(index + SENT_EMAIL_NOTE_MARKER.length)) as {
      outreachType?: unknown;
      responseKind?: unknown;
      responseText?: unknown;
      responseAt?: unknown;
    };
    const kind = parsed.responseKind;
    return {
      body: raw.slice(0, index).trim(),
      meta: {
        outreachType:
          typeof parsed.outreachType === "string" ? parsed.outreachType : null,
        responseKind:
          kind === "client_reply" || kind === "broker_result" ? kind : null,
        responseText:
          typeof parsed.responseText === "string" ? parsed.responseText : null,
        responseAt: typeof parsed.responseAt === "string" ? parsed.responseAt : null,
      },
    };
  } catch {
    return { body: raw, meta: null };
  }
}

export function publicActivityNotes(notes: string | null | undefined): string | null {
  if (notes == null) return null;
  const read = readSentEmailNotes(notes);
  return read.meta ? read.body || null : notes;
}

const INTERNAL_DRAFT_HEADINGS = new Set([
  "subject alternatives",
  "suggested next step",
  "relationship context",
  "commercial intelligence summary",
  "commercial recommendation",
  "market insight",
  "pattern in the crm",
  "discovery questions",
  "recorded quote",
  "objection handling",
  "last recorded contact",
  "email draft",
]);

function isInternalDraftHeading(line: string): boolean {
  return INTERNAL_DRAFT_HEADINGS.has(line.trim().toLowerCase());
}

export function sentEmailBody(text: string): string {
  const withoutSubjectLine = text
    .replace(/\r\n/g, "\n")
    .trim()
    .replace(/^(?:subject|asunto)\s*:\s*.*(?:\n|$)/i, "")
    .trim();
  if (!withoutSubjectLine) return "";

  const lines = withoutSubjectLine.split("\n");
  if (!lines.some((line) => isInternalDraftHeading(line))) {
    return withoutSubjectLine;
  }

  const emailHeading = lines.findIndex(
    (line) => line.trim().toLowerCase() === "email draft",
  );
  if (emailHeading >= 0) {
    const rest = lines.slice(emailHeading + 1);
    const end = rest.findIndex((line) => isInternalDraftHeading(line));
    return rest.slice(0, end >= 0 ? end : rest.length).join("\n").trim();
  }

  const kept: string[] = [];
  let skippingSubjectList = false;
  for (const line of lines) {
    const heading = line.trim().toLowerCase();
    if (heading === "subject alternatives") {
      skippingSubjectList = true;
      continue;
    }
    if (isInternalDraftHeading(line)) break;
    if (skippingSubjectList) {
      if (line.trim() === "" || /^\d+\.\s+/.test(line.trim())) continue;
      skippingSubjectList = false;
    }
    kept.push(line);
  }
  return kept.join("\n").trim();
}

function hashMaterial(value: string): string {
  const seeds = [0x811c9dc5, 0x811c9dc5 ^ 0x01000193, 0x9e3779b9, 0x85ebca6b];
  return seeds
    .map((seed) => {
      let hash = seed >>> 0;
      for (let index = 0; index < value.length; index += 1) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
      }
      return (hash >>> 0).toString(16).padStart(8, "0");
    })
    .join("");
}
