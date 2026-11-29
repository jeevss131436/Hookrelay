"use client";

import { KeyRoundIcon, Loader2Icon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { deleteEndpointAction, revealSecretAction, setEndpointEnabledAction } from "@/app/(dashboard)/endpoints/actions";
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { describeApiError } from "@/lib/api/errors";

import { SecretDisplay } from "./secret-display";

/**
 * Enable/disable switch. Disabling asks first, because the API cancels the
 * endpoint's pending and scheduled deliveries (re-enabling does not bring
 * them back). Enabling applies immediately.
 */
export function EnableToggle({ endpointId, enabled }: { endpointId: string; enabled: boolean }) {
  const router = useRouter();
  const uid = useId();
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();

  const apply = (next: boolean) =>
    start(async () => {
      const res = await setEndpointEnabledAction(endpointId, next);
      if (res.ok) {
        toast.success(next ? "Endpoint enabled" : "Endpoint disabled");
        router.refresh();
      } else toast.error(describeApiError(res.error));
      setConfirming(false);
    });

  return (
    <>
      <div className="flex items-center gap-2">
        <Switch
          id={uid}
          checked={enabled}
          disabled={pending}
          onCheckedChange={(next) => (next ? apply(true) : setConfirming(true))}
        />
        <Label htmlFor={uid} className="font-normal">
          {enabled ? "Enabled" : "Disabled"}
        </Label>
      </div>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disable this endpoint?</AlertDialogTitle>
            <AlertDialogDescription>
              New events stop being sent to it, and its pending and scheduled deliveries are cancelled. Re-enabling later does
              not restore cancelled deliveries.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Keep enabled</AlertDialogCancel>
            <Button variant="destructive" disabled={pending} onClick={() => apply(false)}>
              {pending && <Loader2Icon className="animate-spin" />}
              Disable endpoint
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/**
 * "Reveal signing secret": explicit confirm, then the secret is fetched by a
 * server action and held in this component's state only, for 60 s at most,
 * and wiped when the dialog closes.
 */
export function RevealSecretButton({ endpointId }: { endpointId: string }) {
  const [step, setStep] = useState<"closed" | "confirm" | "shown">("closed");
  const [secret, setSecret] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const close = useCallback(() => {
    setSecret(null);
    setStep("closed");
  }, []);

  const reveal = () =>
    start(async () => {
      const res = await revealSecretAction(endpointId);
      if (!res.ok) {
        toast.error(describeApiError(res.error));
        close();
        return;
      }
      setSecret(res.data.secret);
      setStep("shown");
    });

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setStep("confirm")}>
        <KeyRoundIcon /> Signing secret
      </Button>
      <Dialog open={step !== "closed"} onOpenChange={(o) => (o ? null : close())}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Signing secret</DialogTitle>
            <DialogDescription>
              Receivers use this secret to verify the <code className="font-mono">webhook-signature</code> header. Anyone who has
              it can forge deliveries to this endpoint.
            </DialogDescription>
          </DialogHeader>
          {step === "shown" && secret ? (
            <SecretDisplay secret={secret} onExpire={close} />
          ) : (
            <p className="rounded-md border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
              The secret is hidden. Reveal it only on a trusted screen.
            </p>
          )}
          <DialogFooter>
            {step === "shown" ? (
              <Button onClick={close}>Hide and close</Button>
            ) : (
              <>
                <Button variant="outline" onClick={close} disabled={pending}>
                  Cancel
                </Button>
                <Button onClick={reveal} disabled={pending}>
                  {pending && <Loader2Icon className="animate-spin" />}
                  Reveal secret
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Delete with a confirmation that spells out the consequences. */
export function DeleteEndpointButton({ endpointId, url }: { endpointId: string; url: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  const remove = () =>
    start(async () => {
      const res = await deleteEndpointAction(endpointId);
      if (!res.ok) {
        toast.error(describeApiError(res.error));
        return;
      }
      toast.success("Endpoint deleted");
      setOpen(false);
      router.push("/endpoints");
    });

  return (
    <>
      <Button variant="destructive" size="sm" onClick={() => setOpen(true)}>
        <Trash2Icon /> Delete
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this endpoint?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="mb-2 block break-all font-mono text-xs text-foreground">{url}</span>
              It stops receiving events immediately and its pending and scheduled deliveries are cancelled. Its delivery history
              is kept. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={pending} onClick={remove}>
              {pending && <Loader2Icon className="animate-spin" />}
              Delete endpoint
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
