# Private phone relay

The home hosts the Android alert relay. Node 24 listens only on `127.0.0.1:48112`.
Tailscale Serve terminates TLS on tailnet port 8443 at the home feed's host; this is not Tailscale Funnel.
Restrict access to that port to the home and its Android devices in the tailnet policy.
A grant travels back only via FCM. The relay forwards sealed card data and cannot read the card or the computer's letter.

1. On the home service account, deliver the Firebase service-account JSON to `node infra/phone-relay/store-fcm-credential.mjs miko-crew-android-alerts` as `MIKO_FCM_SERVICE_ACCOUNT` through Secrets. Make Node 24 available on `PATH`; don't pass the Node executable as an argument to another program. Secrets supplies a standalone read-only copy of the script, and the relay verifies the credential when it starts. Give the service account only the permissions it needs to send FCM messages to the owned Firebase project.
2. Run `infra/phone-relay/install.sh` on that account. The systemd user unit loads the credential, starts the relay and retains the grant secret and opaque letters in its private state directory. Keep that directory when reinstalling the service; losing the grant secret invalidates the phones' grants.
   The account needs systemd user lingering so the relay stays on after logout and starts at boot. The installer warns if lingering is off and never changes it.
3. Run `infra/phone-relay/serve.sh` as the home Tailscale operator. It refuses to overwrite a different listener or use a Funnel port. Check `tailscale serve status` and `tailscale funnel status` before making the route available. An empty-box read over the tailnet should return 204; outside the tailnet the listener must not answer.
4. Read the initial deployment with `journalctl --user -u miko-phone-relay.service` on the relay account. Request entries contain only event, operation and HTTP status; there is no token, grant, box, request body or peer address.
   When the home has an approved Loki ingest receiver, install `grafana.alloy` in its collector, bind the configured receiver to that destination, and query `{service_name="miko-phone-relay"}`. Grafana ingestion is separate from bringing up alerts.

For disposable proof, run `node --test infra/phone-relay/*.test.mjs`. It tests the standalone Secrets recipient, uses local HTTP stand-ins for the Google calls, and uses a separate SQLite store. It does not need a Google account or Tailscale.
