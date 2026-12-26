import type {
  CustomApiAddress,
  CustomApiConnectInput,
  CustomApiConnectResult,
  CustomApiReview,
  CustomApiView,
  CustomCapabilityProfile,
  CustomNetworkMode,
} from "@shared/customApi";

/** The calls the form makes. This Mac's client is the default; a computer's forwards there. */
export type CustomApiClient = {
  profiles: () => Promise<CustomCapabilityProfile[]>;
  address: (baseUrl: string) => Promise<CustomApiAddress>;
  connect: (input: CustomApiConnectInput) => Promise<CustomApiConnectResult>;
  check: (draftId: string, modelId: string) => Promise<CustomApiView>;
  save: (draftId: string, paused: boolean) => Promise<CustomApiView>;
  cancel: (draftId: string) => Promise<unknown>;
  review: (baseUrl: string, mode: CustomNetworkMode, pem?: string) => Promise<CustomApiReview>;
};

export const hereClient: CustomApiClient = {
  profiles: () => window.mikocrew.accounts.custom.profiles(),
  address: (baseUrl) => window.mikocrew.accounts.custom.address(baseUrl),
  connect: (input) => window.mikocrew.accounts.custom.connect(input),
  check: (draftId, modelId) => window.mikocrew.accounts.custom.check(draftId, modelId),
  save: (draftId, paused) => window.mikocrew.accounts.custom.save(draftId, paused),
  cancel: (draftId) => window.mikocrew.accounts.custom.cancel(draftId),
  review: (baseUrl, mode, pem) => window.mikocrew.accounts.custom.review(baseUrl, mode, pem),
};

/** The calls the form makes on a computer that runs work: they ask it there, through the home. */
export function deviceCustomClient(deviceId: string): CustomApiClient {
  const custom = window.mikocrew.accounts.custom;
  return {
    profiles: () => custom.profiles(deviceId),
    address: (baseUrl) => custom.address(baseUrl, deviceId),
    connect: (input) => custom.connect(input, deviceId),
    check: (draftId, modelId) => custom.check(draftId, modelId, deviceId),
    save: (draftId, paused) => custom.save(draftId, paused, deviceId),
    cancel: (draftId) => custom.cancel(draftId, deviceId),
    review: (baseUrl, mode, pem) => custom.review(baseUrl, mode, pem, deviceId),
  };
}
