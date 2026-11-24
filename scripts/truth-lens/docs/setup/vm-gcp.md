# Google Cloud VM — reduce what you can (honest limits)

A GCP VM is a guest on Google’s hypervisor, billed to your project, sitting on Google’s network. You can harden the **guest OS** and tighten **IAM and logging you control**. You cannot turn Google Cloud into a no-log, no-metadata environment.

## What you can reasonably do

1. **Treat the guest like a Linux or Windows box.** Follow [linux.md](linux.md) or [windows.md](windows.md) *inside* the VM. Start from a minimal official image, not a marketplace appliance you have not read.
2. **Guest environment / guest agent.** Linux images often include the Google guest agent (`google-guest-agent` / OS Config / Ops Agent). These report and manage the VM (SSH keys, shutdowns, monitoring). You can reduce or omit the Ops Agent and optional logging if you do not need Cloud Monitoring, but removing the guest agent can break official SSH-from-console and some metadata features. Read the current GCP guest-agent docs before you purge it.
3. **Metadata server.** `169.254.169.254` is part of how GCP injects SSH keys and project metadata. Restrict what you put in instance metadata (no secrets in metadata). You will not “disable the cloud” by blocking it; you may just break the instance.
4. **Service accounts and scopes.** Give the VM a service account with the **least** roles it needs, not the default “editor-like” scopes some older tutorials still suggest. Prefer IAM roles on the service account over full access scopes. Do not bake long-lived user credentials into the image.
5. **Cloud Logging / Monitoring / Error Reporting.** If you want less telemetry *you* asked Google to collect, do not install Ops Agent, and do not enable extra audit sinks you do not need. You still cannot disable **platform audit and billing logs** Google keeps for the project.
6. **External IP and firewall.** Use VPC firewall default-deny ingress, IAP or a bastion for SSH, and no public IP if you can work from a private range + IAP. Egress firewall can restrict destinations; it cannot hide from Google that the VM exists or what API calls the project makes.
7. **Images and updates.** Use official images, enable updates, and delete unused disks and snapshots that contain research material you no longer want.
8. **Location and residency.** Choose a region deliberately. This is a legal/residency choice, not a telemetry off switch.
9. **Truth Lens on a GCP VM.** The VM’s egress IP is a **datacenter** exit. Engines may steer datacenter ranges differently than a household path. Label `TRUTH_LENS_EXIT_CLASS=datacenter` and, if you compare, do it as a pre-declared cell (see DESIGN §5 and §8.3). Do not hop IPs after a captcha.

## What you cannot fully disable

- **Google’s infrastructure logs** (hypervisor, network, billing, Cloud Audit Logs at the platform layer, abuse/security monitoring) are part of the product. There is no customer toggle for “please forget this VM existed.”
- **The metadata server, clock sync, and image licensing** still talk to Google infrastructure.
- **A GCP project tied to your identity** (billing account, support, org policy) is an identity path, even if the guest OS is quiet.
- **Confidential GKE / Confidential VM** improves memory confidentiality against some host-side inspection; it is not a telemetry off switch and has its own requirements.
- Running Truth Lens on GCP does **not** by itself satisfy a “non-datacenter / residential exit” design. That requires an exit *you* supply (DESIGN §5.2).

## Copy-paste prompt for your own AI

```
I want to harden a Google Cloud VM for privacy-conscious research. I will give you the machine type, image (e.g. Debian or Container-Optimized), and whether I need SSH from the browser. Walk me through official GCP settings: least-privilege service account, firewall, whether I can omit Ops Agent, and what I should not put in metadata. Do not tell me I can disable Google’s billing or audit logs. Do not tell me to spoof a residential IP to look like a home user. List what Google still logs when we are done, and how I should label this exit in a tool like Truth Lens (datacenter class).
```
