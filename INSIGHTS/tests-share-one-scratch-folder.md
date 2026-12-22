# A test file that makes temporary folders imports `tmp.mjs` first

`/tmp` is a tmpfs with 1M inodes. Test runs that left their `mkdtemp` folders filled it, and then no
command could start (`ENOSPC` with 13 GB free: check `df -i`). `import './tmp.mjs';` first gives the
file one folder, removed on exit. A child process started with a bare `env` does not inherit it.
