export function restRemaining(clock, now) {
  return Math.max(0, clock.state === "running" ? clock.end - now : clock.remaining ?? 0);
}

export function startRest(seconds, now) {
  return {state:"running", seconds, end:now + seconds * 1000, remaining:0};
}

export function changeRest(clock, action, now, delta = 0) {
  const remaining = restRemaining(clock, now);
  if (action === "restart") return startRest(clock.seconds, now);
  if (action === "stop") return {...clock, state:"idle", end:null, remaining:0};
  if (action === "pause" && clock.state === "running" && remaining > 0) return {...clock, state:"paused", remaining, end:null};
  if (action === "resume" && clock.state === "paused") return {...clock, state:"running", end:now + remaining, remaining:0};
  if (action === "adjust") {
    const adjusted = Math.max(0, remaining + delta * 1000);
    if (!adjusted) return {...clock, state:"elapsed", remaining:0, end:null};
    if (clock.state === "paused") return {...clock, remaining:adjusted};
    return {...clock, state:"running", remaining:0, end:now + adjusted};
  }
  if (clock.state === "running" && !remaining) return {...clock, state:"elapsed", remaining:0};
  return clock;
}

export function runElapsed(run, now) {
  if (run.status !== "running") return run.elapsed ?? 0;
  const until = run.status === "running" && run.phases[run.index]?.open ? now : Math.min(now, run.end);
  return run.elapsed + Math.max(0, until - run.since);
}

function phaseStart(run, index, now) {
  if (index >= run.phases.length) return {...run, index, status:"complete", since:null, end:null, remaining:0};
  const remaining = run.phases[index].seconds * 1000;
  return {...run, index, since:now, remaining, end:run.phases[index].open ? null : now + remaining};
}

export function advanceRun(run, now) {
  let result = run;
  while (result.status === "running" && result.end !== null && now >= result.end) {
    const boundary = result.end;
    result = phaseStart({...result, elapsed:runElapsed(result, boundary)}, result.index + 1, boundary);
  }
  return result;
}

export function changeRun(original, action, now) {
  const run = advanceRun(original, now);
  if (action === "start" && run.status === "ready") {
    return phaseStart({...run, status:"running", startedAt:now, elapsed:0}, 0, now);
  }
  if (action === "pause" && run.status === "running") {
    return {...run, status:"paused", elapsed:runElapsed(run, now), remaining:Math.max(0, run.end === null ? 0 : run.end - now), end:null, since:null};
  }
  if (action === "resume" && run.status === "paused") {
    return {...run, status:"running", since:now, end:run.phases[run.index].open ? null : now + run.remaining};
  }
  if (action === "stop") return {...run, status:"stopped", elapsed:runElapsed(run, now), end:null, since:null};
  if (!["running", "paused"].includes(run.status)) return run;
  if (action === "extend" && !run.phases[run.index].open) {
    return run.status === "running" ? {...run, end:run.end + 30000} : {...run, remaining:run.remaining + 30000};
  }
  if (action === "next" || action === "prev") {
    const index = Math.max(0, run.index + (action === "next" ? 1 : -1));
    const stepped = phaseStart({...run, elapsed:runElapsed(run, now)}, index, now);
    return stepped.status === "paused" ? {...stepped, since:null, end:null} : stepped;
  }
  return run;
}
