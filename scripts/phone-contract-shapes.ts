/** INF-136 #7: a protocol version is usable only while the native reader can decode its responses. */
type Schema = {
  type?: string;
  const?: unknown;
  items?: Schema;
  properties?: Record<string, Schema>;
  required?: string[];
  anyOf?: Schema[];
  oneOf?: Schema[];
};
type ReaderContract = {
  requests: Record<string, { response: Schema }>;
  pushes: Record<string, { payload: Schema }>;
};

export function assertPhoneReaderShapes(contract: ReaderContract): void {
  const cards = { id: "string", title: "string", author: "string", body: "string", actions: "array" };
  const feed = { kind: "string", text: "string", at: "number" };
  const requireRows = (name: string, schema: Schema | undefined, fields: Record<string, string>) => {
    if (schema?.type !== "array" || schema.items?.type !== "object")
      throw new Error(`${name} must return an array of objects for the phone`);
    const row = schema.items;
    for (const [field, type] of Object.entries(fields)) {
      if (!row.required?.includes(field) || row.properties?.[field]?.type !== type)
        throw new Error(`${name} must require ${field}: ${type} for the phone decoder`);
    }
  };
  requireRows("miko:cards:list", contract.requests["miko:cards:list"]?.response, cards);
  requireRows("miko:feed:recent", contract.requests["miko:feed:recent"]?.response, feed);
  requireRows("miko:cards", contract.pushes["miko:cards"]?.payload, cards);

  // INF-64 piece 5: every required native field is guarded at the published boundary.
  const object = (schema: Schema | undefined): Schema | undefined =>
    schema?.type === "object" ? schema : schema?.anyOf?.find((part) => part.type === "object");
  const requireFields = (name: string, schema: Schema | undefined, fields: Record<string, string>) => {
    const row = object(schema);
    for (const [field, type] of Object.entries(fields)) {
      if (!row?.required?.includes(field) || row.properties?.[field]?.type !== type)
        throw new Error(`${name} must require ${field}: ${type} for the phone decoder`);
    }
  };
  const task = { id: "string", key: "string", projectId: "string", kind: "string", title: "string", status: "string", createdAt: "number", blockedBy: "array" };
  for (const [name, schema] of [
    ["miko:tasks:board", contract.requests["miko:tasks:board"]?.response],
    ["miko:tasks", contract.pushes["miko:tasks"]?.payload],
  ] as const) {
    requireFields(name, schema, { seq: "number", tasks: "array", projects: "array" });
    requireRows(name, schema?.properties?.tasks, task);
    requireRows(`${name} projects`, schema?.properties?.projects, { id: "string", name: "string" });
  }
  // INF-1854: the phone folds a board delta onto the board it holds rather than re-reading the whole board.
  const delta = contract.pushes["miko:tasks:delta"]?.payload;
  requireFields("miko:tasks:delta", delta, { baseSeq: "number", seq: "number", upserts: "array", removed: "array", projects: "array", links: "object" });
  requireRows("miko:tasks:delta upserts", delta?.properties?.upserts, task);
  requireRows("miko:tasks:delta projects", delta?.properties?.projects, { id: "string", name: "string" });
  for (const side of ["added", "removed"]) {
    requireRows(`miko:tasks:delta links ${side}`, delta?.properties?.links?.properties?.[side], { fromId: "string", toId: "string", type: "string" });
  }
  requireRows("miko:tasks:search", contract.requests["miko:tasks:search"]?.response, task);
  const asks = contract.requests["miko:tasks:asks"]?.response;
  requireFields("miko:tasks:asks", asks, { seq: "number", asks: "array", tasks: "array", releases: "object" });
  requireRows("miko:tasks:asks asks", asks?.properties?.asks, { id: "string", at: "number", words: "string", taskIds: "array" });
  requireRows("miko:tasks:asks tasks", asks?.properties?.tasks, task);
  const detail = contract.requests["miko:tasks:detail"]?.response;
  requireFields("miko:tasks:detail", detail, task);
  requireRows("task events", detail?.properties?.events, { id: "number", at: "number", actor: "string", kind: "string", text: "string" });
  // INF-82: the character follows the first mate's real busy event, never task or socket traffic.
  const event = contract.pushes["miko:event"]?.payload;
  const busy = (event?.anyOf ?? event?.oneOf)?.find((part) => part.properties?.type?.const === "firstmate_state");
  requireFields("firstmate_state", busy, { busy: "boolean" });
  requireFields("miko:conversation:state", contract.requests["miko:conversation:state"]?.response, { busy: "boolean" });
  const firstRun = object(contract.requests["miko:app:first-run"]?.response);
  requireFields("miko:app:first-run", firstRun, { gateOpen: "boolean" });
  const nullableNumber = (schema: Schema | undefined) =>
    schema?.anyOf?.some((part) => part.type === "number") && schema.anyOf.some((part) => part.type === "null");
  if (!firstRun?.required?.includes("firstTurnAt") || !nullableNumber(firstRun.properties?.firstTurnAt))
    throw new Error("miko:app:first-run must require firstTurnAt: number | null for the phone decoder");
  if (firstRun.properties?.greetingState?.type !== "string")
    throw new Error("miko:app:first-run must expose greetingState: string for the phone decoder");
  requireRows("miko:computers:presence", contract.requests["miko:computers:presence"]?.response, { id: "string", name: "string" });
  requireRows("miko:computers:presence push", contract.pushes["miko:computers:presence"]?.payload, { id: "string", name: "string" });
  const last = object(contract.requests["miko:conversation:last-turn"]?.response);
  requireFields("last turn", last, { you: "string" });
  requireFields("last reply", last?.properties?.reply, { text: "string" });
  // INF-6366: the phone's strip and Conversation read the computer's paged conversation.
  const page = contract.requests["miko:conversation:thread"]?.response;
  requireFields("miko:conversation:thread", page, { rounds: "array", more: "boolean" });
  const round = page?.properties?.rounds?.items;
  for (const variant of round?.anyOf ?? round?.oneOf ?? [round]) {
    requireFields("conversation round", variant, { id: "string", at: "number", kind: "string" });
    if (variant?.properties?.card)
      requireFields("conversation card", variant.properties.card, { id: "string", title: "string", presentation: "string" });
  }
  // The answer is the whole transcript, or, to a read naming the revision it holds, that it still stands or the
  // lines from the first one that moved.
  const crewAnswers = contract.requests["miko:tasks:crewmate"]?.response;
  const crew =
    crewAnswers?.anyOf?.find((part) => part.properties?.lines && !part.properties?.from) ?? object(crewAnswers);
  requireFields("crewmate", crew, { taskId: "string", earlier: "integer", lines: "array", revision: "string" });
  const held = crewAnswers?.anyOf?.find((part) => part.properties?.unchanged);
  requireFields("crewmate held", held, { revision: "string", unchanged: "boolean" });
  const tail = crewAnswers?.anyOf?.find((part) => part.properties?.from);
  requireFields("crewmate tail", tail, {
    taskId: "string",
    base: "string",
    earlier: "integer",
    from: "integer",
    lines: "array",
    revision: "string",
  });
  for (const answer of [crew, tail]) {
    const line = answer?.properties?.lines?.items;
    for (const variant of line?.anyOf ?? line?.oneOf ?? [line]) requireFields("crew line", variant, { id: "string", kind: "string" });
  }
  requireFields("live crewmate", contract.requests["miko:tasks:crewmate:live"]?.response, { text: "string" });
  requireFields("crew result", contract.requests["miko:tasks:crewmate:result"]?.response, { text: "string", cut: "integer" });
  // INF-1109: the phone's approval names each requested secret by its label, environment, reference and version.
  const approvals = contract.requests["miko:secrets:approvals"]?.response;
  requireFields("miko:secrets:approvals", approvals, { availability: "string", offered: "boolean", waiting: "array" });
  const use = { request: "string", digest: "string", expires: "number", reason: "string", recipient: "string", secrets: "array", facts: "array" };
  requireRows("waiting uses", approvals?.properties?.waiting, use);
  requireRows("requested secrets", approvals?.properties?.waiting?.items?.properties?.secrets, { ref: "string", label: "string", version: "number", environment: "string" });
  requireRows("use facts", approvals?.properties?.waiting?.items?.properties?.facts, { name: "string", value: "string" });
}
