# A throwaway HOME does not isolate the status folder

`statusDir()` (`server/limits.mjs`) reads `$XDG_RUNTIME_DIR/claudar/status`, and falls back to
`/run/user/<uid>/claudar/status` when the variable is unset. An isolated server started with only
`PATH` and a throwaway `HOME` therefore shows the developer's real quota percentages.

Set `XDG_RUNTIME_DIR` to a folder inside the throwaway `HOME` as well.
