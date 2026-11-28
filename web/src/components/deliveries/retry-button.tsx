"use client";

import { Loader2Icon, RotateCcwIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { retryDeliveryAction } from "@/app/(dashboard)/deliveries/actions";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { type SerializedApiError, describeApiError } from "@/lib/api/errors";

export function retryErrorMessage(e: SerializedApiError): string {
  switch (e.code) {
    case "delivery_not_retryable":
      return "This delivery can no longer be retried: it is not dead any more (it may already have been retried).";
    case "endpoint_inactive":
      return "The endpoint is disabled or deleted. Re-enable it before retrying.";
    case "conflict":
      return "The delivery changed while retrying. Check its status and try again.";
    default:
      return describeApiError(e);
  }
}

/**
 * Manual retry with confirmation. Rendered only when the API says the delivery
 * is retryable; the API still has the final word (409 is handled).
 */
export function RetryButton({ deliveryId, attemptCount }: { deliveryId: string; attemptCount: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  const retry = () =>
    start(async () => {
      const res = await retryDeliveryAction(deliveryId);
      setOpen(false);
      if (res.ok) {
        toast.success("Retry scheduled", { description: "The dispatcher hands it to a worker within a moment." });
        router.refresh(); // show the new state (pending, then the new attempt via polling)
        return;
      }
      toast.error(retryErrorMessage(res.error));
      router.refresh(); // show the current state
    });

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <RotateCcwIcon /> Retry delivery
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Retry this delivery?</AlertDialogTitle>
            <AlertDialogDescription>
              It gets exactly one more attempt (attempt {attemptCount + 1}), signed with the endpoint&apos;s current secret and
              the same <code className="font-mono">webhook-id</code>. If it fails, it goes back to dead. Earlier attempts stay in
              the history.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <Button onClick={retry} disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" />}
              Retry now
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
