import { updatesLastContactAt } from "@/lib/crmConstants";
import { isMissingColumnError } from "@/lib/followUpIdempotency";
import { fetchRelationshipHistory } from "@/lib/relationshipHistory";
import type { RelationshipHistory } from "@/lib/relationshipFollowUp";
import {
  packSentEmailNotes,
  readSentEmailNotes,
  sentEmailCreationKey,
  validateConfirmedEmail,
  validateEmailResponse,
  type EmailResponseKind,
  type StoredSentEmailMeta,
} from "@/lib/sentEmail";
import { insertActivityOnce } from "@/lib/idempotentActivityInsert";
import { supabase } from "@/lib/supabaseClient";

export async function loadRelationshipHistory(input: {
  companyId: string;
  userId: string;
}): Promise<{ history: RelationshipHistory; error: string | null }> {
  return fetchRelationshipHistory(supabase, input);
}

export async function recordConfirmedSentEmail(input: {
  userId: string;
  companyId: string;
  contactId: string | null;
  subject: string;
  body: string;
  outreachType: string;
  sentAt?: string;
}): Promise<{ error: { message?: string } | null }> {
  const subject = input.subject.trim() || "(No subject)";
  const body = input.body.trim();
  const validationError = validateConfirmedEmail({ subject, body });
  if (validationError) return { error: { message: validationError } };

  const sentAt = input.sentAt ?? new Date().toISOString();
  const contactId = input.contactId?.trim() || null;
  const inserted = await insertActivityOnce({
    creationKey: sentEmailCreationKey({
      companyId: input.companyId,
      contactId,
      subject,
      body,
    }),
    values: {
      user_id: input.userId,
      company_id: input.companyId,
      contact_id: contactId,
      activity_type: "email",
      subject,
      notes: body,
      activity_at: sentAt,
      confirmed_outreach_type: input.outreachType.slice(0, 120),
    },
  });

  if (inserted.error && isMissingColumnError(inserted.error, "confirmed_outreach_type")) {
    const storedInNotes = await insertActivityOnce({
      creationKey: sentEmailCreationKey({
        companyId: input.companyId,
        contactId,
        subject,
        body,
      }),
      values: {
        user_id: input.userId,
        company_id: input.companyId,
        contact_id: contactId,
        activity_type: "email",
        subject,
        notes: packSentEmailNotes(body, {
          outreachType: input.outreachType.slice(0, 120),
          responseKind: null,
          responseText: null,
          responseAt: null,
        }),
        activity_at: sentAt,
      },
    });
    if (storedInNotes.error) return storedInNotes;
    await rememberLastContact(input.companyId, input.userId);
    return { error: null };
  }
  if (inserted.error) return inserted;

  await rememberLastContact(input.companyId, input.userId);
  return { error: null };
}

export async function recordEmailResponse(input: {
  activityId: string;
  companyId: string;
  kind: EmailResponseKind;
  text: string;
  respondedAt: string;
}): Promise<{ error: string | null }> {
  const validationError = validateEmailResponse({
    kind: input.kind,
    text: input.text,
    respondedAt: input.respondedAt,
  });
  if (validationError) return { error: validationError };

  const respondedAt = new Date(input.respondedAt).toISOString();
  const existing = await supabase
    .from("activities")
    .select("id, notes, activity_type, confirmed_outreach_type")
    .eq("id", input.activityId)
    .eq("company_id", input.companyId)
    .maybeSingle();

  if (existing.error && isMissingColumnError(existing.error, "confirmed_outreach_type")) {
    return saveResponseInNotes(input, respondedAt);
  }
  if (existing.error) return { error: existing.error.message };
  if (!existing.data) return { error: "This timeline entry is not a confirmed sent email." };

  if (existing.data.confirmed_outreach_type) {
    const updated = await supabase
      .from("activities")
      .update({
        email_response_kind: input.kind,
        email_response_text: input.text.trim(),
        email_response_at: respondedAt,
      })
      .eq("id", input.activityId)
      .eq("company_id", input.companyId)
      .select("id")
      .maybeSingle();

    if (updated.error && isMissingColumnError(updated.error, "email_response_kind")) {
      return saveResponseInNotes(input, respondedAt);
    }
    if (updated.error) return { error: updated.error.message };
    if (!updated.data) return { error: "You do not have permission to update this email." };
    return { error: null };
  }

  return saveResponseInNotes(input, respondedAt, existing.data.notes);
}

async function saveResponseInNotes(
  input: {
    activityId: string;
    companyId: string;
    kind: EmailResponseKind;
    text: string;
  },
  respondedAt: string,
  notes?: string | null,
): Promise<{ error: string | null }> {
  let currentNotes = notes;
  if (currentNotes === undefined) {
    const row = await supabase
      .from("activities")
      .select("id, notes, activity_type")
      .eq("id", input.activityId)
      .eq("company_id", input.companyId)
      .maybeSingle();
    if (row.error) return { error: row.error.message };
    if (!row.data || row.data.activity_type !== "email") {
      return { error: "This timeline entry is not a confirmed sent email." };
    }
    currentNotes = row.data.notes;
  }

  const read = readSentEmailNotes(currentNotes);
  if (!read.meta?.outreachType) {
    return { error: "This timeline entry is not a confirmed sent email." };
  }

  const meta: StoredSentEmailMeta = {
    outreachType: read.meta.outreachType,
    responseKind: input.kind,
    responseText: input.text.trim(),
    responseAt: respondedAt,
  };
  const updated = await supabase
    .from("activities")
    .update({ notes: packSentEmailNotes(read.body, meta) })
    .eq("id", input.activityId)
    .eq("company_id", input.companyId)
    .select("id")
    .maybeSingle();

  if (updated.error) return { error: updated.error.message };
  if (!updated.data) return { error: "You do not have permission to update this email." };
  return { error: null };
}

async function rememberLastContact(companyId: string, userId: string): Promise<void> {
  const { data, error } = await supabase
    .from("activities")
    .select("activity_at, activity_type")
    .eq("company_id", companyId)
    .order("activity_at", { ascending: false })
    .limit(25);

  if (error) return;
  const latest = (data ?? []).find((activity) =>
    updatesLastContactAt(activity.activity_type),
  );
  if (!latest) return;

  await supabase
    .from("companies")
    .update({ last_contact_at: latest.activity_at })
    .eq("id", companyId)
    .eq("user_id", userId);
}
