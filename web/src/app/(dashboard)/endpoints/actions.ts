"use server";

// Every export of a "use server" file is a callable action, so only actions
// live here; parsing is in lib/endpoint-input.ts.

import { InvalidInputError, assertId, runAction } from "@/lib/actions/run";
import { api } from "@/lib/api/client";
import type { ActionResult } from "@/lib/api/errors";
import type { CreatedEndpoint, Endpoint, EndpointInput } from "@/lib/api/types";
import { type EndpointFormValues, parseEndpointValues } from "@/lib/endpoint-input";

function input(values: unknown): EndpointInput {
  const parsed = parseEndpointValues(values);
  if (!parsed.ok) throw new InvalidInputError(parsed.details);
  return parsed.input;
}

/** Creates an endpoint. The response includes the signing secret, shown once. */
export async function createEndpointAction(values: EndpointFormValues): Promise<ActionResult<CreatedEndpoint>> {
  return runAction(async () => api().createEndpoint(input(values)));
}

/** Updates URL, description and event types (enabled has its own action). */
export async function updateEndpointAction(id: string, values: EndpointFormValues): Promise<ActionResult<Endpoint>> {
  return runAction(async () => {
    const { url, description, event_types } = input(values);
    return api().updateEndpoint(assertId(id), { url, description, event_types });
  });
}

/** Disabling also cancels the endpoint's pending and scheduled deliveries (API). */
export async function setEndpointEnabledAction(id: string, enabled: boolean): Promise<ActionResult<Endpoint>> {
  return runAction(async () => api().updateEndpoint(assertId(id), { enabled: enabled === true }));
}

export async function deleteEndpointAction(id: string): Promise<ActionResult> {
  return runAction(async () => {
    await api().deleteEndpoint(assertId(id));
    return undefined;
  });
}

/**
 * Fetches the signing secret on explicit request. It travels only in this
 * action's response to the dialog that asked; no page data includes it and
 * the router is not refreshed.
 */
export async function revealSecretAction(id: string): Promise<ActionResult<{ secret: string }>> {
  return runAction(async () => ({ secret: await api().getEndpointSecret(assertId(id)) }), { refresh: false });
}
