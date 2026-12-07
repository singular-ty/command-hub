AURORA BLACK - portable command hub
===================================

Windows : double-click AURORA.cmd            (or: AURORA.cmd help)
Linux   : bash aurora.sh                     (or: bash aurora.sh help)

First run on a stick with no config\env.enc: you are asked for a NEW passphrase, fresh hub tokens are
generated and encrypted, and the browser opens a one-time link to create your operator login (TOTP).

Bring your own keys (on your main machine, in WSL):  bash /mnt/<drive>/AURORA/make-env.sh
Local AI models (abliterated):                        AURORA.cmd models   then   AURORA.cmd pull <tag>
Stop:                                                 close the window, Ctrl+C, or AURORA.cmd stop
Check the stick was not tampered with:                AURORA.cmd verify

Everything (hub data, models, logs, temp, caches) stays on this stick. The hub listens on 127.0.0.1 only.
If you lose the stick, rotate every key in env.enc: the passphrase is the only thing protecting them.
Full guide: AURORA_PORTABLE.md
