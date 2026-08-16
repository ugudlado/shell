#!/usr/bin/env bash
# One project's distillation — called by distill-full-history.sh via xargs.
# (BSD xargs -I has a tiny replacement-size limit; a long inline bash -c fails
# with "command line cannot be assembled" — hence this helper.)
echo "=== full history: $1 ==="
exec bun consolidate-memories.ts --project "$1" --max-obs 99999
