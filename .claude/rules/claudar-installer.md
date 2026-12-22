---
paths:
  - "install.sh"
  - "scripts/**"
  - "systemd/**"
---

# The installer

- It converges: each step reads the state and applies only the difference, and it can be run again
  at any time. It never overwrites or removes a file it did not put there.
- A stubbed test is not enough: run it for real, and run the installed tool once.
- Principles: `docs/installer-practices.md`.
