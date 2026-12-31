# Run by mac-runner.mjs in the account ci-runner, never directly.
# Arguments: address and SHA-256 of the runner, repository. Standard input: the one-time registration.
set -euo pipefail
if [ "$(id -un)" != ci-runner ]; then
  echo 'Only for the account ci-runner. Use pnpm mac-runner.' >&2
  exit 1
fi
url=$1 sha256=$2 repo=$3
IFS= read -r jit_config

# New every time, so that nothing of an earlier job is left in the runner or the sources.
dir="$HOME/sharely-runner"
rm -rf "$dir"
mkdir -m 700 "$dir"
# In the shared /tmp, a file of the same name from another account makes a build fail.
export TMPDIR="$dir/tmp"
mkdir "$TMPDIR"
trap 'cd /; rm -rf "$dir"' EXIT
cd "$dir"
curl -fsSL --retry 3 -o runner.tar.gz "$url"
echo "$sha256  runner.tar.gz" | shasum -a 256 -c - > /dev/null
tar xzf runner.tar.gz
rm runner.tar.gz

# A pull request of anybody can name the label of this runner, so the job is checked before its first
# step. Failing is not enough, because steps with `if: always()` would still run: everything ends.
cat > check-job.sh <<HOOK
#!/bin/bash
allowed='^$repo/\.github/workflows/release\.yml@refs/(heads/main|tags/v[0-9]+\.[0-9]+\.[0-9]+)\$'
if [[ ! "\${GITHUB_WORKFLOW_REF:-}" =~ \$allowed ]] ||
  [[ ! "\${GITHUB_EVENT_NAME:-}" =~ ^(push|workflow_dispatch)\$ ]]; then
  echo "This is not a release, so the runner stops: \${GITHUB_WORKFLOW_REF:-unknown}"
  /usr/bin/pkill -KILL -u "\$(/usr/bin/id -u)"
  exit 1
fi
HOOK
chmod 500 check-job.sh

export ACTIONS_RUNNER_HOOK_JOB_STARTED="$dir/check-job.sh"
export ACTIONS_RUNNER_INPUT_JITCONFIG="$jit_config"
./run.sh
