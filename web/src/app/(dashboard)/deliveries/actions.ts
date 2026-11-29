"use server";

import { assertId, runAction } from "@/lib/actions/run";
import { api } from "@/lib/api/client";
import type { ActionResult } from "@/lib/api/errors";
import type { DeliveryDetail } from "@/lib/api/types";

/**
 * Manual retry (POST /v1/deliveries/{id}/retry). The API decides eligibility
 * (dead deliveries with an active endpoint) with one conditional update, so a
 * double click or two operators retrying at once results in exactly one
 * retry; the other gets 409. Nothing is enqueued here: the dispatcher picks
 * the delivery up from PostgreSQL.
 */
export async function retryDeliveryAction(id: string): Promise<ActionResult<DeliveryDetail>> {
  return runAction(() => api().retryDelivery(assertId(id)));
}
