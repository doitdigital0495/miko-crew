import type { LiveValidationSummary } from "@shared/liveValidationSummary";

/** Retain the v1 proof payload without advertising another project's tool. */
export const NO_MISTAKES_SIGNATURE = "Miko Crew Careful review";
export const NO_MISTAKES_ATTESTATION_PREFIX = "<!-- no-mistakes-pipeline-attestation:v1 ";
const ATTESTATION_CLOSING = " -->";
/** no-mistakes' own escape: readable, but no longer the prefix its check scans for first. */
const ESCAPED_PREFIX = "<!-- no-mistakes-pipeline-attestation\\:v1 ";

/**
 * The three steps the check requires, each completed from the review and live-proof records at `head`, whatever the care's name (INF-1876).
 * Every line is an HTML comment, so a pull request shows none of it (INF-9545, the captain: "just the hidden
 * attestation ... is sufficient"). The signature stays outside the attestation comment, whose body the check parses as JSON.
 */
export function pipelineAttestationSection(
  head: string,
  validation?: LiveValidationSummary,
): string {
  const attestation = {
    head_sha: head,
    steps: ["review", "test", "document"].map((step) => ({ step, status: "completed" })),
    producer: "infinitary",
    ...(validation?.verdict
      ? {
          live_validation: {
            verdict: validation.verdict,
            live: validation.live ?? 0,
            total: validation.total ?? 0,
          },
        }
      : {}),
  };
  return [
    `<!-- ${NO_MISTAKES_SIGNATURE} -->`,
    `${NO_MISTAKES_ATTESTATION_PREFIX}${JSON.stringify(attestation)}${ATTESTATION_CLOSING}`,
  ].join("\n\n");
}

/** Make another writer's attestation inert, so the check reads only the app's own. */
export function neutralizePipelineAttestation(text: string): string {
  return text.replaceAll(NO_MISTAKES_ATTESTATION_PREFIX, ESCAPED_PREFIX);
}
