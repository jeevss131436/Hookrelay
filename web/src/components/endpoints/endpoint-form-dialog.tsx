"use client";

import { Loader2Icon, PlusIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { createEndpointAction, updateEndpointAction } from "@/app/(dashboard)/endpoints/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { describeApiError } from "@/lib/api/errors";
import type { CreatedEndpoint, Endpoint } from "@/lib/api/types";
import type { EndpointFormValues } from "@/lib/endpoint-input";

import { SecretDisplay } from "./secret-display";

type Props = { mode: "create" } | { mode: "edit"; endpoint: Endpoint };

function initialValues(props: Props): EndpointFormValues {
  if (props.mode === "edit") {
    const e = props.endpoint;
    return { url: e.url, description: e.description, eventTypes: e.event_types.join(", "), enabled: e.enabled };
  }
  return { url: "", description: "", eventTypes: "", enabled: true };
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-xs text-status-dead">
      {message}
    </p>
  );
}

/**
 * Create / edit an endpoint. After creating, the dialog switches to showing
 * the new signing secret once; closing the dialog discards it.
 */
export function EndpointFormDialog(props: Props) {
  const router = useRouter();
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<EndpointFormValues>(() => initialValues(props));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedEndpoint | null>(null);
  const [pending, start] = useTransition();

  const reset = () => {
    setValues(initialValues(props));
    setErrors({});
    setFormError(null);
    setCreated(null); // discard the secret
  };

  const onOpenChange = (next: boolean) => {
    if (next) reset();
    else if (created) {
      setCreated(null);
      router.push(`/endpoints/${created.id}`);
    }
    setOpen(next);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});
    setFormError(null);
    start(async () => {
      const res = props.mode === "create" ? await createEndpointAction(values) : await updateEndpointAction(props.endpoint.id, values);
      if (!res.ok) {
        if (res.error.details) setErrors(res.error.details);
        setFormError(res.error.details ? "Fix the highlighted fields." : describeApiError(res.error));
        return;
      }
      if (props.mode === "create") {
        toast.success("Endpoint created");
        setCreated(res.data as CreatedEndpoint);
      } else {
        toast.success("Endpoint updated");
        setOpen(false);
        router.refresh();
      }
    });
  };

  const set = <K extends keyof EndpointFormValues>(k: K, v: EndpointFormValues[K]) => setValues((s) => ({ ...s, [k]: v }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant={props.mode === "create" ? "default" : "outline"} size="sm" />}>
        {props.mode === "create" ? (
          <>
            <PlusIcon /> New endpoint
          </>
        ) : (
          "Edit"
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle>Endpoint created</DialogTitle>
              <DialogDescription>
                Copy the signing secret now. Your receiver uses it to verify the <code className="font-mono">webhook-signature</code>{" "}
                header. You can reveal it again later from the endpoint page.
              </DialogDescription>
            </DialogHeader>
            <SecretDisplay secret={created.secret} onExpire={() => onOpenChange(false)} />
            <DialogFooter>
              <Button onClick={() => onOpenChange(false)}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} noValidate className="space-y-4">
            <DialogHeader>
              <DialogTitle>{props.mode === "create" ? "New endpoint" : "Edit endpoint"}</DialogTitle>
              <DialogDescription>
                {props.mode === "create"
                  ? "HookRelay signs every delivery to this URL. The URL must be publicly reachable."
                  : "Changes apply to deliveries attempted from now on."}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2">
              <Label htmlFor={`${uid}-url`}>URL</Label>
              <Input
                id={`${uid}-url`}
                value={values.url}
                onChange={(e) => set("url", e.target.value)}
                placeholder="https://example.com/webhooks"
                className="font-mono text-xs"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={errors.url ? true : undefined}
                aria-describedby={errors.url ? `${uid}-url-err` : undefined}
                required
              />
              <FieldError id={`${uid}-url-err`} message={errors.url} />
            </div>

            <div className="space-y-2">
              <Label htmlFor={`${uid}-desc`}>
                Description <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id={`${uid}-desc`}
                value={values.description}
                onChange={(e) => set("description", e.target.value)}
                maxLength={1024}
                aria-invalid={errors.description ? true : undefined}
              />
              <FieldError id={`${uid}-desc-err`} message={errors.description} />
            </div>

            <div className="space-y-2">
              <Label htmlFor={`${uid}-types`}>
                Event types <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Textarea
                id={`${uid}-types`}
                value={values.eventTypes}
                onChange={(e) => set("eventTypes", e.target.value)}
                placeholder="order.paid, order.refunded"
                rows={2}
                className="font-mono text-xs"
                spellCheck={false}
                aria-invalid={errors.event_types ? true : undefined}
                aria-describedby={`${uid}-types-help`}
              />
              <p id={`${uid}-types-help`} className="text-xs text-muted-foreground">
                Comma or newline separated. Leave empty to receive every event type.
              </p>
              <FieldError id={`${uid}-types-err`} message={errors.event_types} />
            </div>

            {props.mode === "create" && (
              <div className="flex items-center justify-between rounded-md border px-3 py-2">
                <Label htmlFor={`${uid}-enabled`} className="font-normal">
                  Enabled
                </Label>
                <Switch id={`${uid}-enabled`} checked={values.enabled} onCheckedChange={(v) => set("enabled", v)} />
              </div>
            )}

            {formError && (
              <p role="alert" className="text-sm text-status-dead">
                {formError}
              </p>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2Icon className="animate-spin" />}
                {props.mode === "create" ? "Create endpoint" : "Save changes"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
