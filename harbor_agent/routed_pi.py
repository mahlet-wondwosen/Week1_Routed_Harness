"""Harbor agent adapter for configuration Best: Harbor's built-in Pi agent plus the Routed Harness plugin.

Harbor 0.28.0's built-in `pi` agent has no option for loading a user extension (see `harbor agent schema pi`).
This subclass keeps the built-in agent's install and run unchanged and, after Pi is installed in the task
container, copies the plugin to Pi's global auto-discovery folder (~/.pi/agent/extensions/<name>/index.ts,
see Pi's docs/extensions.md "Extension Locations") and the policy next to it, where index.ts looks for it
(../../policy/routing-policy.jsonc relative to the extension).

Use:  PYTHONPATH=. harbor run -a harbor_agent.routed_pi:RoutedPi ...
      with --ae ROUTED_HARNESS_TRACE_DIR=/logs/agent/routed-harness so the traces land in the trial's agent logs.
"""

from pathlib import Path

from harbor.agents.installed.pi import Pi
from harbor.environments.base import BaseEnvironment

REPO = Path(__file__).resolve().parent.parent
STAGE = "/tmp/routed-harness-src"


class RoutedPi(Pi):
    async def install(self, environment: BaseEnvironment) -> None:
        await super().install(environment)
        await environment.upload_dir(REPO / "extensions" / "routed-harness", f"{STAGE}/routed-harness")
        await environment.upload_dir(REPO / "policy", f"{STAGE}/policy")
        await self.exec_as_root(environment, command=f"chmod -R a+rX {STAGE}")
        await self.exec_as_agent(
            environment,
            command=(
                "set -e; mkdir -p ~/.pi/agent/extensions ~/.pi/agent/policy && "
                "rm -rf ~/.pi/agent/extensions/routed-harness && "
                f"cp -r {STAGE}/routed-harness ~/.pi/agent/extensions/routed-harness && "
                f"cp {STAGE}/policy/routing-policy.jsonc ~/.pi/agent/policy/routing-policy.jsonc && "
                "ls -R ~/.pi/agent/extensions/routed-harness ~/.pi/agent/policy"
            ),
        )
