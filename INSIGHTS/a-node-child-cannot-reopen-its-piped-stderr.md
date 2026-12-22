# A Node child cannot reopen its piped stderr

`stdio: 'pipe'` gives a child a socket on Linux, not a pipe (seen on Node 24.24.0). A command that
opens `/dev/stderr` or `/dev/stdout` by path (`echo x > /dev/stderr`, `tee /dev/stderr`) then fails
with « No such device or address », although it works in a terminal.

A runner of arbitrary commands hands them a shell pipe instead (`{ sh -c "$1" 2>&1; } | cat`, the
status on its own descriptor), as `bin/claudar-gate` does.
