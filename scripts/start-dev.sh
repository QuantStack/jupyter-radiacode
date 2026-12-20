#!/usr/bin/env bash
# Launch a local JupyterLab with the jupyter-radiacode extension installed,
# for testing with a real RadiaCode device.
#
# Usage:
#   ./scripts/start-dev.sh [port]
#
# Requirements:
#   - the `jupyter-radiacode-dev` micromamba environment (see README)
#   - a Chrome or Edge browser (Web Bluetooth is not supported in Firefox/Safari)
#
# Web Bluetooth requires a secure context: http://localhost is fine.

set -euo pipefail

PORT="${1:-8888}"
ENV_NAME="jupyter-radiacode-dev"
ENV_PREFIX="$HOME/micromamba/envs/$ENV_NAME"

if [ ! -x "$ENV_PREFIX/bin/jupyter" ]; then
    echo "Error: micromamba environment '$ENV_NAME' not found at $ENV_PREFIX" >&2
    echo "Create it with:" >&2
    echo "  micromamba create -n $ENV_NAME -c conda-forge python=3.12 'jupyterlab>=4,<5' nodejs -y" >&2
    echo "  micromamba run -n $ENV_NAME pip install -e ." >&2
    exit 1
fi

cd "$(dirname "$0")/.."

echo "Starting JupyterLab on http://localhost:$PORT (env: $ENV_NAME)"
echo "Open the URL in Chrome or Edge, then use the Launcher 'RadiaCode' tile."
exec "$ENV_PREFIX/bin/jupyter" lab \
    --no-browser \
    --port="$PORT" \
    --ip=127.0.0.1 \
    --LabApp.default_url="/lab/tree/examples/introduction.ipynb"
