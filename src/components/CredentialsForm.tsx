"use client";

import { useActionState } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";
import SubmitButton from "./SubmitButton";
import {
  clearGoogleKeysAction,
  clearPixazoKeyAction,
  saveGoogleKeysAction,
  savePixazoKeyAction,
} from "@/app/actions";
import { initialFormState } from "@/lib/form-types";

export default function CredentialsForm({
  kind,
  savedClientId = "",
  hasSavedSecret = false,
  hasSavedKey = false,
}: {
  kind: "google" | "pixazo";
  savedClientId?: string;
  hasSavedSecret?: boolean;
  hasSavedKey?: boolean;
}) {
  const [googleState, googleAction] = useActionState(
    saveGoogleKeysAction,
    initialFormState,
  );
  const [pixazoState, pixazoAction] = useActionState(
    savePixazoKeyAction,
    initialFormState,
  );
  const state = kind === "google" ? googleState : pixazoState;

  return (
    <div className="mt-4">
      <form action={kind === "google" ? googleAction : pixazoAction} className="space-y-3">
        {kind === "google" ? (
          <>
            <div>
              <label className="field-label" htmlFor="google-client-id">
                OAuth Client ID
              </label>
              <input
                id="google-client-id"
                name="clientId"
                className="input text-[12px]"
                defaultValue={savedClientId}
                placeholder="123456-abc.apps.googleusercontent.com"
                autoComplete="off"
                spellCheck={false}
                required
              />
            </div>
            <div>
              <label className="field-label" htmlFor="google-client-secret">
                OAuth Client Secret
              </label>
              <input
                id="google-client-secret"
                name="clientSecret"
                type="password"
                className="input text-[12px]"
                placeholder={
                  hasSavedSecret
                    ? "Saved · leave blank to keep the current secret"
                    : "GOCSPX-…"
                }
                autoComplete="off"
                required={!hasSavedSecret}
              />
            </div>
          </>
        ) : (
          <div>
            <label className="field-label" htmlFor="pixazo-api-key">
              Pixazo subscription key
            </label>
            <input
              id="pixazo-api-key"
              name="apiKey"
              type="password"
              className="input text-[12px]"
              placeholder={
                hasSavedKey
                  ? "Saved · enter a new key to replace it"
                  : "Paste your Pixazo subscription key"
              }
              autoComplete="off"
              required={!hasSavedKey}
            />
          </div>
        )}

        {state.message ? (
          <div
            className={`flex items-start gap-2 rounded-2xl px-3.5 py-3 text-xs leading-relaxed ${
              state.ok
                ? "bg-[#eef8e2] text-[#245432]"
                : "bg-danger-soft text-[#913928]"
            }`}
            role={state.ok ? "status" : "alert"}
          >
            {state.ok ? (
              <CircleCheck size={15} className="mt-0.5 shrink-0" />
            ) : (
              <CircleAlert size={15} className="mt-0.5 shrink-0" />
            )}
            <span>{state.message}</span>
          </div>
        ) : null}

        <SubmitButton
          className="btn btn-primary btn-sm w-full"
          pendingLabel="Saving keys…"
        >
          {kind === "google" ? "Save Google keys" : "Save Pixazo key"}
        </SubmitButton>
      </form>

      {kind === "google" && hasSavedSecret ? (
        <form action={clearGoogleKeysAction} className="mt-2">
          <SubmitButton
            className="btn btn-ghost btn-sm w-full text-danger"
            pendingLabel="Removing…"
          >
            Remove saved Google keys
          </SubmitButton>
        </form>
      ) : null}

      {kind === "pixazo" && hasSavedKey ? (
        <form action={clearPixazoKeyAction} className="mt-2">
          <SubmitButton
            className="btn btn-ghost btn-sm w-full text-danger"
            pendingLabel="Removing…"
          >
            Remove saved Pixazo key
          </SubmitButton>
        </form>
      ) : null}
    </div>
  );
}
