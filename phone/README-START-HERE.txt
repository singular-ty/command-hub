# AURORA BLACK: START HERE

This guide uses small steps. Do them in order, one at a time. Nothing in this file is a password or a key.

## Words used in this guide

- **The zip**: `AURORA-phone-....-enc.zip`, the locked AURORA package. It is locked with AES-256.
- **ZIP password**: opens the zip. It is in a file on your laptop:
  `C:\Users\FAVIENTES_5b2iczz\AURORA-portable-staging\AURORA-zip-password.txt`. Open that file on the laptop to read it.
  Don't put it in chat or in a text message.
- **AURORA passphrase**: the passphrase you chose the first time you ran AURORA. It unlocks your keys (`config/env.enc`).
- **Login + TOTP**: your AURORA account password and the 6-digit code from your authenticator app. You type these in the browser.
- **Termux**: the black terminal app on your phone. A **command** is a line you type in Termux, then press Enter.
- **G18 / FORTUNE**: your laptop.

The phone needs about **1.3 GB free**: 0.5 GB for the zip and 0.6 GB once it's unpacked, plus room to work.
Check it in Settings > Storage.

---

## Part 1. Put AURORA on the phone (one time)

1. Free up space on the phone until it has at least 1.3 GB free.
2. Plug the phone into the laptop with the USB cable. Unlock the phone.
3. On the phone, pull down the notification shade. Tap **Charging this device via USB**, then tap **File transfer**.
4. On the laptop, open File Explorer and go to `C:\Users\FAVIENTES_5b2iczz\AURORA-portable-staging`.
5. Copy `AURORA-phone-....-enc.zip` and `AURORA-phone-....-enc.zip.sha256` to the phone:
   **moto g play > Internal shared storage > Documents > AURORA** (make the `AURORA` folder if it isn't there).
6. On the phone, open **Termux**.
7. Type this command and press Enter:
   `termux-setup-storage`
   When Android asks, tap **Allow**. This lets Termux see `Documents`.
8. Type this command and press Enter. It installs what AURORA needs (about 200 MB, one time):
   `pkg install -y nodejs-lts ollama libqrencode 7zip termux-api openssh`
9. Type this command and press Enter. It unpacks the zip into Termux's private space:
   `mkdir -p ~/aurora && stty -echo; 7zz x -o$HOME/aurora /sdcard/Documents/AURORA/AURORA-phone-*-enc.zip; stty echo`
10. When it asks `Enter password`, type the **ZIP password**. You won't see the letters; that's normal. Press Enter.
11. Type this command and press Enter. It installs the launcher and the home-screen shortcuts:
    `bash ~/aurora/AURORA/phone/install-phone.sh`
    It ends by printing "installed" and a line starting with `ssh-ed25519`. That line is the phone's public key.
    It's safe to share with your own laptop.

## Part 2. Put the AURORA button on the home screen (one time)

1. Go to an empty spot on the home screen. Press and hold it for one second.
2. Tap **Widgets**.
3. Scroll to **Termux:Widget**. Tap it.
4. Press and hold **Termux shortcut**, then drag it onto the home screen and let go.
5. A list pops up. Tap **AURORA**.
6. An AURORA icon is now on the home screen. Tap it to open the AURORA menu.
   - If you want, repeat steps 1-5 and pick **AURORA Run here**, **AURORA Deploy to laptop**, **AURORA Share nearby**
     or **AURORA Remote in** to get a separate button for each mode.
   - You can also add the bigger **Termux:Widget** list widget, which shows all the AURORA entries at once.
7. If tapping the icon does nothing: open **Settings > Apps > Termux > Display over other apps** and turn it **on**.
8. So Android doesn't stop AURORA while the screen is off: open **Settings > Apps > Termux > Battery** and tap **Unrestricted**.

The AURORA menu has these choices:

1. Run here
2. Deploy to laptop
3. Share nearby
4. Remote in
5. Pair a new device
6. Stop AURORA on this phone
7. Status
8. Quit

Type the number and press Enter.

---

## Mode 1. Run here (AURORA on the phone itself)

1. Tap the **AURORA** icon. Type `1` and press Enter.
2. The first time, it may ask for the **ZIP password** (if the zip wasn't unpacked yet). Type it and press Enter.
3. It asks `Passphrase for config/env.enc:`. Type your **AURORA passphrase** and press Enter.
4. Wait. The first start on a phone takes a while. When it says `READY http://localhost:3300`, the browser opens by itself.
5. Log in with your AURORA password and your TOTP code.
6. To stop: go back to Termux and press **Ctrl** then **C**. You can also use the menu and pick `6` (Stop).

What to expect: this phone has about 3.6 GB of RAM. AURORA here uses the small **0.6b** AI model. It works,
but the answers are short and simple. Your cloud AI keys (xAI and others) still work if you have internet.
For the big 14b model, use Mode 2 to run AURORA on the laptop.

## Mode 2. Deploy to laptop (start AURORA on the laptop, use it on the phone)

### One time on the laptop

1. On the laptop, open **Ubuntu** (WSL) from the Start menu.
2. Type this command and press Enter. It turns on the AURORA SSH door. It only accepts keys, never passwords,
   and only accepts your home network and Tailscale:
   `bash ~/aurora-portable/phone/laptop/aurora-sshd.sh start`
3. Type this command so the door turns on by itself every time you log in to Windows:
   `bash ~/aurora-portable/phone/laptop/aurora-sshd.sh autostart`
4. The G18 is already paired with this phone. The phone's key was added and the laptop's identity is saved on the phone.

### Let the phone reach the laptop. Pick ONE way:

- **Way A, no admin (works now).** On the laptop in Ubuntu, type:
  `bash ~/aurora-portable/phone/laptop/aurora-sshd.sh phone-link`
  The laptop calls the phone over Wi-Fi and lends it the door. Do this whenever you want to deploy.
- **Way B, one admin "Yes".** It allows phones on your home Wi-Fi to reach the laptop directly:
  1. Click Start and type `PowerShell`. Right-click **Windows PowerShell** and click **Run as administrator**. Click **Yes**.
  2. Type this command and press Enter:
     `powershell -ExecutionPolicy Bypass -File \\wsl.localhost\Ubuntu-24.04\home\s3v3n\aurora-portable\phone\laptop\allow-lan-ssh.ps1 -MakeWifiPrivate`
     Only use `-MakeWifiPrivate` on your own home Wi-Fi. Windows currently calls this Wi-Fi "Public".
- **Way C, Tailscale** (see Mode 4). It works on any network once both devices have joined Tailscale.

### Every time

1. Tap the **AURORA** icon. Type `2` and press Enter.
2. It finds the laptop, checks whether the laptop already has this version (sha256), and only copies the zip if it doesn't.
3. If it copied the zip, 7-Zip on the laptop asks for the **ZIP password**. Type it into the phone.
4. It asks for your **AURORA passphrase**. Type it into the phone.
5. When the laptop's AURORA is ready, the phone's browser opens `http://localhost:3310`. That page is the laptop's hub,
   reached through a private encrypted tunnel. Log in with your password and TOTP.
6. To stop: go back to Termux and press **Ctrl** then **C**. AURORA on the laptop stops too.

### Pair another laptop or PC (one time per device)

1. That device needs this repo or the AURORA zip, so it has `phone/laptop/aurora-sshd.sh`, plus Linux or WSL.
2. On that device, type: `bash phone/laptop/aurora-sshd.sh start`
3. On the phone, tap **AURORA**, type `5` (Pair a new device), and press Enter.
4. The phone shows a line `... aurora-sshd.sh pair "ssh-ed25519 ..."`. Type that line on the other device.
   The key is also on the phone's clipboard.
5. Answer the phone's questions: a short name, the device's Wi-Fi address, and its Tailscale name (you can skip that one).
6. The phone shows a **fingerprint** (`SHA256:...`). Check that it's the same as the one the other device printed.
   Type `y` only if they match.

---

## Mode 3. Share nearby (give the locked zip to a device next to you)

1. Make sure both devices are on the same Wi-Fi. Or turn on the phone's **Hotspot** and join it from the other device.
2. Tap the **AURORA** icon. Type `3` and press Enter.
3. The phone shows a **QR code**, a **link**, and a **sha256** code.
   The link works for **one download** or for **10 minutes**, whichever comes first.
4. On a **Windows PC**, open PowerShell and type the line the phone shows under "On a Windows PC".
   On **Linux or Mac**, type the line under "On Linux / Mac".
   The script downloads the zip, checks the sha256, asks for the **ZIP password**, unpacks it, and starts AURORA.
5. Or scan the QR code with the other device's camera to download just the zip.
   Then check its sha256 against the one the phone shows before you open it.
6. **Quick Share** also works: in the phone's **Files** app, open Documents > AURORA, press and hold the zip,
   tap **Share > Quick Share**, and pick the nearby Windows PC or Android phone.
   The zip stays locked, so the other side still needs the ZIP password.

The phone-size zip has the hub, your data and the small AI. It doesn't have the PC versions of Node and Ollama.
On a PC, install **7-Zip** (`winget install 7zip.7zip`) and **Node.js LTS** (`winget install OpenJS.NodeJS.LTS`) first.
For the full 14b AI on a PC, use the full USB zip instead.

---

## Mode 4. Remote in (reach your AURORA from anywhere)

This uses **Tailscale**, a private network that only your own devices can join. No router ports get opened and nothing
is public. AURORA still asks for your passphrase, password and TOTP.

### T. Join Tailscale (one time). These steps are yours, because they're your account.

On the laptop:

1. Open **Ubuntu** and type: `bash ~/aurora-portable/phone/laptop/aurora-tailscale.sh start`
2. Then type: `bash ~/aurora-portable/phone/laptop/aurora-tailscale.sh login`
3. It prints a link starting with `https://login.tailscale.com/`. Open it in your browser.
4. Sign in with **Google (chris@...)** or **GitHub**. Use the same account on every device.
5. Back in Ubuntu, type: `bash ~/aurora-portable/phone/laptop/aurora-tailscale.sh status`. The laptop shows up as **fortune**.

On the phone:

6. Open **F-Droid** (or the Play Store), search for **Tailscale**, and tap **Install**.
7. Open Tailscale. Tap **Get started** and sign in with the **same** account.
8. When Android asks to set up a VPN connection, tap **OK**. Tailscale is a private VPN between your devices only.
9. In Tailscale, you should see **fortune** in the list.

### Use it from the phone

1. Tap **AURORA**, type `4` (Remote in), and press Enter. It connects to `fortune` over Tailscale.
2. Type your **AURORA passphrase** when asked. The browser opens `http://localhost:3300`. Log in with your password and TOTP.

### R. Use it from another PC (one time setup, then one command)

1. Install Tailscale on that PC from tailscale.com/download and sign in with the same account.
2. Make a key on that PC. Open PowerShell (Windows) or Terminal (Linux/Mac) and type:
   `ssh-keygen -t ed25519 -f ~/.ssh/aurora_ed25519 -C aurora-<pc-name>`
   Press Enter twice to skip a key passphrase, or type one for extra safety.
3. Show the public key: `cat ~/.ssh/aurora_ed25519.pub` (Windows: `type $HOME\.ssh\aurora_ed25519.pub`).
4. On the laptop in Ubuntu, type: `bash ~/aurora-portable/phone/laptop/aurora-sshd.sh pair "<paste that one line>"`
5. Copy `aurora-remote-in.ps1` (Windows) or `aurora-remote-in.sh` (Linux/Mac) from `AURORA/phone/receivers/` to that PC.
6. Every time, run:
   - Windows: `powershell -ExecutionPolicy Bypass -File .\aurora-remote-in.ps1 -TsHost fortune`
   - Linux/Mac: `bash aurora-remote-in.sh fortune`
7. Type your AURORA passphrase. The browser opens `http://localhost:3300`. Log in with your password and TOTP.

---

## Add a YubiKey later (YubiKey 5 NFC)

The laptop's SSH door already accepts YubiKey keys (type `ed25519-sk`), so nothing has to be rebuilt.

1. On a PC with the YubiKey plugged in (USB), type:
   `ssh-keygen -t ed25519-sk -O resident -O verify-required -f ~/.ssh/aurora_ed25519_sk -C aurora-yubikey`
   Touch the YubiKey when it blinks, and set or enter its PIN.
2. Pair the new public key on the laptop: `bash ~/aurora-portable/phone/laptop/aurora-sshd.sh pair "<the line from aurora_ed25519_sk.pub>"`
3. Use it:
   - Windows: `-Key $HOME\.ssh\aurora_ed25519_sk`
   - Linux/Mac: set `AURORA_SSH_KEY=~/.ssh/aurora_ed25519_sk`
   You'll touch the YubiKey each time you connect.
4. Once the YubiKey works, remove the old plain key:
   `bash ~/aurora-portable/phone/laptop/aurora-sshd.sh unpair aurora-<pc-name>`
5. On the **phone**, Termux can't talk to a YubiKey over NFC for SSH, so the phone keeps its own key
   (which never leaves the phone). If a later Termux adds this, put `AURORA_SSH_KEY=$HOME/.ssh/aurora_ed25519_sk`
   in `~/.aurora-phone/config`.

---

## If something fails

| What you see | What to do |
|---|---|
| Tapping the icon does nothing | Settings > Apps > Termux > Display over other apps > On. Then tap again. |
| `no AURORA zip found` | Do Part 1 step 5 again. The zip has to be in Documents > AURORA. |
| `Wrong password` / `unpack failed` | It's the ZIP password from the laptop file, not your AURORA passphrase. |
| `could not unlock config/env.enc` | That one is your AURORA passphrase. You get 3 tries. |
| `not enough free space` | Free up space (Settings > Storage), then try again. |
| `g18 is not reachable` | Is the laptop awake and on the same Wi-Fi? In Ubuntu run `aurora-sshd.sh start`, then `aurora-sshd.sh phone-link` (Way A). |
| `Host key verification failed` | The laptop's identity changed. Don't continue. Pair it again (menu 5) and compare the fingerprint. |
| `Permission denied (publickey)` | This device's key isn't paired. On the laptop: `aurora-sshd.sh pair "<key line>"`. |
| `port 3310 is already used` | AURORA is already open. Go to `http://localhost:3310`, or stop it in Termux with Ctrl+C. |
| The phone hub is very slow or stops | Close other apps. Settings > Apps > Termux > Battery > Unrestricted. The phone has only 3.6 GB of RAM. |
| Share link says `already used` | It works for one download only. Pick Share nearby again for a new link. |
| `sha256 MISMATCH` | The download is broken. It was deleted. Get a new link. |
| Remote in can't connect | Both devices must show **Connected** in the Tailscale app, and the laptop must be awake with its SSH door on. |

Logs: phone `~/.aurora-phone/logs/`. AURORA's own logs: `~/aurora/AURORA/logs/` (phone) or `AURORA\logs\` (laptop).

## Turn things off

- Stop the SSH door: `bash ~/aurora-portable/phone/laptop/aurora-sshd.sh stop`
- Stop Tailscale on the laptop: `bash ~/aurora-portable/phone/laptop/aurora-tailscale.sh stop`
- Remove a device: `bash ~/aurora-portable/phone/laptop/aurora-sshd.sh unpair <name>`
- If you ran Way B, remove its firewall rule: in admin PowerShell,
  `Remove-NetFirewallRule -Name AURORA-SSH-Door; Remove-NetFirewallHyperVRule -Name AURORA-SSH-Door-WSL`