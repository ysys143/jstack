import type { AntigravityQuotaWindow, AntigravityUsageLimits, StdinInput } from '../types.js';

const FAMILIES = [{ id: 'gemini', label: 'Gemini' }, { id: '3p', label: 'Claude' }] as const;
const WINDOWS = [{ id: '5h', label: '5h' }, { id: 'weekly', label: '7d' }] as const;
type Slot = `${typeof FAMILIES[number]['id']}-${typeof WINDOWS[number]['id']}`;
const SLOTS = new Set<string>(FAMILIES.flatMap(family => WINDOWS.map(window => family.id + '-' + window.id)));

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function readWindow(value: unknown): AntigravityQuotaWindow {
  const bucket = object(value);
  const remaining = bucket.remaining_fraction;
  if (bucket.disabled === true || typeof remaining !== 'number' || !Number.isFinite(remaining) || remaining < 0 || remaining > 1)
    return { usedPercent: null, resetAt: null };
  const reset = typeof bucket.reset_time === 'string' ? Date.parse(bucket.reset_time) : NaN;
  const countdown = bucket.reset_in_seconds;
  return {
    usedPercent: Math.round((1 - remaining) * 100),
    resetAt: reset > 0 && !(typeof countdown === 'number' && countdown <= 0) ? new Date(reset).toISOString() : null,
  };
}

function groupsFromSlots(slots: Partial<Record<Slot, unknown>>): AntigravityUsageLimits {
  const groups = FAMILIES.map(family => {
    const fiveHour = readWindow(slots[`${family.id}-5h`]);
    const weekly = readWindow(slots[`${family.id}-weekly`]);
    return { label: family.label, ...weekly, fiveHour, weekly };
  });
  const buckets = groups.flatMap((group, index) => WINDOWS.map(window => ({
    modelId: FAMILIES[index].id + '-' + window.id,
    label: group.label + ' ' + window.label,
    ...(window.id === '5h' ? group.fiveHour : group.weekly),
  })));
  return { groups, buckets };
}

export function antigravityStdinLimits(stdin: StdinInput): AntigravityUsageLimits {
  return { ...groupsFromSlots(stdin.quota ?? {}), model: stdin.model?.display_name, planType: stdin.plan_tier };
}

/** AGY 1.5.22 wraps quota groups and their buckets inside command.data. */
export function parseAgyUsageJson(value: unknown): AntigravityUsageLimits | null {
  const response = object(object(object(value).command).data);
  if (!Array.isArray(response.groups)) return null;
  const slots: Partial<Record<Slot, unknown>> = {};
  for (const rawGroup of response.groups) {
    const group = object(rawGroup);
    const family = typeof group.name !== 'string' ? undefined
      : /^gemini models$/i.test(group.name) ? 'gemini'
      : /^claude and gpt models$/i.test(group.name) ? '3p' : undefined;
    if (!Array.isArray(group.buckets)) continue;
    for (const rawBucket of group.buckets) {
      const bucket = object(rawBucket);
      const key = typeof bucket.id === 'string' && SLOTS.has(bucket.id) ? bucket.id
        : family && (bucket.window === '5h' || bucket.window === 'weekly') ? family + '-' + bucket.window : undefined;
      if (key) slots[key as Slot] = bucket;
    }
  }
  return Object.keys(slots).length ? groupsFromSlots(slots) : null;
}
