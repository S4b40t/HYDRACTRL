import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { LINK_TEST_SCENE } from "../../src/client/plugins/linkTestScene.js";

async function until(read, timeout = 14000) {
  const end = performance.now() + timeout;
  while (performance.now() < end) {
    const value = await read().catch(() => null);
    if (value) return value;
    await sleep(100);
  }
  return null;
}

export function linkHelperPid(logPath) {
  const log = readFileSync(logPath, "utf8");
  return Number([...log.matchAll(/\[link\] helper started \(PID (\d+),/g)].at(-1)?.[1] || 0);
}

export async function runLinkSmoke({
  peerPath,
  check,
  inMainWindow,
  inOutput,
  inSettings,
  runInEditor,
  getState,
  restartOutput,
  optionalOutput,
  noGpu,
}) {
  const state = await getState();
  const logPath = state.app.logPath;
  const diagnostics = () => inSettings("window.hydractrlLinkSettings.diagnostics()");
  const enabled = (value) =>
    inSettings(`window.hydractrlLinkSettings.configure({enabled:${value}})`);
  const inEditor = () => inMainWindow("window.hydractrlLink?.read() ?? null");
  const inPrimary = () => inOutput("window.hydractrlLink?.read() ?? null");
  const peer = spawn(peerPath, ["--pipe"], { windowsHide: true });
  peer.on("error", (error) => console.error(`Link peer failed ${error.message}`));
  const closed = new Promise((resolve) => peer.once("close", resolve));
  const lines = createInterface({ input: peer.stdout })[Symbol.asyncIterator]();
  peer.stderr.on("data", (line) => console.error(String(line)));
  const command = async (value) => {
    peer.stdin.write(`${value}\n`);
    return JSON.parse((await lines.next()).value);
  };

  try {
    check(
      "Link disabled by default and helper idle",
      !state.settings.link.enabled && !linkHelperPid(logPath),
    );
    const untrusted = await inMainWindow(
      "window.hydractrlDesktop.updateSettings({link:{enabled:true}}).then((s) => s.link.enabled)",
    );
    check("editor cannot configure Link", untrusted === false);
    await command("disconnect");
    await inSettings('document.getElementById("link-enabled").click(); true');
    check(
      "Link settings enable the helper",
      Boolean(await until(async () => (await diagnostics())?.enabled)),
    );
    check(
      "a running helper with no peers is local",
      Boolean(await until(async () => (await diagnostics())?.state === "local")),
    );
    await command("connect");
    const joined = await until(async () => {
      const view = await diagnostics();
      return view?.state === "synced" && view.peers > 0;
    });
    check("Electron sees a real Link SDK peer", Boolean(joined));
    if (!joined) return;

    await command("140");
    check(
      "Link follows the peer's tempo",
      Boolean(await until(async () => Math.abs((await diagnostics())?.anchor.bpm - 140) < 0.01)),
    );
    const follows = async (bpm) =>
      Boolean(await until(async () => Math.abs((await diagnostics())?.anchor.bpm - bpm) < 0.001));
    const manual = await command("bpm 137.53");
    check("Decimal BPM reaches the real Link receiver", manual.accepted && (await follows(137.53)));
    const invalid = [];
    for (const input of ["", "39.9", "300.01", "NaN", "1e2", "137.5oops", "137..5"]) {
      invalid.push(await command(`bpm ${input}`));
    }
    check(
      "Invalid BPM leaves the session tempo unchanged",
      invalid.every((sample) => !sample.accepted && Math.abs(sample.bpm - 137.53) < 0.001) &&
        (await follows(137.53)),
    );

    let tapTime = 0;
    const tap = (elapsedUs = 0) => {
      tapTime += elapsedUs;
      return command(`tap ${tapTime}`);
    };
    const first = await tap();
    const second = await tap(510000);
    const bounce = await command("tap 520000");
    const third = await tap(490000);
    check(
      "Tap estimates start after three valid taps and ignore a bounce",
      first.accepted &&
        first.taps === 1 &&
        first.tapBpm === null &&
        second.accepted &&
        second.taps === 2 &&
        second.tapBpm === null &&
        !bounce.accepted &&
        bounce.taps === 2 &&
        third.accepted &&
        third.tapBpm === 120 &&
        (await follows(120)),
    );
    for (const interval of [700000, 490000, 510000, 500000, 510000, 490000]) {
      await tap(interval);
    }
    const stable = await tap(500000);
    check(
      "Recent jitter averages to 120 BPM after the older interval rolls out",
      stable.taps === 7 && stable.tapBpm === 120 && (await follows(120)),
    );
    const interrupted = await tap(1600000);
    const afterPause = await tap(500000);
    const preset = await command("140");
    const afterPreset = await tap(500000);
    check(
      "Tap history resets after inactivity and a manual preset",
      interrupted.taps === 1 &&
        interrupted.tapBpm === null &&
        afterPause.taps === 2 &&
        afterPause.tapBpm === null &&
        Math.abs(preset.bpm - 140) < 0.001 &&
        afterPreset.taps === 1 &&
        afterPreset.tapBpm === null,
    );
    check("Link follows the restored preset", await follows(140));

    // Align well away from beat one so a successful epoch change cannot be a natural boundary.
    const alignSharedGrid = async () => {
      const prior = await until(async () => {
        const sample = await command("sample-sync");
        return sample.phase > 0.7 && sample.phase < 1.4 && (await diagnostics());
      }, 6000);
      if (!prior) return false;
      const aligned = await command("align");
      const fromDownbeat = (phase) => Math.min(phase, 4 - phase);
      if (!aligned.accepted || fromDownbeat(aligned.phase) > 0.12) return false;
      return Boolean(
        await until(async () => {
          const before = await command("sample-sync");
          const receiver = await diagnostics();
          const after = await command("sample-sync");
          const phaseDistance = Math.abs(receiver.phase - (before.phase + after.phase) / 2);
          return (
            receiver.anchor.epoch > prior.anchor.epoch &&
            receiver.phase < 3.5 &&
            before.phase <= after.phase &&
            Math.min(phaseDistance, 4 - phaseDistance) < 0.3 &&
            Math.abs(receiver.anchor.bpm - 140) < 0.001
          );
        }, 6000),
      );
    };
    check(
      "Align Beat repeatedly regrids the real receiver without changing BPM",
      (await alignSharedGrid()) && (await alignSharedGrid()),
    );
    if (!noGpu) {
      check(
        "editor receives timestamped Link timing",
        Boolean(
          await until(async () => {
            const view = await inEditor();
            return view?.synced && Math.abs(view.bpm - 140) < 0.01;
          }),
        ),
      );
      await runInEditor(`${LINK_TEST_SCENE}\nglobalThis.linkSmokeSceneRan = true;`);
      check(
        "Link Test Scene runs in the local renderer",
        Boolean(await until(() => inMainWindow("globalThis.linkSmokeSceneRan === true"))),
      );
      await inMainWindow(
        "globalThis.linkSmokeOriginalDocument = true; setTimeout(() => location.reload(), 100); true",
      );
      check(
        "editor reload reacquires timing",
        Boolean(
          await until(() =>
            inMainWindow(
              "!globalThis.linkSmokeOriginalDocument && window.hydractrlLink?.read().synced",
            ),
          ),
        ),
      );
    }

    const pid = linkHelperPid(logPath);
    await inSettings("window.hydractrlLinkSettings.configure({quantum:3})");
    check(
      "quantum change preserves the helper",
      Boolean(
        await until(async () => {
          const view = await diagnostics();
          return view?.state === "synced" && view.anchor.quantum === 3;
        }),
      ) && linkHelperPid(logPath) === pid,
    );
    await inSettings("window.hydractrlLinkSettings.configure({quantum:4})");

    if (!noGpu && state.output.available) {
      await inMainWindow(
        "window.hydractrlDesktop.updateSettings({output:{width:1280,height:720}})",
      );
      const started = await inMainWindow("window.hydractrlDesktop.startOutput()");
      const view = started && (await until(async () => (await inPrimary())?.synced));
      check("the primary renderer joins the same timing service", Boolean(view), "", {
        optional: optionalOutput,
      });
      if (view) {
        const sketch = `${LINK_TEST_SCENE}\nglobalThis.linkSmokePrimarySceneRan = true;`;
        await runInEditor(sketch);
        check(
          "Link Test Scene runs in the primary renderer",
          Boolean(await until(() => inOutput("globalThis.linkSmokePrimarySceneRan === true"))),
        );
        await restartOutput();
        check(
          "Spout restart reacquires timing",
          Boolean(await until(async () => (await inPrimary())?.synced)),
        );
        await inMainWindow("window.hydractrlDesktop.stopOutput()");
        check(
          "editor fallback keeps Link timing",
          Boolean(await until(async () => (await inEditor())?.synced)),
        );
      }
    }

    await command("disconnect");
    check(
      "peer disconnect returns to local timing",
      Boolean(await until(async () => (await diagnostics())?.state === "local")),
    );
    await command("connect");
    check(
      "peer reconnect restores synchronization",
      Boolean(await until(async () => (await diagnostics())?.state === "synced")),
    );
    const afterReconnect = await tap(500000);
    check(
      "Disconnect clears tap history",
      afterReconnect.taps === 1 && afterReconnect.tapBpm === null,
    );
    if (pid && linkHelperPid(logPath) === pid) process.kill(pid);
    check(
      "Electron recovers from a real helper exit",
      Boolean(
        await until(async () => {
          const nextPid = linkHelperPid(logPath);
          return nextPid && nextPid !== pid && (await diagnostics())?.state === "synced";
        }),
      ),
    );
    check(
      "Link diagnostics copy from settings",
      await inSettings("window.hydractrlLinkSettings.copyDiagnostics()"),
    );
    await enabled(false);
    check("disabling stops synchronization", (await diagnostics())?.state === "disabled");
    await enabled(true);
    check(
      "helper restarts when re-enabled",
      Boolean(await until(async () => (await diagnostics())?.state === "synced")),
    );
  } finally {
    peer.stdin.end();
    const timer = setTimeout(() => peer.kill(), 2000);
    check("Link Test Peer exits cleanly", (await closed) === 0);
    clearTimeout(timer);
  }
}
