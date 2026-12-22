# A profile edit reaches a running Claudar only after a restart

`profile()` in `server/profile.mjs` caches `profile.json` for the life of the process. A test Claudar
whose profile gains a `flows` entry keeps refusing with `unset_command`, as if the mapping were wrong,
until it is restarted. A flow file the profile already names is read again at each `start_work`.
