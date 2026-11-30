import { readPostPresentationGoal } from "./postPresentationGoal.ts";

export type EmailResponseKind = "client_reply" | "broker_result";
export type RelationshipAction = "email" | "call" | "wait";

export interface HistoryEmail {
  id: string;
  contactId: string | null;
  contactName: string | null;
  subject: string;
  body: string;
  sentAt: string;
  outreachType: string | null;
  responseKind: EmailResponseKind | null;
  responseText: string | null;
  responseAt: string | null;
}

export interface HistoryActivity {
  contactId: string | null;
  contactName: string | null;
  activityType: string;
  subject: string | null;
  notes: string | null;
  occurredAt: string;
}

export interface HistoryCommitment {
  contactId: string | null;
  contactName: string | null;
  title: string;
  notes: string | null;
  dueAt: string;
  recordedAt: string | null;
}

export interface HistoryContactNote {
  contactId: string;
  contactName: string;
  notes: string;
}

export interface RelationshipHistory {
  companyNotes: string | null;
  contactNotes: HistoryContactNote[];
  emails: HistoryEmail[];
  activities: HistoryActivity[];
  commitments: HistoryCommitment[];
}

export interface RelationshipRecommendation {
  action: RelationshipAction;
  reason: string;
  callObjective: string | null;
  waitUntil: string | null;
}

const MONTHS: Record<string, number> = {
  january: 0,
  enero: 0,
  february: 1,
  febrero: 1,
  march: 2,
  marzo: 2,
  april: 3,
  abril: 3,
  may: 4,
  mayo: 4,
  june: 5,
  junio: 5,
  july: 6,
  julio: 6,
  august: 7,
  agosto: 7,
  september: 8,
  septiembre: 8,
  setiembre: 8,
  october: 9,
  octubre: 9,
  november: 10,
  noviembre: 10,
  december: 11,
  diciembre: 11,
};

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  domingo: 0,
  monday: 1,
  lunes: 1,
  tuesday: 2,
  martes: 2,
  wednesday: 3,
  miercoles: 3,
  thursday: 4,
  jueves: 4,
  friday: 5,
  viernes: 5,
  saturday: 6,
  sabado: 6,
};

const MONTH_LABELS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const CALL_REQUEST =
  /call me|please call|llame(?:me|nos)|llamame|puede llamarme|puedes llamarme|pidio que (?:lo |la |me |nos )?llam|me pidio que .{0,30}llam|asked (?:me |us )?to call|quedamos (?:en|para) llamar|call (?:me |us )?on|give me a call/;

const EMAIL_REQUEST =
  /send (?:me |us )?(?:the |this |that )?.{0,48}(?:info|information|details|rates|quote|presentation|documents|certificate|packet)|email me (?:the |this |that )?.{0,40}|please email|envi(?:a|e)(?:me|nos).{0,48}(?:informacion|datos|tarifas|cotizacion|presentacion|documentos|certificado)|mand(?:a|e)(?:me|nos).{0,48}(?:informacion|datos|tarifas|cotizacion|presentacion|documentos|certificado)|por correo (?:la |el |los |las )/;

const RECEPTION_EMAIL =
  /(?:correo|email|e-mail).{0,48}(?:recepcion|front desk|receptionist|recepcionista)|(?:recepcion|front desk|receptionist|recepcionista).{0,48}(?:correo|email|e-mail)|obtuv\w* .{0,30}(?:correo|email) por recepcion|solo .{0,48}(?:correo|email).{0,24}recepcion|email from reception|from the front desk/;

const QUOTE_INVITE =
  /any lanes i can quote|anything you'd like me to price|anything you would like me to price|anything i can (?:quote|price)|lanes i can (?:quote|price)|alguna (?:ruta|carga) que (?:te |le )?pueda cotizar|algo que (?:te |le )?pueda cotizar|puedo cotizar(?:te|le)?/;

const BROKER_RESULT =
  /llame\b.{0,48}no contest|no contesto|no contestaron|didn'?t answer|did not answer|no answer|no one answered|not answer|left a voicemail|voicemail|voice mail|buzon|deje un mensaje|left a message|no me atend|no pudo atender|could not reach|couldn't reach|unable to reach|no logre hablar|marc[e]\b.{0,20}y no|i called and/;

export function emptyRelationshipHistory(): RelationshipHistory {
  return {
    companyNotes: null,
    contactNotes: [],
    emails: [],
    activities: [],
    commitments: [],
  };
}

export function foldText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’‘]/g, "'");
}

export function isBrokerManagementResult(text: string): boolean {
  return BROKER_RESULT.test(foldText(text));
}

export function hasClientRequest(text: string): boolean {
  const folded = foldText(text);
  return CALL_REQUEST.test(folded) || EMAIL_REQUEST.test(folded);
}

export function effectiveResponseKind(
  kind: string | null,
  text: string | null,
): EmailResponseKind | null {
  if (kind !== "client_reply" && kind !== "broker_result") return null;
  if (kind === "broker_result") return "broker_result";
  if (text && isBrokerManagementResult(text) && !hasClientRequest(text)) {
    return "broker_result";
  }
  return "client_reply";
}

export function mentionsReceptionEmail(text: string): boolean {
  return RECEPTION_EMAIL.test(foldText(text));
}

export function commercialIntent(email: Pick<HistoryEmail, "subject" | "body">): string {
  const folded = foldText(`${email.subject}\n${email.body}`);
  if (QUOTE_INVITE.test(folded)) return "invite-lanes-to-quote";
  const questions = [...folded.matchAll(/([^?\n]{3,180})\?/g)];
  const closing = questions.length ? questions[questions.length - 1][1].trim() : "";
  if (closing) return `question:${normalizeAsk(closing)}`;
  const lane = folded.match(
    /\b([a-z][a-z]+(?: [a-z][a-z]+){0,3}) to ([a-z][a-z]+(?: [a-z][a-z]+){0,3})\b/,
  );
  if (lane && /quote|cotiz|rate|tarifa|price|offer|ofrec/.test(folded)) {
    return `offer:${lane[1]} to ${lane[2]}`;
  }
  return `note:${normalizeAsk(folded).slice(0, 80)}`;
}

export function isPresentationEmail(email: Pick<HistoryEmail, "subject" | "body" | "outreachType">): boolean {
  if (email.outreachType === "Post-Presentation Call Follow-up") return true;
  return /presentacion|presentation|presente (?:la|nuestra) empresa|introduced (?:our|the) company/.test(
    foldText(`${email.subject}\n${email.body}`),
  );
}

export function formatRecommendationDate(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "that date";
  return `${MONTH_LABELS[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

export function relationshipActionLabel(recommendation: RelationshipRecommendation): string {
  if (recommendation.action === "call") return "Make a call";
  if (recommendation.action === "wait" && recommendation.waitUntil) {
    return `Wait until ${formatRecommendationDate(recommendation.waitUntil)}`;
  }
  return "Send an email";
}

export function recommendRelationshipFollowUp(input: {
  history: RelationshipHistory;
  selectedContactId: string | null;
  selectedContactName: string | null;
  now: Date;
}): RelationshipRecommendation {
  const emails = emailsForContact(input.history.emails, input.selectedContactId);
  const ask = latestClientAsk(input);
  if (ask) return recommendationFromAsk(ask, input.selectedContactName, input.now);

  const reception = receptionRecommendation(input, emails);
  if (reception) return reception;

  const repeated = repeatedEmailRecommendation(input, emails);
  if (repeated) return repeated;

  const conversationAnchor = emails[1]?.sentAt ?? emails[0]?.sentAt ?? null;
  const conversation = latestLiveConversation(input, conversationAnchor);
  if (conversation && emails.length > 0) {
    const who = labelFor(conversation.contactName, input.selectedContactName);
    return {
      action: "email",
      reason: `${who} was reached by phone on ${formatRecommendationDate(conversation.occurredAt)}. The next email should follow that conversation or your goal.`,
      callObjective: null,
      waitUntil: null,
    };
  }

  if (emails.length === 0) {
    const who = input.selectedContactId ? "this contact" : "this company";
    return {
      action: "email",
      reason: `No sent email is on file for ${who}. Use your goal and the notes already saved, without inventing a reply or a lane.`,
      callObjective: null,
      waitUntil: null,
    };
  }

  return {
    action: "email",
    reason:
      "The recorded emails do not repeat the same unanswered question. A new email should resume something still open or take a different purpose the history supports.",
    callObjective: null,
    waitUntil: null,
  };
}

export function relationshipFollowUpPromptBlock(input: {
  goal: string | null;
  language: "en" | "es";
  hasLanes: boolean;
  guidance: string | null;
}): string {
  const address = readPostPresentationGoal(input.goal)?.address ?? null;
  const treatment =
    input.language === "es" && address === "tu"
      ? "The goal asks for tú. Use tú for every verb, pronoun, and possessive that refers to the contact."
      : input.language === "es" && address === "usted"
        ? "The goal asks for usted. Use usted throughout. Do not mix it with tú."
        : "When the goal does not choose tú or usted, keep the default treatment.";
  const lanes = input.hasLanes
    ? "Use only lanes that are already on file."
    : "No lane is on file. Do not invent an origin, a destination, or a lane.";

  return [
    "Relationship Follow-up draft rules:",
    "When a goal is written, that goal is the main instruction for the subject and the body. Follow it ahead of a generic check-in.",
    "Respect the selected language and tone.",
    treatment,
    lanes,
    "Do not invent a reply, a need, or an agreement.",
    "Do not repeat an offer or a closing question already sent with no recorded customer reply.",
    '"Any lanes I can quote?" and "Anything you\'d like me to price?" are the same commercial request.',
    "The new email must resume something still pending or take a different purpose that the history supports.",
    'A broker result, including "I called and they did not answer", is not a customer reply.',
    "Do not attribute to the selected contact something another contact said.",
    "The next-step recommendation is advisory. The broker chooses the action.",
    input.guidance?.trim()
      ? `Recorded history for this recommendation:\n${input.guidance.trim()}`
      : "No separate sent-email history was attached. Use only the CRM brief and do not invent replies.",
  ].join("\n");
}

export function describeRelationshipHistory(input: {
  history: RelationshipHistory;
  selectedContactId: string | null;
  recommendation: RelationshipRecommendation;
}): string {
  const emails = emailsForContact(input.history.emails, input.selectedContactId)
    .slice(0, 6)
    .map((email) => describeEmail(email, input.selectedContactId));
  const lines = [
    `Advisory next step: ${relationshipActionLabel(input.recommendation)}.`,
    input.recommendation.reason,
    input.recommendation.callObjective
      ? `If the broker calls, the objective is: ${input.recommendation.callObjective}`
      : "",
    emails.length
      ? `Sent emails in scope:\n${emails.map((line, index) => `${index + 1}. ${line}`).join("\n")}`
      : "Sent emails in scope: none.",
    "Replies from other contacts are omitted.",
  ];
  return lines.filter(Boolean).join("\n");
}

function describeEmail(email: HistoryEmail, selectedContactId: string | null): string {
  const who = email.contactId ? email.contactName ?? "selected contact" : "company, no specific contact";
  const kind = effectiveResponseKind(email.responseKind, email.responseText);
  let reply = "no recorded response";
  if (kind === "client_reply" && (!selectedContactId || email.contactId === selectedContactId)) {
    reply = `customer reply on ${formatRecommendationDate(email.responseAt ?? email.sentAt)}: ${clip(email.responseText)}`;
  } else if (kind === "client_reply") {
    reply = "a company-level reply is stored and is not attributed to the selected contact";
  } else if (kind === "broker_result") {
    reply = `broker result, not a customer reply: ${clip(email.responseText)}`;
  }
  return `${formatRecommendationDate(email.sentAt)}; ${who}; subject: ${email.subject}; ${reply}`;
}

function recommendationFromAsk(
  ask: ClientAsk,
  selectedContactName: string | null,
  now: Date,
): RelationshipRecommendation {
  const who = ask.contactName?.trim() || selectedContactName?.trim() || null;
  const subject = who ?? "The customer";
  if (ask.kind === "email") {
    return {
      action: "email",
      reason: `${subject} asked for information by email${ask.detail ? `: ${ask.detail}` : ""}. Send that.`,
      callObjective: null,
      waitUntil: null,
    };
  }
  if (ask.callAt && startOfUtcDay(ask.callAt) > startOfUtcDay(now)) {
    const when = formatRecommendationDate(ask.callAt);
    return {
      action: "wait",
      reason: `${subject} asked to be called on ${when}. Wait until that date.`,
      callObjective: `Call ${who ?? "them"} on ${when}, as they requested. Confirm what they want to cover. Do not invent a lane or an agreement.`,
      waitUntil: ask.callAt.toISOString(),
    };
  }
  if (ask.callAt) {
    const when = formatRecommendationDate(ask.callAt);
    return {
      action: "call",
      reason: `${subject} asked to be called on ${when}, and that date has arrived.`,
      callObjective: `Call ${who ?? "them"} as requested on ${when}. Confirm the point they asked about. Do not invent a lane or an agreement.`,
      waitUntil: null,
    };
  }
  return {
    action: "call",
    reason: `${subject} asked for a call and no date is recorded, so call now.`,
    callObjective: `Find out why ${who ?? "they"} asked for a call and what they need next. Do not invent a lane or an agreement.`,
    waitUntil: null,
  };
}

function receptionRecommendation(
  input: {
    history: RelationshipHistory;
    selectedContactId: string | null;
    selectedContactName: string | null;
    now: Date;
  },
  emails: HistoryEmail[],
): RelationshipRecommendation | null {
  if (!receptionApplies(input.history, input.selectedContactId, input.selectedContactName)) {
    return null;
  }
  const ordered = [...emails].sort((left, right) => timeValue(left.sentAt) - timeValue(right.sentAt));
  const presentationAt = ordered.findIndex((email) => isPresentationEmail(email));
  if (presentationAt < 0) return null;
  const followUp = ordered.slice(presentationAt + 1)[0];
  if (!followUp) return null;
  if (emails.some((email) => replyCounts(email, input.selectedContactId))) return null;
  if (latestLiveConversation(input, ordered[presentationAt].sentAt)) return null;
  const last = ordered[ordered.length - 1];
  const due = addUtcDays(last.sentAt, 21);
  const objective =
    "Find out whether this is the right person and whether they want to continue. The address came from reception, and the presentation and follow-up have no recorded reply.";
  if (due.getTime() > input.now.getTime()) {
    const when = formatRecommendationDate(due);
    return {
      action: "wait",
      reason: `The email came from reception, and the presentation and follow-up have no recorded reply. Call on ${when}, three weeks after the last email.`,
      callObjective: objective,
      waitUntil: due.toISOString(),
    };
  }
  return {
    action: "call",
    reason:
      "The email came from reception, and the presentation and follow-up have no recorded reply. Three weeks have passed since the last email, so call now.",
    callObjective: objective,
    waitUntil: null,
  };
}

function repeatedEmailRecommendation(
  input: {
    history: RelationshipHistory;
    selectedContactId: string | null;
    now: Date;
  },
  emails: HistoryEmail[],
): RelationshipRecommendation | null {
  const ordered = [...emails].sort((left, right) => timeValue(right.sentAt) - timeValue(left.sentAt));
  const latest = ordered[0];
  const previous = ordered[1];
  if (!latest || !previous) return null;
  if (commercialIntent(latest) !== commercialIntent(previous)) return null;
  if (ordered.some((email) => replyCounts(email, input.selectedContactId))) return null;
  if (latestLiveConversation(input, previous.sentAt)) return null;
  const unanswered = latestUnanswered(input, previous.sentAt);
  const objective = callObjectiveForIntent(commercialIntent(latest));
  const reason = unanswered
    ? "The last emails already made the same offer or asked the same question, a later call was not answered, and there is still no customer reply."
    : "The last emails already made the same offer or asked the same question, and there is no recorded reply.";
  return {
    action: "call",
    reason,
    callObjective: objective,
    waitUntil: null,
  };
}

function callObjectiveForIntent(intent: string): string {
  if (intent === "invite-lanes-to-quote") {
    return "Find out whether they have freight to price and who should receive a quote. The last emails already asked that.";
  }
  if (intent.startsWith("offer:")) {
    return `Find out what happened with ${intent.slice("offer:".length)}. The last emails already offered it and there is no recorded reply.`;
  }
  if (intent.startsWith("question:")) {
    return `Find out the answer to this question, which the last emails already asked: ${intent.slice("question:".length)}.`;
  }
  return "Find out whether they received the last emails and what they want to do next. Do not invent a lane or an agreement.";
}

interface ClientAsk {
  at: string | null;
  contactName: string | null;
  kind: "call" | "email";
  callAt: Date | null;
  detail: string | null;
}

function latestClientAsk(input: {
  history: RelationshipHistory;
  selectedContactId: string | null;
  selectedContactName: string | null;
  now: Date;
}): ClientAsk | null {
  const asks: ClientAsk[] = [];
  for (const email of input.history.emails) {
    if (!personMatch(email.contactId, input.selectedContactId)) continue;
    if (effectiveResponseKind(email.responseKind, email.responseText) !== "client_reply") continue;
    const text = email.responseText ?? "";
    const interpreted = interpretAsk(text, email.responseAt ?? email.sentAt);
    if (!interpreted) continue;
    asks.push({
      at: email.responseAt ?? email.sentAt,
      contactName: email.contactName,
      detail: clip(text),
      ...interpreted,
    });
  }
  for (const activity of input.history.activities) {
    if (!personMatch(activity.contactId, input.selectedContactId)) continue;
    const text = `${activity.subject ?? ""}\n${activity.notes ?? ""}`;
    if (isBrokerManagementResult(text) && !hasClientRequest(text)) continue;
    const interpreted = interpretAsk(text, activity.occurredAt);
    if (!interpreted) continue;
    asks.push({
      at: activity.occurredAt,
      contactName: activity.contactName,
      detail: clip(activity.notes || activity.subject),
      ...interpreted,
    });
  }
  for (const commitment of input.history.commitments) {
    if (!personMatch(commitment.contactId, input.selectedContactId)) continue;
    const text = `${commitment.title}\n${commitment.notes ?? ""}`;
    const interpreted = interpretAsk(text, commitment.recordedAt ?? commitment.dueAt);
    if (!interpreted) continue;
    const callAt = interpreted.callAt ?? (interpreted.kind === "call" ? parseDate(commitment.dueAt) : null);
    asks.push({
      at: commitment.recordedAt ?? commitment.dueAt,
      contactName: commitment.contactName,
      kind: interpreted.kind,
      callAt: interpreted.kind === "call" ? callAt : null,
      detail: clip(commitment.notes || commitment.title),
    });
  }
  for (const note of notesInScope(input)) {
    const interpreted = interpretAsk(note.notes, note.at ?? input.now.toISOString());
    if (!interpreted) continue;
    asks.push({
      at: note.at,
      contactName: note.contactName,
      detail: clip(note.notes),
      ...interpreted,
    });
  }
  const dated = asks
    .filter((ask) => ask.at)
    .sort((left, right) => timeValue(right.at) - timeValue(left.at));
  if (dated.length > 0) return dated[0];
  return asks[0] ?? null;
}

function notesInScope(input: {
  history: RelationshipHistory;
  selectedContactId: string | null;
  selectedContactName: string | null;
}): Array<{ notes: string; contactName: string | null; at: string | null }> {
  const notes: Array<{ notes: string; contactName: string | null; at: string | null }> = [];
  if (input.selectedContactId) {
    const contact = input.history.contactNotes.find(
      (item) => item.contactId === input.selectedContactId,
    );
    if (contact?.notes.trim()) {
      notes.push({ notes: contact.notes, contactName: contact.contactName, at: null });
    }
    if (
      input.history.companyNotes &&
      input.selectedContactName &&
      foldText(input.history.companyNotes).includes(foldText(input.selectedContactName))
    ) {
      notes.push({
        notes: input.history.companyNotes,
        contactName: input.selectedContactName,
        at: null,
      });
    }
    return notes;
  }
  if (input.history.companyNotes?.trim()) {
    notes.push({ notes: input.history.companyNotes, contactName: null, at: null });
  }
  for (const contact of input.history.contactNotes) {
    if (contact.notes.trim()) {
      notes.push({ notes: contact.notes, contactName: contact.contactName, at: null });
    }
  }
  return notes;
}

function interpretAsk(
  text: string,
  referenceIso: string,
): { kind: "call" | "email"; callAt: Date | null } | null {
  const folded = foldText(text);
  const call = CALL_REQUEST.test(folded);
  const email = EMAIL_REQUEST.test(folded);
  if (!call && !email) return null;
  if (call) {
    const callAt = parseRequestedCallDate(text, parseDate(referenceIso) ?? new Date());
    if (callAt) return { kind: "call", callAt };
  }
  if (email) return { kind: "email", callAt: null };
  if (call) return { kind: "call", callAt: null };
  return null;
}

export function parseRequestedCallDate(text: string, reference: Date): Date | null {
  const folded = foldText(text);
  const iso = folded.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return utcDate(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const numeric = folded.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/);
  if (numeric) {
    const first = Number(numeric[1]);
    const second = Number(numeric[2]);
    const year = Number(numeric[3]);
    const dayFirst = first > 12 || (second <= 12 && /(?:de|el|llam)/.test(folded) && !/\bcall\b|\bon\b/.test(folded));
    const day = dayFirst ? first : second;
    const month = (dayFirst ? second : first) - 1;
    return utcDate(year, month, day);
  }
  const monthPattern = Object.keys(MONTHS).join("|");
  const dayFirst = folded.match(new RegExp(`\\b(\\d{1,2})\\s+de\\s+(${monthPattern})(?:\\s+de\\s+(20\\d{2}))?\\b`));
  if (dayFirst) {
    const day = Number(dayFirst[1]);
    const month = MONTHS[dayFirst[2]];
    const year = dayFirst[3] ? Number(dayFirst[3]) : inferYear(reference, month, day);
    return utcDate(year, month, day);
  }
  const monthName = folded.match(new RegExp(`\\b(${monthPattern})\\s+(\\d{1,2})(?:\\s*,?\\s*(20\\d{2}))?\\b`));
  if (monthName) {
    const month = MONTHS[monthName[1]];
    const day = Number(monthName[2]);
    const year = monthName[3] ? Number(monthName[3]) : inferYear(reference, month, day);
    return utcDate(year, month, day);
  }
  const weekdayPattern = Object.keys(WEEKDAYS).join("|");
  const weekday = folded.match(new RegExp(`\\b(?:(next|proximo)\\s+)?(${weekdayPattern})\\b`));
  if (!weekday) return null;
  return upcomingWeekday(reference, WEEKDAYS[weekday[2]], Boolean(weekday[1]));
}

function receptionApplies(
  history: RelationshipHistory,
  selectedContactId: string | null,
  selectedContactName: string | null,
): boolean {
  const texts: string[] = [];
  if (history.companyNotes) texts.push(history.companyNotes);
  for (const contact of history.contactNotes) {
    if (selectedContactId && contact.contactId !== selectedContactId) continue;
    texts.push(contact.notes);
  }
  for (const activity of history.activities) {
    if (selectedContactId && activity.contactId && activity.contactId !== selectedContactId) continue;
    texts.push(`${activity.subject ?? ""}\n${activity.notes ?? ""}`);
  }
  if (
    selectedContactId &&
    history.companyNotes &&
    namesOnlyAnotherContact(history, selectedContactId, selectedContactName)
  ) {
    return texts.filter((text) => text !== history.companyNotes).some(mentionsReceptionEmail);
  }
  return texts.some(mentionsReceptionEmail);
}

function namesOnlyAnotherContact(
  history: RelationshipHistory,
  selectedContactId: string | null,
  selectedContactName: string | null,
): boolean {
  if (!history.companyNotes || !selectedContactName) return false;
  const folded = foldText(history.companyNotes);
  if (folded.includes(foldText(selectedContactName))) return false;
  return history.contactNotes.some(
    (contact) =>
      contact.contactId !== selectedContactId &&
      contact.contactName &&
      folded.includes(foldText(contact.contactName)),
  );
}

function emailsForContact(emails: HistoryEmail[], selectedContactId: string | null): HistoryEmail[] {
  const scoped = selectedContactId
    ? emails.filter((email) => email.contactId === selectedContactId || !email.contactId)
    : emails;
  return [...scoped].sort((left, right) => timeValue(right.sentAt) - timeValue(left.sentAt));
}

function personMatch(contactId: string | null, selectedContactId: string | null): boolean {
  if (!selectedContactId) return true;
  return contactId === selectedContactId;
}

function replyCounts(email: HistoryEmail, selectedContactId: string | null): boolean {
  if (effectiveResponseKind(email.responseKind, email.responseText) !== "client_reply") return false;
  if (!selectedContactId) return true;
  return email.contactId === selectedContactId;
}

function latestLiveConversation(
  input: { history: RelationshipHistory; selectedContactId: string | null },
  afterIso: string | null,
): HistoryActivity | null {
  const after = afterIso ? timeValue(afterIso) : 0;
  const matches = input.history.activities
    .filter((activity) => conversationCounts(activity, input.selectedContactId))
    .filter((activity) => timeValue(activity.occurredAt) >= after)
    .sort((left, right) => timeValue(right.occurredAt) - timeValue(left.occurredAt));
  return matches[0] ?? null;
}

function latestUnanswered(
  input: { history: RelationshipHistory; selectedContactId: string | null },
  afterIso: string,
): HistoryActivity | null {
  const after = timeValue(afterIso);
  const matches = input.history.activities
    .filter((activity) => personMatch(activity.contactId, input.selectedContactId))
    .filter((activity) => isUnanswered(activity) && timeValue(activity.occurredAt) >= after)
    .sort((left, right) => timeValue(right.occurredAt) - timeValue(left.occurredAt));
  return matches[0] ?? null;
}

function conversationCounts(activity: HistoryActivity, selectedContactId: string | null): boolean {
  if (!isLiveConversation(activity)) return false;
  if (!selectedContactId) return true;
  return activity.contactId === selectedContactId;
}

function isLiveConversation(activity: HistoryActivity): boolean {
  if (isUnanswered(activity)) return false;
  return ["call", "meeting", "visit", "follow_up_rescheduled_contact"].includes(activity.activityType);
}

function isUnanswered(activity: HistoryActivity): boolean {
  if (activity.activityType === "follow_up_no_response") return true;
  const text = `${activity.subject ?? ""}\n${activity.notes ?? ""}`;
  return isBrokerManagementResult(text) && !hasClientRequest(text);
}

function labelFor(contactName: string | null, selectedContactName: string | null): string {
  return contactName?.trim() || selectedContactName?.trim() || "A recorded call";
}

function normalizeAsk(text: string): string {
  return foldText(text)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(?:please|por favor|hi|hello|hola|thanks|thank you|gracias)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function clip(value: string | null | undefined): string | null {
  const clean = (value ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return null;
  if (clean.length <= 140) return clean;
  return `${clean.slice(0, 137)}...`;
}

function timeValue(value: string | null | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfUtcDay(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function addUtcDays(iso: string, days: number): Date {
  const date = new Date(iso);
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function inferYear(reference: Date, month: number, day: number): number {
  const year = reference.getUTCFullYear();
  const candidate = utcDate(year, month, day);
  if (!candidate) return year;
  if (candidate.getTime() + 24 * 60 * 60 * 1000 < startOfUtcDay(reference)) return year + 1;
  return year;
}

function upcomingWeekday(reference: Date, weekday: number, forceNextWeek: boolean): Date {
  const base = new Date(startOfUtcDay(reference));
  let delta = (weekday - base.getUTCDay() + 7) % 7;
  if (forceNextWeek && delta === 0) delta = 7;
  base.setUTCDate(base.getUTCDate() + delta);
  return base;
}

function utcDate(year: number, month: number, day: number): Date | null {
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}
