"""Exercise the independently built peer's automation protocol."""
import json
import subprocess
import sys

COMMANDS = [
    "sample-sync",
    "bpm 137.5",
    "bpm 999",
    "tap 1000000",
    "tap 1500000",
    "tap 2000000",
    "align",
    "disconnect",
    "quit",
]


def run(executable):
    test = subprocess.run(
        [executable, "--pipe"], input="\n".join(COMMANDS) + "\n",
        text=True, stdout=subprocess.PIPE, timeout=15, check=True,
    )
    initial, manual, invalid, tap1, tap2, tap3, aligned, disconnected = [
        json.loads(line) for line in test.stdout.splitlines()
    ]
    assert initial["enabled"]
    assert manual["accepted"] and abs(manual["bpm"] - 137.5) < 0.01
    assert not invalid["accepted"] and invalid["bpm"] == manual["bpm"]
    assert tap1["tapBpm"] is None and tap2["tapBpm"] is None
    assert tap3["accepted"] and abs(tap3["tapBpm"] - 120) < 0.01
    assert aligned["accepted"] and min(aligned["phase"], 4 - aligned["phase"]) < 0.25
    assert not disconnected["enabled"] and not disconnected["peers"]


if __name__ == "__main__":
    run(sys.argv[1])
    print("Link Test Peer control smoke passed.")
