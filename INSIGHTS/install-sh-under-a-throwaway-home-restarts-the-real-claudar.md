# `install.sh` under a throwaway HOME still restarts the real Claudar

`install.sh` calls `systemctl --user daemon-reload` and `restart claudar.service`. A throwaway `HOME`
does not isolate the systemd user manager, so the developer's running `claudar` and `claudar-runner`
restart (and a zenity dialog may open). To check that a `bin/` command resolves, link or call it
directly from a temporary directory; never run `install.sh` outside delivery, and tell a subagent so.
