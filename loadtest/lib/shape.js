// Scenario builders shared by the scripts.
import { RAMP_UP, HOLD, RAMP_DOWN, PRE_ALLOCATED_VUS, MAX_VUS } from './config.js';

/** Open-model scenario: `perSecond` iterations/s held for HOLD (rates below 1/s work: unit is a minute). */
export function arrival(perSecond, exec, { rampUp = RAMP_UP, hold = HOLD, rampDown = RAMP_DOWN } = {}) {
  const perMinute = Math.max(1, Math.round(perSecond * 60));
  return {
    executor: 'ramping-arrival-rate',
    exec,
    startRate: 1,
    timeUnit: '1m',
    preAllocatedVUs: PRE_ALLOCATED_VUS,
    maxVUs: MAX_VUS,
    stages: [
      { target: perMinute, duration: rampUp },
      { target: perMinute, duration: hold },
      { target: 0, duration: rampDown },
    ],
  };
}

const BIG = Number(__ENV.BIG_TENANT_SHARE || 0); // share of traffic on the first tenant (design-partner-like)

export function pickSlug(data) {
  const slugs = data.slugs;
  if (slugs.length > 1 && BIG > 0 && Math.random() < BIG) return slugs[0];
  return slugs[Math.floor(Math.random() * slugs.length)];
}

export const ctxOf = (data) => ({ pool: data.pool, fx: data.fx, slug: pickSlug(data) });
