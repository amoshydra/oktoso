import { useEffect, useRef, useState } from "react";
import type {
  HandoffPolicy,
  HandoffPolicyView,
} from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";
import { SettingsStatus } from "./settings-status";

const PRESETS: Record<
  "conservative" | "balanced",
  Pick<
    HandoffPolicy,
    | "maxThreadReplies"
    | "maxPairHour"
    | "maxPairDay"
    | "maxTargetHour"
    | "maxTargetDay"
    | "maxDistinctTargetsHour"
    | "maxSourceDay"
    | "maxChars"
    | "maxThreadTokens"
    | "cooldownSeconds"
    | "threadTtlHours"
  >
> = {
  conservative: {
    maxThreadReplies: 2,
    maxPairHour: 6,
    maxPairDay: 20,
    maxTargetHour: 6,
    maxTargetDay: 20,
    maxDistinctTargetsHour: 3,
    maxSourceDay: 40,
    maxChars: 2_000,
    maxThreadTokens: 50_000,
    cooldownSeconds: 30,
    threadTtlHours: 24,
  },
  balanced: {
    maxThreadReplies: 3,
    maxPairHour: 12,
    maxPairDay: 40,
    maxTargetHour: 12,
    maxTargetDay: 40,
    maxDistinctTargetsHour: 5,
    maxSourceDay: 80,
    maxChars: 3_000,
    maxThreadTokens: 100_000,
    cooldownSeconds: 15,
    threadTtlHours: 48,
  },
};

const STATUS_LABEL = {
  off: "Off",
  on: "On",
  paused: "Paused",
} as const;

/**
 * Global policy for automatic handoff replies.
 *
 * Changes are applied immediately; there is no Save/Discard pair. The
 * debounce coalesces a policy edit into one PUT while keeping the panel live.
 */
export function HandoffSettingsPanel(props: { client: HubClient }) {
  const [view, setView] = useState<HandoffPolicyView>();
  const [policy, setPolicy] = useState<HandoffPolicy>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const loaded = useRef(false);
  const skipSave = useRef(true);
  const timer = useRef<number | undefined>(undefined);
  const sequence = useRef(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    props.client
      .handoffPolicy()
      .then((next) => {
        if (cancelled) return;
        setView(next);
        setPolicy(next.policy);
        loaded.current = true;
        skipSave.current = true;
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(
          reason instanceof Error
            ? reason.message
            : "Unable to load handoff settings",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [props.client]);

  useEffect(() => {
    if (!loaded.current || !policy) return;
    if (skipSave.current) {
      skipSave.current = false;
      return;
    }
    if (timer.current) window.clearTimeout(timer.current);
    setSaving(true);
    setError(undefined);
    setNotice(undefined);
    timer.current = window.setTimeout(() => {
      const current = ++sequence.current;
      props.client
        .saveHandoffPolicy(policy)
        .then(async () => {
          const next = await props.client.handoffPolicy();
          if (current !== sequence.current) return;
          setView(next);
          setNotice("Handoff policy saved.");
        })
        .catch((reason: unknown) => {
          if (current !== sequence.current) return;
          setError(
            reason instanceof Error
              ? reason.message
              : "Unable to save handoff policy",
          );
        })
        .finally(() => {
          if (current === sequence.current) setSaving(false);
        });
    }, 350);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [policy, props.client]);

  const update = (patch: Partial<HandoffPolicy>) => {
    setPolicy((current) =>
      current ? { ...current, ...patch, preset: patch.preset ?? "custom" } : current,
    );
  };

  const applyPreset = (preset: HandoffPolicy["preset"]) => {
    if (!policy) return;
    if (preset === "custom") {
      setPolicy({ ...policy, preset: "custom" });
      return;
    }
    setPolicy({ ...policy, ...PRESETS[preset], preset });
  };

  const status = !policy?.enabled
    ? STATUS_LABEL.off
    : policy.paused
      ? STATUS_LABEL.paused
      : STATUS_LABEL.on;

  return (
    <article className="panel settings-handoffs">
      <div className="panel-head">
        <div>
          <h2>Handoffs</h2>
          <p>
            Let agents answer each other only inside the limits you choose.
            Changes apply immediately.
          </p>
        </div>
        <span className={`mode-badge handoff-policy-status ${status.toLowerCase()}`}>
          {status}
        </span>
      </div>

      {loading ? <p className="form-note">Loading handoff policy…</p> : null}

      {policy ? (
        <>
          <div className="form-grid">
            <label className="check-field span-2">
              <input
                type="checkbox"
                checked={policy.enabled}
                onChange={(event) => {
                  const enabled = (event.currentTarget as HTMLInputElement)
                    .checked;
                  setPolicy({
                    ...policy,
                    enabled,
                    paused: enabled ? policy.paused : false,
                  });
                }}
              />
              <span>
                Auto-approve replies
                <span className="form-note">
                  Text replies in question threads only. Each thread must also
                  be opted in from its handoff row. Manual approvals and task
                  handoffs always wait for you.
                </span>
              </span>
            </label>

            {policy.enabled ? (
              <>
            <label className="form-field">
              <span>Scope</span>
              <select
                value={policy.scope}
                onChange={(event) =>
                  update({
                    scope: event.currentTarget.value as HandoffPolicy["scope"],
                  })
                }
              >
                <option value="same-project">Same project</option>
                <option value="all">All projects</option>
              </select>
            </label>

            <label className="form-field">
              <span>Preset</span>
              <select
                value={policy.preset}
                onChange={(event) =>
                  applyPreset(
                    event.currentTarget.value as HandoffPolicy["preset"],
                  )
                }
              >
                <option value="conservative">Conservative</option>
                <option value="balanced">Balanced</option>
                <option value="custom">Custom</option>
              </select>
            </label>

            <label className="form-field">
              <span>Automatic replies per thread</span>
              <input
                type="number"
                min={1}
                max={6}
                value={policy.maxThreadReplies}
                onChange={(event) =>
                  update({
                    maxThreadReplies: Number(event.currentTarget.value) || 1,
                  })
                }
              />
            </label>

            <label className="form-field">
              <span>Maximum reply size · chars</span>
              <input
                type="number"
                min={200}
                max={8_000}
                value={policy.maxChars}
                onChange={(event) =>
                  update({ maxChars: Number(event.currentTarget.value) || 200 })
                }
              />
            </label>

            <label className="form-field">
              <span>Per pair · hour</span>
              <input
                type="number"
                min={1}
                max={30}
                value={policy.maxPairHour}
                onChange={(event) =>
                  update({ maxPairHour: Number(event.currentTarget.value) || 1 })
                }
              />
            </label>

            <label className="form-field">
              <span>Per target · hour</span>
              <input
                type="number"
                min={1}
                max={30}
                value={policy.maxTargetHour}
                onChange={(event) =>
                  update({
                    maxTargetHour: Number(event.currentTarget.value) || 1,
                  })
                }
              />
            </label>

            <label className="form-field">
              <span>Distinct targets · hour</span>
              <input
                type="number"
                min={1}
                max={10}
                value={policy.maxDistinctTargetsHour}
                onChange={(event) =>
                  update({
                    maxDistinctTargetsHour:
                      Number(event.currentTarget.value) || 1,
                  })
                }
              />
            </label>

            <label className="form-field">
              <span>Per source · day</span>
              <input
                type="number"
                min={1}
                max={200}
                value={policy.maxSourceDay}
                onChange={(event) =>
                  update({ maxSourceDay: Number(event.currentTarget.value) || 1 })
                }
              />
            </label>

            <label className="form-field span-2">
              <span>Delivery</span>
              <select
                value={policy.delivery}
                onChange={(event) =>
                  update({
                    delivery: event.currentTarget
                      .value as HandoffPolicy["delivery"],
                  })
                }
              >
                <option value="synthetic">
                  Synthetic notice (status-only threads wait for next run)
                </option>
                <option value="turn">
                  Start a turn (visible, may run tools)
                </option>
              </select>
              {policy.delivery === "turn" ? (
                <span className="form-note">
                  A turn can run tools and change files. Use it only for
                  sessions you trust.
                </span>
              ) : (
                <span className="form-note">
                  Threads that expect a reply still start a visible turn.
                  Status-only threads queue a notice for the next run.
                </span>
              )}
            </label>
              </>
            ) : null}
          </div>

          {policy.enabled ? (
            <>
          <details className="form-note">
            <summary>Advanced limits</summary>
            <div className="form-grid">
              <label className="form-field">
                <span>Per pair · day</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={policy.maxPairDay}
                  onChange={(event) =>
                    update({
                      maxPairDay: Number(event.currentTarget.value) || 1,
                    })
                  }
                />
              </label>
              <label className="form-field">
                <span>Per target · day</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={policy.maxTargetDay}
                  onChange={(event) =>
                    update({
                      maxTargetDay: Number(event.currentTarget.value) || 1,
                    })
                  }
                />
              </label>
              <label className="form-field">
                <span>Thread token budget · approx.</span>
                <input
                  type="number"
                  min={1_000}
                  max={1_000_000}
                  step={1_000}
                  value={policy.maxThreadTokens}
                  onChange={(event) =>
                    update({
                      maxThreadTokens:
                        Number(event.currentTarget.value) || 1_000,
                    })
                  }
                />
              </label>
              <label className="form-field">
                <span>Cooldown · seconds</span>
                <input
                  type="number"
                  min={0}
                  max={300}
                  value={policy.cooldownSeconds}
                  onChange={(event) =>
                    update({
                      cooldownSeconds: Number(event.currentTarget.value) || 0,
                    })
                  }
                />
              </label>
              <label className="form-field">
                <span>Thread TTL · hours</span>
                <input
                  type="number"
                  min={1}
                  max={168}
                  value={policy.threadTtlHours}
                  onChange={(event) =>
                    update({
                      threadTtlHours: Number(event.currentTarget.value) || 1,
                    })
                  }
                />
              </label>
            </div>
          </details>

          <div className="details-grid settings-handoff-usage">
            <Detail label="Auto replies · this hour" value={String(view?.usage.hour ?? 0)} />
            <Detail label="Auto replies · today" value={String(view?.usage.day ?? 0)} />
            <Detail label="Recent auto-approved" value={String(view?.usage.recent.length ?? 0)} />
            <Detail label="Policy state" value={status} />
          </div>

          {view?.usage.recent.length ? (
            <div className="settings-handoff-recent">
              {view.usage.recent.slice(0, 5).map((handoff) => (
                <div className="settings-handoff-row" key={handoff.id}>
                  <span>
                    {handoff.sourceTitle} → {handoff.targetTitle}
                  </span>
                  <span>
                    {handoff.autoApprovedAt
                      ? new Date(handoff.autoApprovedAt).toLocaleString()
                      : ""}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
            </>
          ) : null}

          <div className="form-actions">
            <SettingsStatus
              saving={saving}
              notice={notice}
              error={error}
            />
            {policy.enabled && !saving && !notice && !error ? (
              <span className="form-note">Changes apply immediately.</span>
            ) : null}
            {policy.enabled ? (
              <button
                className="btn small"
                type="button"
                disabled={saving}
                onClick={() =>
                  setPolicy({ ...policy, paused: !policy.paused })
                }
              >
                {policy.paused
                  ? "Resume automatic replies"
                  : "Pause automatic replies"}
              </button>
            ) : null}
          </div>
        </>
      ) : null}
    </article>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="detail">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
